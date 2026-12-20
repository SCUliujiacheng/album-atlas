package io.github.sculiujiacheng.albumatlas;

import android.content.*;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
import org.json.JSONArray;
import org.json.JSONObject;
import static android.provider.MediaStore.MediaColumns.*;
import static io.github.sculiujiacheng.albumatlas.LibraryStore.*;

/** Original bytes and a write-ahead manifest live in noBackupFilesDir, never the gallery. */
final class BackupStore {
    private final ContentResolver resolver;
    private final File root;

    BackupStore(Context context) {
        resolver = context.getContentResolver();
        root = new File(context.getNoBackupFilesDir(), "atlas");
    }

    private File directory(String batch) throws IOException {
        if (!batch.matches("[0-9]{13}")) throw new IOException("batch");
        return new File(root, batch);
    }

    private AtomicFile journal(String id) throws IOException {
        return new AtomicFile(new File(directory(id), "batch.json"));
    }

    JSONObject load(String id) throws Exception {
        return new JSONObject(new String(journal(id).readFully(), StandardCharsets.UTF_8));
    }

    private void save(JSONObject batch) throws Exception {
        AtomicFile file = journal(batch.getString("id"));
        FileOutputStream stream = file.startWrite();
        try {
            stream.write(batch.toString().getBytes(StandardCharsets.UTF_8));
            stream.getFD().sync();
            file.finishWrite(stream);
        } catch (Exception error) {
            file.failWrite(stream);
            throw error;
        }
        if (!Arrays.equals(file.readFully(), batch.toString().getBytes(StandardCharsets.UTF_8))) {
            throw new IOException("journal");
        }
    }

    private List<String> ids() {
        String[] names = root.list();
        List<String> ids = new ArrayList<>();
        if (names != null) for (String name : names) {
            if (name.matches("[0-9]{13}") && new File(new File(root, name), "batch.json").exists()) ids.add(name);
        }
        ids.sort(Collections.reverseOrder());
        return ids;
    }

    private static boolean active(JSONObject row) {
        String state = row.optString("state");
        return "applied".equals(state) || "writing".equals(state) || "deleting".equals(state);
    }

