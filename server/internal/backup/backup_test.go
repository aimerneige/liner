package backup

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
)

// openWAL opens a SQLite database in WAL mode and disables auto-checkpointing
// so writes stay in the -wal file until closed or checkpointed.
func openWAL(t *testing.T, path string) *sql.DB {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open(sqlite.DriverName, sqliteDSN(path))
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	for _, q := range []string{
		"PRAGMA journal_mode=WAL",
		"PRAGMA wal_autocheckpoint=0",
		"CREATE TABLE items (k TEXT PRIMARY KEY, v TEXT)",
	} {
		if _, err := db.Exec(q); err != nil {
			db.Close()
			t.Fatal(err)
		}
	}
	return db
}

func writeTestFile(t *testing.T, p string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, data, 0o600); err != nil {
		t.Fatal(err)
	}
}

func makeZip(t *testing.T, add func(zw *zip.Writer)) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "test.zip")
	f, err := os.Create(p)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	add(zw)
	if err := zw.Close(); err != nil {
		f.Close()
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	return p
}

func addZipEntry(t *testing.T, zw *zip.Writer, name string, data []byte) {
	t.Helper()
	w, err := zw.Create(name)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write(data); err != nil {
		t.Fatal(err)
	}
}

func sampleDBBytes(t *testing.T, val string) []byte {
	t.Helper()
	p := filepath.Join(t.TempDir(), "sample.db")
	db, err := sql.Open(sqlite.DriverName, sqliteDSN(p))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES (?)", val); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func readItem(t *testing.T, dbPath, key string) string {
	t.Helper()
	db, err := sql.Open(sqlite.DriverName, sqliteDSN(dbPath))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var v string
	if err := db.QueryRow("SELECT v FROM items WHERE k = ?", key).Scan(&v); err != nil {
		t.Fatalf("%s[%s]: %v", dbPath, key, err)
	}
	return v
}

