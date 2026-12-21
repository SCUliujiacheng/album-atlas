package io.github.sculiujiacheng.albumatlas;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.IOException;
import java.util.*;
import static io.github.sculiujiacheng.albumatlas.ReviewQueue.State;

/** Save only photo identities. Never persist thumbnails or inference vectors. */
final class ReviewStore {
    private final Context context;

    ReviewStore(Context context) { this.context = context; }

    private SQLiteDatabase open() {
        SQLiteDatabase db = context.openOrCreateDatabase("review.db", Context.MODE_PRIVATE, null);
        try {
            db.execSQL("CREATE TABLE IF NOT EXISTS deferred (id INTEGER PRIMARY KEY, stamp TEXT NOT NULL)");
            db.execSQL("CREATE TABLE IF NOT EXISTS kept (id INTEGER PRIMARY KEY, stamp TEXT NOT NULL)");
            return db;
        } catch (RuntimeException failure) {
            db.close();
            throw failure;
        }
    }

    ReviewQueue load() {
        ReviewQueue queue = new ReviewQueue();
        try (SQLiteDatabase db = open()) {
            try (Cursor c = db.rawQuery("SELECT id,stamp FROM deferred", null)) {
                while (c.moveToNext()) queue.deferred.put(c.getLong(0), c.getString(1));
            }
            try (Cursor c = db.rawQuery("SELECT id,stamp FROM kept", null)) {
                while (c.moveToNext()) queue.kept.put(c.getLong(0), c.getString(1));
            }
        }
        return queue;
    }

    private static String stamp(LibraryStore.Photo photo, State state) {
        return state == State.KEPT ? ReviewQueue.keptStamp(photo.stamp(), photo.generation) : photo.stamp();
    }

    // Match the old record inside the same transaction as the new one. A stale
    // confirmation cannot silently create a decision or commit half a page.
    void change(Collection<LibraryStore.Photo> photos, State target) throws IOException {
        if (photos.isEmpty()) return;
        try (SQLiteDatabase db = open()) {
            db.beginTransaction();
            try {
                for (LibraryStore.Photo photo : photos) {
                    if (photo.state == target) continue;
                    if (photo.state != State.PENDING) {
                        String[] args = {Long.toString(photo.id), stamp(photo, photo.state)};
                        if (db.delete(photo.state == State.KEPT ? "kept" : "deferred",
                                "id=? AND stamp=?", args) != 1) throw new IOException("stale");
                    }
                    if (target == State.PENDING) continue;
                    ContentValues values = new ContentValues();
                    values.put("id", photo.id);
                    values.put("stamp", stamp(photo, target));
                    db.replaceOrThrow(target == State.KEPT ? "kept" : "deferred", null, values);
                }
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
        }
        for (LibraryStore.Photo photo : photos) photo.state = target;
    }

    void prune(ReviewQueue queue, boolean full) {
        Set<Long> deferred = queue.staleDeferred(full), kept = queue.staleKept(full);
        if (deferred.isEmpty() && kept.isEmpty()) return;
        try (SQLiteDatabase db = open()) {
            db.beginTransaction();
            try {
                for (long id : deferred) db.delete("deferred", "id=?", new String[]{Long.toString(id)});
                for (long id : kept) db.delete("kept", "id=?", new String[]{Long.toString(id)});
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
        }
    }
}
