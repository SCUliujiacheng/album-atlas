package io.github.sculiujiacheng.albumatlas;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.graphics.*;
import ai.onnxruntime.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.*;
import java.nio.channels.FileChannel;
import java.util.Collections;

/** Runs only on LibraryChannel's serial worker. No paths or pixels supplied by the web page. */
final class PhotoEncoder implements AutoCloseable {
    private static final int SIDE = 224;
    private static final int DIM = 384;
    private static final int AREA = SIDE * SIDE;
    private static final float[] DINO_MEAN = {.485f, .456f, .406f};
    private static final float[] DINO_STD = {.229f, .224f, .225f};
    private static final float[] CLIP_MEAN = {.48145466f, .4578275f, .40821073f};
    private static final float[] CLIP_STD = {.26862954f, .26130258f, .27577711f};
    private final AssetManager assets;
    private OrtSession dino, clip;
    private Bitmap square;
    private FloatBuffer buffer;
    private int[] pixels;

    PhotoEncoder(AssetManager assets) { this.assets = assets; }

    private OrtSession load(OrtEnvironment env, String name) throws Exception {
        // Map the uncompressed APK asset instead of allocating a second 90 MB Java array.
        try (AssetFileDescriptor fd = assets.openFd(name);
             FileInputStream file = fd.createInputStream();
             OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            options.setIntraOpNumThreads(2);
            options.setInterOpNumThreads(1);
            options.setCPUArenaAllocator(false);
            options.addConfigEntry("session.intra_op.allow_spinning", "0");
            ByteBuffer weights = file.getChannel().map(FileChannel.MapMode.READ_ONLY, fd.getStartOffset(), fd.getLength());
            return env.createSession(weights, options);
        }
    }

    private float[] infer(OrtEnvironment env, OrtSession session, Bitmap image, int resize,
                                 float[] mean, float[] std, int expected) throws Exception {
        // Only one tensor is live at a time. Reuse the input on the serial worker.
        if (square == null) square = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888);
        if (pixels == null) pixels = new int[AREA];
        if (buffer == null) buffer = ByteBuffer.allocateDirect(3 * AREA * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        Canvas canvas = new Canvas(square);
        canvas.drawColor(Color.WHITE);
        float scale = (float) resize / Math.min(image.getWidth(), image.getHeight());
        float w = image.getWidth() * scale, h = image.getHeight() * scale;
        RectF dst = new RectF((SIDE - w) / 2, (SIDE - h) / 2, (SIDE + w) / 2, (SIDE + h) / 2);
        canvas.drawBitmap(image, null, dst, new Paint(Paint.FILTER_BITMAP_FLAG));
        square.getPixels(pixels, 0, SIDE, 0, 0, SIDE, SIDE);
        buffer.clear();
        for (int channel = 0; channel < 3; channel++) {
            int shift = 16 - 8 * channel;
            for (int pixel : pixels) {
                buffer.put((((pixel >> shift) & 255) / 255f - mean[channel]) / std[channel]);
            }
        }
        buffer.rewind();
        try (OnnxTensor input = OnnxTensor.createTensor(env, buffer, new long[]{1, 3, SIDE, SIDE});
             OrtSession.Result result = session.run(Collections.singletonMap("pixel_values", input))) {
            FloatBuffer output = ((OnnxTensor) result.get(0)).getFloatBuffer();
            if (output.remaining() != expected) throw new IOException("model");
            float[] raw = new float[expected];
            output.get(raw);
            return raw;
        }
    }

    private static JSONArray unit(float[] values, int length) throws Exception {
        double sum = 0;
        for (int i = 0; i < length; i++) sum += (double) values[i] * values[i];
        if (!Double.isFinite(sum) || sum < 1e-12) throw new IOException("model");
        double scale = 1 / Math.sqrt(sum);
        JSONArray array = new JSONArray();
        for (int i = 0; i < length; i++) array.put(Math.round(values[i] * scale * 1000000) / 1000000.0);
        return array;
    }

    JSONObject embed(Bitmap image) throws IOException {
        Bitmap cpu = image;
        try {
            if (image.getConfig() == Bitmap.Config.HARDWARE) cpu = image.copy(Bitmap.Config.ARGB_8888, false);
            OrtEnvironment env = OrtEnvironment.getEnvironment();
            if (dino == null) {
                env.setTelemetry(false);
                dino = load(env, "dinov2-small.onnx");
            }
            if (clip == null) clip = load(env, "vision_model_quantized.onnx");
            float[] tokens = infer(env, dino, cpu, 256, DINO_MEAN, DINO_STD, 257 * DIM);
            float[] patches = new float[DIM];
            for (int i = DIM; i < tokens.length; i++) patches[i % DIM] += tokens[i];
            float[] semantic = infer(env, clip, cpu, 224, CLIP_MEAN, CLIP_STD, 512);
            return new JSONObject().put("scene", unit(tokens, DIM)).put("patch", unit(patches, DIM))
                    .put("semantic", unit(semantic, 512));
        } catch (Exception | LinkageError | OutOfMemoryError error) {
            close();
            throw new IOException("preview", error);
        } finally {
            if (cpu != null && cpu != image) cpu.recycle();
        }
    }

    @Override public void close() {
        for (OrtSession model : new OrtSession[]{dino, clip}) {
            if (model != null) try { model.close(); } catch (OrtException ignored) { /* best effort */ }
        }
        dino = clip = null;
        if (square != null) square.recycle();
        square = null;
        pixels = null;
        buffer = null;
    }
}
