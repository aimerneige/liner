package taghistory

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func begin(t *testing.T, s *Store) (*Entry, *Journal) {
	t.Helper()
	e := &Entry{Time: time.Now().UTC().Truncate(time.Second), User: "ann", Folder: "A", NavRoot: "/music/"}
	j, err := s.Begin(e)
	if err != nil {
		t.Fatal(err)
	}
	return e, j
}

func tagStep(p string) Step {
	return Step{File: &FileChange{Path: p, Before: map[string][]string{"TITLE": {"old"}}}}
}

func never(t *testing.T) func(*Step) bool {
	return func(st *Step) bool { t.Errorf("asked about %+v", st); return false }
}

func TestJournalBecomesAnEntry(t *testing.T) {
	s, dir := open(t)
	e, j := begin(t, s)
	st := tagStep("A/1.flac")
	if err := j.Do(st, func() error { st.File.After = map[string][]string{"TITLE": {"new"}}; return nil }); err != nil {
		t.Fatal(err)
	}
	no := errors.New("no")
	if err := j.Do(tagStep("A/2.flac"), func() error { return no }); err != no {
		t.Fatal(err)
	}
	if err := j.Do(Step{Move: &Move{"A/1.flac", "A/one.flac"}}, func() error { return nil }); err != nil {
		t.Fatal(err)
	}
	if err := j.End(); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(e.ID)
	if err != nil || len(got.Files) != 1 || got.Files[0].After["TITLE"][0] != "new" || len(got.Moves) != 1 {
		t.Fatalf("%+v, %v", got, err)
	}
	if left, _ := filepath.Glob(filepath.Join(dir, "*"+journalExt)); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	if list, err := s.Recover(never(t)); err != nil || len(list) != 0 {
		t.Errorf("%v, %v", list, err)
	}
}

func TestNothingDoneIsNoEntry(t *testing.T) {
	s, dir := open(t)
	_, j := begin(t, s)
	_ = j.Do(tagStep("A/1.flac"), func() error { return errors.New("no") })
	if err := j.End(); err != nil {
		t.Fatal(err)
	}
	if files, _ := os.ReadDir(dir); len(files) != 0 {
		t.Errorf("%v", files)
	}
}

// Liner is stopped in the third step, having done one and failed at one.
func TestRecover(t *testing.T) {
	for _, done := range []bool{true, false} {
		s, dir := open(t)
		e, j := begin(t, s)
		first := tagStep("A/1.flac")
		_ = j.Do(first, func() error { first.File.After = map[string][]string{"TITLE": {"new"}}; return nil })
		_ = j.Do(tagStep("A/2.flac"), func() error { return errors.New("no") })
		_ = j.Do(tagStep("A/3.flac"), func() error {
			// what is on the disk at this moment is what a power cut leaves
			again, err := Open(dir)
			if err != nil {
				t.Fatal(err)
			}
			list, err := again.Recover(func(st *Step) bool {
				if st.File.Path != "A/3.flac" {
					t.Errorf("asked about %s", st.File.Path)
				}
				st.File.After = map[string][]string{"TITLE": {"third"}}
				return done
			})
			if err != nil || len(list) != 1 || list[0].ID != e.ID || list[0].NavRoot != "/music/" || list[0].User != "ann" {
				t.Fatalf("%+v, %v", list, err)
			}
			got, err := again.Get(e.ID)
			if err != nil {
				t.Fatal(err)
			}
			paths := []string{}
			for _, f := range got.Files {
				paths = append(paths, f.Path+"="+f.After["TITLE"][0])
			}
			want := []string{"A/1.flac=new"}
			if done {
				want = append(want, "A/3.flac=third")
			}
			if !reflect.DeepEqual(paths, want) {
				t.Errorf("done %v: %v, want %v", done, paths, want)
			}
			if list, err := again.Recover(never(t)); err != nil || len(list) != 0 {
				t.Errorf("a second time: %v, %v", list, err)
			}
			return nil
		})
	}
}

// The end of a journal may be missing.
func TestRecoverCutOffJournal(t *testing.T) {
	s, dir := open(t)
	e, j := begin(t, s)
	_ = j.Do(Step{Move: &Move{"A", "B"}}, func() error { return nil })
	_ = j.Do(Step{Move: &Move{"B", "C"}}, func() error { return nil })
	name := s.journal(e.ID)
	whole, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	for n := range len(whole) + 1 {
		if err := os.WriteFile(name, whole[:n], 0o644); err != nil {
			t.Fatal(err)
		}
		os.Remove(filepath.Join(dir, e.ID+".json"))
		list, err := s.Recover(func(*Step) bool { return true })
		if err != nil {
			t.Fatalf("cut at %d: %v", n, err)
		}
		// as many moves as there are whole lines saying they were to be done
		steps, end := 0, 0
		for l := range strings.Lines(string(whole)) {
			end += len(l)
			if strings.HasPrefix(l, `{"do"`) && n >= end-1 { // the line break may be missing
				steps++
			}
		}
		got := 0
		if len(list) == 1 {
			got = len(list[0].Moves)
		}
		if got != steps {
			t.Fatalf("cut at %d: %d moves, want %d", n, got, steps)
		}
	}
}