func TestRoundTripWithLiveWALDatabases(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")

	linerDB := openWAL(t, filepath.Join(data, "liner", "liner.db"))
	defer linerDB.Close()
	if _, err := linerDB.Exec("INSERT INTO items VALUES ('album', 'from-wal')"); err != nil {
		t.Fatal(err)
	}
	navDB := openWAL(t, filepath.Join(data, "navidrome", "navidrome.db"))
	defer navDB.Close()
	if _, err := navDB.Exec("INSERT INTO items VALUES ('song', 'nav-wal')"); err != nil {
		t.Fatal(err)
	}
	// Make sure WAL files exist and hold uncheckpointed data while Write runs.
	for _, p := range []string{
		filepath.Join(data, "liner", "liner.db-wal"),
		filepath.Join(data, "navidrome", "navidrome.db-wal"),
	} {
		st, err := os.Stat(p)
		if err != nil || st.Size() == 0 {
			t.Fatalf("expected non-empty WAL at %s: %v", p, err)
		}
	}

	// Pictures, fonts, tag history and Navidrome files.
	pngBytes := append([]byte("\x89PNG\r\n\x1a\n"), []byte("payload")...)
	writeTestFile(t, filepath.Join(data, "liner", "assets", "ab", "abcdef"), pngBytes)
	writeTestFile(t, filepath.Join(data, "liner", "fonts", "face.woff2"), []byte("wOF2font"))
	writeTestFile(t, filepath.Join(data, "liner", "fonts", "face.ttf"), []byte("truetype font data"))
	writeTestFile(t, filepath.Join(data, "liner", "tag-history", "entry.json"), []byte(`{"ok":true}`))
	writeTestFile(t, filepath.Join(data, "navidrome", "liner-password"), []byte("secret\n"))
	writeTestFile(t, filepath.Join(data, "navidrome", "resources", "placeholder.webp"), []byte("webp"))

	mtime := time.Date(2025, 6, 15, 12, 30, 0, 0, time.UTC)
	passPath := filepath.Join(data, "navidrome", "liner-password")
	if err := os.Chtimes(passPath, mtime, mtime); err != nil {
		t.Fatal(err)
	}

	// Caches, temp files and symlinks must be excluded.
	writeTestFile(t, filepath.Join(data, "liner", "cache", "thumbs", "x"), []byte("thumb"))
	writeTestFile(t, filepath.Join(data, "liner", "import", "1", "song.flac"), []byte("on its way"))
	writeTestFile(t, filepath.Join(data, "liner", "webfonts", "a@1.0.0", "400.css"), []byte("downloaded again"))
	writeTestFile(t, filepath.Join(data, "navidrome", "cache", "transcoding", "y"), []byte("trans"))
	writeTestFile(t, filepath.Join(data, "liner", "assets", "ab", ".tmp-123"), []byte("tmp"))
	writeTestFile(t, filepath.Join(data, "liner", "tag-history", "x.json.tmp"), []byte("tmp"))
	writeTestFile(t, filepath.Join(data, "liner", ".liner-tags-abc"), []byte("tmp"))
	writeTestFile(t, filepath.Join(data, "liner", ".tagger-old"), []byte("tmp"))
	writeTestFile(t, filepath.Join(data, "liner", ".liner-write-test-1"), []byte("tmp"))
	if runtime.GOOS != "windows" {
		if err := os.Symlink(passPath, filepath.Join(data, "liner", "link")); err != nil {
			t.Fatal(err)
		}
	}

	zipPath := filepath.Join(root, "backup.zip")
	zf, err := os.Create(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := Write(t.Context(), zf, data, "1.2.3"); err != nil {
		zf.Close()
		t.Fatal(err)
	}
	if err := zf.Close(); err != nil {
		t.Fatal(err)
	}

	// Inspect the zip entries, manifest, methods and exclusions.
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(zr.File) == 0 || zr.File[0].Name != manifestName {
		t.Fatalf("first entry is %v, want %s", zr.File, manifestName)
	}
	rc, err := zr.File[0].Open()
	if err != nil {
		t.Fatal(err)
	}
	var m manifest
	if err := json.NewDecoder(rc).Decode(&m); err != nil {
		t.Fatal(err)
	}
	rc.Close()
	if m.App != "Liner" || m.Format != 1 || m.Version != "1.2.3" {
		t.Errorf("manifest: %+v", m)
	}
	if _, err := time.Parse(time.RFC3339, m.Created); err != nil || !strings.HasSuffix(m.Created, "Z") {
		t.Errorf("created: %q (%v)", m.Created, err)
	}

	byName := map[string]*zip.File{}
	for _, f := range zr.File {
		byName[f.Name] = f
		if strings.Contains(f.Name, "/cache/") || strings.HasPrefix(f.Name, "liner/import/") || strings.HasSuffix(f.Name, "-wal") || strings.HasSuffix(f.Name, "-shm") ||
			strings.HasSuffix(f.Name, ".tmp") || strings.Contains(f.Name, ".tmp-") ||
			strings.Contains(f.Name, ".liner-tags-") || strings.Contains(f.Name, ".tagger-") ||
			strings.Contains(f.Name, ".liner-write-test-") || f.Name == "liner/link" {
			t.Errorf("excluded file included: %s", f.Name)
		}
	}
	if f := byName["liner/assets/ab/abcdef"]; f == nil || f.Method != zip.Store {
		t.Errorf("extensionless png should be stored: %v", f)
	}
	if f := byName["liner/fonts/face.woff2"]; f == nil || f.Method != zip.Store {
		t.Errorf("woff2 should be stored: %v", f)
	}
	if f := byName["navidrome/resources/placeholder.webp"]; f == nil || f.Method != zip.Store {
		t.Errorf("webp should be stored: %v", f)
	}
	if f := byName["liner/fonts/face.ttf"]; f == nil || f.Method != zip.Deflate {
		t.Errorf("ttf should be deflated: %v", f)
	}
	if f := byName["liner/liner.db"]; f == nil || f.Method != zip.Deflate {
		t.Errorf("liner.db should be deflated: %v", f)
	}
	if f := byName["navidrome/liner-password"]; f == nil || !f.Modified.Equal(mtime) {
		t.Errorf("mtime not preserved: %v", f)
	}
	zr.Close()

	// Restore into a fresh folder and verify WAL writes made it through.
	restored := filepath.Join(root, "restored")
	if err := Restore(t.Context(), zipPath, restored); err != nil {
		t.Fatal(err)
	}
	if got := readItem(t, filepath.Join(restored, "liner", "liner.db"), "album"); got != "from-wal" {
		t.Errorf("liner.db album = %q, want from-wal", got)
	}
	if got := readItem(t, filepath.Join(restored, "navidrome", "navidrome.db"), "song"); got != "nav-wal" {
		t.Errorf("navidrome.db song = %q, want nav-wal", got)
	}
	if b, err := os.ReadFile(filepath.Join(restored, "liner", "assets", "ab", "abcdef")); err != nil || !bytes.Equal(b, pngBytes) {
		t.Errorf("asset mismatch: %v %x", err, b)
	}
	if _, err := os.Stat(filepath.Join(restored, "liner", "webfonts")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("downloaded fonts in the backup: %v", err)
	}
	if _, err := os.Stat(filepath.Join(restored, "liner", "cache")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("cache should not exist after restore: %v", err)
	}
	if runtime.GOOS != "windows" {
		st, err := os.Stat(filepath.Join(restored, "navidrome", "liner-password"))
		if err != nil || st.Mode().Perm() != 0o600 {
			t.Errorf("file mode = %v, want 0600 (%v)", st.Mode().Perm(), err)
		}
		dst, err := os.Stat(filepath.Join(restored, "liner"))
		if err != nil || dst.Mode().Perm() != 0o700 {
			t.Errorf("dir mode = %v, want 0700 (%v)", dst.Mode().Perm(), err)
		}
	}
}

func TestWriteRejectsNonSQLiteDB(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data")
	writeTestFile(t, filepath.Join(data, "liner", "liner.db"), []byte("not a sqlite database"))
	var buf bytes.Buffer
	err := Write(t.Context(), &buf, data, "1.0")
	if err == nil || !strings.Contains(strings.ToLower(err.Error()), "sqlite") {
		t.Fatalf("got %v, want SQLite error", err)
	}
}

func TestRestoreRejectsNotAZipAndMissingOrForeignManifest(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")
	writeTestFile(t, filepath.Join(data, "liner", "keep.txt"), []byte("keep"))

	plain := filepath.Join(root, "plain.txt")
	writeTestFile(t, plain, []byte("hello"))
	if err := Restore(t.Context(), plain, data); !errors.Is(err, ErrNotBackup) {
		t.Fatalf("plain file: got %v, want ErrNotBackup", err)
	}

	noManifest := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "x"))
	})
	if err := Restore(t.Context(), noManifest, data); !errors.Is(err, ErrNotBackup) {
		t.Fatalf("no manifest: got %v, want ErrNotBackup", err)
	}

	foreign := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, []byte(`{"app":"Other","format":1}`))
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "x"))
	})
	if err := Restore(t.Context(), foreign, data); !errors.Is(err, ErrNotBackup) {
		t.Fatalf("foreign manifest: got %v, want ErrNotBackup", err)
	}

	if b, err := os.ReadFile(filepath.Join(data, "liner", "keep.txt")); err != nil || string(b) != "keep" {
		t.Errorf("data was modified: %q %v", b, err)
	}
}

