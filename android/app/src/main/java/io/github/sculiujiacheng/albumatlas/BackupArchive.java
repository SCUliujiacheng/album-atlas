package io.github.sculiujiacheng.albumatlas;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Read the ZIP layout emitted by BackupStore. Never extract an archive pathname. */
final class BackupArchive implements Closeable {
    static final int MAX_PHOTOS = 30;
    static final long MAX_BYTES = 2L * 1024 * 1024 * 1024;
    private static final int MAX_MANIFEST = 256 * 1024;
    private final ZipFile zip;
    final byte[] manifest;

    static final class Item {
        final String folder, name, hash;
        final long size;

        Item(String folder, String name, String hash, long size) throws IOException {
            if (folder == null || !folder.endsWith("/") || folder.length() > 1024 ||
                    name == null || !component(name) || hash == null ||
                    !hash.matches("[a-zA-Z0-9+/]{43}=") || size < 1 || size > MAX_BYTES) throw invalid();
            for (String segment : folder.substring(0, folder.length() - 1).split("/", -1)) {
                if (!component(segment)) throw invalid();
            }
            this.folder = folder;
            this.name = name;
            this.hash = hash;
            this.size = size;
        }

        private static boolean component(String value) {
            if (value.isEmpty() || value.startsWith(".") || !value.equals(value.trim())
                    || value.endsWith(".") || value.getBytes(StandardCharsets.UTF_8).length > 255) return false;
            for (int i = 0; i < value.length(); i++) {
                char c = value.charAt(i);
                if (Character.isISOControl(c) || "\\/:*?\"<>|".indexOf(c) >= 0 ||
                        (Character.getType(c) == Character.FORMAT && c != '\u200d' && c != '\u200c')
                        || c == '\ufffd') return false;
            }
            return true;
        }

        boolean originalSupported() {
            return folder.startsWith("DCIM/") || folder.startsWith("Pictures/") || folder.startsWith("Download/");
        }

        String alternate(int index) {
            String prefix = (index + 1) + "-";
            if ((prefix + name).getBytes(StandardCharsets.UTF_8).length <= 245) return prefix + name;
            int dot = name.lastIndexOf('.');
            return prefix + "photo" + (dot >= 0 && dot >= name.length() - 10 ? name.substring(dot) : "");
        }

        String entry(int index) { return "originals/" + index + "-" + name; }
    }

    static IOException invalid() { return new IOException("badBackup"); }

    // Bound the central directory *before* handing the ZIP to the runtime.
    // Our writer emits a single-disk archive without a ZIP comment or ZIP64.
    private static void checkTrailer(File file) throws IOException {
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            if (in.length() < 22 || in.length() > MAX_BYTES + 2 * 1024 * 1024) throw invalid();
            in.seek(in.length() - 22);
            if (in.readInt() != 0x504b0506 || in.readInt() != 0) throw invalid();
            int entries = Short.reverseBytes(in.readShort());
            if (entries < 2 || entries > MAX_PHOTOS + 1 || entries != Short.reverseBytes(in.readShort())) throw invalid();
            int directory = Integer.reverseBytes(in.readInt());
            long offset = Integer.toUnsignedLong(Integer.reverseBytes(in.readInt()));
            if (directory < 46 * entries || directory > 128 * 1024 ||
                    offset + directory != in.length() - 22 || in.readShort() != 0) throw invalid();
        }
    }

    BackupArchive(File file) throws Exception {
        checkTrailer(file);
        zip = new ZipFile(file);
        try {
            if (zip.size() < 2 || zip.size() > MAX_PHOTOS + 1) throw invalid();
            ZipEntry first = zip.getEntry("batch.json");
            if (first == null || first.getSize() < 1 || first.getSize() > MAX_MANIFEST) throw invalid();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = zip.getInputStream(first)) {
                readExactly(in, out, first.getSize(), first.getCrc());
            }
            manifest = out.toByteArray();
        } catch (Exception bad) {
            zip.close();
            throw bad;
        }
    }

    static void validate(List<Item> items) throws IOException {
        if (items.isEmpty() || items.size() > MAX_PHOTOS) throw invalid();
        long total = 0;
        Set<String> names = new HashSet<>();
        for (Item item : items) {
            total += item.size;
            if (total > MAX_BYTES || !names.add((item.folder + item.name).toLowerCase(Locale.ROOT))) throw invalid();
        }
    }

    void verify(List<Item> items) throws Exception {
        validate(items);
        if (zip.size() != items.size() + 1) throw invalid();
        for (int i = 0; i < items.size(); i++) {
            Item item = items.get(i);
            ZipEntry entry = zip.getEntry(item.entry(i));
            if (entry == null || entry.getSize() != item.size || entry.getCrc() < 0) throw invalid();
            try (InputStream in = zip.getInputStream(entry)) {
                if (!item.hash.equals(readExactly(in, null, item.size, entry.getCrc()))) throw invalid();
            }
        }
    }

    InputStream open(Item item, int index) throws IOException {
        return zip.getInputStream(zip.getEntry(item.entry(index)));
    }

    static String readExactly(InputStream in, OutputStream out, long expected, long crc) throws Exception {
        if (in == null) throw invalid();
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        CRC32 sum = new CRC32();
        byte[] buf = new byte[65536];
        long size = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            size += n;
            if (size > expected) throw invalid();
            sha.update(buf, 0, n);
            if (crc >= 0) sum.update(buf, 0, n);
            if (out != null) out.write(buf, 0, n);
        }
        if (expected != size || (crc >= 0 && sum.getValue() != crc)) throw invalid();
        return Base64.getEncoder().encodeToString(sha.digest());
    }

    @Override public void close() throws IOException { zip.close(); }
}
