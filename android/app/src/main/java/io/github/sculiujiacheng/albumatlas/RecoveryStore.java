package io.github.sculiujiacheng.albumatlas;

import android.content.*;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.provider.MediaStore;
import java.io.*;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

import static android.provider.MediaStore.MediaColumns.*;
import static io.github.sculiujiacheng.albumatlas.LibraryStore.*;

/** Copy missing originals after explicit review. Never adopt historical media ids or delete an existing image. */
final class RecoveryStore {
    private final Context context;
    private final ContentResolver resolver;
    private final BackupStore store;
    private final SharedPreferences pendingWrite;
    private Preview current;

    private static final class Preview {
        final Uri selected;
        final String localId, fingerprint, token = UUID.randomUUID().toString();
        final List<Destination> destinations = new ArrayList<>();
        Preview(Uri selected, String localId, String fingerprint) {
            this.selected = selected;
            this.localId = localId;
            this.fingerprint = fingerprint;
        }
    }

    private static final class Destination {
        final String path, name, mime, state;
        Destination(String path, String name, String mime, String state) {
            this.path = path;
            this.name = name;
            this.mime = mime;
            this.state = state;
        }
        boolean eligible() {
            return "missing".equals(state) || "alternate".equals(state) || "conflict".equals(state)
                    || "uncertain".equals(state);
        }
        boolean matches(Destination other) {
            return eligible() && state.equals(other.state) && path.equals(other.path) &&
                    name.equals(other.name) && mime.equals(other.mime);
        }
    }

    RecoveryStore(Context context, BackupStore store) {
        this.context = context;
        resolver = context.getContentResolver();
        this.store = store;
        pendingWrite = context.getSharedPreferences("recovery-in-progress", Context.MODE_PRIVATE);
    }

    private static Uri collection(String path) {
        return path.startsWith("Download/") ? MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : IMAGES;
    }

    // Serialized with all other library requests. A killed writer can leave
    // one partial insertion. Never clean a published, renamed or foreign row.
    boolean cleanInterruptedWrite() {
        if (!pendingWrite.contains("id")) return true;
        try {
            String path = pendingWrite.getString("path", "");
            String name = pendingWrite.getString("name", "");
            Uri created = ContentUris.withAppendedId(collection(path), pendingWrite.getLong("id", -1));
            String where = IS_PENDING + "=1 AND " + OWNER_PACKAGE_NAME + "=? AND "
                    + RELATIVE_PATH + "=? AND " + DISPLAY_NAME + "=?";
            String[] args = { context.getPackageName(), path, name };
            try (Cursor c = resolver.query(created, new String[]{_ID}, where, args, null)) {
                if (c == null) return false;
                if (c.moveToFirst() && resolver.delete(created, where, args) != 1) return false;
            }
            return pendingWrite.edit().clear().commit();
        } catch (RuntimeException unavailable) { return false; }
    }

    private String imageType(RecoveryInput input, int index) throws Exception {
        // Do not trust the MIME type inside an imported document.
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        try (InputStream in = input.open(index)) {
            BitmapFactory.decodeStream(in, null, opts);
        }
        if (opts.outWidth <= 0 || opts.outHeight <= 0 || opts.outMimeType == null) return null;
        String name = input.items.get(index).name.toLowerCase(Locale.ROOT);
        if (name.lastIndexOf('.') <= 0) return null;
        String ext = name.substring(name.lastIndexOf('.') + 1);
        switch (opts.outMimeType) {
            case "image/jpeg": return ext.matches("jpg|jpeg|jpe") ? "image/jpeg" : null;
            case "image/heic":
            case "image/heif": return ext.matches("heic|heif") ? "image/" + ext : null;
            case "image/bmp":
            case "image/avif":
            case "image/png":
            case "image/gif":
            case "image/webp": return opts.outMimeType.equals("image/" + ext) ? opts.outMimeType : null;
            default: return null;
        }
    }