func TestRestoreRejectsNewerFormat(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data")
	newer := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, []byte(`{"app":"Liner","format":2,"version":"9.0","created":"2026-01-01T00:00:00Z"}`))
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "x"))
	})
	if err := Restore(t.Context(), newer, data); !errors.Is(err, ErrNewer) {
		t.Fatalf("got %v, want ErrNewer", err)
	}
}

func TestRestoreRejectsUnsafeNamesSymlinksAndDuplicates(t *testing.T) {
	db := sampleDBBytes(t, "ok")
	validManifest := []byte(`{"app":"Liner","format":1,"version":"1.0","created":"2026-01-01T00:00:00Z"}`)

	badNames := []string{
		"../escape",
		"liner/../../escape",
		"/etc/passwd",
		`liner\sub\file`,
		"liner/c:file",
		"other/file",
	}
	for _, bad := range badNames {
		z := makeZip(t, func(zw *zip.Writer) {
			addZipEntry(t, zw, manifestName, validManifest)
			addZipEntry(t, zw, "liner/liner.db", db)
			addZipEntry(t, zw, bad, []byte("x"))
		})
		data := filepath.Join(t.TempDir(), "data")
		if err := Restore(t.Context(), z, data); err == nil {
			t.Errorf("accepted bad name %q", bad)
		}
		if _, err := os.Stat(data + ".restoring"); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("left .restoring behind for %q", bad)
		}
	}

	// Symlink entry.
	symZip := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "liner/liner.db", db)
		hdr := &zip.FileHeader{Name: "liner/sym", Method: zip.Store}
		hdr.SetMode(fs.ModeSymlink | 0o777)
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte("/etc/passwd"))
	})
	if err := Restore(t.Context(), symZip, filepath.Join(t.TempDir(), "data")); err == nil {
		t.Error("accepted symlink entry")
	}

	// Case-insensitive duplicate.
	dupZip := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "liner/liner.db", db)
		addZipEntry(t, zw, "liner/File.txt", []byte("a"))
		addZipEntry(t, zw, "liner/file.txt", []byte("b"))
	})
	if err := Restore(t.Context(), dupZip, filepath.Join(t.TempDir(), "data")); err == nil {
		t.Error("accepted case-insensitive duplicate")
	}

	// Missing liner/liner.db.
	noDB := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "navidrome/liner-password", []byte("pw"))
	})
	if err := Restore(t.Context(), noDB, filepath.Join(t.TempDir(), "data")); err == nil {
		t.Error("accepted backup without liner/liner.db")
	}
}

