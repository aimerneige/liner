package unzip

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"testing"

	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/simplifiedchinese"
)

var plenty = Limits{Files: 1000, Bytes: 1 << 30}

type zipEntry struct {
	name    string
	body    string
	flags   uint16
	mode    fs.FileMode
	nonUTF8 bool
}

func makeZip(t *testing.T, entries []zipEntry) string {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, e := range entries {
		hdr := &zip.FileHeader{
			Name:    e.name,
			Method:  zip.Deflate,
			Flags:   e.flags,
			NonUTF8: e.nonUTF8,
		}
		if e.mode != 0 {
			hdr.SetMode(e.mode)
		}
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(e.body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(t.TempDir(), "test.zip")
	if err := os.WriteFile(p, buf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func listRel(t *testing.T, root string) []string {
	t.Helper()
	var out []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() {
			r, _ := filepath.Rel(root, p)
			out = append(out, filepath.ToSlash(r))
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	sort.Strings(out)
	return out
}

func TestExtractGBKAndShiftJIS(t *testing.T) {
	// include GBK bytes outside EUC-JP/Shift-JIS so encfix uniquely picks gbk
	gbkAlbum, err := simplifiedchinese.GBK.NewEncoder().String("張學友/經典專輯/01 吻別.flac")
	if err != nil {
		t.Fatal(err)
	}
	gbkZip := makeZip(t, []zipEntry{
		{name: gbkAlbum, body: "gbk", nonUTF8: true},
	})
	dir := filepath.Join(t.TempDir(), "gbk")
	if _, err := Extract(context.Background(), gbkZip, dir, plenty); err != nil {
		t.Fatalf("gbk extract: %v", err)
	}
	wantGBK := []string{"張學友/經典專輯/01 吻別.flac"}
	if got := listRel(t, dir); !slices.Equal(got, wantGBK) {
		t.Fatalf("gbk files = %v, want %v", got, wantGBK)
	}

	// include a Shift-JIS character whose second byte is 0x5c ('\\'): 表 (0x95 0x5c)
	sjisName, err := japanese.ShiftJIS.NewEncoder().String("音楽/表紙と歌詞/01 のぶなが.flac")
	if err != nil {
		t.Fatal(err)
	}
	sjisZip := makeZip(t, []zipEntry{
		{name: sjisName, body: "sjis", nonUTF8: true},
	})
	dir2 := filepath.Join(t.TempDir(), "sjis")
	if _, err := Extract(context.Background(), sjisZip, dir2, plenty); err != nil {
		t.Fatalf("sjis extract: %v", err)
	}
	wantSJIS := []string{"音楽/表紙と歌詞/01 のぶなが.flac"}
	if got := listRel(t, dir2); !slices.Equal(got, wantSJIS) {
		t.Fatalf("sjis files = %v, want %v", got, wantSJIS)
	}
}

func TestExtractSafeNamesAndJunkSkipped(t *testing.T) {
	z := makeZip(t, []zipEntry{
		{name: "../escape.flac", body: "bad"},
		{name: "a/../../escape2.flac", body: "bad"},
		{name: "bad\x00name.flac", body: "bad"},
		{name: "sym.flac", body: "/etc/passwd", mode: fs.ModeSymlink | 0o777},
		{name: "__MACOSX/Album/._01.flac", body: "junk"},
		{name: "Album/.DS_Store", body: "junk"},
		{name: "Album/Thumbs.db", body: "junk"},
		{name: "Album/desktop.ini", body: "junk"},
		{name: "Album/.hidden/01.flac", body: "junk"},
		{name: `C:\Album\.\01: Song*.flac`, body: "ok1"},
		{name: "/Album/CON/NUL.flac", body: "ok2"},
		{name: "Album/end.  /COM1.mp3", body: "ok3"},
		// undecodable bytes (0xff 0x98 is invalid in UTF-8 and every legacy encoding in encfix)
		{name: "Album/bad\xff\x98.flac", body: "ok4", nonUTF8: true},
	})
	dir := filepath.Join(t.TempDir(), "safe")
	if _, err := Extract(context.Background(), z, dir, plenty); err != nil {
		t.Fatalf("extract: %v", err)
	}
	want := []string{
		"Album/01： Song＊.flac",
		"Album/_CON/_NUL.flac",
		"Album/bad__.flac",
		"Album/end/_COM1.mp3",
	}
	if got := listRel(t, dir); !slices.Equal(got, want) {
		t.Fatalf("got = %v\nwant = %v", got, want)
	}
}

func TestExtractCollisions(t *testing.T) {
	z := makeZip(t, []zipEntry{
		{name: "Album/Track.flac", body: "one"},
		{name: "album/track.flac", body: "two"},
		{name: "Album/a:b.flac", body: "three"},
		{name: "Album/a：b.flac", body: "four"},
	})
	dir := filepath.Join(t.TempDir(), "col")
	if _, err := Extract(context.Background(), z, dir, plenty); err != nil {
		t.Fatalf("extract: %v", err)
	}
	want := []string{
		"Album/Track.flac",
		"Album/a：b (2).flac",
		"Album/a：b.flac",
		"Album/track (2).flac",
	}
	if got := listRel(t, dir); !slices.Equal(got, want) {
		t.Fatalf("got = %v\nwant = %v", got, want)
	}
}

func TestExtractEncryptedBrokenAndCleanup(t *testing.T) {
	// encrypted entry (flag bit 0 set in raw zip bytes)
	rawZip := makeZip(t, []zipEntry{{name: "a.flac", body: "secret"}})
	b, err := os.ReadFile(rawZip)
	if err != nil {
		t.Fatal(err)
	}
	// set general purpose bit 0 in local header (offset 6) and central directory
	encBytes := bytes.Clone(b)
	encBytes[6] |= 0x01
	if idx := bytes.Index(encBytes, []byte("PK\x01\x02")); idx >= 0 {
		encBytes[idx+8] |= 0x01
	}
	encPath := filepath.Join(t.TempDir(), "enc.zip")
	os.WriteFile(encPath, encBytes, 0o644)

	encDir := filepath.Join(t.TempDir(), "enc")
	if _, err := Extract(context.Background(), encPath, encDir, plenty); !errors.Is(err, ErrEncrypted) {
		t.Fatalf("encrypted: got %v, want ErrEncrypted", err)
	}
	if _, err := os.Stat(encDir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("encDir still exists: %v", err)
	}

	// corrupt CRC: flip a bit in the central directory CRC32 and local header CRC32
	badCRC := bytes.Clone(b)
	badCRC[14] ^= 0xff
	if idx := bytes.Index(badCRC, []byte("PK\x01\x02")); idx >= 0 {
		badCRC[idx+16] ^= 0xff
	}
	crcPath := filepath.Join(t.TempDir(), "crc.zip")
	os.WriteFile(crcPath, badCRC, 0o644)
	crcDir := filepath.Join(t.TempDir(), "crc")
	if _, err := Extract(context.Background(), crcPath, crcDir, plenty); !errors.Is(err, ErrBroken) {
		t.Fatalf("bad crc: got %v, want ErrBroken", err)
	}
	if _, err := os.Stat(crcDir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("crcDir was not removed after error: %v", err)
	}

	// not a zip at all
	notZip := filepath.Join(t.TempDir(), "garbage.zip")
	os.WriteFile(notZip, []byte("not a zip"), 0o644)
	notDir := filepath.Join(t.TempDir(), "notzip")
	if _, err := Extract(context.Background(), notZip, notDir, plenty); !errors.Is(err, ErrBroken) {
		t.Fatalf("not zip: got %v, want ErrBroken", err)
	}

	// pre-existing destination must fail and must NOT be removed
	existing := t.TempDir()
	os.WriteFile(filepath.Join(existing, "keep.txt"), []byte("keep"), 0o644)
	if _, err := Extract(context.Background(), rawZip, existing, plenty); !errors.Is(err, fs.ErrExist) {
		t.Fatalf("existing dir: got %v, want ErrExist", err)
	}
	if _, err := os.Stat(filepath.Join(existing, "keep.txt")); err != nil {
		t.Fatalf("existing dir was modified: %v", err)
	}
}

func TestExtractLimits(t *testing.T) {
	z := makeZip(t, []zipEntry{
		{name: "Album/01.mp3", body: "12345678"},
		{name: "Album/setup.exe", body: "not wanted, whatever its size"},
		{name: "Album/cover.jpg", body: "1234"},
	})
	ctx := context.Background()
	keep := func(name string) bool { return filepath.Ext(name) != ".exe" }
	full := errors.New("no room")
	for name, c := range map[string]struct {
		lim  Limits
		want error
	}{
		"bytes":      {Limits{Files: 10, Bytes: 11, Keep: keep}, ErrTooLarge},
		"none left":  {Limits{Files: 10, Bytes: 0, Keep: keep}, ErrTooLarge},
		"files":      {Limits{Files: 2, Bytes: 100, Keep: keep}, ErrTooLarge},
		"no room":    {Limits{Files: 10, Bytes: 100, Keep: keep, Room: func(int64) error { return full }}, full},
		"just right": {Limits{Files: 3, Bytes: 12, Keep: keep}, nil},
	} {
		dir := filepath.Join(t.TempDir(), "out")
		got, err := Extract(ctx, z, dir, c.lim)
		if !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
		if c.want != nil {
			if _, err := os.Stat(dir); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("%s: something was written: %v", name, err)
			}
			continue
		}
		if got.Files != 2 || got.Bytes != 12 || !slices.Equal(got.Left, []string{"Album/setup.exe"}) {
			t.Errorf("%s: got %+v", name, got)
		}
		if l := listRel(t, dir); !slices.Equal(l, []string{"Album/01.mp3", "Album/cover.jpg"}) {
			t.Errorf("%s: files %v", name, l)
		}
	}
}

// The disk may fill up while a large file is written.
func TestExtractAsksForRoomAgain(t *testing.T) {
	const size = 3 * roomStep
	p := filepath.Join(t.TempDir(), "zeros.zip")
	f, err := os.Create(p)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, _ := zw.Create("01.wav")
	zeros := make([]byte, 1<<20)
	for range size >> 20 {
		if _, err := w.Write(zeros); err != nil {
			t.Fatal(err)
		}
	}
	if err := errors.Join(zw.Close(), f.Close()); err != nil {
		t.Fatal(err)
	}

	full := errors.New("no room")
	var asked []int64
	dir := filepath.Join(t.TempDir(), "out")
	_, err = Extract(context.Background(), p, dir, Limits{Files: 1, Bytes: size, Room: func(need int64) error {
		if asked = append(asked, need); len(asked) == 3 {
			return full
		}
		return nil
	}})
	if !errors.Is(err, full) || !slices.Equal(asked, []int64{size, size - roomStep, size - 2*roomStep}) {
		t.Fatalf("err %v, asked for %v", err, asked)
	}
	if _, err := os.Stat(dir); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("what was written is still there: %v", err)
	}
}
