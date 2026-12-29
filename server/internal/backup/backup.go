// Package backup writes a zip of the desktop client's data folder while Liner
// and Navidrome are running, and restores one before they start. For a server
// it copies the database alone (Database).
package backup

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/glebarez/sqlite"
)

const (
	manifestName  = "liner-backup.json"
	manifestApp   = "Liner"
	currentFormat = 1
	maxManifest   = 1 << 20
	sqliteHeader  = "SQLite format 3\x00"
)

var (
	// ErrNotBackup reports a file that is not a Liner backup archive.
	ErrNotBackup = errors.New("not a Liner backup")
	// ErrNewer reports a backup created by a newer format version.
	ErrNewer = errors.New("backup was made by a newer version of Liner")
)

var dataRoots = []string{"liner", "navidrome"}

type manifest struct {
	App     string `json:"app"`
	Format  int    `json:"format"`
	Version string `json:"version"`
	Created string `json:"created"`
}

type fileEntry struct {
	full string
	rel  string
}

// Write writes a zip of the data folder to w while everything runs.
func Write(ctx context.Context, w io.Writer, data, version string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	absData, err := filepath.Abs(data)
	if err != nil {
		return err
	}
	st, err := os.Stat(absData)
	if err != nil {
		return err
	}
	if !st.IsDir() {
		return fmt.Errorf("%s is not a folder", absData)
	}
	// Create the scratch folder beside data before writing the first byte so an
	// unwritable parent fails cleanly before any zip output starts.
	tmpDir, err := os.MkdirTemp(filepath.Dir(absData), ".liner-backup-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)

	// The databases come first and the files are listed after them: a picture
	// is on disk before the database refers to it, so all those the copy of
	// the database knows are found.
	dbs, err := snapshotDBs(ctx, absData, tmpDir)
	if err != nil {
		return err
	}
	files, err := listFiles(ctx, absData)
	if err != nil {
		return err
	}

	zw := zip.NewWriter(ctxWriter{ctx: ctx, w: w})
	if err := writeManifest(zw, version); err != nil {
		return err
	}
	for _, db := range dbs {
		if err := copySnapshot(ctx, zw, db); err != nil {
			return err
		}
		_ = os.Remove(db.full)
	}
	for _, e := range files {
		if err := ctx.Err(); err != nil {
			return err
		}
		if isSQLiteFile(e.rel) {
			continue
		}
		if err := addRegularFile(ctx, zw, e.full, e.rel); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return zw.Close()
}

func writeManifest(zw *zip.Writer, version string) error {
	now := time.Now().UTC()
	body, err := json.Marshal(manifest{
		App:     manifestApp,
		Format:  currentFormat,
		Version: version,
		Created: now.Format(time.RFC3339),
	})
	if err != nil {
		return err
	}
	hdr := &zip.FileHeader{Name: manifestName, Method: zip.Deflate, Modified: now}
	hdr.SetMode(0o600)
	ew, err := zw.CreateHeader(hdr)
	if err != nil {
		return err
	}
	_, err = ew.Write(body)
	return err
}

func listFiles(ctx context.Context, absData string) ([]fileEntry, error) {
	var out []fileEntry
	for _, root := range dataRoots {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		rootPath := filepath.Join(absData, root)
		st, err := os.Lstat(rootPath)
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				continue
			}
			return nil, err
		}
		if !st.IsDir() {
			continue
		}
		err = filepath.WalkDir(rootPath, func(p string, d fs.DirEntry, err error) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			if err != nil {
				if errors.Is(err, fs.ErrNotExist) {
					return nil
				}
				return err
			}
			rel, err := filepath.Rel(absData, p)
			if err != nil {
				return err
			}
			rel = filepath.ToSlash(rel)
			if d.IsDir() {
				if isLeftOut(rel) {
					return filepath.SkipDir
				}
				return nil
			}
			if !d.Type().IsRegular() || isExcludedFile(d.Name()) {
				return nil
			}
			out = append(out, fileEntry{full: p, rel: rel})
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

// snapshot is a copy of a database in the scratch folder.
type snapshot struct {
	fileEntry // full is the copy, rel its name in the zip
	modTime   time.Time
}

func snapshotDBs(ctx context.Context, absData, tmpDir string) ([]snapshot, error) {
	files, err := listFiles(ctx, absData)
	if err != nil {
		return nil, err
	}
	var out []snapshot
	for _, e := range files {
		if !isSQLiteFile(e.rel) {
			continue
		}
		st, err := os.Lstat(e.full)
		if err == nil {
			err = checkSQLiteHeader(e.full)
		}
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		snap := filepath.Join(tmpDir, fmt.Sprintf("snap-%d.db", len(out)))
		if err == nil {
			err = vacuumInto(ctx, e.full, snap)
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", e.rel, err)
		}
		out = append(out, snapshot{fileEntry{full: snap, rel: e.rel}, st.ModTime()})
	}
	return out, nil
}

// Database copies the SQLite database src to the new file dst while Liner is
// running. dst appears complete and checked or not at all, and only its owner
// can read it: it holds API keys and tokens.
func Database(ctx context.Context, src, dst string) (err error) {
	if err := checkSQLiteHeader(src); err != nil {
		return fmt.Errorf("%s: %w", src, err)
	}
	if _, err := os.Lstat(dst); err == nil {
		return fmt.Errorf("%s: %w", dst, fs.ErrExist)
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return err
	}
	// SQLite writes into an empty file that is there, and leaves its
	// permissions (0600) alone.
	f, err := os.CreateTemp(filepath.Dir(dst), ".tmp-backup-*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	defer func() {
		if err != nil {
			_ = os.Remove(tmp)
		}
	}()
	if err := f.Close(); err != nil {
		return err
	}
	if err := vacuumInto(ctx, src, tmp); err != nil {
		return err
	}
	if err := quickCheck(ctx, tmp); err != nil {
		return err
	}
	if f, err = os.OpenFile(tmp, os.O_RDWR, 0); err != nil {
		return err
	}
	syncErr := f.Sync()
	if err := errors.Join(syncErr, f.Close()); err != nil {
		return err
	}
	return os.Rename(tmp, dst)
}

func addRegularFile(ctx context.Context, zw *zip.Writer, full, rel string) error {
	f, err := os.Open(full)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return err
	}
	if !st.Mode().IsRegular() {
		return nil
	}
	var head [12]byte
	n, err := io.ReadFull(f, head[:])
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return err
	}
	hdr := &zip.FileHeader{
		Name:     rel,
		Method:   zipMethod(rel, head[:n]),
		Modified: st.ModTime(),
	}
	hdr.SetMode(0o600)
	ew, err := zw.CreateHeader(hdr)
	if err != nil {
		return err
	}
	_, err = io.Copy(ew, ctxReader{ctx: ctx, r: io.MultiReader(bytes.NewReader(head[:n]), f)})
	return err
}

func vacuumInto(ctx context.Context, src, dst string) error {
	db, err := sql.Open(sqlite.DriverName, sqliteDSN(src))
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	_, execErr := db.ExecContext(ctx, "VACUUM INTO ?", dst)
	closeErr := db.Close()
	if execErr != nil {
		return execErr
	}
	return closeErr
}

func copySnapshot(ctx context.Context, zw *zip.Writer, db snapshot) error {
	f, err := os.Open(db.full)
	if err != nil {
		return err
	}
	defer f.Close()
	hdr := &zip.FileHeader{
		Name:     db.rel,
		Method:   zip.Deflate,
		Modified: db.modTime,
	}
	hdr.SetMode(0o600)
	ew, err := zw.CreateHeader(hdr)
	if err != nil {
		return err
	}
	_, err = io.Copy(ew, ctxReader{ctx: ctx, r: f})
	return err
}

func checkSQLiteHeader(p string) error {
	f, err := os.Open(p)
	if err != nil {
		return err
	}
	var hdr [16]byte
	_, readErr := io.ReadFull(f, hdr[:])
	closeErr := f.Close()
	if readErr != nil {
		return errors.New("not a SQLite database")
	}
	if closeErr != nil {
		return closeErr
	}
	if string(hdr[:]) != sqliteHeader {
		return errors.New("not a SQLite database")
	}
	return nil
}

func sqliteDSN(p string) string {
	if abs, err := filepath.Abs(p); err == nil {
		p = abs
	}
	slash := filepath.ToSlash(p)
	if !strings.HasPrefix(slash, "/") {
		slash = "/" + slash // Windows drive letters: C:/... -> /C:/...
	}
	u := url.URL{Scheme: "file", Path: slash, RawQuery: "_pragma=busy_timeout(5000)"}
	return u.String()
}

// isLeftOut tells folders whose contents can be made or downloaded again, and
// that of music on its way into the music folder, which a restart empties.
func isLeftOut(rel string) bool {
	switch strings.ToLower(rel) {
	case "liner/webfonts", "liner/cache", "liner/import", "navidrome/cache":
		return true
	}
	return false
}

func isSQLiteFile(rel string) bool {
	return strings.HasSuffix(strings.ToLower(rel), ".db")
}

// isExcludedFile skips SQLite sidecar files and temporary files left by
// store.FileDir, store.Open, tagfile and taghistory.
func isExcludedFile(name string) bool {
	lower := strings.ToLower(name)
	return strings.HasSuffix(lower, ".db-wal") ||
		strings.HasSuffix(lower, ".db-shm") ||
		strings.HasSuffix(lower, ".db-journal") ||
		strings.HasSuffix(lower, ".tmp") ||
		strings.HasPrefix(lower, ".tmp-") ||
		strings.HasPrefix(lower, ".liner-tags-") ||
		strings.HasPrefix(lower, ".tagger-") ||
		strings.HasPrefix(lower, ".liner-write-test-")
}

func zipMethod(rel string, head []byte) uint16 {
	switch strings.ToLower(path.Ext(rel)) {
	case ".webp", ".jpg", ".jpeg", ".png", ".gif", ".woff2", ".zip":
		return zip.Store
	}
	if isCompressedHeader(head) {
		return zip.Store
	}
	return zip.Deflate
}

// isCompressedHeader detects already-compressed formats for extensionless
// content-addressed picture files under liner/assets and liner/scans.
func isCompressedHeader(b []byte) bool {
	return (len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP") ||
		(len(b) >= 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff) ||
		(len(b) >= 8 && string(b[:8]) == "\x89PNG\r\n\x1a\n") ||
		(len(b) >= 6 && (string(b[:6]) == "GIF87a" || string(b[:6]) == "GIF89a")) ||
		(len(b) >= 4 && string(b[:4]) == "wOF2") ||
		(len(b) >= 4 && string(b[:4]) == "PK\x03\x04")
}

// Restore replaces the data folder with the content of the zip file.
func Restore(ctx context.Context, file, data string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	absData, err := filepath.Abs(data)
	if err != nil {
		return err
	}
	zr, err := zip.OpenReader(file)
	if err != nil {
		if errors.Is(err, zip.ErrFormat) {
			return fmt.Errorf("%w: %w", ErrNotBackup, err)
		}
		return err
	}
	zrOpen := true
	defer func() {
		if zrOpen {
			_ = zr.Close()
		}
	}()

	if err := validateArchive(ctx, zr.File); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(absData), 0o700); err != nil {
		return err
	}

	restoring := absData + ".restoring"
	before := absData + ".before-restore"
	if err := os.RemoveAll(restoring); err != nil {
		return err
	}
	if err := os.Mkdir(restoring, 0o700); err != nil {
		return err
	}
	swapped := false
	defer func() {
		if !swapped {
			_ = os.RemoveAll(restoring)
		}
	}()

	var dbs []string
	for _, f := range zr.File {
		if err := ctx.Err(); err != nil {
			return err
		}
		if f.Name == manifestName {
			continue
		}
		dst := filepath.Join(restoring, filepath.FromSlash(f.Name))
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(dst, 0o700); err != nil {
				return err
			}
			continue
		}
		if err := extractFile(ctx, f, dst); err != nil {
			return err
		}
		if isSQLiteFile(f.Name) {
			dbs = append(dbs, dst)
		}
	}

	for _, p := range dbs {
		if err := quickCheck(ctx, p); err != nil {
			return err
		}
	}
	// Close the zip before renaming in case it sits inside the data folder.
	zrOpen = false
	if err := zr.Close(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}

	_, statErr := os.Stat(absData)
	hadData := statErr == nil
	if statErr != nil && !errors.Is(statErr, fs.ErrNotExist) {
		return statErr
	}
	if hadData {
		if err := os.RemoveAll(before); err != nil {
			return fmt.Errorf("remove previous backup: %w", err)
		}
		if err := os.Rename(absData, before); err != nil {
			return fmt.Errorf("move current data aside: %w", err)
		}
	}
	if err := os.Rename(restoring, absData); err != nil {
		if hadData {
			_ = os.Rename(before, absData)
		}
		return fmt.Errorf("move restored data into place: %w", err)
	}
	swapped = true
	return nil
}

