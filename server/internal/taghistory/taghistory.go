// Package history keeps every save as a JSON file holding each file's tags
// before and after, so any save can be undone.
package taghistory

import (
	"crypto/rand"
	"crypto/sha256"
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

// Move is a file or folder renamed, in the order the moves were made.
type Move struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// Added is a file written beside the music; Before is the blob of the file it
// replaced ("" if there was none).
type Added struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
	Before string `json:"before,omitempty"`
}

// Picture is an embedded cover changed; the blobs of the pictures before and
// after ("" for none).
type Picture struct {
	Path   string `json:"path"`
	Before string `json:"before,omitempty"`
	After  string `json:"after,omitempty"`
}

type Entry struct {
	ID string `json:"id"`
	// Kind is KindWriteback for an album's write-back, else a tag save.
	Kind     string       `json:"kind,omitempty"`
	Time     time.Time    `json:"time"`
	User     string       `json:"user"`
	Folder   string       `json:"folder"`
	Note     string       `json:"note,omitempty"`
	Files    []FileChange `json:"files"`
	UndoOf   string       `json:"undoOf,omitempty"`   // this entry undid that one
	UndoneBy string       `json:"undoneBy,omitempty"` // this entry was undone by that one

	// a write-back also moved files, embedded pictures and added files; Files
	// are named where they ended up. NavRoot is where Navidrome has the music
	// folder, to find the songs by their paths.
	Moves    []Move    `json:"moves,omitempty"`
	Pictures []Picture `json:"pictures,omitempty"`
	Added    []Added   `json:"added,omitempty"`
	NavRoot  string    `json:"navRoot,omitempty"`
}

const KindWriteback = "writeback"

// Summary is an Entry without the tag maps, for listing.
type Summary struct {
	ID       string    `json:"id"`
	Time     time.Time `json:"time"`
	User     string    `json:"user"`
	Folder   string    `json:"folder"`
	Note     string    `json:"note,omitempty"`
	Count    int       `json:"count"`
	Kind     string    `json:"kind,omitempty"`
	UndoOf   string    `json:"undoOf,omitempty"`
	UndoneBy string    `json:"undoneBy,omitempty"`
}

var ErrNotFound = errors.New("history entry not found")

type Store struct {
	dir string
	mu  sync.Mutex
	// OnStep is for tests: called right before and after each step of a journal.
	OnStep func()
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
	return writeFile(s.file(e.ID), b)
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
			Count: max(len(e.Files), len(e.Moves)+len(e.Added)), Kind: e.Kind, UndoOf: e.UndoOf, UndoneBy: e.UndoneBy})
		if limit > 0 && len(out) >= limit {
			break
		}
	}
	return out, nil
}

// PutBlob keeps bytes an entry may need to restore (a picture, a file it
// replaced) and names them by their SHA-256.
func (s *Store) PutBlob(data []byte) (string, error) {
	sum := sha256.Sum256(data)
	name := hex.EncodeToString(sum[:])
	dir := filepath.Join(s.dir, "blobs")
	p := filepath.Join(dir, name)
	if _, err := os.Stat(p); err == nil {
		return name, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	return name, writeFile(p, data)
}

// writeFile puts data at p, whole or not at all, and on the disk: the music
// files are changed next.
func writeFile(p string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(p), ".tmp-*")
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	if err == nil {
		err = f.Chmod(0o644)
	}
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(f.Name(), p)
	}
	if err != nil {
		os.Remove(f.Name())
		return err
	}
	syncDir(filepath.Dir(p))
	return nil
}

func (s *Store) Blob(name string) ([]byte, error) {
	if len(name) != 64 || strings.Trim(name, "0123456789abcdef") != "" {
		return nil, ErrNotFound
	}
	return os.ReadFile(filepath.Join(s.dir, "blobs", name))
}
