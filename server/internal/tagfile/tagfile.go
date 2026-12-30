// Package tagfile lists folders under the music root and reads and writes
// the tags of the audio files in them. Only tags change: a write goes to a
// copy of the file next to it, the copy is checked to still hold the same
// audio, and it then replaces the original in one rename.
package tagfile

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"go.senan.xyz/taglib"
)

// AudioExts are the file types listed as audio (all readable by TagLib).
var AudioExts = map[string]bool{
	".flac": true, ".mp3": true, ".m4a": true, ".m4b": true, ".mp4": true, ".aac": true,
	".ogg": true, ".oga": true, ".opus": true, ".spx": true, ".wav": true, ".aif": true,
	".aiff": true, ".aifc": true, ".wma": true, ".wv": true, ".ape": true, ".mpc": true,
	".tta": true, ".dsf": true,
}

// tmpPrefix starts the copy a write goes to. Leftovers with the older
// ".tagger-" prefix are cleaned up too.
const tmpPrefix = ".liner-tags-"

var tmpPrefixes = []string{tmpPrefix, ".tagger-"}

var (
	ErrNotFound = errors.New("not found")
	ErrOutside  = errors.New("path is outside the music folder")
	ErrNotAudio = errors.New("not an audio file")
	ErrChanged  = errors.New("the audio changed while writing tags; the file was left untouched")
	ErrInUse    = errors.New("the file is in use by another program")
	ErrTagName  = errors.New("invalid tag name")
)

type Library struct {
	root string
	mu   sync.Mutex // one write at a time
}

func New(root string) (*Library, error) {
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	if real, err := filepath.EvalSymlinks(abs); err == nil {
		abs = real
	}
	st, err := os.Stat(abs)
	if err != nil {
		return nil, err
	}
	if !st.IsDir() {
		return nil, fmt.Errorf("%s is not a folder", abs)
	}
	return &Library{root: abs}, nil
}

func (l *Library) Root() string { return l.root }

// Clean normalises a path relative to the music root ("" is the root).
func Clean(rel string) string {
	c := path.Clean("/" + strings.ReplaceAll(rel, "\\", "/"))
	return strings.TrimPrefix(c, "/")
}

// resolve maps a relative path to an absolute one inside the root,
// following symlinks and refusing anything that leaves the root.
func (l *Library) resolve(rel string) (string, error) {
	full := filepath.Join(l.root, filepath.FromSlash(Clean(rel)))
	real, err := filepath.EvalSymlinks(full)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return "", ErrNotFound
		}
		return "", err
	}
	if real != l.root && !strings.HasPrefix(real, l.root+string(filepath.Separator)) {
		return "", ErrOutside
	}
	return real, nil
}

type Dir struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

type File struct {
	Name       string              `json:"name"`
	Path       string              `json:"path"`
	Size       int64               `json:"size"`
	ModTime    time.Time           `json:"modTime"`
	Format     string              `json:"format"`
	Duration   float64             `json:"duration"`
	Bitrate    uint                `json:"bitrate"`
	SampleRate uint                `json:"sampleRate"`
	Channels   uint                `json:"channels"`
	BitDepth   uint                `json:"bitDepth"`
	Images     int                 `json:"images"`
	Tags       map[string][]string `json:"tags"`
	Error      string              `json:"error,omitempty"`
}

type Listing struct {
	Path  string `json:"path"`
	Dirs  []Dir  `json:"dirs"`
	Files []File `json:"files"`
}

func IsAudio(name string) bool {
	return AudioExts[strings.ToLower(filepath.Ext(name))] && !strings.HasPrefix(name, ".")
}

// List returns the sub-folders and audio files of a folder, with tags.
func (l *Library) List(rel string) (*Listing, error) {
	rel = Clean(rel)
	full, err := l.resolve(rel)
	if err != nil {
		return nil, err
	}
	ents, err := os.ReadDir(full)
	if err != nil {
		return nil, err
	}
	out := &Listing{Path: rel, Dirs: []Dir{}, Files: []File{}}
	var names []string
	for _, e := range ents {
		name := e.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		isDir := e.IsDir()
		if e.Type()&fs.ModeSymlink != 0 {
			if st, err := os.Stat(filepath.Join(full, name)); err == nil {
				isDir = st.IsDir()
			}
		}
		switch {
		case isDir:
			out.Dirs = append(out.Dirs, Dir{Name: name, Path: path.Join(rel, name)})
		case IsAudio(name):
			names = append(names, name)
		}
	}
	sort.Slice(out.Dirs, func(i, j int) bool { return natLess(out.Dirs[i].Name, out.Dirs[j].Name) })
	sort.Slice(names, func(i, j int) bool { return natLess(names[i], names[j]) })

	out.Files = make([]File, len(names))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)
	for i, n := range names {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			out.Files[i] = readFile(filepath.Join(full, n), path.Join(rel, n))
		}()
	}
	wg.Wait()
	return out, nil
}

