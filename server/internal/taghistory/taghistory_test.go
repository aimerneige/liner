package taghistory

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func open(t *testing.T) (*Store, string) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "history")
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	return s, dir
}

func TestEntriesListNewestFirst(t *testing.T) {
	s, dir := open(t)
	at := time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)
	one := &Entry{Time: at, User: "ann", Folder: "A", Files: []FileChange{{Path: "A/1.flac",
		Before: map[string][]string{"TITLE": {"x"}}, After: map[string][]string{"TITLE": {"y"}}}}}
	two := &Entry{Time: at.Add(time.Second), Folder: "B", Kind: KindWriteback,
		Moves: []Move{{"B/1.flac", "C/1.flac"}, {"B", "C"}}, Added: []Added{{Path: "C/cover.jpg"}}, Files: []FileChange{{Path: "C/1.flac"}}}
	three := &Entry{Time: at.Add(2 * time.Second), Folder: "A"}
	for _, e := range []*Entry{two, three, one} { // whatever order they were written in
		if err := s.Add(e); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "99990101T000000.000-broken.json"), []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	ids := func(folder string, limit int) (out []string) {
		t.Helper()
		list, err := s.List(folder, limit)
		if err != nil {
			t.Fatal(err)
		}
		for _, x := range list {
			out = append(out, x.ID)
		}
		return out
	}
	if got := ids("", 0); !reflect.DeepEqual(got, []string{three.ID, two.ID, one.ID}) {
		t.Errorf("all: %v", got)
	}
	if got := ids("A", 0); !reflect.DeepEqual(got, []string{three.ID, one.ID}) {
		t.Errorf("one folder: %v", got)
	}
	if got := ids("A", 1); !reflect.DeepEqual(got, []string{three.ID}) {
		t.Errorf("limited: %v", got)
	}
	// a write-back counts what it moved and added
	if list, _ := s.List("B", 0); list[0].Count != 3 || list[0].Kind != KindWriteback {
		t.Errorf("%+v", list[0])
	}
	if got, err := s.Get(one.ID); err != nil || !reflect.DeepEqual(got, one) {
		t.Errorf("read back %+v, %v", got, err)
	}
}

func TestUpdate(t *testing.T) {
	s, _ := open(t)
	e := &Entry{Time: time.Now(), Folder: "A"}
	if err := s.Add(e); err != nil {
		t.Fatal(err)
	}
	if err := s.Update(e.ID, func(e *Entry) { e.UndoneBy = "later" }); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Get(e.ID); err != nil || got.UndoneBy != "later" || got.Folder != "A" {
		t.Errorf("%+v, %v", got, err)
	}
	if err := s.Update("20260101T000000.000-aaaaaa", func(*Entry) { t.Error("called") }); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown entry: %v", err)
	}
}

func TestIDsStayInsideTheFolder(t *testing.T) {
	s, dir := open(t)
	if err := os.WriteFile(filepath.Join(dir, "..", "secret.json"), []byte(`{"id":"secret"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"", "../secret", "..", ".hidden", "a/b", `a\b`, "é"} {
		if _, err := s.Get(id); !errors.Is(err, ErrNotFound) {
			t.Errorf("entry %q: %v", id, err)
		}
	}
	for _, name := range []string{"", "../../secret.json", "ABC"} {
		if _, err := s.Blob(name); !errors.Is(err, ErrNotFound) {
			t.Errorf("blob %q: %v", name, err)
		}
	}
}

func TestBlobs(t *testing.T) {
	s, dir := open(t)
	name, err := s.PutBlob([]byte("abc"))
	if err != nil || name != "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" {
		t.Fatalf("%q, %v", name, err)
	}
	if again, err := s.PutBlob([]byte("abc")); err != nil || again != name {
		t.Fatalf("%q, %v", again, err)
	}
	if data, err := s.Blob(name); err != nil || string(data) != "abc" {
		t.Errorf("%q, %v", data, err)
	}
	// blobs are no entries
	if list, err := s.List("", 0); err != nil || len(list) != 0 {
		t.Errorf("%+v, %v", list, err)
	}
	if files, _ := os.ReadDir(filepath.Join(dir, "blobs")); len(files) != 1 {
		t.Errorf("%d files", len(files))
	}
}
