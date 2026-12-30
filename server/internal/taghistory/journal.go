package taghistory

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
)

// A save changes many files, one after the other, and Liner may be stopped
// between any two of them. So what a step is about to do is written to a
// journal before it is done, and a journal that is still there when Liner
// starts becomes an entry like any other (Recover): what was done can be undone.
//
// The journal is a file of JSON lines: the entry without its steps, then one
// line before each step and one after it.

const journalExt = ".journal"

// Step is one change to the music folder; one of its fields is set.
type Step struct {
	File    *FileChange `json:"file,omitempty"` // After is known only once it is done
	Move    *Move       `json:"move,omitempty"`
	Picture *Picture    `json:"picture,omitempty"`
	Added   *Added      `json:"added,omitempty"`
}

type journalLine struct {
	Entry *Entry `json:"entry,omitempty"`
	Do    *Step  `json:"do,omitempty"`
	// Done ends the step before it; it holds the step as it turned out.
	Done *Step `json:"done,omitempty"`
	// Failed: the step before it was not done.
	Failed bool `json:"failed,omitempty"`
}

// Journal is an entry in the making.
type Journal struct {
	store *Store
	e     *Entry
	f     *os.File
}

// Begin starts the journal of e, which must have no steps yet.
func (s *Store) Begin(e *Entry) (*Journal, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e.ID == "" {
		e.ID = NewID(e.Time)
	}
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(s.journal(e.ID), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return nil, err
	}
	j := &Journal{store: s, e: e, f: f}
	if err := j.put(journalLine{Entry: e}, true); err != nil {
		f.Close()
		os.Remove(f.Name())
		return nil, err
	}
	syncDir(s.dir)
	return j, nil
}

func (s *Store) journal(id string) string { return filepath.Join(s.dir, id+journalExt) }

func (j *Journal) put(l journalLine, sync bool) error {
	b, err := json.Marshal(l)
	if err != nil {
		return err
	}
	if _, err := j.f.Write(append(b, '\n')); err != nil {
		return err
	}
	if sync {
		return j.f.Sync()
	}
	return nil
}

// Do runs one step and adds it to the entry. The step is on the disk before
// do is called, which may complete it (FileChange.After). When it cannot be
// written, nothing is done.
func (j *Journal) Do(st Step, do func() error) error {
	if err := j.put(journalLine{Do: &st}, true); err != nil {
		return err
	}
	if j.store.OnStep != nil {
		j.store.OnStep()
	}
	err := do()
	if j.store.OnStep != nil {
		j.store.OnStep()
	}
	if err != nil {
		_ = j.put(journalLine{Failed: true}, false)
		return err
	}
	j.e.add(st)
	// the step is done: without this line, Recover looks at the file
	if err := j.put(journalLine{Done: &st}, false); err != nil {
		log.Printf("tag history: journal %s: %v", j.e.ID, err)
	}
	return nil
}

// End turns the journal into an entry, or into nothing if there was no step.
func (j *Journal) End() error {
	err := j.f.Close()
	if !j.e.empty() {
		err = j.store.Add(j.e)
	}
	if err != nil {
		return err // the journal stays, for Recover
	}
	return os.Remove(j.store.journal(j.e.ID))
}

func (e *Entry) add(st Step) {
	switch {
	case st.File != nil:
		e.Files = append(e.Files, *st.File)
	case st.Move != nil:
		e.Moves = append(e.Moves, *st.Move)
	case st.Picture != nil:
		e.Pictures = append(e.Pictures, *st.Picture)
	case st.Added != nil:
		e.Added = append(e.Added, *st.Added)
	}
}

func (e *Entry) empty() bool {
	return len(e.Files)+len(e.Moves)+len(e.Pictures)+len(e.Added) == 0
}

// Recover makes entries of the journals that Liner left when it was stopped,
// and returns them. For a step that may or may not have been done, happened
// looks at the files; it completes the step. Call it before the first save.
func (s *Store) Recover(happened func(*Step) bool) ([]*Entry, error) {
	names, err := filepath.Glob(filepath.Join(s.dir, "*"+journalExt))
	if err != nil {
		return nil, err
	}
	var out []*Entry
	var errs []error
	for _, name := range names {
		e, err := readJournal(name, happened)
		if err == nil && e != nil {
			// it may have been stopped after the entry was written
			if _, there := s.Get(strings.TrimSuffix(filepath.Base(name), journalExt)); there != nil {
				if err = s.Add(e); err == nil {
					out = append(out, e)
				}
			}
		}
		if err != nil {
			errs = append(errs, err)
			continue
		}
		if err := os.Remove(name); err != nil {
			errs = append(errs, err)
		}
	}
	return out, errors.Join(errs...)
}

// readJournal returns the entry of a journal, nil if no step was done.
func readJournal(name string, happened func(*Step) bool) (*Entry, error) {
	f, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var e *Entry
	var open *Step
	r := bufio.NewReader(f)
	for {
		line, err := r.ReadBytes('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return nil, err
		}
		var l journalLine
		// the last line may be cut off: what it says had not begun, or is
		// found out below
		if len(bytes.TrimSpace(line)) == 0 || json.Unmarshal(line, &l) != nil {
			break
		}
		switch {
		case l.Entry != nil:
			e = l.Entry
		case e == nil:
			return nil, nil
		case l.Do != nil:
			// a step whose end could not be written
			if open != nil && happened(open) {
				e.add(*open)
			}
			open = l.Do
		case l.Done != nil:
			e.add(*l.Done)
			open = nil
		case l.Failed:
			open = nil
		}
		if err != nil {
			break
		}
	}
	if e == nil {
		return nil, nil
	}
	if open != nil && happened(open) {
		e.add(*open)
	}
	if e.empty() {
		return nil, nil
	}
	return e, nil
}

// syncDir makes a new file's name last through a power cut, where the system
// can do that.
func syncDir(dir string) {
	if d, err := os.Open(dir); err == nil {
		_ = d.Sync()
		d.Close()
	}
}
