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
import static io.github.sculiujiacheng.albumatlas.ReviewQueue.State;

/** One index per scan. The web page can only reference photos in the current plan. */
final class LibraryStore {
    static final Uri IMAGES = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    private static final String[] COLUMNS = {_ID, RELATIVE_PATH, DISPLAY_NAME, MIME_TYPE, SIZE, DATE_MODIFIED, GENERATION_MODIFIED};
    private static final int LIMIT = ReviewQueue.PAGE_SIZE;
    private final ContentResolver resolver;
    final PhotoEncoder encoder;
    private boolean completeLibrary;
    private boolean freshScan;
    private boolean useEncoder;
    private boolean reviewing;
    private String runId;
    final BackupStore backups;
    private final ReviewStore review;
    private final List<Photo> queue = new ArrayList<>();
    private JSONArray references = new JSONArray();
    private final Map<Long, Photo> referencePhotos = new HashMap<>();
    private int position;
    private final Map<String, List<Photo>> albums = new LinkedHashMap<>();
    private final Map<String, Photo> previews = new HashMap<>();
    private final Set<String> inputs = new HashSet<>(), destinations = new HashSet<>();

    static final class Photo {
        final long id, size, modified, generation;
        final String path, name, mime;
        State state = State.PENDING;
        Photo(Cursor c) {
            id = c.getLong(0);
            path = c.getString(1);
            name = c.getString(2);
            mime = c.getString(3);
            size = c.getLong(4);
            modified = c.getLong(5);
            // Keep stamp() compatible with existing on-disk filing/review records.
            generation = c.getLong(6);
        }
        String stamp() { return id + ":" + size + ":" + modified + ":" + path + name; }
        Uri uri() { return ContentUris.withAppendedId(IMAGES, id); }
        JSONObject json() throws Exception {
            return new JSONObject().put("id", Long.toString(id)).put("path", path).put("name", name);
        }
    }