    void collect(Set<String> filed, Set<Long> generated) throws Exception {
        for (String id : ids()) {
            JSONArray rows = load(id).getJSONArray("rows");
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                if (!active(row)) continue;
                filed.add(row.getString("stamp"));
                if (row.has("output")) generated.add(row.getLong("output"));
            }
        }
    }

    private JSONObject summary(JSONObject batch) throws Exception {
        JSONArray rows = batch.getJSONArray("rows");
        int applied = 0, undone = 0, interrupted = 0;
        JSONArray ids = new JSONArray(), moved = new JSONArray();
        long bytes = 0;
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            bytes += row.getLong("size");
            if ("applied".equals(row.optString("state"))) {
                applied++;
                ids.put(row.getString("id"));
                if (row.optBoolean("move")) moved.put(row.getString("id"));
            }
            if ("undone".equals(row.optString("state"))) undone++;
            if (active(row) && !"applied".equals(row.optString("state"))) interrupted++;
        }
        return new JSONObject().put("id", batch.getString("id")).put("move", batch.getBoolean("move"))
                .put("count", rows.length()).put("applied", applied).put("undone", undone)
                .put("ids", ids).put("moved", moved).put("interrupted", interrupted).put("bytes", bytes);
    }

    JSONObject mini(String id) throws Exception {
        JSONArray images = new JSONArray();
        int count = Math.min(3, load(id).getJSONArray("rows").length());
        for (int i = 0; i < count; i++) {
            String path = photoFile(directory(id), i).getPath();
            android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeFile(path, opts);
            opts.inJustDecodeBounds = false;
            opts.inSampleSize = 1;
            while (Math.max(opts.outWidth, opts.outHeight) / opts.inSampleSize > 192) opts.inSampleSize *= 2;
            android.graphics.Bitmap b = android.graphics.BitmapFactory.decodeFile(path, opts);
            if (b != null) {
                try {
                    ByteArrayOutputStream stream = new ByteArrayOutputStream();
                    b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 84, stream);
                    images.put(Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP));
                } finally { b.recycle(); }
            }
        }
        return new JSONObject().put("images", images);
    }

    JSONObject history() throws Exception {
        JSONArray batches = new JSONArray();
        for (String id : ids()) batches.put(summary(load(id)));
        return new JSONObject().put("batches", batches);
    }

    private static String transfer(InputStream in, OutputStream out) throws Exception {
        if (in == null) throw new IOException("read");
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[65536];
        int n;
        while ((n = in.read(buffer)) != -1) {
            sha.update(buffer, 0, n);
            if (out != null) out.write(buffer, 0, n);
        }
        return Base64.encodeToString(sha.digest(), Base64.NO_WRAP);
    }

    private String digest(Uri uri) throws Exception {
        try (InputStream in = resolver.openInputStream(uri)) { return transfer(in, null); }
    }

    private static Uri original(JSONObject row) throws Exception {
        return ContentUris.withAppendedId(IMAGES, row.getLong("id"));
    }

    private static File photoFile(File dir, int i) { return new File(dir, i + ".bin"); }

    private static void removePrivate(File dir, int count) throws IOException {
        for (int i = 0; i < count; i++) {
            File part = photoFile(dir, i);
            if (part.exists() && !part.delete()) throw new IOException("cleanup");
        }
        new AtomicFile(new File(dir, "batch.json")).delete();
        if (!dir.delete()) throw new IOException("cleanup");
    }

    JSONObject prepare(JSONArray rows, boolean move) throws Exception {
        String id = Long.toString(System.currentTimeMillis());
        File dir = directory(id);
        if (!dir.mkdirs()) throw new IOException("space");
        JSONObject batch = new JSONObject().put("id", id).put("rows", rows).put("move", move);
        try {
            long bytes = 0;
            for (int i = 0; i < rows.length(); i++) bytes += rows.getJSONObject(i).getLong("size");
            if (dir.getUsableSpace() < bytes * 2 + 32L * 1024 * 1024) throw new IOException("space");
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                File copy = photoFile(dir, i);
                try (InputStream in = resolver.openInputStream(original(row));
                     FileOutputStream out = new FileOutputStream(copy)) {
                    row.put("sha256", transfer(in, out));
                    out.getFD().sync();
                }
                try (InputStream in = new FileInputStream(copy)) {
                    if (copy.length() != row.getLong("size") || !transfer(in, null).equals(row.getString("sha256"))) {
                        throw new IOException("verify");
                    }
                }
            }
            save(batch); // No external write is allowed before all snapshots are durable.
            return batch;
        } catch (Exception error) {
            removePrivate(dir, rows.length());
            throw error;
        }
    }

    private boolean occupied(String path, String name) throws IOException {
        try (android.database.Cursor match = resolver.query(IMAGES, new String[]{_ID},
                RELATIVE_PATH + "=? AND " + DISPLAY_NAME + "=? COLLATE NOCASE", new String[]{path, name}, null)) {
            if (match == null) throw new IOException("query");
            return match.moveToFirst();
        }
    }

    private void relocate(Uri uri, String path, String name) throws Exception {
        if (occupied(path, name)) throw new IOException("collision");
        ContentValues values = new ContentValues();
        values.put(RELATIVE_PATH, path);
        values.put(DISPLAY_NAME, name);
        if (resolver.update(uri, values, null, null) != 1) throw new IOException("write");
    }

    private void copy(JSONObject batch, int i, JSONObject row) throws Exception {
        ContentValues values = new ContentValues();
        values.put(RELATIVE_PATH, row.getString("target"));
        values.put(DISPLAY_NAME, row.getString("name"));
        values.put(MIME_TYPE, row.getString("mime"));
        values.put(IS_PENDING, 1);
        Uri uri = resolver.insert(IMAGES, values);
        if (uri == null) throw new IOException("write");
        boolean published = false;
        try {
            row.put("output", ContentUris.parseId(uri));
            save(batch);
            try (InputStream in = new FileInputStream(photoFile(directory(batch.getString("id")), i));
                 OutputStream out = resolver.openOutputStream(uri, "w")) {
                if (out == null || !transfer(in, out).equals(row.getString("sha256"))) throw new IOException("write");
            }
            if (!row.getString("sha256").equals(digest(uri))) throw new IOException("verify");
            values.clear();
            values.put(IS_PENDING, 0);
            if (resolver.update(uri, values, null, null) != 1) throw new IOException("write");
            published = true;
        } finally {
            if (!published) {
                resolver.delete(uri, null, null);
                row.remove("output");
                row.put("state", "failed");
                save(batch);
            }
        }
    }

    JSONObject apply(JSONObject batch) throws Exception {
        JSONArray rows = batch.getJSONArray("rows");
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            boolean move = row.getBoolean("move");
            Uri uri = original(row);
            Photo before = find(resolver, uri);
            if (before == null || !before.stamp().equals(row.getString("stamp"))
                    || !digest(uri).equals(row.getString("sha256"))) throw new IOException("stale");
            if (move && occupied(row.getString("target"), before.name)) continue;
            row.put("state", "writing");
            if (move) row.put("output", before.id).put("outputName", before.name);
            save(batch);
            if (move) relocate(uri, row.getString("target"), before.name);
            else copy(batch, i, row);
            Uri placed = ContentUris.withAppendedId(IMAGES, row.getLong("output"));
            Photo after = find(resolver, placed);
            if (after == null || !after.path.equals(row.getString("target"))
                    || !digest(placed).equals(row.getString("sha256"))) throw new IOException("verify");
            row.put("outputName", after.name).put("state", "applied");
            save(batch);
        }
        return summary(batch);
    }

    List<Uri> writeAccess(JSONObject batch, boolean undo) throws Exception {
        List<Uri> result = new ArrayList<>();
        if (batch.getBoolean("move")) {
            JSONArray rows = batch.getJSONArray("rows");
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                if (row.getBoolean("move") && (!undo || (active(row) && find(resolver, original(row)) != null))) {
                    result.add(original(row));
                }
            }
        }
        return result;
    }

    JSONObject undo(JSONObject batch) throws Exception {
        JSONArray rows = batch.getJSONArray("rows");
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            boolean move = row.getBoolean("move");
            if (!active(row)) continue;
            try {
                if (row.has("output")) {
                    Uri uri = ContentUris.withAppendedId(IMAGES, row.getLong("output"));
                    Photo current = find(resolver, uri);
                    String sha = row.getString("sha256");
                    if (current == null && "deleting".equals(row.optString("state")) && !move
                            && sha.equals(digest(original(row)))) {
                        row.put("state", "undone");
                        save(batch);
                        continue;
                    }
                    if (current == null || !sha.equals(digest(uri))) continue;
                    if (move && row.getString("path").equals(current.path) && current.name.equals(row.getString("name"))) {
                        // A crash may have occurred before the move or after its reversal.
                    } else {
                        if (!current.path.equals(row.getString("target"))
                                || !current.name.equals(row.optString("outputName", row.getString("name")))) continue;
                        if (move) {
                            relocate(uri, row.getString("path"), row.getString("name"));
                            Photo restored = find(resolver, uri);
                            if (restored == null || !restored.path.equals(row.getString("path"))
                                    || !restored.name.equals(row.getString("name")) || !sha.equals(digest(uri))) continue;
                        } else {
                            // A deleted, edited, or moved original must never cause loss of the last good copy.
                            Uri source = original(row);
                            Photo kept = find(resolver, source);
                            if (kept == null || !kept.path.equals(row.getString("path"))
                                    || !kept.name.equals(row.getString("name")) || !sha.equals(digest(source))) continue;
                            row.put("state", "deleting");
                            save(batch);
                            if (resolver.delete(uri, null, null) != 1) continue;
                        }
                    }
                }
                row.put("state", "undone");
            } catch (IOException | SecurityException | IllegalArgumentException conflict) {
                if ("deleting".equals(row.optString("state"))) {
                    row.put("state", "applied");
                    save(batch);
                }
                continue;
            }
            save(batch);
        }
        return summary(batch);
    }

    JSONObject export(String id) throws Exception {
        JSONObject batch = load(id);
        ContentValues values = new ContentValues();
        values.put(DISPLAY_NAME, "photos-helper-backup-" + id + ".zip");
        values.put(MIME_TYPE, "application/zip");
        values.put(RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PhotosHelper");
        values.put(IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("write");
        try {
            try (ZipOutputStream zip = new ZipOutputStream(resolver.openOutputStream(uri))) {
                zip.setLevel(0);
                zip.putNextEntry(new ZipEntry("batch.json"));
                zip.write(batch.toString(2).getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
                JSONArray rows = batch.getJSONArray("rows");
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject row = rows.getJSONObject(i);
                    String name = row.getString("name").replace('/', '_').replace('\\', '_');
                    zip.putNextEntry(new ZipEntry("originals/" + i + "-" + name));
                    try (InputStream in = new FileInputStream(photoFile(directory(id), i))) {
                        if (!transfer(in, zip).equals(row.getString("sha256"))) throw new IOException("verify");
                    }
                    zip.closeEntry();
                }
            }
            values.clear();
            values.put(IS_PENDING, 0);
            if (resolver.update(uri, values, null, null) != 1) throw new IOException("write");
            return new JSONObject().put("id", id);
        } catch (Exception error) {
            resolver.delete(uri, null, null);
            throw error;
        }
    }

    JSONObject clear(String id) throws Exception {
        JSONArray rows = load(id).getJSONArray("rows");
        for (int i = 0; i < rows.length(); i++) {
            if (active(rows.getJSONObject(i))) throw new IOException("active");
        }
        removePrivate(directory(id), rows.length());
        return history();
    }
}
