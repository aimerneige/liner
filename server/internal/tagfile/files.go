package tagfile

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"go.senan.xyz/taglib"
)

// Besides tags, the album write-back moves files and folders, embeds pictures
// and adds files beside the music (lyrics, scans). Every path stays inside the
// root, and nothing that is there already is overwritten by a move.

var (
	ErrExists = errors.New("the target is there already")
	ErrBadDir = errors.New("a folder cannot be moved into itself")
)

// resolveNew maps a path that need not exist yet: its nearest existing parent
// must be inside the root, and the path itself must not be the root.
func (l *Library) resolveNew(rel string) (string, error) {
	rel = Clean(rel)
	if rel == "" {
		return "", ErrOutside
	}
	dir := path.Dir(rel)
	if dir == "." {
		dir = ""
	}
	parent, err := l.nearest(dir)
	if err != nil {
		return "", err
	}
	if parent != l.root && !strings.HasPrefix(parent, l.root+string(filepath.Separator)) {
		return "", ErrOutside
	}
	return filepath.Join(l.root, filepath.FromSlash(rel)), nil
}

// nearest resolves the deepest existing folder on the way to rel.
func (l *Library) nearest(rel string) (string, error) {
	for {
		rel = Clean(rel)
		full, err := l.resolve(rel)
		if err == nil {
			return full, nil
		}
		if !errors.Is(err, ErrNotFound) {
			return "", err
		}
		if rel == "" {
			return "", err
		}
		rel = path.Dir(rel)
		if rel == "." {
			rel = ""
		}
	}
}

// Exists tells whether something is at rel.
func (l *Library) Exists(rel string) bool {
	full, err := l.resolve(rel)
	if err != nil {
		return false
	}
	_, err = os.Lstat(full)
	return err == nil
}

// Move renames a file or a folder. The target must not exist; its folders are
// made. Folders left empty behind the source are removed, up to the root.
func (l *Library) Move(from, to string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.move(from, to)
}

func (l *Library) move(from, to string) error {
	from, to = Clean(from), Clean(to)
	if from == to {
		return nil
	}
	src, err := l.resolve(from)
	if err != nil {
		return err
	}
	if src == l.root {
		return ErrOutside
	}
	dst, err := l.resolveNew(to)
	if err != nil {
		return err
	}
	if to == from+"/" || strings.HasPrefix(to, from+"/") {
		return ErrBadDir
	}
	if dst == src {
		return nil
	}
	if st, err := os.Lstat(dst); err == nil {
		// on a file system that ignores case, a new case finds the file itself
		if old, err := os.Lstat(src); err != nil || !os.SameFile(st, old) {
			return fmt.Errorf("%w: %s", ErrExists, to)
		}
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	if err := rename(src, dst); err != nil {
		return err
	}
	l.pruneEmpty(filepath.Dir(src))
	return nil
}

// pruneEmpty removes empty folders from dir up to (not including) the root.
func (l *Library) pruneEmpty(dir string) {
	for dir != l.root && strings.HasPrefix(dir, l.root+string(filepath.Separator)) {
		if os.Remove(dir) != nil { // fails unless empty
			return
		}
		dir = filepath.Dir(dir)
	}
}

// ReadFile returns the bytes of a file under the root.
func (l *Library) ReadFile(rel string) ([]byte, error) {
	full, err := l.resolve(rel)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(full)
}

// Put writes a file, replacing what is there, through a copy renamed into
// place. Its folders are made.
func (l *Library) Put(rel string, data []byte) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	full, err := l.resolveNew(rel)
	if err != nil {
		return err
	}
	if IsAudio(filepath.Base(full)) {
		return ErrNotAudio // audio files only change through their tags
	}
	if st, err := os.Lstat(full); err == nil && !st.Mode().IsRegular() {
		return fmt.Errorf("%w: %s", ErrExists, rel)
	}
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return err
	}
	tmp := filepath.Join(filepath.Dir(full), tmpPrefix+randHex(6))
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		os.Remove(tmp)
		return err
	}
	if err := syncFile(tmp); err != nil {
		os.Remove(tmp)
		return err
	}
	if err := rename(tmp, full); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