    LibraryStore(Context context) {
        encoder = new PhotoEncoder(context.getAssets());
        resolver = context.getContentResolver();
        backups = new BackupStore(context, this::checkTargets);
        review = new ReviewStore(context);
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

    JSONObject scan(boolean fullAccess) throws Exception {
        freshScan = false;
        completeLibrary = fullAccess;
        albums.clear();
        resetPlan();
        Set<String> filed = new HashSet<>();
        Set<Long> created = new HashSet<>();
        backups.collect(filed, created);
        ReviewQueue decisions = review.load();
        boolean hasFiledPhotos = false;
        try (Cursor rows = resolver.query(IMAGES, COLUMNS, IS_PENDING + "=0 AND " + SIZE + ">0",
                null, DATE_MODIFIED + " DESC, " + _ID + " DESC")) {
            if (rows == null) throw new IOException("query");
            while (rows.moveToNext()) {
                Photo p = new Photo(rows);
                if (p.path == null || p.name == null || p.mime == null || !p.mime.startsWith("image/")) continue;
                if (created.contains(p.id) || filed.contains(p.stamp())) {
                    hasFiledPhotos = true;
                    continue;
                }
                p.state = decisions.match(p.id, p.stamp(), p.generation);
                albums.computeIfAbsent(p.path, key -> new ArrayList<>()).add(p);
            }
        }
        review.prune(decisions, fullAccess);
        JSONArray listing = new JSONArray();
        for (Map.Entry<String, List<Photo>> entry : albums.entrySet()) {
            int waiting = 0, kept = 0;
            for (Photo p : entry.getValue()) {
                if (p.state == State.REVIEW) waiting++;
                if (p.state == State.KEPT) kept++;
            }
            listing.put(new JSONObject().put("path", entry.getKey()).put("count", entry.getValue().size())
                    .put("review", waiting).put("kept", kept)
                    .put("writable", writable(entry.getKey())));
        }
        freshScan = true;
        return new JSONObject().put("albums", listing).put("hasFiledPhotos", hasFiledPhotos);
    }

    private void resetPlan() {
        reviewing = false;
        runId = null;
        previews.clear();
        referencePhotos.clear();
        inputs.clear();
        destinations.clear();
        queue.clear();
        references = new JSONArray();
        position = 0;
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

    JSONObject prepare(JSONObject roles, boolean deferred, boolean continuous) throws Exception {
        if (!freshScan) throw new IOException("stale");
        resetPlan();
        runId = CopyRun.create(continuous, deferred);
        useEncoder = false;
        int wellSampled = 0;
        int smallest = Integer.MAX_VALUE;
        List<List<Photo>> selected = new ArrayList<>();
        for (Map.Entry<String, List<Photo>> entry : albums.entrySet()) {
            String path = entry.getKey(), role = roles.optString(path);
            List<Photo> items = entry.getValue();
            if ("source".equals(role)) {
                for (Photo item : items) if (item.state.queued(deferred)) queue.add(item);
            } else if ("target".equals(role) && writable(path)) {
                destinations.add(path);
                if (destinations.size() > 24) throw new IOException("tooMany");
                selected.add(items);
                smallest = Math.min(smallest, items.size());
                if (items.size() >= 3) wellSampled++;
            }
        }
        int cap = ReferencePlan.cap(completeLibrary, selected.size(), smallest);
        for (List<Photo> items : selected) {
            int samples = Math.min(cap, items.size());
            for (int n = 0; n < samples; n++) {
                Photo p = items.get(ReferencePlan.position(n, samples, items.size()));
                previews.put(Long.toString(p.id), p);
                referencePhotos.put(p.id, p);
                references.put(p.json());
            }
        }
        // Keep small albums in both the ranking and the stale-reference check.
        // A single example can block a competing match but cannot justify a copy.
        useEncoder = completeLibrary && wellSampled >= 2;
        JSONObject first = next();
        reviewing = deferred;
        return first;
    }

    // Keep a stable snapshot. Sorting a new MediaStore query after a move can reorder
    // entire folders, causing offset-based pagination to drop unprocessed photos.
    JSONObject next() throws Exception {
        if (references.length() == 0 || position >= queue.size()) throw new IOException("scope");
        int start = position;
        for (int i = Math.max(0, start - LIMIT); i < start; i++) {
            previews.remove(Long.toString(queue.get(i).id));
        }
        inputs.clear();
        JSONArray loose = new JSONArray();
        while (position < queue.size() && loose.length() < LIMIT) {
            Photo item = queue.get(position++);
            String id = Long.toString(item.id);
            previews.put(id, item);
            inputs.add(id);
            loose.put(item.json());
        }
        return new JSONObject().put("refs", references).put("loose", loose)
                .put("dual", useEncoder)
                .put("runId", runId)
                .put("offset", start).put("total", queue.size());
    }

    JSONObject defer(JSONArray ids) throws Exception {
        Set<Photo> photos = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) {
            String id = ids.getString(i);
            if (!inputs.contains(id)) throw new IOException("scope");
            photos.add(previews.get(id));
        }
        review.change(photos, State.REVIEW);
        return new JSONObject().put("deferred", photos.size());
    }

    // Re-read MediaStore before recording a decision. A selection can shrink
    // while the page is open, including under Android's selected-photos grant.
    private List<Photo> visibleUnchanged(List<Photo> candidates) throws IOException {
        List<Photo> current = new ArrayList<>();
        for (int start = 0; start < candidates.size(); start += 400) {
            int end = Math.min(start + 400, candidates.size());
            String[] ids = new String[end - start];
            Map<Long, Photo> expected = new HashMap<>();
            for (int i = start; i < end; i++) {
                Photo p = candidates.get(i);
                ids[i - start] = Long.toString(p.id);
                expected.put(p.id, p);
            }
            String slots = String.join(",", Collections.nCopies(ids.length, "?"));
            String select = IS_PENDING + "=0 AND " + SIZE + ">0 AND " + _ID + " IN (" + slots + ")";
            try (Cursor rows = resolver.query(IMAGES, COLUMNS, select, ids, null)) {
                if (rows == null) throw new IOException("query");
                while (rows.moveToNext()) {
                    Photo actual = new Photo(rows), before = expected.remove(actual.id);
                    if (before != null && before.generation == actual.generation
                            && before.mime.equals(actual.mime) && before.stamp().equals(actual.stamp())) {
                        current.add(before);
                    }
                }
            }
        }
        return current;
    }

    JSONObject keepReviewed(JSONArray requested, boolean continueReview) throws Exception {
        if (requested == null || requested.length() > LIMIT) throw new IOException("scope");
        List<Object> values = new ArrayList<>();
        for (int i = 0; i < requested.length(); i++) values.add(requested.opt(i));
        Set<String> ids = ReviewQueue.select(reviewing, values, inputs, continueReview,
                references.length() > 0 && position < queue.size());
        List<Photo> photos = new ArrayList<>();
        for (String id : ids) {
            Photo p = previews.get(id);
            if (p == null || p.state != State.REVIEW) throw new IOException("stale");
            photos.add(p);
        }
        if (continueReview) checkTargets();
        if (visibleUnchanged(photos).size() != photos.size()) throw new IOException("stale");
        JSONObject result = new JSONObject().put("kept", photos.size());
        if (continueReview) result.put("canContinue", true);
        review.change(photos, State.KEPT);
        // Only the active queue may advance. Starting another plan needs a fresh scan.
        freshScan = false;
        if (continueReview) inputs.clear();
        else resetPlan();
        return result;
    }

    private List<Photo> sources(JSONObject roles, State state) throws IOException {
        if (!freshScan) throw new IOException("stale");
        List<Photo> photos = new ArrayList<>();
        for (Map.Entry<String, List<Photo>> entry : albums.entrySet()) {
            if (!"source".equals(roles.opt(entry.getKey()))) continue;
            for (Photo p : entry.getValue()) if (p.state == state) photos.add(p);
        }
        return visibleUnchanged(photos);
    }

    JSONObject reopenKept(JSONObject roles) throws Exception {
        List<Photo> photos = sources(roles, State.KEPT);
        review.change(photos, State.REVIEW);
        resetPlan();
        return new JSONObject().put("reopened", photos.size());
    }

    JSONObject resetReview(JSONObject roles) throws Exception {
        List<Photo> photos = sources(roles, State.REVIEW);
        review.change(photos, State.PENDING);
        resetPlan();
        return new JSONObject().put("reset", photos.size());
    }

    boolean usesEncoder() { return useEncoder; }

    String copyRun(Object requested, boolean move) throws IOException {
        return CopyRun.apply(runId, requested, move);
    }

    JSONObject thumbnail(String id, boolean encode) throws Exception {
        if (encode && !useEncoder) throw new IOException("scope");
        Photo p = previews.get(id);
        if (p == null) throw new IOException("stale");
        Photo actual = find(resolver, p.uri());
        if (actual == null || actual.generation != p.generation || !actual.stamp().equals(p.stamp())) throw new IOException("stale");
        try {
            return preview(p, 420, encode);
        } catch (IOException | IllegalArgumentException decodeFailure) {
            if ("preview".equals(decodeFailure.getMessage())) throw decodeFailure;
            throw new IOException("unreadable", decodeFailure);
        }
    }

    private JSONObject preview(Photo p, int size) throws Exception {
        return preview(p, size, false);
    }

    private JSONObject preview(Photo p, int size, boolean encode) throws Exception {
        Bitmap image = resolver.loadThumbnail(p.uri(), new Size(size, size), null);
        try {
            ByteArrayOutputStream stream = new ByteArrayOutputStream();
            if (!image.compress(Bitmap.CompressFormat.JPEG, 90, stream)) throw new IOException("preview");
            JSONObject result = new JSONObject().put("jpeg", Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP));
            if (encode) result.put("descriptor", encoder.embed(image));
            return result;
        } finally { image.recycle(); }
    }

