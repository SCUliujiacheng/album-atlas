package io.github.sculiujiacheng.albumatlas;

import java.io.IOException;
import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

import static org.junit.Assert.*;

public final class CopyRunTest {
    private static final String A = "1790000000001", B = "1790000000002", C = "1790000000003";
    private final String run = CopyRun.create(true, false);

    @Test public void onlyANativeContinuousPlanCanGroupItsOwnCopies() throws Exception {
        assertNull(CopyRun.create(true, true));
        assertNull(CopyRun.create(false, false));
        String other = CopyRun.create(true, false);
        assertNotEquals(run, other);
        assertEquals(run, CopyRun.apply(run, run, false));
        assertNull(CopyRun.apply(run, null, false)); // manual confirmation on the same plan
        assertNull(CopyRun.apply(null, null, true));
        assertThrows(IOException.class, () -> CopyRun.apply(run, run, true));
        assertThrows(IOException.class, () -> CopyRun.apply(run, other, false));
        assertThrows(IOException.class, () -> CopyRun.apply(null, run, false));
        assertThrows(IOException.class, () -> CopyRun.apply(run, 1, false));
    }

    @Test public void rejectsMalformedRequestsAndDuplicateBatchIds() {
        for (Object remaining : Arrays.asList(-1, 0, "2", 1.5, 61, Long.MAX_VALUE, null)) {
            IOException error = assertThrows(IOException.class,
                    () -> new CopyRun(run, Arrays.asList(A, B), remaining));
            assertEquals("runStale", error.getMessage());
        }
        assertThrows(IOException.class, () -> new CopyRun("../x", Arrays.asList(A, B), 2));
        assertThrows(IOException.class, () -> new CopyRun(run, Arrays.asList(A, A), 2));
        assertThrows(IOException.class, () -> new CopyRun(run, Collections.singletonList(A), 1));
        assertThrows(IOException.class, () -> new CopyRun(run, Arrays.asList(A, 1), 1));
    }

    @Test public void refusesHiddenExtraMembersMovedRowsMissingBatchesAndChangedCounts() throws Exception {
        CopyRun plan = new CopyRun(run, Arrays.asList(A, B), 3);
        plan.add(A, true, 2);
        assertThrows(IOException.class, plan::verify);
        assertThrows(IOException.class, () -> plan.add(C, true, 1));
        assertThrows(IOException.class, () -> plan.add(B, false, 1));
        assertThrows(IOException.class, () -> plan.add(A, true, 1));
        plan.add(B, true, 2);
        assertThrows(IOException.class, plan::verify);
    }

    @Test public void countsOnlyNewUndosAndSkipsPreviouslyCompletedBatches() throws Exception {
        CopyRun plan = new CopyRun(run, Arrays.asList(A, B, C), 5);
        plan.add(C, true, 3);
        plan.add(B, true, 0);
        plan.add(A, true, 2);
        plan.verify();
        assertEquals(Arrays.asList(C, A), plan.pending());
        plan.record(C, 1, 2);
        assertEquals(3, plan.remaining());
        assertEquals(2, plan.undone());
        // One unpublished pending row was cleaned and one conflict protected.
        plan.record(A, 1, 0);
        assertEquals(2, plan.remaining());
        assertEquals(2, plan.undone());
        assertThrows(IOException.class, () -> plan.record(A, 0, 1));
        assertThrows(IOException.class, () -> plan.record(B, 0, 1));
    }
}
