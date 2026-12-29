package api

import (
	"context"
	"errors"
	"io"
	"time"
)

// An import must not fill the disk: the database is usually on the same one,
// and so may be what else the computer does.

const (
	minDiskReserve = 1 << 30
	maxDiskReserve = 5 << 30
	// roomStep is how much is written before the disk is looked at again,
	// since others write to it as well
	roomStep = 64 << 20
	// maxUnpacked and maxUnpackedFiles are for all zips of an import together
	maxUnpacked      = 20 << 30
	maxUnpackedFiles = 20000

	importCleanEvery = time.Hour
)

var errDiskLow = errors.New("not enough free disk space")

// diskReserve is what an import leaves free: 5 % of the disk, within limits.
func diskReserve(total uint64) uint64 {
	return min(max(total/20, minDiskReserve), maxDiskReserve)
}

// room says errDiskLow unless need more bytes fit on the disk of dir. Where the
// system cannot tell, as for some network folders, everything fits.
func (st *importStore) room(dir string, need int64) error {
	free, total, err := st.space(dir)
	if err != nil || total == 0 {
		return nil
	}
	if free < diskReserve(total)+uint64(max(need, 0)) {
		return errDiskLow
	}
	return nil
}

// roomWriter stops writing once the disk has no room left.
type roomWriter struct {
	io.Writer
	room  func(need int64) error
	since int
}

func (w *roomWriter) Write(p []byte) (int, error) {
	if w.since >= roomStep {
		if err := w.room(0); err != nil {
			return 0, err
		}
		w.since = 0
	}
	n, err := w.Writer.Write(p)
	w.since += n
	return n, err
}

// diskCode is the error code when there was no room on the disk, or empty.
func diskCode(err error) string {
	switch {
	case errors.Is(err, errDiskLow):
		return "diskLow"
	case isDiskFull(err):
		return "diskFull"
	}
	return ""
}

// addMusic copies a staged file into the music folder if there is room for it.
func (s *Server) addMusic(dst, src string, size int64) error {
	// what is there already is skipped, which takes no room
	if !s.tags.lib.Exists(dst) {
		if err := s.imports.room(s.tags.lib.Root(), size); err != nil {
			return err
		}
	}
	return s.tags.lib.Add(dst, src)
}

// CleanImports removes the files of imports nobody finished, until ctx ends.
func (s *Server) CleanImports(ctx context.Context) {
	t := time.NewTicker(importCleanEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-t.C:
			s.imports.pruneExpired(now)
		}
	}
}
