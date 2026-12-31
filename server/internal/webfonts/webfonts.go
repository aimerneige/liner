// Package webfonts downloads the large lyric fonts, those for Chinese,
// Japanese and Korean, when an administrator asks for them. Together they are
// many times the size of Liner itself, so it ships without them; until a font
// is there, browsers show one of the system's.
//
// The files come from public mirrors of the npm registry. Each font is pinned
// to a version and a checksum (catalog.json, made by scripts/font-catalog.py),
// so it does not matter which mirror answers.
package webfonts

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var (
	// ErrUnreachable: no mirror gave a file.
	ErrUnreachable = errors.New("no font mirror could be reached")
	// ErrDamaged: the files are not the ones in the catalog.
	ErrDamaged = errors.New("the font files do not match their checksum")
	// ErrUnknown: the catalog has no such font.
	ErrUnknown = errors.New("no such font")
)

// Mirrors of the npm registry that serve single files.
var mirrors = []string{
	"https://cdn.jsdelivr.net/npm/{package}@{version}/{path}",
	"https://unpkg.com/{package}@{version}/{path}",
	"https://registry.npmmirror.com/{package}/{version}/files/{path}",
}

const (
	parallel    = 24 // small files: the time goes into waiting for each
	maxFile     = 16 << 20
	fileTimeout = 30 * time.Second
	tmpPrefix   = ".tmp-"
)

//go:embed catalog.json
var catalogJSON []byte

// Font is an entry of the catalog.
type Font struct {
	ID      string   `json:"id"`
	Family  string   `json:"family"`
	Package string   `json:"package"`
	Version string   `json:"version"`
	Sheets  []string `json:"sheets"`
	License string   `json:"license"`
	Size    int64    `json:"size"`
	SHA256  string   `json:"sha256"`
}

func (f Font) dir() string { return f.ID + "@" + f.Version }

// Item is a font as clients see it.
type Item struct {
	ID     string `json:"id"`
	Family string `json:"family"`
	Size   int64  `json:"size"`
	// Sheets are its stylesheets, "<folder>/<name>"; none until it is downloaded.
	Sheets []string `json:"sheets"`
}

// Job is the download in progress, or the last one.
type Job struct {
	Running bool `json:"running"`
	// Queue holds the ids still to come, the one being downloaded first.
	Queue []string `json:"queue"`
	// Loaded and Total count the bytes of all fonts of the job.
	Loaded int64 `json:"loaded"`
	Total  int64 `json:"total"`
	// Err is why it ended early.
	Err error `json:"-"`
}

// Store keeps downloaded fonts in a folder, each in "<id>@<version>".
type Store struct {
	root    string
	catalog []Font
	mirrors []string
	// mirror is the one that last worked.
	mirror atomic.Int32

	mu     sync.Mutex
	job    *Job
	cancel context.CancelFunc
}

// New keeps fonts in root. A mirror of one's own is asked before the public
// ones: a URL with {package}, {version} and {path}, or the part of one before
// "/<package>@<version>/<path>".
func New(root, mirror string) *Store {
	s := &Store{root: root, mirrors: mirrors}
	if err := json.Unmarshal(catalogJSON, &s.catalog); err != nil {
		panic(err) // built in
	}
	if mirror != "" {
		if !strings.Contains(mirror, "{path}") {
			mirror = strings.TrimRight(mirror, "/") + "/{package}@{version}/{path}"
		}
		s.mirrors = append([]string{mirror}, mirrors...)
	}
	// left behind by a download that was interrupted
	if left, err := filepath.Glob(filepath.Join(root, tmpPrefix+"*")); err == nil {
		for _, p := range left {
			_ = os.RemoveAll(p)
		}
	}
	return s
}

// installed is the folder of a font, or "". An update of Liner may want a
// newer version; the one that is there still does.
func (s *Store) installed(f Font) string {
	if st, err := os.Stat(filepath.Join(s.root, f.dir())); err == nil && st.IsDir() {
		return f.dir()
	}
	found, _ := filepath.Glob(filepath.Join(s.root, f.ID+"@*"))
	if len(found) == 0 {
		return ""
	}
	return filepath.Base(found[len(found)-1])
}

