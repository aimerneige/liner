package store

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Files is where Liner keeps pictures. The database only describes them.
//
//	<data dir>/assets  original pictures, named by their SHA-256: back this up
//	<data dir>/scans   scans of an earlier version, until they move to assets: back this up
//	<data dir>/cache   can be deleted at any time, it fills up again
type Files struct {
	Assets FileDir // Asset.SHA256
	Thumbs FileDir // compressed copies of assets
	Remote FileDir // RemoteImage.Key
	Scans  FileDir // ReleaseScan.SHA256
}

// OpenFiles prepares the folders in dataDir.
func OpenFiles(dataDir string) (*Files, error) {
	f := &Files{
		Assets: FileDir(filepath.Join(dataDir, "assets")),
		Thumbs: FileDir(filepath.Join(dataDir, "cache", "thumbs")),
		Remote: FileDir(filepath.Join(dataDir, "cache", "remote")),
		Scans:  FileDir(filepath.Join(dataDir, "scans")),
	}
	for _, d := range []FileDir{f.Assets, f.Thumbs, f.Remote, f.Scans} {
		if err := checkWritableDir(string(d)); err != nil {
			return nil, err
		}
	}
	return f, nil
}

// FileDir is a folder of files named by a hash, spread over subfolders by the
// first two characters.
type FileDir string

func (d FileDir) path(name string) (string, error) {
	if len(name) < 3 || strings.Trim(name, "0123456789abcdefghijklmnopqrstuvwxyz-") != "" {
		return "", fmt.Errorf("bad file name %q", name)
	}
	return filepath.Join(string(d), name[:2], name), nil
}

// Put writes a file. It appears complete or not at all, and is on disk when
// Put returns, so a database row may then refer to it.
func (d FileDir) Put(name string, data []byte) (err error) {
	p, err := d.path(name)
	if err != nil {
		return err
	}
	dir := filepath.Dir(p)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			f.Close()
			os.Remove(f.Name())
		}
	}()
	if _, err = f.Write(data); err != nil {
		return err
	}
	if err = f.Chmod(0o644); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	if err = os.Rename(f.Name(), p); err != nil {
		return err
	}
	// The renamed entry, and the subfolder if it is new. Best effort: not
	// every file system can sync a folder.
	for _, x := range []string{dir, string(d)} {
		if h, err := os.Open(x); err == nil {
			_ = h.Sync()
			h.Close()
		}
	}
	return nil
}

// Open returns an error matching fs.ErrNotExist when there is no such file.
func (d FileDir) Open(name string) (*os.File, error) {
	p, err := d.path(name)
	if err != nil {
		return nil, err
	}
	return os.Open(p)
}

func (d FileDir) Read(name string) ([]byte, error) {
	p, err := d.path(name)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(p)
}

// Has tells whether there is such a file.
func (d FileDir) Has(name string) bool {
	p, err := d.path(name)
	if err != nil {
		return false
	}
	_, err = os.Stat(p)
	return err == nil
}

// RemoveFunc deletes the files whose names match.
func (d FileDir) RemoveFunc(match func(name string) bool) error {
	return filepath.WalkDir(string(d), func(_ string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() || strings.HasPrefix(e.Name(), ".") || !match(e.Name()) {
			return err
		}
		return d.Remove(e.Name())
	})
}

// Remove deletes a file; one that is already gone is fine.
func (d FileDir) Remove(name string) error {
	p, err := d.path(name)
	if err != nil {
		return err
	}
	if err := os.Remove(p); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// RemovePrefix deletes the files whose names start with prefix.
func (d FileDir) RemovePrefix(prefix string) error {
	p, err := d.path(prefix)
	if err != nil {
		return err
	}
	entries, err := os.ReadDir(filepath.Dir(p))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	errs := []error{err}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), prefix) {
			errs = append(errs, d.Remove(e.Name()))
		}
	}
	return errors.Join(errs...)
}