// Locate finds a file that another program (Navidrome) names by its own
// path, absolute or not, whose music folder may be mounted elsewhere: the
// longest tail of that path that is an audio file here wins. It returns the
// path relative to the root.
func (l *Library) Locate(p string) (string, bool) {
	parts := strings.FieldsFunc(strings.ReplaceAll(p, "\\", "/"), func(r rune) bool { return r == '/' })
	if len(parts) > 0 && len(parts[0]) == 2 && parts[0][1] == ':' { // C:
		parts = parts[1:]
	}
	for i := range parts {
		rel := Clean(strings.Join(parts[i:], "/"))
		if rel == "" || !IsAudio(path.Base(rel)) {
			continue
		}
		full, err := l.resolve(rel)
		if err != nil {
			continue
		}
		if st, err := os.Stat(full); err == nil && st.Mode().IsRegular() {
			return rel, true
		}
	}
	return "", false
}

// MadeUp tells a path Navidrome made up from the tags (Artist/Album/01 -
// Title.flac) from a real one. It sends made-up paths unless the player's
// "Report Real Path" is on, and real paths are always absolute.
func MadeUp(p string) bool {
	p = strings.ReplaceAll(p, "\\", "/")
	if p == "" || strings.HasPrefix(p, "/") {
		return false
	}
	return !(len(p) >= 2 && p[1] == ':') // C:/...
}

// Read returns one audio file with its tags.
func (l *Library) Read(rel string) (File, error) {
	full, err := l.resolve(rel)
	if err != nil {
		return File{}, err
	}
	if !IsAudio(filepath.Base(full)) {
		return File{}, ErrNotAudio
	}
	f := readFile(full, Clean(rel))
	if f.Error != "" {
		return f, errors.New(f.Error)
	}
	return f, nil
}

// Image returns the first embedded picture of a file (nil if none).
func (l *Library) Image(rel string) ([]byte, error) {
	full, err := l.resolve(rel)
	if err != nil {
		return nil, err
	}
	if !IsAudio(filepath.Base(full)) {
		return nil, ErrNotAudio
	}
	return taglib.ReadImage(full)
}

func readFile(full, rel string) File {
	f := File{Name: path.Base(rel), Path: rel, Format: strings.TrimPrefix(strings.ToLower(filepath.Ext(full)), "."), Tags: map[string][]string{}}
	if st, err := os.Stat(full); err == nil {
		f.Size, f.ModTime = st.Size(), st.ModTime()
	}
	tags, err := taglib.ReadTags(full)
	if err != nil {
		f.Error = err.Error()
		return f
	}
	if tags != nil {
		f.Tags = tags
	}
	if p, err := taglib.ReadProperties(full); err == nil {
		f.Duration = p.Length.Seconds()
		f.Bitrate, f.SampleRate, f.Channels, f.BitDepth = p.BitRate, p.SampleRate, p.Channels, p.BitDepth
		f.Images = len(p.Images)
	}
	return f
}

// Change sets tags on one file. A key with an empty list removes that tag;
// keys not named keep their value unless Replace is set, in which case the
// file ends up with exactly Tags.
type Change struct {
	Path    string              `json:"path"`
	Tags    map[string][]string `json:"tags"`
	Replace bool                `json:"replace,omitempty"`
}

// Write applies a change and returns the tags before and after it.
func (l *Library) Write(c Change) (before, after File, err error) {
	return l.WriteWith(c, nil)
}

