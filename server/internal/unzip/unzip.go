// Package unzip unpacks zip archives safely into a fresh folder, repairing
// legacy non-UTF-8 file names with encfix and enforcing entry and size limits.
package unzip

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"liner/internal/encfix"
	"liner/internal/safename"
)

var (
	ErrEncrypted = errors.New("zip archive is encrypted")
	ErrBroken    = errors.New("zip archive is broken")
	ErrTooLarge  = errors.New("zip archive is too large")
)

// Limits is how much a zip may hold, which is checked before anything is
// written, and what of it is wanted.
type Limits struct {
	Files int
	Bytes int64
	// Keep says from its name whether a file is wanted; nil wants all.
	Keep func(name string) bool
	// Room returns an error when there is no room for need more bytes. It is
	// asked at the start and again now and then; may be nil.
	Room func(need int64) error
}

// Extracted is what came out of a zip.
type Extracted struct {
	Files int
	Bytes int64
	Left  []string // the files that were not wanted
}

// roomStep is how much is written before Room is asked again.
const roomStep = 64 << 20

// Extract unpacks the zip file into dir, which must not exist yet.
// On any error after dir is created, dir is removed.
func Extract(ctx context.Context, file, dir string, lim Limits) (Extracted, error) {
	var out Extracted
	err := extract(ctx, file, dir, lim, &out)
	return out, err
}

func extract(ctx context.Context, file, dir string, lim Limits, out *Extracted) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if _, err := os.Lstat(dir); err == nil {
		return fmt.Errorf("target exists: %w", fs.ErrExist)
	}
	f, err := os.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return err
	}
	zr, err := zip.NewReader(f, st.Size())
	if err != nil {
		return fmt.Errorf("%w: %w", ErrBroken, err)
	}
	if len(zr.File) > lim.Files {
		return ErrTooLarge
	}

	var suspects []string
	for _, zf := range zr.File {
		if zf.Flags&0x1 != 0 || zf.Method == 99 {
			return ErrEncrypted
		}
		if zf.Mode()&fs.ModeSymlink != 0 || strings.IndexByte(zf.Name, 0) >= 0 {
			continue
		}
		if zf.Flags&0x800 == 0 && !utf8.ValidString(zf.Name) {
			suspects = append(suspects, bytesToLatin1(zf.Name))
		}
	}
	bestEnc := ""
	if len(suspects) > 0 {
		if a := encfix.Analyze(suspects); len(a.Results) > 0 && a.Results[0].Valid > 0 {
			bestEnc = a.Results[0].ID
		}
	}

	type entry struct {
		zf    *zip.File
		parts []string
	}
	var wanted []entry
	var left int64 // still to be written
	for _, zf := range zr.File {
		if zf.Mode()&fs.ModeSymlink != 0 || strings.IndexByte(zf.Name, 0) >= 0 {
			continue
		}
		name := decodeName(zf, bestEnc)
		if strings.IndexByte(name, 0) >= 0 {
			continue
		}
		isDir := zf.FileInfo().IsDir() || strings.HasSuffix(name, "/") || strings.HasSuffix(name, "\\")
		parts, keep := safeParts(name, isDir)
		if !keep || isDir {
			continue
		}
		if lim.Keep != nil && !lim.Keep(parts[len(parts)-1]) {
			out.Left = append(out.Left, path.Join(parts...))
			continue
		}
		// no file gets larger than it says here, see copyExact
		if zf.UncompressedSize64 > uint64(max(lim.Bytes-left, 0)) {
			return ErrTooLarge
		}
		left += int64(zf.UncompressedSize64)
		wanted = append(wanted, entry{zf, parts})
	}
	room := func() error {
		if lim.Room == nil {
			return nil
		}
		return lim.Room(left)
	}
	if err := room(); err != nil {
		return err
	}

	if err := os.MkdirAll(filepath.Dir(dir), 0o755); err != nil {
		return err
	}
	if err := os.Mkdir(dir, 0o755); err != nil {
		return err
	}
	ok := false
	defer func() {
		if !ok {
			os.RemoveAll(dir)
		}
	}()

	dirs := map[string]string{}
	taken := map[string]bool{}
	since := 0
	wrote := func(n int) error {
		left -= int64(n)
		if since += n; since < roomStep {
			return nil
		}
		since = 0
		return room()
	}
	for _, e := range wanted {
		if err := ctx.Err(); err != nil {
			return err
		}
		dst := filepath.Join(dir, filepath.FromSlash(uniquePath(e.parts, dirs, taken)))
		n, err := extractFile(ctx, e.zf, dst, int64(e.zf.UncompressedSize64), wrote)
		if err != nil {
			return err
		}
		out.Files++
		out.Bytes += n
	}

	ok = true
	return nil
}

func decodeName(zf *zip.File, bestEnc string) string {
	if zf.Flags&0x800 != 0 || utf8.ValidString(zf.Name) {
		return zf.Name
	}
	if bestEnc != "" {
		if out, ok := encfix.Decode(bytesToLatin1(zf.Name), bestEnc); ok {
			return out
		}
	}
	return replaceInvalid(zf.Name)
}