func validateArchive(ctx context.Context, files []*zip.File) error {
	var mf *zip.File
	for _, f := range files {
		if strings.EqualFold(f.Name, manifestName) {
			if mf != nil {
				return fmt.Errorf("duplicate entry %q", f.Name)
			}
			mf = f
		}
	}
	if mf == nil || mf.Name != manifestName || mf.FileInfo().IsDir() || !mf.Mode().IsRegular() {
		return ErrNotBackup
	}
	if err := checkManifest(ctx, mf); err != nil {
		return err
	}

	seenFiles := make(map[string]bool, len(files))
	seenDirs := make(map[string]bool)
	hasLinerDB := false
	for _, f := range files {
		if f == mf {
			seenFiles[strings.ToLower(f.Name)] = true
			continue
		}
		if f.Mode()&fs.ModeSymlink != 0 {
			return fmt.Errorf("symlink not allowed: %q", f.Name)
		}
		name := f.Name
		if name == "" || strings.ContainsAny(name, "\\:\x00") {
			return fmt.Errorf("invalid entry name %q", name)
		}
		if f.FileInfo().IsDir() {
			trimmed := strings.TrimSuffix(name, "/")
			if trimmed == "" || !filepath.IsLocal(trimmed) || path.Clean(trimmed) != trimmed {
				return fmt.Errorf("invalid entry name %q", name)
			}
			if !inAllowedRootDir(trimmed) {
				return fmt.Errorf("entry outside data folders: %q", name)
			}
			lower := strings.ToLower(trimmed)
			if seenFiles[lower] || seenDirs[lower] {
				return fmt.Errorf("duplicate entry %q", name)
			}
			seenDirs[lower] = true
			continue
		}
		if !f.Mode().IsRegular() {
			return fmt.Errorf("non-regular entry %q", name)
		}
		if strings.HasSuffix(name, "/") || !filepath.IsLocal(name) || path.Clean(name) != name {
			return fmt.Errorf("invalid entry name %q", name)
		}
		if !inAllowedRootFile(name) {
			return fmt.Errorf("entry outside data folders: %q", name)
		}
		lower := strings.ToLower(name)
		if seenFiles[lower] || seenDirs[lower] {
			return fmt.Errorf("duplicate entry %q", name)
		}
		seenFiles[lower] = true
		if name == "liner/liner.db" {
			hasLinerDB = true
		}
	}
	for _, f := range files {
		if f == mf {
			continue
		}
		p := strings.TrimSuffix(f.Name, "/")
		for dir := path.Dir(p); dir != "." && dir != "/"; dir = path.Dir(dir) {
			if seenFiles[strings.ToLower(dir)] {
				return fmt.Errorf("path conflict at %q", dir)
			}
		}
	}
	if !hasLinerDB {
		return errors.New("backup is missing liner/liner.db")
	}
	return nil
}