// WriteWith is Write for who has to know the tags before they are replaced:
// begin gets them, and calls write to do it. An error of begin is returned.
func (l *Library) WriteWith(c Change, begin func(before File, write func() (File, error)) error) (before, after File, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()

	full, err := l.resolve(c.Path)
	if err != nil {
		return before, after, err
	}
	if !IsAudio(filepath.Base(full)) {
		return before, after, ErrNotAudio
	}
	rel := Clean(c.Path)
	before = readFile(full, rel)
	if before.Error != "" {
		return before, after, errors.New(before.Error)
	}
	st, err := os.Stat(full)
	if err != nil {
		return before, after, err
	}
	props, err := taglib.ReadProperties(full)
	if err != nil {
		return before, after, err
	}

	tags := map[string][]string{}
	for k, v := range c.Tags {
		k = strings.ToUpper(strings.TrimSpace(k))
		if k == "" || strings.ContainsAny(k, "\t\v\n=") {
			return before, after, fmt.Errorf("%w %q", ErrTagName, k)
		}
		vals := []string{}
		for _, s := range v {
			if s = strings.TrimSpace(s); s != "" {
				vals = append(vals, strings.ReplaceAll(s, "\v", " "))
			}
		}
		tags[k] = vals
	}
	var opts taglib.WriteOption
	if c.Replace {
		opts = taglib.Clear
	}
	write := func() (File, error) {
		if err := rewrite(full, st.Mode().Perm(), props, func(tmp string) error {
			if err := taglib.WriteTags(tmp, tags, opts); err != nil {
				return fmt.Errorf("write tags: %w", err)
			}
			return nil
		}); err != nil {
			return after, err
		}
		after = readFile(full, rel)
		return after, nil
	}
	if begin != nil {
		err = begin(before, write)
	} else {
		_, err = write()
	}
	return before, after, err
}

// rewrite changes a copy beside the original (same filesystem, same
// extension so TagLib knows the format), checks that the copy still holds the
// same audio, and then swaps it in.
func rewrite(full string, perm fs.FileMode, props taglib.Properties, change func(tmp string) error) error {
	tmp := filepath.Join(filepath.Dir(full), tmpPrefix+randHex(6)+filepath.Ext(full))
	if err := copyFile(full, tmp, perm); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("copy: %w", err)
	}
	keep := false
	defer func() {
		if !keep {
			os.Remove(tmp)
		}
	}()
	if err := change(tmp); err != nil {
		return err
	}
	np, err := taglib.ReadProperties(tmp)
	if err != nil {
		return fmt.Errorf("read back: %w", err)
	}
	if np.Length != props.Length || np.SampleRate != props.SampleRate || np.Channels != props.Channels {
		return ErrChanged
	}
	if err := syncFile(tmp); err != nil {
		return err
	}
	if err := rename(tmp, full); err != nil {
		return err
	}
	keep = true
	return nil
}

// Walk calls fn for every folder under the root (relative paths), stopping
// early when fn returns false.
func (l *Library) Walk(fn func(rel string, audio int) bool) error {
	stop := errors.New("stop")
	err := filepath.WalkDir(l.root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if !d.IsDir() {
			return nil
		}
		if p != l.root && strings.HasPrefix(d.Name(), ".") {
			return filepath.SkipDir
		}
		rel, _ := filepath.Rel(l.root, p)
		if rel == "." {
			return nil
		}
		n := 0
		if ents, err := os.ReadDir(p); err == nil {
			for _, e := range ents {
				if !e.IsDir() && IsAudio(e.Name()) {
					n++
				}
			}
		}
		if !fn(filepath.ToSlash(rel), n) {
			return stop
		}
		return nil
	})
	if errors.Is(err, stop) {
		return nil
	}
	return err
}

// CleanTemp removes copies left behind by an interrupted write.
func (l *Library) CleanTemp() {
	_ = filepath.WalkDir(l.root, func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			for _, pre := range tmpPrefixes {
				if strings.HasPrefix(d.Name(), pre) {
					os.Remove(p)
				}
			}
		}
		return nil
	})
}

func copyFile(src, dst string, perm fs.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, perm)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

func syncFile(p string) error {
	f, err := os.OpenFile(p, os.O_RDWR, 0)
	if err != nil {
		return err
	}
	defer f.Close()
	return f.Sync()
}

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// natLess orders "2 - x" before "10 - x".
func natLess(a, b string) bool {
	ra, rb := []rune(strings.ToLower(a)), []rune(strings.ToLower(b))
	i, j := 0, 0
	for i < len(ra) && j < len(rb) {
		ca, cb := ra[i], rb[j]
		if isDigit(ca) && isDigit(cb) {
			si := i
			for i < len(ra) && isDigit(ra[i]) {
				i++
			}
			sj := j
			for j < len(rb) && isDigit(rb[j]) {
				j++
			}
			na := strings.TrimLeft(string(ra[si:i]), "0")
			nb := strings.TrimLeft(string(rb[sj:j]), "0")
			if len(na) != len(nb) {
				return len(na) < len(nb)
			}
			if na != nb {
				return na < nb
			}
			continue
		}
		if ca != cb {
			return ca < cb
		}
		i++
		j++
	}
	return len(ra)-i < len(rb)-j
}

func isDigit(r rune) bool { return r >= '0' && r <= '9' }
