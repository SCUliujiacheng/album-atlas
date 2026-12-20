package io.github.sculiujiacheng.albumatlas;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.*;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;

public final class BackupArchiveTest {
    @Rule public TemporaryFolder folder = new TemporaryFolder();
    private final byte[] photo = new byte[]{1,2,3,4};
    private final byte[] header = "{}".getBytes(StandardCharsets.UTF_8);
    private final String name = "周末 🏕.jpg";

    private BackupArchive.Item item(String path, String filename, long bytes) throws Exception {
        return new BackupArchive.Item(path, filename, Base64.getEncoder().encodeToString(
                MessageDigest.getInstance("SHA-256").digest(photo)), bytes);
    }

    private File file(Object... entries) throws Exception {
        File file = folder.newFile();
        try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(file))) {
            zip.setLevel(0);
            for (int i = 0; i < entries.length; i += 2) {
                zip.putNextEntry(new ZipEntry((String)entries[i]));
                zip.write((byte[])entries[i+1]);
                zip.closeEntry();
            }
        }
        return file;
    }

    @Test public void readsExactOriginalsWithUnicodeAndReturnsOnlyVerifiedData() throws Exception {
        BackupArchive.Item item = item("DCIM/相机/", name, photo.length);
        File file = file("batch.json", header, item.entry(0), photo);
        try (BackupArchive archive = new BackupArchive(file)) {
            archive.verify(Collections.singletonList(item));
            assertArrayEquals(header, archive.manifest);
            try (InputStream input = archive.open(item, 0)) { assertArrayEquals(photo, input.readAllBytes()); }
        }
        assertTrue(item.originalSupported());
        assertTrue(item("Pictures/👩‍👩‍👧‍👧/", "家庭 👩‍👦.jpg", 1).originalSupported());
        assertTrue(item("Download/", name, 1).originalSupported());
        assertFalse(item("Android/media/app/", name, 1).originalSupported());
        assertEquals("2-" + name, item.alternate(1));
    }

    @Test public void rejectsPathSubstitutionExtraPhotosMissingAndWrongBytes() throws Exception {
        BackupArchive.Item item = item("Pictures/Camera/", name, 4);
        String path = item.entry(0);
        for (File bad : Arrays.asList(file("batch.json",header,"../"+path,photo),
                file("batch.json",header,"originals/0-other.jpg",photo),
                file("batch.json",header,path,photo,"junk",photo),
                file("batch.json",header,path,new byte[]{4,3,2,1}),
                file("batch.json",header,path,new byte[]{1,2,3}),
                file("batch.json",header,path,new byte[500000]),
                file("batch.json",header), file("batch.json",new byte[270000],path,photo))) {
            assertThrows(IOException.class, () -> {
                try (BackupArchive archive = new BackupArchive(bad)) {
                    archive.verify(Collections.singletonList(item));
                }
            });
        }
    }

    @Test public void rejectsBrokenDirectoriesEvenWithIntactPhotoData() throws Exception {
        File valid = file("batch.json",header,"originals/0-a.jpg",photo);
        byte[] bytes = Files.readAllBytes(valid.toPath());
        for (int offset : new int[]{1,4,22,40}) {
            File broken = folder.newFile();
            Files.write(broken.toPath(), Arrays.copyOf(bytes, bytes.length-offset));
            assertThrows(IOException.class, () -> new BackupArchive(broken));
        }
        bytes[bytes.length-12] = 127;
        Files.write(valid.toPath(),bytes);
        assertThrows(IOException.class, () -> new BackupArchive(valid));
    }

    @Test public void validatesEveryComponentAndChecksDestinationCollisions() throws Exception {
        for (String path : new String[]{"", "/", "/DCIM/", "DCIM/../", "Pictures/.x/", "Pictures//",
                "C:/", "DCIM\\Camera/", "Download", "DCIM/abc\u202e/"}) {
            assertThrows(IOException.class, () -> item(path, name, 1));
        }
        for (String filename : new String[]{".","..","../a","/image","a/b.jpg", "\\x"," x", "x.", "x\r\n.jpg"}) {
            assertThrows(IOException.class, () -> item("DCIM/", filename, 1));
        }
        BackupArchive.Item first = item("DCIM/Camera/", "A.jpg", 1);
        assertThrows(IOException.class, () -> BackupArchive.validate(Arrays.asList(
                first,item("dcim/camera/","a.JPG", 1))));
        assertThrows(IOException.class, () -> BackupArchive.validate(Arrays.asList(
                first,item("Download/","a.jpg", BackupArchive.MAX_BYTES))));
        assertThrows(IOException.class, () -> BackupArchive.validate(Collections.nCopies(31,first)));
        assertThrows(IOException.class, () -> BackupArchive.validate(Collections.emptyList()));
        assertThrows(IOException.class, () -> item("DCIM/", "a.jpg", 0));
    }

    @Test public void streamMustMatchDeclaredLengthAndCrcBeforePublishing() {
        assertThrows(IOException.class, () -> BackupArchive.readExactly(new ByteArrayInputStream(photo),null,3,-1));
        assertThrows(IOException.class, () -> BackupArchive.readExactly(new ByteArrayInputStream(photo),null,5,-1));
        assertThrows(IOException.class, () -> BackupArchive.readExactly(new ByteArrayInputStream(photo),null,4,0));
    }
}
