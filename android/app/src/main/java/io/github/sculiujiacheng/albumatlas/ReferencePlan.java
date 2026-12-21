package io.github.sculiujiacheng.albumatlas;

/** A common cap keeps comparisons balanced, with at most 96 thumbnails in a plan. */
final class ReferencePlan {
    static int cap(boolean fullAccess, int targets, int smallest) {
        return fullAccess && targets >= 4 && targets <= 6 && smallest >= 16 ? 16 : 4;
    }

    static int position(int index, int samples, int size) {
        if (index < 0 || index >= samples || samples > size) throw new IllegalArgumentException();
        return samples == 1 ? 0 : (int) ((long) index * (size - 1) / (samples - 1));
    }
}
