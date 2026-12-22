package tagfile

import (
	"io"
	"os"
	"path/filepath"
	"testing"

	"go.senan.xyz/taglib"
)

func fixture(t *testing.T) (*Library, string) {
	t.Helper()
	root := t.TempDir()
	album := filepath.Join(root, "Album")
	if err := os.MkdirAll(filepath.Join(album, "Sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	for i, n := range []string{"eg.wav", "eg.flac", "eg.mp3"} {
		in, err := os.Open(filepath.Join("testdata", n))
		if err != nil {
			t.Fatal(err)
		}
		dst := filepath.Join(album, []string{"10 - c.wav", "2 - b.flac", "1 - a.mp3"}[i])
		out, _ := os.Create(dst)
		io.Copy(out, in)
		in.Close()
		out.Close()
	}
	os.WriteFile(filepath.Join(album, "cover.jpg"), []byte("x"), 0o644)
	l, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	return l, root
}

func TestListNaturalOrder(t *testing.T) {
	l, _ := fixture(t)
	ls, err := l.List("Album")
	if err != nil {
		t.Fatal(err)
	}
	if len(ls.Dirs) != 1 || ls.Dirs[0].Path != "Album/Sub" {
		t.Fatalf("dirs = %+v", ls.Dirs)
	}
	var names []string
	for _, f := range ls.Files {
		names = append(names, f.Name)
		if f.Error != "" || f.Duration <= 0 {
			t.Errorf("%s: err=%q duration=%v", f.Name, f.Error, f.Duration)
		}
	}
	want := []string{"1 - a.mp3", "2 - b.flac", "10 - c.wav"}
	for i := range want {
		if names[i] != want[i] {
			t.Fatalf("order = %v", names)
		}
	}
}

func TestPathsStayInside(t *testing.T) {
	l, root := fixture(t)
	outside := filepath.Join(filepath.Dir(root), "secret.flac")
	os.WriteFile(outside, []byte("x"), 0o644)
	defer os.Remove(outside)
	os.Symlink(outside, filepath.Join(root, "Album", "link.flac"))
	for _, p := range []string{"../secret.flac", "Album/../../secret.flac", "Album/link.flac"} {
		if _, _, err := l.Write(Change{Path: p, Tags: map[string][]string{"TITLE": {"x"}}}); err == nil {
			t.Errorf("%s: write allowed", p)
		}
	}
	if Clean("../../a/./b") != "a/b" {
		t.Error(Clean("../../a/./b"))
	}
}

func TestWriteKeepsAudioAndOtherTags(t *testing.T) {
	l, root := fixture(t)
	for _, name := range []string{"10 - c.wav", "2 - b.flac", "1 - a.mp3"} {
		p := "Album/" + name
		full := filepath.Join(root, "Album", name)
		if err := taglib.WriteTags(full, map[string][]string{"GENRE": {"Vocal"}, "TITLE": {"×Ê«×«ê«ó"}}, taglib.Clear); err != nil {
			t.Fatal(err)
		}
		props0, _ := taglib.ReadProperties(full)
		before, after, err := l.Write(Change{Path: p, Tags: map[string][]string{
			"title": {"栗プリン"}, "ALBUMARTIST": {"Various Artists"}, "COMPILATION": {"1"},
		}})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if before.Tags["TITLE"][0] != "×Ê«×«ê«ó" {
			t.Errorf("%s before = %v", name, before.Tags)
		}
		if after.Tags["TITLE"][0] != "栗プリン" || after.Tags["ALBUMARTIST"][0] != "Various Artists" || after.Tags["GENRE"][0] != "Vocal" {
			t.Errorf("%s after = %v", name, after.Tags)
		}
		props1, _ := taglib.ReadProperties(full)
		if props0.Length != props1.Length || props0.SampleRate != props1.SampleRate {
			t.Errorf("%s audio changed", name)
		}
		// delete a tag
		_, after, err = l.Write(Change{Path: p, Tags: map[string][]string{"COMPILATION": {}}})
		if err != nil || after.Tags["COMPILATION"] != nil || after.Tags["TITLE"][0] != "栗プリン" {
			t.Errorf("%s delete: %v %v", name, err, after.Tags)
		}
	}
	left, _ := filepath.Glob(filepath.Join(root, "Album", ".liner-tags-*"))
	if len(left) != 0 {
		t.Errorf("temp files left: %v", left)
	}
}

func TestWalk(t *testing.T) {
	l, _ := fixture(t)
	got := map[string]int{}
	l.Walk(func(rel string, n int) bool { got[rel] = n; return true })
	if got["Album"] != 3 || got["Album/Sub"] != 0 || len(got) != 2 {
		t.Fatalf("walk = %v", got)
	}
}

func TestLocate(t *testing.T) {
	root := t.TempDir()
	os.MkdirAll(filepath.Join(root, "Artist", "Album", "CD1"), 0o755)
	os.WriteFile(filepath.Join(root, "Artist", "Album", "CD1", "01.flac"), []byte("x"), 0o644)
	os.WriteFile(filepath.Join(root, "top.mp3"), []byte("x"), 0o644)
	l, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	for in, want := range map[string]string{
		"/music/Artist/Album/CD1/01.flac":   "Artist/Album/CD1/01.flac",
		`D:\Music\Artist\Album\CD1\01.flac`: "Artist/Album/CD1/01.flac",
		"Artist/Album/CD1/01.flac":          "Artist/Album/CD1/01.flac",
		"/srv/top.mp3":                      "top.mp3",
		"/music/Artist/Album/CD1/02.flac":   "",
		"/music/Artist/Album/CD1":           "",
		"":                                  "",
	} {
		got, ok := l.Locate(in)
		if got != want || ok != (want != "") {
			t.Errorf("Locate(%q) = %q, %v; want %q", in, got, ok, want)
		}
	}
}

func TestMadeUp(t *testing.T) {
	for in, want := range map[string]bool{
		"Artist/Album/01 - One.flac":  true,
		"/music/Artist/Album/01.flac": false,
		`D:\Music\Album\01.flac`:      false,
		`\\nas\music\01.flac`:         false,
		"":                            false,
	} {
		if got := MadeUp(in); got != want {
			t.Errorf("MadeUp(%q) = %v", in, got)
		}
	}
}