    private String thumbnail(RecoveryInput input, int index) {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream header = input.open(index)) {
            BitmapFactory.decodeStream(header, null, options);
        } catch (Exception error) { return ""; }
        int side = Math.max(options.outWidth, options.outHeight);
        if (side <= 0 || side > 65536) return "";
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (side / options.inSampleSize > 180) options.inSampleSize *= 2;
        try (InputStream in = input.open(index)) {
            Bitmap bitmap = BitmapFactory.decodeStream(in, null, options);
            if (bitmap == null) return "";
            try {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 80, bytes)) return "";
                return Base64.getEncoder().encodeToString(bytes.toByteArray());
            } finally { bitmap.recycle(); }
        } catch (Exception unavailable) { return ""; }
    }

    private String inspectPath(String path, String name, BackupArchive.Item item) throws Exception {
        try (Cursor c = resolver.query(IMAGES, new String[]{_ID, SIZE, IS_PENDING},
                RELATIVE_PATH + "=? COLLATE NOCASE AND " + DISPLAY_NAME + "=? COLLATE NOCASE",
                new String[]{path, name}, null)) {
            if (c == null) throw new IOException("query");
            if (!c.moveToFirst()) return "missing";
            if (c.getCount() != 1 || c.getLong(1) != item.size || c.getInt(2) != 0) return "conflict";
            Uri uri = ContentUris.withAppendedId(IMAGES, c.getLong(0));
            try (InputStream source = resolver.openInputStream(uri)) {
                if (item.hash.equals(BackupArchive.readExactly(source, null, item.size, -1))) return "existing";
            } catch (IOException | SecurityException uncertain) { /* preserve the current file */ }
            return "conflict";
        }
    }

    private Destination plan(RecoveryInput input, int index) throws Exception {
        BackupArchive.Item item = input.items.get(index);
        if (input.damaged.contains(index)) return new Destination(item.folder, item.name, null, "damaged");
        String mime = imageType(input, index);
        if (mime == null) return new Destination(item.folder, item.name, null, "unsupported");
        String status = inspectPath(item.folder, item.name, item);
        if ("missing".equals(status)) {
            try {
                String moved = store.movedLocation(input.id, index, item);
                if (moved != null) return new Destination(moved, "", mime, "moved");
            } catch (Exception uncertain) { status = "uncertain"; }
        }
        if ("existing".equals(status) || ("missing".equals(status) && item.originalSupported())) {
            return new Destination(item.folder, item.name, mime, status);
        }
        // An occupied source or unsupported directory is never overwritten.
        // An alternate is deterministic across retries, even after reinstall.
        String altPath = "Pictures/Photos Helper " + input.id + "/";
        String name = item.alternate(index);
        String alternate = inspectPath(altPath, name, item);
        String state = "existing".equals(alternate) ? "existing" : "conflict".equals(alternate) ? "blocked"
                : "conflict".equals(status) ? "conflict" : "uncertain".equals(status) ? status : "alternate";
        return new Destination(altPath, name, mime, state);
    }

    private void verify(RecoveryInput input, Uri selected, String localId) throws IOException {
        try { input.verify(selected, localId); }
        catch (Exception error) {
            if ("restoreSpace".equals(error.getMessage()) || "restoreLimit".equals(error.getMessage())) {
                throw new IOException(error.getMessage());
            }
            throw BackupArchive.invalid();
        }
    }

    JSONObject preview(Uri selected, String localId) throws Exception {
        current = null;
        try (RecoveryInput input = new RecoveryInput(context, store)) {
            verify(input, selected, localId);
            Preview preview = new Preview(selected, localId, input.fingerprint);
            JSONArray rows = new JSONArray();
            for (int i = 0; i < input.items.size(); i++) {
                BackupArchive.Item item = input.items.get(i);
                Destination target = plan(input, i);
                preview.destinations.add(target);
                rows.put(new JSONObject().put("source", item.folder + item.name).put("bytes", item.size)
                        .put("dest", target.path + target.name).put("state", target.state)
                        .put("image", target.mime == null ? "" : thumbnail(input, i))
                        .put("eligible", target.eligible()));
            }
            current = preview;
            return new JSONObject().put("token", preview.token).put("id", input.id).put("rows", rows);
        }
    }

    // Never accept a path or URI from the web page. Only the most recent preview
    // can be confirmed, just once. A changed archive invalidates the whole plan.
    JSONObject restore(String token, JSONArray indices) throws Exception {
        Preview preview = current;
        current = null;
        if (preview == null || !preview.token.equals(token) || indices.length() < 1 ||
                indices.length() > preview.destinations.size()) throw new IOException("restoreStale");
        Set<Integer> chosen = new LinkedHashSet<>();
        for (int n = 0; n < indices.length(); n++) {
            int i = indices.getInt(n);
            if (i < 0 || i >= preview.destinations.size() || !chosen.add(i) ||
                    !preview.destinations.get(i).eligible()) throw new IOException("restoreStale");
        }
        try (RecoveryInput input = new RecoveryInput(context, store)) {
            verify(input, preview.selected, preview.localId);
            if (!input.fingerprint.equals(preview.fingerprint)) throw new IOException("restoreStale");
            long required = 0;
            for (int i : chosen) required += input.items.get(i).size;
            input.checkSpace(required);
            JSONArray results = new JSONArray();
            for (int i : chosen) {
                Destination expected = preview.destinations.get(i);
                String state = "changed";
                try {
                    if (expected.matches(plan(input, i))) {
                        writeNew(input, i, expected);
                        state = "restored";
                    }
                } catch (Exception error) { state = "failed"; }
                results.put(new JSONObject().put("index", i).put("state", state));
            }
            return new JSONObject().put("results", results);
        }
    }

    private void writeNew(RecoveryInput input, int index, Destination target) throws Exception {
        BackupArchive.Item item = input.items.get(index);
        ContentValues values = new ContentValues();
        values.put(RELATIVE_PATH, target.path);
        values.put(DISPLAY_NAME, target.name);
        values.put(MIME_TYPE, target.mime);
        values.put(IS_PENDING, 1);
        if (!cleanInterruptedWrite()) throw new IOException("write");
        Uri created = resolver.insert(collection(target.path), values);
        if (created == null) throw new IOException("write");
        boolean published = false;
        try {
            Photo pending = find(resolver, created);
            if (pending == null || !target.path.equals(pending.path) || !target.name.equals(pending.name)) {
                throw new IOException("changed");
            }
            if (!pendingWrite.edit().putLong("id", ContentUris.parseId(created))
                    .putString("path", target.path).putString("name", target.name).commit()) {
                throw new IOException("write");
            }
            try (InputStream in = input.open(index); OutputStream out = resolver.openOutputStream(created, "w")) {
                if (out == null || !item.hash.equals(BackupArchive.readExactly(in, out, item.size, -1))) {
                    throw new IOException("write");
                }
            }
            try (InputStream check = resolver.openInputStream(created)) {
                if (!item.hash.equals(BackupArchive.readExactly(check, null, item.size, -1))) throw new IOException("verify");
            }
            values.clear();
            values.put(IS_PENDING, 0);
            if (resolver.update(created, values, IS_PENDING + "=1", null) != 1) throw new IOException("write");
            published = true;
            Photo finalPhoto = find(resolver, created);
            if (finalPhoto == null || !target.path.equals(finalPhoto.path) || !target.name.equals(finalPhoto.name)
                    || finalPhoto.size != item.size) throw new IOException("verify");
            store.rememberSource(input.id, index, item, finalPhoto);
        } finally {
            // Only remove our own unpublished insertion. Even on an ambiguous
            // provider response, a visible photo is never a cleanup candidate.
            if (published || resolver.delete(created, IS_PENDING + "=1", null) == 1) {
                pendingWrite.edit().clear().commit();
            }
        }
    }
}