// Status lists all fonts, and the job if there was one.
func (s *Store) Status() ([]Item, *Job) {
	s.mu.Lock()
	defer s.mu.Unlock()
	items := make([]Item, 0, len(s.catalog))
	for _, f := range s.catalog {
		it := Item{ID: f.ID, Family: f.Family, Size: f.Size, Sheets: []string{}}
		if dir := s.installed(f); dir != "" {
			for _, sheet := range f.Sheets {
				if _, err := os.Stat(filepath.Join(s.root, dir, sheet)); err == nil {
					it.Sheets = append(it.Sheets, dir+"/"+sheet)
				}
			}
		}
		items = append(items, it)
	}
	if s.job == nil {
		return items, nil
	}
	j := *s.job
	j.Queue = append([]string{}, j.Queue...)
	return items, &j
}

func (s *Store) find(id string) (Font, bool) {
	i := slices.IndexFunc(s.catalog, func(f Font) bool { return f.ID == id })
	if i < 0 {
		return Font{}, false
	}
	return s.catalog[i], true
}

// Install downloads fonts in the background, after those already waiting.
func (s *Store) Install(ids []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	var add []string
	var size int64
	for _, id := range ids {
		f, ok := s.find(id)
		if !ok {
			return ErrUnknown
		}
		waiting := s.job != nil && slices.Contains(s.job.Queue, id)
		if waiting || slices.Contains(add, id) || s.installed(f) != "" {
			continue
		}
		add = append(add, id)
		size += f.Size
	}
	if len(add) == 0 {
		return nil
	}
	if s.job != nil && s.job.Running {
		s.job.Queue = append(s.job.Queue, add...)
		s.job.Total += size
		return nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.job, s.cancel = &Job{Running: true, Queue: add, Total: size}, cancel
	go s.run(ctx, s.job)
	return nil
}

// Stop ends the job. Fonts it finished stay.
func (s *Store) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.job != nil && s.job.Running {
		s.cancel()
		s.job.Running, s.job.Queue = false, nil
	}
}

func (s *Store) run(ctx context.Context, job *Job) {
	for {
		s.mu.Lock()
		if !job.Running || len(job.Queue) == 0 {
			job.Running = false
			s.mu.Unlock()
			return
		}
		f, _ := s.find(job.Queue[0])
		s.mu.Unlock()

		tmp, err := s.download(ctx, f, func(n int64) {
			s.mu.Lock()
			job.Loaded += n
			s.mu.Unlock()
		})

		s.mu.Lock()
		// checked under the lock: once Stop returned, no font appears
		if err == nil && job.Running {
			err = rename(tmp, filepath.Join(s.root, f.dir()))
		}
		if tmp != "" {
			_ = os.RemoveAll(tmp)
		}
		if job.Running {
			if err != nil {
				log.Printf("webfonts: %s: %v", f.Family, err)
				job.Running, job.Queue, job.Err = false, nil, err
			} else {
				job.Queue = job.Queue[1:]
			}
		}
		s.mu.Unlock()
	}
}

// rename tries again for a while: on Windows a virus scanner may still be
// reading the new files.
func rename(from, to string) (err error) {
	for try := range 6 {
		if err = os.Rename(from, to); err == nil {
			return nil
		}
		time.Sleep(time.Duration(try) * 100 * time.Millisecond)
	}
	return err
}

// Fontsource keeps the font files in files/, other packages in fonts/.
var fontURL = regexp.MustCompile(`url\(['"]?(?:\./)?((?:files|fonts)/[A-Za-z0-9-]+\.woff2)['"]?\)`)

// download puts a font's checked files into a new folder and returns that,
// also when it fails halfway.
func (s *Store) download(ctx context.Context, f Font, progress func(int64)) (string, error) {
	if err := os.MkdirAll(s.root, 0o755); err != nil {
		return "", err
	}
	tmp, err := os.MkdirTemp(s.root, tmpPrefix)
	if err != nil {
		return "", err
	}
	// MkdirTemp's is for its owner only
	if err := os.Chmod(tmp, 0o755); err != nil {
		return tmp, err
	}
	sums := map[string][sha256.Size]byte{}
	if err := s.fetchAll(ctx, f, tmp, append([]string{f.License}, f.Sheets...), sums, progress); err != nil {
		return tmp, err
	}
	var files []string
	for _, sheet := range f.Sheets {
		css, err := os.ReadFile(filepath.Join(tmp, sheet))
		if err != nil {
			return tmp, err
		}
		for _, m := range fontURL.FindAllSubmatch(css, -1) {
			files = append(files, string(m[1]))
		}
		if err := writeGzip(filepath.Join(tmp, sheet+".gz"), css); err != nil {
			return tmp, err
		}
	}
	slices.Sort(files)
	files = slices.Compact(files)
	for _, name := range files {
		if err := os.MkdirAll(filepath.Join(tmp, path.Dir(name)), 0o755); err != nil {
			return tmp, err
		}
	}
	if err := s.fetchAll(ctx, f, tmp, files, sums, progress); err != nil {
		return tmp, err
	}
	if digest(sums) != f.SHA256 {
		return tmp, ErrDamaged
	}
	return tmp, nil
}

