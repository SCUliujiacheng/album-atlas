package io.github.sculiujiacheng.albumatlas;

import org.junit.Test;
import static org.junit.Assert.*;

public class ReferencePlanTest {
    @Test public void capsMemoryAndKeepsPartialAndSparseLibrariesOnTheOriginalPlan() {
        for (int count = 1; count <= 24; count++) {
            assertEquals(4, ReferencePlan.cap(false, count, 100));
            assertEquals(4, ReferencePlan.cap(true, count, 15));
            int cap = ReferencePlan.cap(true, count, 16);
            assertEquals(count >= 4 && count <= 6 ? 16 : 4, cap);
            assertTrue(cap * count <= 96);
        }
    }

    @Test public void retainsTheOriginalFourAnchorsWithNoRepetitionsOrOverflow() {
        assertEquals(0, ReferencePlan.position(0, 1, 1));
        for (int size : new int[]{16, 17, 21, 222, 999, 4000000, Integer.MAX_VALUE}) {
            int prev = -1;
            for (int i = 0; i < 16; i++) {
                int pos = ReferencePlan.position(i, 16, size);
                assertTrue(pos > prev && pos < size);
                if (i % 5 == 0) assertEquals(ReferencePlan.position(i / 5, 4, size), pos);
                prev = pos;
            }
            assertEquals(size - 1, prev);
        }
    }
}
