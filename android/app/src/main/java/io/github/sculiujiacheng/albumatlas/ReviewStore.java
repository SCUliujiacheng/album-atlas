package io.github.sculiujiacheng.albumatlas;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.util.*;

/** Save only deferred identities. Never persist thumbnails or inference vectors. */
final class ReviewStore {
    private final Context context;

    ReviewStore(Context context) { this.context = context; }

    private SQLiteDatabase open() {
        SQLiteDatabase db = context.openOrCreateDatabase("review.db", Context.MODE_PRIVATE, null);
        db.execSQL("CREATE TABLE IF NOT EXISTS deferred (id INTEGER PRIMARY KEY, stamp TEXT NOT NULL)");
        return db;
    }

    Map<Long, String> deferred() {
        Map<Long, String> stamps = new HashMap<>();
        try (SQLiteDatabase db = open();
             Cursor c = db.rawQuery("SELECT id,stamp FROM deferred", null)) {
            while (c.moveToNext()) stamps.put(c.getLong(0), c.getString(1));
        }
        return stamps;
    }

    void remember(Collection<LibraryStore.Photo> photos) {
        if (photos.isEmpty()) return;
        try (SQLiteDatabase db = open()) {
            db.beginTransaction();
            try {
                for (LibraryStore.Photo photo : photos) {
                    ContentValues values = new ContentValues();
                    values.put("id", photo.id);
                    values.put("stamp", photo.stamp());
                    if (db.replaceOrThrow("deferred", null, values) < 0) throw new IllegalStateException("review");
                }
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
        }
    }

    // An empty set can result from limited access. Never prune based on partial results.
    void forget(Collection<Long> ids) {
        if (ids.isEmpty()) return;
        try (SQLiteDatabase db = open()) {
            db.beginTransaction();
            try {
                for (long id : ids) db.delete("deferred", "id=?", new String[]{Long.toString(id)});
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
        }
    }
}
