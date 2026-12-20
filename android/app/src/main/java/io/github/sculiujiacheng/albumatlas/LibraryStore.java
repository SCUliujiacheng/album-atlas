package io.github.sculiujiacheng.albumatlas;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

import static android.provider.MediaStore.MediaColumns.*;

/** One index per scan. The web page can only reference photos in the current plan. */
final class LibraryStore {
    static final Uri IMAGES = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    private static final String[] COLUMNS = {_ID, RELATIVE_PATH, DISPLAY_NAME, MIME_TYPE, SIZE, DATE_MODIFIED};
    private static final int LIMIT = 30;
    private final ContentResolver resolver;
    final BackupStore backups;
    private final Map<String, List<Photo>> albums = new LinkedHashMap<>();
    private final Map<String, Photo> previews = new HashMap<>();
    private final Set<String> inputs = new HashSet<>(), destinations = new HashSet<>();

    static final class Photo {
        final long id, size, modified;
        final String path, name, mime;
        Photo(Cursor c) {
            id = c.getLong(0);
            path = c.getString(1);
            name = c.getString(2);
            mime = c.getString(3);
            size = c.getLong(4);
            modified = c.getLong(5);
        }
        String stamp() { return id + ":" + size + ":" + modified + ":" + path + name; }
        Uri uri() { return ContentUris.withAppendedId(IMAGES, id); }
        JSONObject json() throws Exception {
            return new JSONObject().put("id", Long.toString(id)).put("path", path).put("name", name);
        }
    }

    LibraryStore(Context context) {
        resolver = context.getContentResolver();
        backups = new BackupStore(context);
    }

    static Photo find(ContentResolver resolver, Uri uri) throws IOException {
        try (Cursor c = resolver.query(uri, COLUMNS, null, null, null)) {
            if (c == null) throw new IOException("query");
            return c.moveToFirst() ? new Photo(c) : null;
        }
    }

    static boolean writable(String path) {
        return path != null && (path.startsWith("DCIM/") || path.startsWith("Pictures/")) && !path.contains("..") && path.endsWith("/");
    }

    JSONObject scan() throws Exception {
        albums.clear();
        resetPlan();
        Set<String> filed = new HashSet<>();
        Set<Long> created = new HashSet<>();
        backups.collect(filed, created);
        try (Cursor rows = resolver.query(IMAGES, COLUMNS, IS_PENDING + "=0 AND " + SIZE + ">0",
                null, DATE_MODIFIED + " DESC, " + _ID + " DESC")) {
            if (rows == null) throw new IOException("query");
            while (rows.moveToNext()) {
                Photo p = new Photo(rows);
                if (p.path == null || p.name == null || p.mime == null || !p.mime.startsWith("image/")) continue;
                if (created.contains(p.id) || filed.contains(p.stamp())) continue;
                albums.computeIfAbsent(p.path, key -> new ArrayList<>()).add(p);
            }
        }
        JSONArray listing = new JSONArray();
        for (Map.Entry<String, List<Photo>> entry : albums.entrySet()) {
            listing.put(new JSONObject().put("path", entry.getKey()).put("count", entry.getValue().size())
                    .put("writable", writable(entry.getKey())));
        }
        return new JSONObject().put("albums", listing);
    }

    private void resetPlan() {
        previews.clear();
        inputs.clear();
        destinations.clear();
    }

    JSONObject covers(JSONArray paths) throws Exception {
        JSONArray covers = new JSONArray();
        if (paths.length() > 24) throw new IOException("tooMany");
        for (int i = 0; i < paths.length(); i++) {
            List<Photo> photos = albums.get(paths.getString(i));
            try {
                if (photos == null) throw new IOException("missing");
                covers.put(preview(photos.get(0), 240).getString("jpeg"));
            } catch (Exception unreadable) { covers.put(""); }
        }
        return new JSONObject().put("covers", covers);
    }

    JSONObject prepare(JSONObject roles, int offset) throws Exception {
        resetPlan();
        JSONArray refs = new JSONArray(), loose = new JSONArray();
        int total = 0;
        for (Map.Entry<String, List<Photo>> entry : albums.entrySet()) {
            String path = entry.getKey(), role = roles.optString(path);
            List<Photo> items = entry.getValue();
            if ("source".equals(role)) {
                int skip = Math.max(0, offset - total);
                total += items.size();
                for (Photo item : items) {
                    if (loose.length() >= LIMIT) break;
                    if (skip-- > 0) continue;
                    previews.put(Long.toString(item.id), item);
                    inputs.add(Long.toString(item.id));
                    loose.put(item.json());
                }
            } else if ("target".equals(role) && writable(path)) {
                destinations.add(path);
                if (destinations.size() > 24) throw new IOException("tooMany");
                int samples = Math.min(4, items.size());
                for (int n = 0; n < samples; n++) {
                    Photo p = items.get(samples == 1 ? 0 : n * (items.size() - 1) / (samples - 1));
                    previews.put(Long.toString(p.id), p);
                    refs.put(p.json());
                }
            }
        }
        if (refs.length() == 0 || loose.length() == 0) throw new IOException("scope");
        return new JSONObject().put("refs", refs).put("loose", loose).put("total", total);
    }

    JSONObject thumbnail(String id) throws Exception {
        Photo p = previews.get(id);
        if (p == null) throw new IOException("stale");
        return preview(p, 420);
    }

    private JSONObject preview(Photo p, int size) throws Exception {
        Bitmap image = resolver.loadThumbnail(p.uri(), new Size(size, size), null);
        try {
            ByteArrayOutputStream stream = new ByteArrayOutputStream();
            if (!image.compress(Bitmap.CompressFormat.JPEG, 90, stream)) throw new IOException("preview");
            return new JSONObject().put("jpeg", Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP));
        } finally { image.recycle(); }
    }

    JSONArray assignments(JSONArray planned, boolean move) throws Exception {
        if (planned.length() < 1 || planned.length() > LIMIT) throw new IOException("scope");
        JSONArray rows = new JSONArray();
        Set<String> used = new HashSet<>();
        for (int i = 0; i < planned.length(); i++) {
            JSONObject item = planned.getJSONObject(i);
            String id = item.getString("id"), target = item.getString("target");
            Photo p = previews.get(id);
            if (!inputs.contains(id) || !used.add(id) || !destinations.contains(target)
                    || p == null || p.path.equals(target)) throw new IOException("scope");

            Photo actual = find(resolver, p.uri());
            if (actual == null || !actual.stamp().equals(p.stamp())) throw new IOException("stale");
            rows.put(p.json().put("stamp", p.stamp()).put("size", p.size)
                    .put("move", move && writable(p.path)).put("mime", p.mime).put("target", target));
        }
        inputs.removeAll(used);
        return rows;
    }
}
