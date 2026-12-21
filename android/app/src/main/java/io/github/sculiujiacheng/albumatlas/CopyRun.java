package io.github.sculiujiacheng.albumatlas;

import java.io.IOException;
import java.util.*;

/** An exact confirmation against private journals, independent of display order or search. */
final class CopyRun {
    final String id;
    private final Set<String> confirmed = new HashSet<>();
    private final Map<String, Integer> active = new LinkedHashMap<>();
    private final int expected;
    private int left, reverted;

    static IOException stale() { return new IOException("runStale"); }

    static String create(boolean continuous, boolean review) {
        return continuous && !review ? UUID.randomUUID().toString() : null;
    }

    static String requireId(Object value) throws IOException {
        if (!(value instanceof String) || !((String) value).matches(
                "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")) throw stale();
        return (String) value;
    }

    static String apply(String plan, Object requested, boolean move) throws IOException {
        if (requested == null) return null; // explicit manual filing stays independent
        if (move || !requireId(requested).equals(plan)) throw stale();
        return plan;
    }

    CopyRun(Object runId, List<?> ids, Object remaining) throws IOException {
        id = requireId(runId);
        if (ids.size() < 2 || !(remaining instanceof Integer || remaining instanceof Long)) throw stale();
        long count = ((Number) remaining).longValue();
        if (count <= 0 || count > Integer.MAX_VALUE || count > 30L * ids.size()) throw stale();
        expected = (int) count;
        for (Object member : ids) {
            if (!(member instanceof String) || !((String) member).matches("[0-9]{13}")
                    || !confirmed.add((String) member)) throw stale();
        }
    }

    void add(String batchId, boolean copiesOnly, int count) throws IOException {
        if (!copiesOnly || !confirmed.contains(batchId) || count < 0 || count > 30
                || active.containsKey(batchId)) throw stale();
        active.put(batchId, count);
        left += count;
    }

    void verify() throws IOException {
        if (confirmed.size() != active.size() || left != expected) throw stale();
    }

    List<String> pending() throws IOException {
        verify();
        List<String> ids = new ArrayList<>();
        for (Map.Entry<String, Integer> entry : active.entrySet()) {
            if (entry.getValue() > 0) ids.add(entry.getKey());
        }
        return ids;
    }

    void record(String batchId, int remaining, int newlyUndone) throws IOException {
        Integer count = active.get(batchId);
        if (count == null || count <= 0 || remaining < 0 || remaining > count
                || newlyUndone < 0 || newlyUndone > count - remaining) throw stale();
        active.remove(batchId);
        left -= count - remaining;
        reverted += newlyUndone;
    }

    int remaining() { return left; }
    int undone() { return reverted; }
    int batches() { return confirmed.size(); }
}
