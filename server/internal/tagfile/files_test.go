package tagfile

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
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