func checkManifest(ctx context.Context, f *zip.File) error {
	if f.UncompressedSize64 > maxManifest {
		return ErrNotBackup
	}
	var buf bytes.Buffer
	if err := readEntry(ctx, f, &buf); err != nil {
		return err
	}
	var m manifest
	if err := json.Unmarshal(buf.Bytes(), &m); err != nil {
		return fmt.Errorf("%w: invalid manifest", ErrNotBackup)
	}
	if m.App != manifestApp || m.Format < 1 {
		return ErrNotBackup
	}
	if m.Format > currentFormat {
		return fmt.Errorf("%w: format %d", ErrNewer, m.Format)
	}
	return nil
}

func inAllowedRootFile(name string) bool {
	return strings.HasPrefix(name, "liner/") || strings.HasPrefix(name, "navidrome/")
}

func inAllowedRootDir(name string) bool {
	return name == "liner" || name == "navidrome" || inAllowedRootFile(name)
}

func extractFile(ctx context.Context, f *zip.File, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	readErr := readEntry(ctx, f, out)
	closeErr := out.Close()
	if readErr != nil {
		return readErr
	}
	if closeErr != nil {
		return closeErr
	}
	if !f.Modified.IsZero() {
		_ = os.Chtimes(dst, f.Modified, f.Modified)
	}
	return nil
}

