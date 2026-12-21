package io.github.sculiujiacheng.albumatlas;

import java.io.IOException;
import java.util.*;
import org.junit.Test;

import static io.github.sculiujiacheng.albumatlas.ReviewQueue.State.*;
import static org.junit.Assert.*;

public final class ReviewQueueTest {
    private static final String STAMP = "38:40000:1234:DCIM/Camera/IMG.JPG";

    @Test public void readsExistingReviewRowsAndNeverQueuesKeptPhotos() {
        ReviewQueue index = new ReviewQueue();
        index.deferred.put(38L, STAMP);
        assertEquals(REVIEW, index.match(38, STAMP, 4));
        assertTrue(index.deferred.isEmpty());
        assertTrue(REVIEW.queued(true));
        assertFalse(REVIEW.queued(false));
        assertTrue(PENDING.queued(false));
        assertFalse(PENDING.queued(true));
        assertFalse(KEPT.queued(false));
        assertFalse(KEPT.queued(true));
    }

    @Test public void keptRecordSurvivesReloadButNotPhotoReplacementOrAnEditInTheSameSecond() {
        String saved = ReviewQueue.keptStamp(STAMP, 5);
        ReviewQueue reloaded = new ReviewQueue();
        reloaded.kept.put(38L, saved);
        assertEquals(PENDING, reloaded.match(39, STAMP, 5));
        assertEquals(PENDING, reloaded.match(38, STAMP + ".new", 5));
        assertEquals(PENDING, reloaded.match(38, STAMP, 6));
        assertEquals(KEPT, reloaded.match(38, STAMP, 5));
        assertTrue(reloaded.kept.isEmpty());
    }

    @Test public void partialScansLeaveUnseenRecordsAlone() {
        ReviewQueue index = new ReviewQueue();
        index.kept.put(38L, ReviewQueue.keptStamp(STAMP, 5));
        index.kept.put(39L, "not visible");
        index.deferred.put(40L, "not visible");
        assertEquals(KEPT, index.match(38, STAMP, 5));
        assertTrue(index.staleKept(false).isEmpty());
        assertTrue(index.staleDeferred(false).isEmpty());
        assertEquals(Collections.singleton(39L), index.staleKept(true));
        assertEquals(Collections.singleton(40L), index.staleDeferred(true));
    }

    @Test public void refusesTheEntireSelectionUnlessEveryIdIsAnExplicitCurrentReviewInput() throws Exception {
        Set<String> page = new LinkedHashSet<>();
        for (int i = 1; i <= 30; i++) page.add(Integer.toString(i));
        assertEquals(page, ReviewQueue.select(true, new ArrayList<>(page), page));
        assertEquals(Collections.singleton("1"), ReviewQueue.select(true, Collections.singletonList("1"), page));
        assertThrows(IOException.class, () -> ReviewQueue.select(false, Collections.singletonList("1"), page));
        assertThrows(IOException.class, () -> ReviewQueue.select(true, Collections.emptyList(), page));
        for (Object invalid : Arrays.asList("31", "1", 2, 2.0, null, "02", " 2", "")) {
            assertThrows(IOException.class, () -> ReviewQueue.select(true, Arrays.asList("1", invalid), page));
        }
        // Simulate a row already filed on this page, then a page change.
        page.remove("2");
        assertThrows(IOException.class, () -> ReviewQueue.select(true, Arrays.asList("1", "2"), page));
        page.clear();
        assertThrows(IOException.class, () -> ReviewQueue.select(true, Collections.singletonList("1"), page));
    }

    @Test public void rejectsMoreThanThirtyEvenIfTheCallerSuppliesALargerPage() {
        Set<String> page = new LinkedHashSet<>();
        for (int i = 1; i <= 31; i++) page.add(Integer.toString(i));
        assertThrows(IOException.class, () -> ReviewQueue.select(true, new ArrayList<>(page), page));
    }
}