// digest is one checksum for all files, as sha256sum would list them.
func digest(sums map[string][sha256.Size]byte) string {
	names := make([]string, 0, len(sums))
	for name := range sums {
		names = append(names, name)
	}
	slices.Sort(names)
	h := sha256.New()
	for _, name := range names {
		fmt.Fprintf(h, "%x  %s\n", sums[name], name)
	}
	return hex.EncodeToString(h.Sum(nil))
}

func writeGzip(path string, data []byte) error {
	var b bytes.Buffer
	z, _ := gzip.NewWriterLevel(&b, gzip.BestCompression)
	if _, err := z.Write(data); err != nil {
		return err
	}
	if err := z.Close(); err != nil {
		return err
	}
	return os.WriteFile(path, b.Bytes(), 0o644)
}

// fetchAll downloads files a few at a time and adds their checksums to sums.
func (s *Store) fetchAll(ctx context.Context, f Font, dir string, files []string, sums map[string][sha256.Size]byte, progress func(int64)) error {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	next := make(chan string)
	var wg sync.WaitGroup
	var mu sync.Mutex
	for range min(parallel, len(files)) {
		wg.Go(func() {
			for name := range next {
				data, err := s.fetch(ctx, f, name)
				if err == nil {
					err = os.WriteFile(filepath.Join(dir, filepath.FromSlash(name)), data, 0o644)
				}
				if err != nil {
					cancel(err) // the first one counts
					continue
				}
				mu.Lock()
				sums[name] = sha256.Sum256(data)
				mu.Unlock()
				progress(int64(len(data)))
			}
		})
	}
	for _, name := range files {
		if ctx.Err() != nil {
			break
		}
		next <- name
	}
	close(next)
	wg.Wait()
	return context.Cause(ctx)
}

// fetch asks the mirror that last worked, then the others.
func (s *Store) fetch(ctx context.Context, f Font, name string) ([]byte, error) {
	start := int(s.mirror.Load())
	var last error
	for i := range s.mirrors {
		n := (start + i) % len(s.mirrors)
		url := strings.NewReplacer("{package}", f.Package, "{version}", f.Version, "{path}", name).Replace(s.mirrors[n])
		data, err := get(ctx, url)
		if ctx.Err() != nil {
			return nil, context.Cause(ctx)
		}
		// a page of some proxy in place of the font
		if err == nil && strings.HasSuffix(name, ".woff2") && !bytes.HasPrefix(data, []byte("wOF2")) {
			err = fmt.Errorf("%s is not a font", url)
		}
		if err == nil {
			if i > 0 {
				s.mirror.Store(int32(n))
			}
			return data, nil
		}
		last = err
	}
	return nil, fmt.Errorf("%w: %v", ErrUnreachable, last)
}

func get(ctx context.Context, url string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, fileTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Liner")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: %s", url, res.Status)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxFile+1))
	if err == nil && len(data) > maxFile {
		err = fmt.Errorf("%s is too large", url)
	}
	return data, err
}

// Remove deletes a downloaded font.
func (s *Store) Remove(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.find(id)
	if !ok {
		return ErrUnknown
	}
	for dir := s.installed(f); dir != ""; dir = s.installed(f) {
		// out of the way first, so that no half of it stays in use
		gone := filepath.Join(s.root, tmpPrefix+dir)
		if err := os.Rename(filepath.Join(s.root, dir), gone); err != nil {
			return err
		}
		if err := os.RemoveAll(gone); err != nil {
			log.Printf("webfonts: %v", err) // tried again at the next start
		}
	}
	return nil
}

var servable = regexp.MustCompile(`^[a-z0-9-]+@[0-9][0-9a-z.-]*/((files|fonts)/)?[A-Za-z0-9-]+\.(css|woff2)$`)

// File is where a stylesheet or font file is, given "<folder>/<name>".
func (s *Store) File(name string) (string, bool) {
	if !servable.MatchString(name) {
		return "", false
	}
	return filepath.Join(s.root, filepath.FromSlash(name)), true
}