func TestRestoreCorruptEntryLeavesDataUntouched(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")
	writeTestFile(t, filepath.Join(data, "liner", "original.txt"), []byte("intact"))

	validManifest := []byte(`{"app":"Liner","format":1,"version":"1.0","created":"2026-01-01T00:00:00Z"}`)
	marker := "PAYLOAD_TO_CORRUPT_12345"
	z := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "ok"))
		hdr := &zip.FileHeader{Name: "liner/data.txt", Method: zip.Store}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte(marker))
	})
	// Flip a byte inside the stored payload so CRC verification fails.
	raw, err := os.ReadFile(z)
	if err != nil {
		t.Fatal(err)
	}
	idx := bytes.Index(raw, []byte(marker))
	if idx < 0 {
		t.Fatal("marker not found in zip")
	}
	raw[idx] ^= 0xff
	if err := os.WriteFile(z, raw, 0o600); err != nil {
		t.Fatal(err)
	}

	if err := Restore(t.Context(), z, data); err == nil {
		t.Fatal("accepted zip with corrupt CRC")
	}
	if b, err := os.ReadFile(filepath.Join(data, "liner", "original.txt")); err != nil || string(b) != "intact" {
		t.Errorf("data changed after failed restore: %q %v", b, err)
	}
	if _, err := os.Stat(data + ".restoring"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf(".restoring still present: %v", err)
	}
	if _, err := os.Stat(data + ".before-restore"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf(".before-restore created on failed restore: %v", err)
	}

	// Corrupt SQLite database (either liner or navidrome) fails PRAGMA
	// quick_check and leaves both data and any older .before-restore untouched.
	writeTestFile(t, filepath.Join(data+".before-restore", "keep"), []byte("old-backup"))
	badDBZip := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "ok"))
		addZipEntry(t, zw, "navidrome/navidrome.db", []byte("not a sqlite file at all"))
	})
	if err := Restore(t.Context(), badDBZip, data); err == nil {
		t.Fatal("accepted corrupt navidrome database")
	}
	if b, err := os.ReadFile(filepath.Join(data, "liner", "original.txt")); err != nil || string(b) != "intact" {
		t.Errorf("data changed after quick_check failure: %q %v", b, err)
	}
	if b, err := os.ReadFile(filepath.Join(data+".before-restore", "keep")); err != nil || string(b) != "old-backup" {
		t.Errorf("older .before-restore was removed on failed restore: %q %v", b, err)
	}
	if _, err := os.Stat(data + ".restoring"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf(".restoring still present after quick_check failure: %v", err)
	}
}