    // Cached vectors and manual review choices refer to the original examples.
    // Recheck all of them in one provider query, even on subsequent pages. A
    // renamed, removed or no-longer-readable album must not be recreated.
    private void checkTargets() throws IOException {
        if (referencePhotos.isEmpty()) throw new IOException("stale");
        String[] ids = new String[referencePhotos.size()];
        int n = 0;
        for (long id : referencePhotos.keySet()) ids[n++] = Long.toString(id);
        String slots = String.join(",", Collections.nCopies(ids.length, "?"));
        String selection = IS_PENDING + "=0 AND " + _ID + " IN (" + slots + ")";
        try (Cursor rows = resolver.query(IMAGES, COLUMNS, selection, ids, null)) {
            if (rows == null || rows.getCount() != ids.length) throw new IOException("stale");
            while (rows.moveToNext()) {
                Photo actual = new Photo(rows), expected = referencePhotos.get(actual.id);
                if (expected == null || actual.generation != expected.generation
                        || !expected.stamp().equals(actual.stamp())) throw new IOException("stale");
            }
        }
    }

    JSONArray assignments(JSONArray planned, boolean move) throws Exception {
        if (planned.length() < 1 || planned.length() > LIMIT) throw new IOException("scope");
        checkTargets();
        JSONArray rows = new JSONArray();
        Set<String> used = new HashSet<>();
        for (int i = 0; i < planned.length(); i++) {
            JSONObject item = planned.getJSONObject(i);
            String id = item.getString("id"), target = item.getString("target");
            Photo p = previews.get(id);
            if (!inputs.contains(id) || !used.add(id) || !destinations.contains(target)
                    || p == null || p.path.equals(target)) throw new IOException("scope");

            Photo actual = find(resolver, p.uri());
            if (actual == null || actual.generation != p.generation || !actual.stamp().equals(p.stamp())) throw new IOException("stale");
            rows.put(p.json().put("stamp", p.stamp()).put("size", p.size).put("generation", p.generation)
                    .put("move", move && writable(p.path)).put("mime", p.mime).put("target", target));
        }
        return rows;
    }

    void applied(JSONObject summary) throws Exception {
        JSONArray ids = summary.getJSONArray("ids");
        // The active page and its remaining queue are stable. A new plan
        // must rescan so the newly filed originals cannot be queued again.
        if (ids.length() > 0) freshScan = false;
        for (int i = 0; i < ids.length(); i++) inputs.remove(ids.getString(i));
    }
}
