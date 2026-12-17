// Package history keeps every save as a JSON file holding each file's tags
// before and after, so any save can be undone.
package taghistory

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

type FileChange struct {
	Path   string              `json:"path"`
	Before map[string][]string `json:"before"`
	After  map[string][]string `json:"after"`
}

type Entry struct {
	ID       string       `json:"id"`
	Time     time.Time    `json:"time"`
	User     string       `json:"user"`
	Folder   string       `json:"folder"`
	Note     string       `json:"note,omitempty"`
	Files    []FileChange `json:"files"`
	UndoOf   string       `json:"undoOf,omitempty"`   // this entry undid that one
	UndoneBy string       `json:"undoneBy,omitempty"` // this entry was undone by that one
}

// Summary is an Entry without the tag maps, for listing.
type Summary struct {
	ID       string    `json:"id"`
	Time     time.Time `json:"time"`
	User     string    `json:"user"`
	Folder   string    `json:"folder"`
	Note     string    `json:"note,omitempty"`
	Count    int       `json:"count"`
	UndoOf   string    `json:"undoOf,omitempty"`
	UndoneBy string    `json:"undoneBy,omitempty"`
}

var ErrNotFound = errors.New("history entry not found")

type Store struct {
	dir string
	mu  sync.Mutex
}

func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	return &Store{dir: dir}, nil
}

func (s *Store) file(id string) string { return filepath.Join(s.dir, id+".json") }

// NewID sorts by time.
func NewID(t time.Time) string {
	b := make([]byte, 3)
	_, _ = rand.Read(b)
	return t.UTC().Format("20060102T150405.000") + "-" + hex.EncodeToString(b)
}

func validID(id string) bool {
	if id == "" || strings.HasPrefix(id, ".") || strings.Contains(id, "..") {
		return false
	}
	for _, r := range id {
		if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r == '.' || r == '-') {
			return false
		}
	}
	return true
}

func (s *Store) Add(e *Entry) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e.ID == "" {
		e.ID = NewID(e.Time)
	}
	return s.write(e)
}

func (s *Store) write(e *Entry) error {
	b, err := json.Marshal(e)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(s.dir, 0o755); err != nil {
		return err
	}
	tmp := s.file(e.ID) + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.file(e.ID))
}

func (s *Store) Get(id string) (*Entry, error) {
	if !validID(id) {
		return nil, ErrNotFound
	}
	b, err := os.ReadFile(s.file(id))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var e Entry
	if err := json.Unmarshal(b, &e); err != nil {
		return nil, err
	}
	return &e, nil
}

// Update loads an entry, lets fn change it and saves it.
func (s *Store) Update(id string, fn func(*Entry)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	e, err := s.Get(id)
	if err != nil {
		return err
	}
	fn(e)
	return s.write(e)
}

// List returns the newest entries first; folder filters when not empty.
func (s *Store) List(folder string, limit int) ([]Summary, error) {
	names, err := filepath.Glob(filepath.Join(s.dir, "*.json"))
	if err != nil {
		return nil, err
	}
	sort.Sort(sort.Reverse(sort.StringSlice(names)))
	out := []Summary{}
	for _, n := range names {
		e, err := s.Get(strings.TrimSuffix(filepath.Base(n), ".json"))
		if err != nil {
			continue
		}
		if folder != "" && e.Folder != folder {
			continue
		}
		out = append(out, Summary{ID: e.ID, Time: e.Time, User: e.User, Folder: e.Folder, Note: e.Note,
			Count: len(e.Files), UndoOf: e.UndoOf, UndoneBy: e.UndoneBy})
		if limit > 0 && len(out) >= limit {
			break
		}
	}
	return out, nil
}