// readEntry writes at most the header's uncompressed size to dst and reads to
// EOF so archive/zip verifies the CRC.
func readEntry(ctx context.Context, f *zip.File, dst io.Writer) error {
	if f.UncompressedSize64 > math.MaxInt64 {
		return fmt.Errorf("%s: entry too large", f.Name)
	}
	limit := int64(f.UncompressedSize64)
	rc, err := f.Open()
	if err != nil {
		return fmt.Errorf("%s: %w", f.Name, err)
	}
	defer rc.Close()

	written, err := io.Copy(dst, &io.LimitedReader{R: ctxReader{ctx: ctx, r: rc}, N: limit})
	if err != nil {
		return fmt.Errorf("%s: %w", f.Name, err)
	}
	var extra [1]byte
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		n, err := rc.Read(extra[:])
		if n > 0 {
			return fmt.Errorf("%s: entry exceeds declared size", f.Name)
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
	}
	if written != limit {
		return fmt.Errorf("%s: short entry (%d of %d bytes)", f.Name, written, limit)
	}
	return nil
}

func quickCheck(ctx context.Context, p string) error {
	if err := checkSQLiteHeader(p); err != nil {
		return fmt.Errorf("%s: %w", filepath.Base(p), err)
	}
	db, err := sql.Open(sqlite.DriverName, sqliteDSN(p))
	if err != nil {
		return fmt.Errorf("%s: %w", filepath.Base(p), err)
	}
	db.SetMaxOpenConns(1)
	checkErr := runQuickCheck(ctx, db)
	closeErr := db.Close()
	if checkErr != nil {
		return fmt.Errorf("%s: %w", filepath.Base(p), checkErr)
	}
	if closeErr != nil {
		return fmt.Errorf("%s: %w", filepath.Base(p), closeErr)
	}
	return nil
}

func runQuickCheck(ctx context.Context, db *sql.DB) error {
	rows, err := db.QueryContext(ctx, "PRAGMA quick_check")
	if err != nil {
		return err
	}
	defer rows.Close()
	var results []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return err
		}
		results = append(results, s)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(results) != 1 || results[0] != "ok" {
		return fmt.Errorf("quick_check failed: %s", strings.Join(results, "; "))
	}
	return nil
}

type ctxReader struct {
	ctx context.Context
	r   io.Reader
}

func (c ctxReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}

type ctxWriter struct {
	ctx context.Context
	w   io.Writer
}

func (c ctxWriter) Write(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.w.Write(p)
}
