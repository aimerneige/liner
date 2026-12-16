// Package fonts lists the font files in a folder on the server, so that
// fonts the administrator may not redistribute publicly (commercial ones)
// reach only Liner's own users, who cache them in their browsers.
package fonts

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Face is one font file.
type Face struct {
	// ID changes whenever the file does, so browsers may cache it for good.
	ID          string `json:"id"`
	File        string `json:"file"`
	Family      string `json:"family"`
	LocalFamily string `json:"localFamily,omitempty"`
	Weight      int    `json:"weight"`
	WeightMax   int    `json:"weightMax,omitempty"`
	Italic      bool   `json:"italic"`
	// Lang is what the font is made for: zh-Hans, zh-Hant, ja, ko, latin or other.
	Lang   string `json:"lang"`
	Format string `json:"format"`
	Size   int64  `json:"size"`

	path  string
	stamp stamp
}

// MaxFaces bounds a listing; a folder of system fonts can hold thousands.
const MaxFaces = 1000

var formats = map[string]string{".ttf": "truetype", ".otf": "opentype", ".woff": "woff", ".woff2": "woff2"}

// ContentType is the media type of a format.
func ContentType(format string) string {
	switch format {
	case "truetype":
		return "font/ttf"
	case "opentype":
		return "font/otf"
	case "woff":
		return "font/woff"
	case "woff2":
		return "font/woff2"
	}
	return "application/octet-stream"
}

type stamp struct {
	size  int64
	mtime time.Time
}

// Dir reads a folder of fonts, parsing each file once until it changes.
type Dir struct {
	root string

	mu     sync.Mutex
	parsed map[string]parsedFace // by path
	byID   map[string]Face
}

type parsedFace struct {
	stamp
	face Face
}

func NewDir(root string) *Dir {
	return &Dir{root: root, parsed: map[string]parsedFace{}, byID: map[string]Face{}}
}

// Root is the folder, as configured.
func (d *Dir) Root() string { return d.root }

// List scans the folder (and its subfolders). A missing folder is empty.
func (d *Dir) List() ([]Face, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	seen := map[string]bool{}
	var faces []Face
	err := filepath.WalkDir(d.root, func(path string, e fs.DirEntry, err error) error {
		if err != nil {
			if path == d.root {
				return err
			}
			return nil // an unreadable subfolder hides only itself
		}
		if e.IsDir() {
			if path != d.root && strings.HasPrefix(e.Name(), ".") {
				return filepath.SkipDir
			}
			return nil
		}
		format, ok := formats[strings.ToLower(filepath.Ext(e.Name()))]
		if !ok || strings.HasPrefix(e.Name(), ".") || len(faces) >= MaxFaces {
			return nil
		}
		st, err := os.Stat(path) // follows a link to a file
		if err != nil || !st.Mode().IsRegular() {
			return nil
		}
		seen[path] = true
		s := stamp{st.Size(), st.ModTime()}
		if p, ok := d.parsed[path]; ok && p.stamp == s {
			faces = append(faces, p.face)
			return nil
		}
		rel, _ := filepath.Rel(d.root, path)
		f := d.read(path, filepath.ToSlash(rel), format, s)
		d.parsed[path] = parsedFace{s, f}
		faces = append(faces, f)
		return nil
	})
	if err != nil && os.IsNotExist(err) {
		err = nil
	}
	for p := range d.parsed {
		if !seen[p] {
			delete(d.parsed, p)
		}
	}
	d.byID = make(map[string]Face, len(faces))
	for _, f := range faces {
		d.byID[f.ID] = f
	}
	sort.Slice(faces, func(i, j int) bool {
		a, b := faces[i], faces[j]
		if a.Family != b.Family {
			return strings.ToLower(a.Family) < strings.ToLower(b.Family)
		}
		if a.Weight != b.Weight {
			return a.Weight < b.Weight
		}
		if a.Italic != b.Italic {
			return !a.Italic
		}
		return a.File < b.File
	})
	return faces, err
}

func (d *Dir) read(path, rel, format string, s stamp) Face {
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s\x00%d\x00%d", rel, s.size, s.mtime.UnixNano())))
	f := Face{ID: hex.EncodeToString(sum[:12]), File: rel, Format: format, Size: s.size, path: path, stamp: s}
	var m Meta
	var err error = errFormat
	if format != "woff2" && s.size <= 256<<20 {
		var data []byte
		if data, err = os.ReadFile(path); err == nil {
			m, err = readMeta(data)
		}
	}
	if err != nil {
		stem := filepath.Base(rel)
		m = guessFromName(strings.TrimSuffix(stem, filepath.Ext(stem)))
	}
	f.Family, f.LocalFamily, f.Weight, f.WeightMax, f.Italic, f.Lang = m.Family, m.LocalFamily, m.Weight, m.WeightMax, m.Italic, m.Lang
	return f
}

// Open finds a listed face whose file is unchanged since it was read.
func (d *Dir) Open(id string) (Face, bool) {
	for try := 0; try < 2; try++ {
		d.mu.Lock()
		f, ok := d.byID[id]
		d.mu.Unlock()
		if ok {
			if st, err := os.Stat(f.path); err == nil && (stamp{st.Size(), st.ModTime()}) == f.stamp {
				return f, true
			}
		}
		if try == 0 {
			if _, err := d.List(); err != nil {
				return Face{}, false
			}
		}
	}
	return Face{}, false
}

// Path is where the face's file is.
func (f Face) Path() string { return f.path }
