package io.github.sculiujiacheng.albumatlas;

import android.Manifest;
import android.app.Activity;
import android.content.IntentSender;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.webkit.*;
import org.json.JSONObject;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Narrow, origin-bound API. No filesystem or arbitrary URI operations are exposed. */
final class LibraryChannel {
    static final int READ = 401, WRITE = 402;
    private final Activity owner;
    private final LibraryStore store;
    private final WebMessagePort port;
    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private boolean closed, busy;
    private JSONObject waiting;
    private boolean undo;

    LibraryChannel(Activity activity, WebView view) {
        owner = activity;
        store = new LibraryStore(owner.getApplicationContext());
        WebMessagePort[] ports = view.createWebMessageChannel();
        port = ports[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort channel, WebMessage message) {
                if (closed || busy) return;
                busy = true;
                try {
                    JSONObject request = new JSONObject(message.getData());
                    if ("authorize".equals(request.getString("action"))) {
                        String[] permissions = Build.VERSION.SDK_INT >= 34
                                ? new String[]{Manifest.permission.READ_MEDIA_IMAGES,
                                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED}
                                : new String[]{readPermission()};
                        if (has(readPermission())) resumeScan();
                        else owner.requestPermissions(permissions, READ);
                    } else submit(request);
                } catch (Exception invalid) { fail("request"); }
            }
        });
        view.postWebMessage(new WebMessage("atlas-library-v1", new WebMessagePort[]{ports[1]}),
                Uri.parse(LocalSite.ORIGIN));
    }

    private String readPermission() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_IMAGES
                : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    private boolean has(String permission) {
        return owner.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    void resumeScan() {
        if (!closed) submit(new JSONObject());
    }

    private void submit(JSONObject request) {
        io.execute(() -> {
            try {
                BackupStore backups = store.backups;
                switch (request.optString("action", "scan")) {
                    case "scan":
                        boolean full = has(readPermission());
                        if (!full && !(Build.VERSION.SDK_INT >= 34
                                && has(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED))) {
                            fail("permission"); return;
                        }
                        reply(store.scan(full).put("partial", !full)); return;
                    case "covers": reply(store.covers(request.getJSONArray("paths"))); return;
                    case "prepare": reply(store.prepare(request.getJSONObject("roles"), request.optBoolean("review"))); return;
                    case "next": reply(store.next()); return;
                    case "defer": reply(store.defer(request.getJSONArray("ids"))); return;
                    case "resetReview": reply(store.resetReview(request.getJSONObject("roles"))); return;
                    case "thumb": reply(store.thumbnail(request.getString("id"))); return;
                    case "history": reply(backups.history()); return;
                    case "details": reply(backups.details(request.getString("id"))); return;
                    case "releaseMissing":
                        if (!has(readPermission())) { fail("fullAccess"); return; }
                        reply(backups.releaseMissing(request.getString("id"))); return;
                    case "archive": reply(backups.archive(request.getString("id"))); return;
                    case "mini": reply(backups.mini(request.getString("id"))); return;
                    case "export": reply(backups.export(request.getString("id"))); return;
                    case "clear": reply(backups.clear(request.getString("id"))); return;
                    case "apply":
                        boolean move = request.getBoolean("move");
                        change(backups.prepare(store.assignments(request.getJSONArray("items"), move), move), false);
                        return;
                    case "undo": change(backups.load(request.getString("id")), true); return;
                    default: fail("request");
                }
            } catch (Exception error) { fail(error.getMessage()); }
        });
    }

    private void change(JSONObject batch, boolean reverse) throws Exception {
        List<Uri> uris = store.backups.writeAccess(batch, reverse);
        if (uris.isEmpty()) {
            finishChange(batch, reverse);
            return;
        }
        owner.runOnUiThread(() -> {
            if (closed) return;
            waiting = batch;
            undo = reverse;
            try {
                IntentSender sender = MediaStore.createWriteRequest(owner.getContentResolver(), uris).getIntentSender();
                owner.startIntentSenderForResult(sender, WRITE, null, 0, 0, 0);
            } catch (Exception error) { resumeWrite(false); }
        });
    }

    private void finishChange(JSONObject batch, boolean reverse) throws Exception {
        JSONObject result = reverse ? store.backups.undo(batch) : store.backups.apply(batch);
        if (!reverse) store.applied(result);
        reply(result);
    }

    void resumeWrite(boolean allowed) {
        if (waiting == null || closed) return;
        JSONObject batch = waiting;
        waiting = null;
        boolean reverse = undo;
        io.execute(() -> {
            try {
                if (!allowed) {
                    if (!reverse) store.backups.clear(batch.getString("id"));
                    fail("cancelled");
                } else finishChange(batch, reverse);
            } catch (Exception error) { fail(error.getMessage()); }
        });
    }

    private void fail(String code) {
        String safe = code != null && code.matches("[a-zA-Z]{1,20}") ? code : "io";
        reply("{\"error\":\"" + safe + "\"}");
    }

    private void reply(Object data) {
        owner.runOnUiThread(() -> {
            busy = false;
            if (!closed) port.postMessage(new WebMessage(data.toString()));
        });
    }

    void close() {
        closed = true;
        port.close();

    }
}
