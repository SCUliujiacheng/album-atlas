package io.github.sculiujiacheng.albumatlas;

import java.io.IOException;
import java.util.*;

/** A scan consumes only matching local decisions. Missing rows may be outside the current grant. */
final class ReviewQueue {
    static final int PAGE_SIZE = 30;
    enum State {
        PENDING, REVIEW, KEPT;

        boolean queued(boolean reviewing) { return this == (reviewing ? REVIEW : PENDING); }
    }

    final Map<Long, String> deferred = new HashMap<>();
    final Map<Long, String> kept = new HashMap<>();

    static String keptStamp(String stamp, long generation) {
        // The original deferred table predates generation tracking. Keep its format unchanged.
        return generation + ":" + stamp;
    }

    State match(long id, String stamp, long generation) {
        if (keptStamp(stamp, generation).equals(kept.get(id))) {
            kept.remove(id);
            return State.KEPT;
        }
        if (stamp.equals(deferred.get(id))) {
            deferred.remove(id);
            return State.REVIEW;
        }
        return State.PENDING;
    }

    Set<Long> staleKept(boolean full) { return full ? kept.keySet() : Collections.emptySet(); }
    Set<Long> staleDeferred(boolean full) { return full ? deferred.keySet() : Collections.emptySet(); }

    static boolean continueReview(Object flag) throws IOException {
        if (flag == null) return false; // Older clients omit the option.
        if (!(flag instanceof Boolean)) throw new IOException("scope");
        return (Boolean) flag;
    }

    static Set<String> select(boolean reviewing, List<?> requested, Set<String> inputs) throws IOException {
        return select(reviewing, requested, inputs, false, false);
    }

    static Set<String> select(boolean reviewing, List<?> requested, Set<String> inputs,
                              boolean continueReview, boolean hasNext) throws IOException {
        if (!reviewing || requested.isEmpty() || requested.size() > PAGE_SIZE) throw new IOException("scope");
        Set<String> ids = new LinkedHashSet<>();
        for (Object id : requested) {
            if (!(id instanceof String) || !inputs.contains(id) || !ids.add((String) id)) throw new IOException("scope");
        }
        // applied() removes filed items. Advancing must account for every remaining input.
        if (continueReview && (!hasNext || !ids.equals(inputs))) throw new IOException("scope");
        return ids;
    }
}
