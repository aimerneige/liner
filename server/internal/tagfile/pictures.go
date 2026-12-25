package tagfile

import (
	"errors"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// ErrInRoot is an album whose files lie in the music folder itself, among
// everything else: no folder is the album's.
var ErrInRoot = errors.New("the album has no folder of its own")

// Picture is a picture file beside the music.
type Picture struct {
	Path    string // relative to the root
	Size    int64
	ModTime time.Time
}

var pictureExts = map[string]bool{".jpg": true, ".jpeg": true, ".png": true, ".webp": true}

// AlbumPictures lists the pictures in the folder of an album whose audio files
// are own. Files of also are no other album's either (its other editions).
//
// The folder is the one the files share. Scans may also lie beside it (FLAC and
// Scan in one folder), so the folder above counts too, unless it has music of
// other albums. Subfolders with only other albums' music are left out.
func (l *Library) AlbumPictures(own, also []string) ([]Picture, error) {
	ours := map[string]bool{}
	for _, rel := range also {
		ours[l.real(rel)] = true
	}
	dirs := map[string]bool{}
	var common []string
	for i, rel := range own {
		rel = l.real(rel)
		ours[rel] = true
		dir := path.Dir(rel)
		if dir == "." {
			return nil, ErrInRoot
		}
		dirs[dir] = true
		parts := strings.Split(dir, "/")
		if i == 0 {
			common = parts
		}
		n := 0
		for n < len(common) && n < len(parts) && common[n] == parts[n] {
			n++
		}
		common = common[:n]
	}
	if len(common) > 0 {
		dirs = map[string]bool{strings.Join(common, "/"): true}
	}
	found := map[string]Picture{}
	for dir := range dirs {
		if up := path.Dir(dir); up != "." && l.onlyMusic(up, ours) {
			dir = up
		}
		pics, _, _ := l.pictures(dir, ours)
		for _, p := range pics {
			found[p.Path] = p
		}
	}
	return slices.SortedFunc(maps.Values(found), func(a, b Picture) int {
		if da, db := path.Dir(a.Path), path.Dir(b.Path); da != db {
			return natCompare(da, db)
		}
		return natCompare(a.Path, b.Path)
	}), nil
}

func natCompare(a, b string) int {
	switch {
	case natLess(a, b):
		return -1
	case natLess(b, a):
		return 1
	}
	return strings.Compare(a, b)
}

// real is the path of a file without symbolic links, as walking finds it.
func (l *Library) real(rel string) string {
	if full, err := l.resolve(rel); err == nil {
		if r, err := filepath.Rel(l.root, full); err == nil {
			return filepath.ToSlash(r)
		}
	}
	return Clean(rel)
}

// skipped are entries nobody put there: hidden ones and the thumbnails a
// Synology NAS makes.
func skipped(name string) bool { return strings.HasPrefix(name, ".") || name == "@eaDir" }

// onlyMusic tells whether all music below dir is ours. It stops at the first
// file that is not, so asking about a folder of many albums is cheap.
func (l *Library) onlyMusic(dir string, ours map[string]bool) bool {
	only := true
	full := filepath.Join(l.root, filepath.FromSlash(dir))
	err := filepath.WalkDir(full, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if p != full && skipped(d.Name()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.IsDir() && IsAudio(d.Name()) {
			if r, _ := filepath.Rel(l.root, p); !ours[filepath.ToSlash(r)] {
				only = false
				return filepath.SkipAll
			}
		}
		return nil
	})
	return only && err == nil
}

// pictures lists those below dir, and tells whether there is music of ours and
// of others. What cannot be read is left out.
func (l *Library) pictures(dir string, ours map[string]bool) (out []Picture, mine, others bool) {
	ents, err := os.ReadDir(filepath.Join(l.root, filepath.FromSlash(dir)))
	if err != nil {
		return nil, false, false
	}
	for _, e := range ents {
		name := e.Name()
		rel := path.Join(dir, name)
		switch {
		case skipped(name):
		case e.IsDir():
			pics, m, o := l.pictures(rel, ours)
			if m || !o {
				out = append(out, pics...)
			}
			mine, others = mine || m, others || o
		case IsAudio(name):
			mine, others = mine || ours[rel], others || !ours[rel]
		case pictureExts[strings.ToLower(path.Ext(name))]:
			full, err := l.resolve(rel) // a link may lead out of the root
			if err != nil {
				continue
			}
			if st, err := os.Stat(full); err == nil && st.Mode().IsRegular() {
				out = append(out, Picture{Path: rel, Size: st.Size(), ModTime: st.ModTime()})
			}
		}
	}
	return out, mine, others
}
