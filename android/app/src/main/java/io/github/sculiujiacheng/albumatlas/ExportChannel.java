package io.github.sculiujiacheng.albumatlas;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A single response per message bounds outstanding data to one chunk. */
final class ExportChannel {
    private static final long MAX_BYTES = 514L * 1024 * 1024;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final WebMessagePort port;
    private final ContentResolver resolver;
    private boolean closed;
    // The following three fields are accessed on the IO thread only.
    private Uri pending;
    private OutputStream output;
    private long bytes;

    ExportChannel(WebView view, ContentResolver resolver) {
        this.resolver = resolver;
        WebMessagePort[] channel = view.createWebMessageChannel();
        port = channel[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort source, WebMessage message) {
                if (closed) return;
                io.execute(() -> {
                    String status = handle(message.getData());
                    view.post(() -> {
                        if (!closed) source.postMessage(new WebMessage(status));
                    });
                });
            }
        });
        view.postWebMessage(new WebMessage("atlas-export-v1", new WebMessagePort[]{channel[1]}),
                Uri.parse(LocalSite.ORIGIN));
    }

    private String handle(String command) {
        try {
            if ("begin".equals(command)) {
                discard();
                ContentValues row = new ContentValues();
                row.put(MediaStore.Downloads.DISPLAY_NAME, "photos-helper-" + System.currentTimeMillis() + ".zip");
                row.put(MediaStore.Downloads.MIME_TYPE, "application/zip");
                row.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PhotosHelper");
                row.put(MediaStore.Downloads.IS_PENDING, 1);
                pending = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row);
                if (pending == null) throw new IOException();
                output = resolver.openOutputStream(pending, "w");
                if (output == null) throw new IOException();
                bytes = 0;
            } else if ("abort".equals(command)) {
                discard();
            } else if (output != null && command != null && command.startsWith("data:")) {
                if (command.length() > 262149) throw new IOException();
                byte[] data = Base64.decode(command.substring(5), Base64.NO_WRAP);
                if (bytes == 0 && (data.length < 4 || data[0] != 'P' || data[1] != 'K'
                        || data[2] != 3 || data[3] != 4)) throw new IOException();
                bytes += data.length;
                if (bytes > MAX_BYTES) throw new IOException();
                output.write(data);
            } else if (output != null && ("finish:" + bytes).equals(command) && bytes > 0) {
                output.close();
                output = null;
                ContentValues row = new ContentValues();
                row.put(MediaStore.Downloads.IS_PENDING, 0);
                if (resolver.update(pending, row, null, null) != 1) throw new IOException();
                pending = null;
            } else {
                throw new IOException();
            }
            return "ok";
        } catch (IOException | RuntimeException error) {
            discard();
            return "failed";
        }
    }

    private void discard() {
        try { if (output != null) output.close(); }
        catch (IOException | RuntimeException ignored) { }
        output = null;
        // Only an unpublished row created by this channel can be removed here.
        try { if (pending != null) resolver.delete(pending, null, null); }
        catch (RuntimeException ignored) { /* MediaStore expires abandoned pending rows. */ }
        pending = null;
    }

    void close() {
        closed = true;
        port.close();
        io.execute(this::discard);
        io.shutdown();
    }
}