// Add copies src (an absolute path outside the root) to rel without replacing
// anything already there. Audio files are allowed and src is never changed.
func (l *Library) Add(rel, src string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	full, err := l.resolveNew(rel)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(full); err == nil {
		return fmt.Errorf("%w: %s", ErrExists, Clean(rel))
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	st, err := in.Stat()
	if err != nil {
		return err
	}
	if !st.Mode().IsRegular() {
		return fs.ErrInvalid
	}
	dir := filepath.Dir(full)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		l.pruneFromExisting(dir)
		return err
	}
	tmp := filepath.Join(dir, tmpPrefix+randHex(6)+filepath.Ext(full))
	out, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		l.pruneEmpty(dir)
		return err
	}
	ok := false
	defer func() {
		if !ok {
			os.Remove(tmp)
			l.pruneEmpty(dir)
		}
	}()
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	if err := out.Sync(); err != nil {
		out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	_ = os.Chtimes(tmp, st.ModTime(), st.ModTime())
	if _, err := os.Lstat(full); err == nil {
		return fmt.Errorf("%w: %s", ErrExists, Clean(rel))
	}
	if err := rename(tmp, full); err != nil {
		return err
	}
	ok = true
	return nil
}

func (l *Library) pruneFromExisting(dir string) {
	for d := dir; d != l.root && strings.HasPrefix(d, l.root+string(filepath.Separator)); d = filepath.Dir(d) {
		if _, err := os.Lstat(d); err == nil {
			l.pruneEmpty(d)
			return
		}
	}
}

// Remove deletes a file that is not audio, and the folders it leaves empty.
func (l *Library) Remove(rel string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	full, err := l.resolve(rel)
	if err != nil {
		return err
	}
	if IsAudio(filepath.Base(full)) || full == l.root {
		return ErrNotAudio
	}
	st, err := os.Lstat(full)
	if err != nil {
		return err
	}
	if !st.Mode().IsRegular() {
		return fs.ErrInvalid
	}
	if err := os.Remove(full); err != nil {
		return err
	}
	l.pruneEmpty(filepath.Dir(full))
	return nil
}

// SetImage embeds a picture as the file's front cover (nil removes it) and
// returns the one that was there. The audio is checked like a tag write.
func (l *Library) SetImage(rel string, image []byte) (before []byte, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	full, err := l.resolve(rel)
	if err != nil {
		return nil, err
	}
	if !IsAudio(filepath.Base(full)) {
		return nil, ErrNotAudio
	}
	if before, err = taglib.ReadImage(full); err != nil {
		return nil, err
	}
	if bytes.Equal(before, image) {
		return before, nil
	}
	st, err := os.Stat(full)
	if err != nil {
		return nil, err
	}
	props, err := taglib.ReadProperties(full)
	if err != nil {
		return nil, err
	}
	return before, rewrite(full, st.Mode().Perm(), props, func(tmp string) error {
		if err := taglib.WriteImage(tmp, image); err != nil {
			return fmt.Errorf("write picture: %w", err)
		}
		return nil
	})
}

// Open opens a file under the root for reading.
func (l *Library) Open(rel string) (*os.File, error) {
	full, err := l.resolve(rel)
	if err != nil {
		return nil, err
	}
	return os.Open(full)
}

// Files lists every file below rel (paths relative to the root), leaving out
// hidden ones and the copies of writes in progress.
func (l *Library) Files(rel string) ([]string, error) {
	full, err := l.resolve(rel)
	if err != nil {
		return nil, err
	}
	var out []string
	err = filepath.WalkDir(full, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if strings.HasPrefix(d.Name(), ".") && p != full {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.IsDir() {
			r, _ := filepath.Rel(l.root, p)
			out = append(out, filepath.ToSlash(r))
		}
		return nil
	})
	return out, err
}
