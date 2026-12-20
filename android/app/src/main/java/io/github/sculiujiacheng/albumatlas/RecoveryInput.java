package io.github.sculiujiacheng.albumatlas;

import android.content.Context;
import android.net.Uri;
import android.os.StatFs;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

/** A verified read view, never an imported undo log. All calls use LibraryChannel's serial executor. */
final class RecoveryInput implements Closeable {
    private final BackupStore store;
    private final Context context;
    private final File staged;
    private BackupArchive archive;
    final List<BackupArchive.Item> items = new ArrayList<>();
    final Set<Integer> damaged = new HashSet<>();
    String id, fingerprint;

    RecoveryInput(Context context, BackupStore store) {
        this.context = context;
        this.store = store;
        this.staged = new File(context.getCacheDir(), "atlas-recovery-v1.tmp");
    }

    private long available() {
        return new StatFs(context.getCacheDir().getPath()).getAvailableBytes() - 32L * 1024 * 1024;
    }

    private void stage(Uri selected) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        if (!"content".equals(selected.getScheme())) throw BackupArchive.invalid();
        // The picker may return a pipe. Bound bytes on the actual stream, not
        // on optional or stale provider metadata. No persisted access grant.
        try (InputStream input = context.getContentResolver().openInputStream(selected);
             OutputStream out = new FileOutputStream(staged)) {
            if (input == null) throw BackupArchive.invalid();
            byte[] buffer = new byte[65536];
            long written = 0, free = available();
            int n;
            while ((n = input.read(buffer)) != -1) {
                written += n;
                if (written > BackupArchive.MAX_BYTES + 2 * 1024 * 1024) throw new IOException("restoreLimit");
                if (written > free) throw new IOException("restoreSpace");
                digest.update(buffer, 0, n);
                out.write(buffer, 0, n);
            }
        }
        fingerprint = Base64.getEncoder().encodeToString(digest.digest());
        archive = new BackupArchive(staged);
    }

    void verify(Uri selected, String localId) throws Exception {
        JSONObject manifest;
        if (selected != null) {
            stage(selected);
            // Avoid accepting an arbitrary JSON package or trusting its old
            // MediaStore ids, target folders, move flags or undo states.
            String json = new String(archive.manifest, StandardCharsets.UTF_8);
            if (!json.trim().startsWith("{") || !json.trim().endsWith("}")) throw BackupArchive.invalid();
            try {
                org.json.JSONTokener tokener = new org.json.JSONTokener(json);
                manifest = new JSONObject(tokener);
                if (tokener.nextClean() != 0) throw BackupArchive.invalid();
            } catch (StackOverflowError deeplyNested) {
                throw BackupArchive.invalid();
            }
            if (manifest.has("format") && !"photos-helper-backup-v1".equals(manifest.get("format"))) {
                throw BackupArchive.invalid();
            }
        } else {
            manifest = store.load(localId);
            if (manifest.optBoolean("archived")) throw BackupArchive.invalid();
            fingerprint = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256")
                    .digest(manifest.toString().getBytes(StandardCharsets.UTF_8)));
        }
        items.addAll(manifestItems(manifest));
        id = manifest.getString("id");
        if (archive != null) {
            archive.verify(items);
        } else {
            for (int i = 0; i < items.size(); i++) {
                BackupArchive.Item item = items.get(i);
                try (InputStream in = open(i)) {
                    if (!item.hash.equals(BackupArchive.readExactly(in, null, item.size, -1))) damaged.add(i);
                } catch (IOException invalid) { damaged.add(i); }
            }
        }
    }

    static List<BackupArchive.Item> manifestItems(JSONObject manifest) throws Exception {
        if (!manifest.getString("id").matches("[0-9]{13}") || !(manifest.get("move") instanceof Boolean)) {
            throw BackupArchive.invalid();
        }
        List<BackupArchive.Item> items = new ArrayList<>();
        JSONArray rows = manifest.getJSONArray("rows");
        if (rows.length() < 1 || rows.length() > BackupArchive.MAX_PHOTOS) throw BackupArchive.invalid();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            if (!(row.get("path") instanceof String) || !(row.get("name") instanceof String) ||
                    !(row.get("size") instanceof Integer || row.get("size") instanceof Long) ||
                    !row.getString("mime").startsWith("image/")) throw BackupArchive.invalid();
            items.add(new BackupArchive.Item(row.getString("path"), row.getString("name"),
                    row.getString("sha256"), row.getLong("size")));
        }
        BackupArchive.validate(items);
        return items;
    }

    InputStream open(int index) throws IOException {
        return archive != null ? archive.open(items.get(index), index) : store.snapshot(id, index);
    }

    void checkSpace(long bytes) throws IOException {
        if (bytes > available()) throw new IOException("restoreSpace");
    }

    @Override public void close() {
        if (archive != null) {
            try { archive.close(); } catch (IOException ignored) { /* discard staging below */ }
        }
        clearCache(context);
    }

    static void clearCache(Context context) {
        // Retry on next activity creation after an interrupted import.
        File tmp = new File(context.getCacheDir(), "atlas-recovery-v1.tmp");
        if (tmp.isFile()) tmp.delete();
    }
}