func bytesToLatin1(raw string) string {
	var b strings.Builder
	b.Grow(len(raw) * 2)
	for i := 0; i < len(raw); i++ {
		b.WriteRune(rune(raw[i]))
	}
	return b.String()
}

func replaceInvalid(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	for i := 0; i < len(raw); {
		if raw[i] < utf8.RuneSelf {
			b.WriteByte(raw[i])
			i++
			continue
		}
		r, sz := utf8.DecodeRuneInString(raw[i:])
		if r == utf8.RuneError && sz == 1 {
			b.WriteByte('_')
			i++
			continue
		}
		b.WriteRune(r)
		i += sz
	}
	return b.String()
}

func safeParts(name string, isDir bool) ([]string, bool) {
	s := strings.ReplaceAll(name, "\\", "/")
	s = strings.TrimLeft(s, "/")
	if len(s) >= 2 && isASCIIAlpha(s[0]) && s[1] == ':' {
		s = strings.TrimLeft(s[2:], "/")
	}
	raw := strings.Split(s, "/")
	var kept []string
	for _, p := range raw {
		switch p {
		case "", ".":
			continue
		case "..":
			return nil, false
		}
		if strings.HasPrefix(p, ".") || p == "__MACOSX" {
			return nil, false
		}
		kept = append(kept, p)
	}
	if len(kept) == 0 {
		return nil, false
	}
	if !isDir {
		last := kept[len(kept)-1]
		if strings.EqualFold(last, "Thumbs.db") || strings.EqualFold(last, "desktop.ini") {
			return nil, false
		}
	}
	for i, p := range kept {
		kept[i] = safename.Existing(p)
	}
	return kept, true
}

func isASCIIAlpha(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

// uniquePath resolves case-insensitive collisions across directories and files.
// Matching directories share their first spelling; colliding file names get " (2)".
func uniquePath(parts []string, dirs map[string]string, taken map[string]bool) string {
	cur := ""
	for _, d := range parts[:len(parts)-1] {
		cand := path.Join(cur, d)
		low := strings.ToLower(cand)
		if existing, ok := dirs[low]; ok {
			cur = existing
			continue
		}
		if taken[low] {
			for n := 2; taken[strings.ToLower(cand)]; n++ {
				cand = fmt.Sprintf("%s (%d)", path.Join(cur, d), n)
			}
			low = strings.ToLower(cand)
		}
		dirs[low] = cand
		taken[low] = true
		cur = cand
	}
	leaf := parts[len(parts)-1]
	full := path.Join(cur, leaf)
	ext := path.Ext(leaf)
	stem := strings.TrimSuffix(leaf, ext)
	for n := 2; taken[strings.ToLower(full)]; n++ {
		full = path.Join(cur, fmt.Sprintf("%s (%d)%s", stem, n, ext))
	}
	taken[strings.ToLower(full)] = true
	return full
}

func extractFile(ctx context.Context, zf *zip.File, dst string, declared int64, wrote func(int) error) (int64, error) {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return 0, err
	}
	rc, err := zf.Open()
	if err != nil {
		return 0, fmt.Errorf("%w: %w", ErrBroken, err)
	}
	defer rc.Close()

	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return 0, err
	}
	n, err := copyExact(ctx, out, rc, declared, wrote)
	if err != nil {
		out.Close()
		return 0, err
	}
	if err := rc.Close(); err != nil {
		out.Close()
		return 0, fmt.Errorf("%w: %w", ErrBroken, err)
	}
	if err := out.Close(); err != nil {
		return 0, err
	}
	if !zf.Modified.IsZero() {
		_ = os.Chtimes(dst, zf.Modified, zf.Modified)
	}
	return n, nil
}

// copyExact copies from rc into out, verifying that rc yields no more than
// declared bytes and reaches EOF so archive/zip verifies the entry's CRC.
// Read errors are wrapped as ErrBroken; write errors (such as ENOSPC) and those of
// wrote, which is told of every write, pass through.
func copyExact(ctx context.Context, out io.Writer, rc io.Reader, declared int64, wrote func(int) error) (int64, error) {
	buf := make([]byte, 32*1024)
	var total int64
	for {
		if err := ctx.Err(); err != nil {
			return total, err
		}
		nr, rerr := rc.Read(buf)
		if nr > 0 {
			if total+int64(nr) > declared {
				return total, fmt.Errorf("%w: entry larger than header", ErrBroken)
			}
			nw, werr := out.Write(buf[:nr])
			total += int64(nw)
			if werr != nil {
				return total, werr
			}
			if nw != nr {
				return total, io.ErrShortWrite
			}
			if err := wrote(nw); err != nil {
				return total, err
			}
		}
		if rerr == io.EOF {
			return total, nil
		}
		if rerr != nil {
			return total, fmt.Errorf("%w: %w", ErrBroken, rerr)
		}
	}
}
