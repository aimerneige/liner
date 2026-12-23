package tagfile

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFileOpsStayInside(t *testing.T) {
	root, outside := t.TempDir(), t.TempDir()
	os.MkdirAll(filepath.Join(root, "a"), 0o755)
	os.WriteFile(filepath.Join(root, "a", "x.txt"), []byte("x"), 0o644)
	os.WriteFile(filepath.Join(root, "a", "y.txt"), []byte("y"), 0o644)
	os.Symlink(outside, filepath.Join(root, "out"))
	os.Symlink(filepath.Join(outside, "f.txt"), filepath.Join(root, "a", "link.txt"))
	l, err := New(root)
	if err != nil {
		t.Fatal(err)
	}

	if err := l.Put("out/evil.txt", []byte("no")); !errors.Is(err, ErrOutside) {
		t.Fatalf("put through a link out: %v", err)
	}
	if err := l.Put("a/link.txt", []byte("no")); err == nil {
		t.Fatal("put over a link")
	}
	if _, err := os.Stat(filepath.Join(outside, "f.txt")); err == nil {
		t.Fatal("wrote outside the root")
	}
	if err := l.Move("a/x.txt", "out/x.txt"); !errors.Is(err, ErrOutside) {
		t.Fatalf("move out: %v", err)
	}
	if err := l.Move("a/x.txt", "a/y.txt"); !errors.Is(err, ErrExists) {
		t.Fatalf("move over a file: %v", err)
	}
	if err := l.Move("a", "a/b"); !errors.Is(err, ErrBadDir) {
		t.Fatalf("move into itself: %v", err)
	}
	if err := l.Move("", "z"); err == nil {
		t.Fatal("moved the root")
	}

	// a move makes the folders it needs and leaves no empty ones behind
	if err := l.Move("a/x.txt", "b/c/x.txt"); err != nil {
		t.Fatal(err)
	}
	if err := l.Move("a/y.txt", "b/y.txt"); err != nil {
		t.Fatal(err)
	}
	os.Remove(filepath.Join(root, "a", "link.txt"))
	if err := l.Move("b", "d"); err != nil {
		t.Fatal(err)
	}
	if !l.Exists("d/c/x.txt") || l.Exists("b") {
		t.Fatal("folder not moved")
	}
	if err := l.Remove("d/c/x.txt"); err != nil || l.Exists("d/c") || !l.Exists("d/y.txt") {
		t.Fatalf("remove: %v", err)
	}
	if err := l.Put("d/Scans/p.jpg", []byte("p")); err != nil {
		t.Fatal(err)
	}
	if b, _ := l.ReadFile("d/Scans/p.jpg"); string(b) != "p" {
		t.Fatalf("read back %q", b)
	}
	if err := l.Put("d/song.flac", []byte("p")); err == nil {
		t.Fatal("put wrote an audio file")
	}
}

func TestAdd(t *testing.T) {
	root, outside := t.TempDir(), t.TempDir()
	os.Symlink(outside, filepath.Join(root, "out"))
	l, err := New(root)
	if err != nil {
		t.Fatal(err)
	}

	src := filepath.Join(outside, "track.mp3")
	wantBytes := []byte("audio-bytes")
	if err := os.WriteFile(src, wantBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	mtime := time.Date(2020, 5, 6, 7, 8, 9, 0, time.UTC)
	if err := os.Chtimes(src, mtime, mtime); err != nil {
		t.Fatal(err)
	}

	// copies audio files, creates folders, keeps mtime and mode 0644, leaves src alone
	if err := l.Add("Artist/Album/01.mp3", src); err != nil {
		t.Fatalf("add: %v", err)
	}
	dst := filepath.Join(root, "Artist", "Album", "01.mp3")
	got, err := os.ReadFile(dst)
	if err != nil || string(got) != string(wantBytes) {
		t.Fatalf("read back: %q %v", got, err)
	}
	st, err := os.Stat(dst)
	if err != nil {
		t.Fatal(err)
	}
	if !st.ModTime().Equal(mtime) {
		t.Errorf("mtime = %v, want %v", st.ModTime(), mtime)
	}
	if st.Mode().Perm()&0o644 != 0o644 {
		t.Errorf("mode = %o", st.Mode().Perm())
	}
	if b, err := os.ReadFile(src); err != nil || string(b) != string(wantBytes) {
		t.Fatalf("src changed: %q %v", b, err)
	}

	// refuses to overwrite an existing file
	if err := l.Add("Artist/Album/01.mp3", src); !errors.Is(err, ErrExists) {
		t.Fatalf("add existing: %v", err)
	}

	// refuses paths outside the root (symlink or root itself)
	if err := l.Add("out/evil.mp3", src); !errors.Is(err, ErrOutside) {
		t.Fatalf("add through symlink: %v", err)
	}
	if err := l.Add("", src); !errors.Is(err, ErrOutside) {
		t.Fatalf("add at root: %v", err)
	}
	if _, err := os.Stat(filepath.Join(outside, "evil.mp3")); err == nil {
		t.Fatal("wrote outside root")
	}

	// failure leaves no temp files and no empty folders behind
	if err := l.Add("EmptyA/EmptyB/01.mp3", filepath.Join(outside, "missing.mp3")); err == nil {
		t.Fatal("add missing src succeeded")
	}
	if _, err := os.Stat(filepath.Join(root, "EmptyA")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("left empty dir after missing src: %v", err)
	}

	// passing a folder as src fails cleanly
	if err := l.Add("DirA/DirB/01.mp3", outside); err == nil {
		t.Fatal("add directory as src succeeded")
	}
	if _, err := os.Stat(filepath.Join(root, "DirA")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("left empty dir after dir src: %v", err)
	}

	// a file blocking a parent folder fails and leaves nothing behind
	os.WriteFile(filepath.Join(root, "blocker"), []byte("x"), 0o644)
	if err := l.Add("blocker/sub/01.mp3", src); err == nil {
		t.Fatal("add under file succeeded")
	}

	// no temporary copies anywhere under root
	filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err == nil && strings.HasPrefix(d.Name(), tmpPrefix) {
			t.Errorf("left temp file %s", p)
		}
		return nil
	})
}