func TestSecondRestoreReplacesOlderBeforeRestore(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")
	writeTestFile(t, filepath.Join(data, "liner", "version.txt"), []byte("v0"))
	// Also plant a leftover .restoring folder from a previous crashed attempt.
	writeTestFile(t, filepath.Join(data+".restoring", "stale"), []byte("stale"))

	validManifest := []byte(`{"app":"Liner","format":1,"version":"1.0","created":"2026-01-01T00:00:00Z"}`)
	z1 := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "v1"))
		addZipEntry(t, zw, "liner/version.txt", []byte("v1"))
	})
	z2 := makeZip(t, func(zw *zip.Writer) {
		addZipEntry(t, zw, manifestName, validManifest)
		addZipEntry(t, zw, "liner/liner.db", sampleDBBytes(t, "v2"))
		addZipEntry(t, zw, "liner/version.txt", []byte("v2"))
	})

	if err := Restore(t.Context(), z1, data); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(filepath.Join(data, "liner", "version.txt")); err != nil || string(b) != "v1" {
		t.Fatalf("after first restore: data = %q %v", b, err)
	}
	if b, err := os.ReadFile(filepath.Join(data+".before-restore", "liner", "version.txt")); err != nil || string(b) != "v0" {
		t.Fatalf("after first restore: before-restore = %q %v", b, err)
	}

	if err := Restore(t.Context(), z2, data); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(filepath.Join(data, "liner", "version.txt")); err != nil || string(b) != "v2" {
		t.Fatalf("after second restore: data = %q %v", b, err)
	}
	if b, err := os.ReadFile(filepath.Join(data+".before-restore", "liner", "version.txt")); err != nil || string(b) != "v1" {
		t.Fatalf("after second restore: before-restore = %q %v", b, err)
	}
	if _, err := os.Stat(data + ".restoring"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf(".restoring left behind: %v", err)
	}
}

func TestAbortedContextLeavesNoTempFiles(t *testing.T) {
	parent := t.TempDir()
	data := filepath.Join(parent, "data")
	db := openWAL(t, filepath.Join(data, "liner", "liner.db"))
	if _, err := db.Exec("INSERT INTO items VALUES ('a', 'b')"); err != nil {
		db.Close()
		t.Fatal(err)
	}
	db.Close()
	// z.webp comes after the database and is stored uncompressed, so z.webp flushes through zip.Writer to trigger ctx.
	writeTestFile(t, filepath.Join(data, "liner", "z.webp"), bytes.Repeat([]byte("a"), 128<<10))

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	w := &cancelAfterWriter{limit: 64, cancel: cancel}
	err := Write(ctx, w, data, "1.0")
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("got %v, want context.Canceled", err)
	}

	ents, err := os.ReadDir(parent)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range ents {
		if e.Name() != "data" {
			t.Errorf("leftover temp entry beside data: %s", e.Name())
		}
	}
}

// A picture saved while the backup is being written is in it when the copy of
// the database may refer to it: the files are listed after the copy is made.
func TestDatabasesAreCopiedFirst(t *testing.T) {
	data := filepath.Join(t.TempDir(), "data")
	db := openWAL(t, filepath.Join(data, "liner", "liner.db"))
	defer db.Close()
	writeTestFile(t, filepath.Join(data, "liner", "assets", "aa", "aaa"), []byte("x"))
	var buf bytes.Buffer
	if err := Write(t.Context(), &buf, data, "1.0"); err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	if len(zr.File) != 3 || zr.File[1].Name != "liner/liner.db" || zr.File[2].Name != "liner/assets/aa/aaa" {
		t.Errorf("entries: %v", zr.File)
	}
}

type cancelAfterWriter struct {
	limit  int
	seen   int
	cancel context.CancelFunc
}

func (w *cancelAfterWriter) Write(p []byte) (int, error) {
	w.seen += len(p)
	if w.seen >= w.limit {
		w.cancel()
	}
	return len(p), nil
}
