package api

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"maps"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/musicbrainz"
	"liner/internal/store"
)

// Downloading all scans at once. An editor clicks a scan to download it, see
// scans.go. When one asks, all scans of an album's release, or of every release
// albums are linked to, are downloaded slowly. They become originals of the
// albums all the same: turning MusicBrainz or the archive off only hides the
// buttons, and nothing is ever pruned.

// Pauses between two requests to the Cover Art Archive. A whole library is
// fetched far more slowly than one album, and slower still after a failure.
var (
	scanGapAlbum   = 3 * time.Second
	scanGapLibrary = 20 * time.Second
	scanGapFailed  = 2 * time.Minute
)

// scanFailLimit: so many failed requests in a row stop the job, as the archive
// is then unwell or has had enough of us.
const scanFailLimit = 5

type scanJob struct {
	// Scope is "album" or "library".
	Scope    string `json:"scope"`
	AlbumID  string `json:"albumId,omitempty"`
	Releases int    `json:"releases"`
	// Done counts the releases gone through.
	Done    int  `json:"done"`
	Saved   int  `json:"saved"`
	Kept    int  `json:"kept"` // were already
	Failed  int  `json:"failed"`
	Running bool `json:"running"`
	// Stopped: cancelled; Error: the code it gave up with.
	Stopped bool   `json:"stopped,omitempty"`
	Error   string `json:"error,omitempty"`
	// LastFailure says what went wrong with the scan that failed last.
	LastFailure string     `json:"lastFailure,omitempty"`
	StartedAt   time.Time  `json:"startedAt"`
	FinishedAt  *time.Time `json:"finishedAt,omitempty"`

	cancel context.CancelFunc
}

type scanArchive struct {
	mu  sync.Mutex
	job *scanJob
}

func (s *Server) scanArchiveOn() bool { return s.settingOn(setReleases) && s.settingOn(setScanArchive) }

func (s *Server) requireScanArchive(c *gin.Context) bool {
	if !s.scanArchiveOn() {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "downloading all scans is turned off in the settings", "code": "scanArchiveOff"})
		return false
	}
	return true
}

// archiveStatus is the job in progress, or the last one, and what is kept.
func (s *Server) archiveStatus(c *gin.Context) {
	st, err := store.KeptScanStats(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	s.scans.mu.Lock()
	var job *scanJob
	if s.scans.job != nil {
		j := *s.scans.job
		job = &j
	}
	s.scans.mu.Unlock()
	c.JSON(200, gin.H{"job": job, "kept": st})
}

// archiveAlbum keeps all scans of the album's release.
func (s *Server) archiveAlbum(c *gin.Context) {
	if !s.requireScanArchive(c) {
		return
	}
	release, ok := s.albumRelease(c)
	if !ok {
		return
	}
	s.startScanJob(c, &scanJob{Scope: "album", AlbumID: c.Param("id")}, map[string][]string{release: {c.Param("id")}}, scanGapAlbum)
}

// archiveLibrary keeps all scans of every release albums are linked to.
func (s *Server) archiveLibrary(c *gin.Context) {
	if !s.requireScanArchive(c) {
		return
	}
	albums, err := store.LinkedAlbums(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	s.startScanJob(c, &scanJob{Scope: "library"}, albums, scanGapLibrary)
}

// startScanJob downloads the scans of the releases for the albums each has.
func (s *Server) startScanJob(c *gin.Context, job *scanJob, releases map[string][]string, gap time.Duration) {
	s.scans.mu.Lock()
	defer s.scans.mu.Unlock()
	if s.scans.job != nil && s.scans.job.Running {
		c.JSON(http.StatusConflict, gin.H{"error": "scans are being kept already", "code": "scanArchiveBusy"})
		return
	}
	// it outlives the request, and says it is a bulk download
	ctx, cancel := context.WithCancel(musicbrainz.Bulk(context.Background(), "scan-archive"))
	job.Releases, job.Running, job.StartedAt, job.cancel = len(releases), true, time.Now().UTC(), cancel
	s.scans.job = job
	go s.runScanJob(ctx, job, releases, gap)
	j := *job
	c.JSON(http.StatusAccepted, gin.H{"job": j})
}

// stopArchive cancels the job. What it saved stays.
func (s *Server) stopArchive(c *gin.Context) {
	s.scans.mu.Lock()
	defer s.scans.mu.Unlock()
	job := s.scans.job
	if job == nil {
		c.JSON(200, gin.H{"job": nil})
		return
	}
	if job.Running {
		job.cancel()
	}
	j := *job
	c.JSON(200, gin.H{"job": j})
}

func (s *Server) updateScanJob(job *scanJob, f func(*scanJob)) {
	s.scans.mu.Lock()
	f(job)
	s.scans.mu.Unlock()
}

// errScanArchiveOff: the archive was turned off while the job ran.
var errScanArchiveOff = errors.New("scanArchiveOff")

func (s *Server) runScanJob(ctx context.Context, job *scanJob, releases map[string][]string, gap time.Duration) {
	defer job.cancel()
	run := &scanRun{s: s, ctx: ctx, gap: gap}
	var err error
	for _, id := range slices.Sorted(maps.Keys(releases)) {
		if err = run.release(job, id, releases[id]); err != nil {
			break
		}
		s.updateScanJob(job, func(j *scanJob) { j.Done++ })
	}
	s.updateScanJob(job, func(j *scanJob) {
		now := time.Now().UTC()
		j.Running, j.FinishedAt = false, &now
		switch {
		case ctx.Err() != nil:
			j.Stopped = true
		case errors.Is(err, errScanArchiveOff):
			j.Error = "scanArchiveOff"
		case err != nil:
			j.Error = "scanArchiveFailed"
		}
		log.Printf("keeping scans (%s): %d of %d releases, %d saved, %d failed, error %v",
			j.Scope, j.Done, j.Releases, j.Saved, j.Failed, err)
	})
}

// scanRun paces one job's requests.
type scanRun struct {
	s     *Server
	ctx   context.Context
	gap   time.Duration
	asked bool // a request was made, so the next one waits
	// failing counts failed requests in a row
	failing int
}

// wait comes before every request to the archive.
func (r *scanRun) wait() error {
	if !r.s.scanArchiveOn() {
		return errScanArchiveOff
	}
	pause := r.gap
	if r.failing > 0 && scanGapFailed > pause {
		pause = scanGapFailed
	}
	if r.asked {
		t := time.NewTimer(pause)
		defer t.Stop()
		select {
		case <-t.C:
		case <-r.ctx.Done():
			return r.ctx.Err()
		}
	}
	r.asked = true
	return r.ctx.Err()
}

// note counts a scan or list that could not be had, and says why.
func (r *scanRun) note(job *scanJob, what string, err error) {
	log.Printf("keep scan %s: %v", what, err)
	r.s.updateScanJob(job, func(j *scanJob) {
		j.Failed++
		j.LastFailure = what + ": " + err.Error()
	})
}

// failed counts a failed request; err stops the job when too many failed.
func (r *scanRun) failed(job *scanJob, what string, err error) error {
	r.note(job, what, err)
	if errors.Is(err, musicbrainz.ErrNotFound) {
		return nil // the archive answered, it just has no such file
	}
	if r.failing++; r.failing >= scanFailLimit {
		return err
	}
	return nil
}

// release downloads what one of the albums lacks of the release.
func (r *scanRun) release(job *scanJob, id string, albums []string) error {
	images, err := r.list(id)
	if err != nil {
		if r.ctx.Err() != nil || errors.Is(err, errScanArchiveOff) {
			return err
		}
		return r.failed(job, id, err)
	}
	have := map[string]bool{} // by album and file
	scans, err := store.ReleaseScans(r.s.db, id)
	if err != nil {
		return err
	}
	for _, x := range scans {
		have[x.AlbumID+"/"+x.Info.File] = true
	}
	for i, im := range images {
		var lack []string
		for _, al := range albums {
			if !have[al+"/"+im.File] {
				lack = append(lack, al)
			}
		}
		if len(lack) == 0 {
			r.s.updateScanJob(job, func(j *scanJob) { j.Kept++ })
			continue
		}
		data, err := r.download(id, im.File)
		if err != nil {
			if r.ctx.Err() != nil || errors.Is(err, errScanArchiveOff) {
				return err
			}
			if err := r.failed(job, id+"/"+im.File, err); err != nil {
				return err
			}
			continue
		}
		r.failing = 0
		pic, err := scanAsset(data)
		if err != nil { // the archive is well, the picture cannot be used
			r.note(job, id+"/"+im.File, err)
			continue
		}
		for _, al := range lack {
			if _, err := r.s.saveScan(al, scanInfo(id, im, i), *pic, data); err != nil {
				return err // the disk, not the archive: no use going on
			}
		}
		r.s.updateScanJob(job, func(j *scanJob) { j.Saved++ })
	}
	return nil
}

// list is what the archive has of the release. An answer kept from before
// does, however old, once some of the release is kept: a whole library is not
// asked again each time.
func (r *scanRun) list(id string) ([]musicbrainz.Image, error) {
	var cached cachedCandidates[musicbrainz.Image]
	at, ok := store.GetSearch(r.s.db, "caa", id, &cached)
	if ok && time.Since(at) < remoteSearchTTL {
		return cached.Candidates, nil
	}
	if ok {
		if have, err := store.ReleaseScans(r.s.db, id); err == nil && len(have) > 0 {
			return cached.Candidates, nil
		}
	}
	if err := r.wait(); err != nil {
		return nil, err
	}
	images, err := r.s.releases.Images(r.ctx, id)
	if err != nil {
		return nil, err
	}
	r.failing = 0
	if err := store.PutSearch(r.s.db, "caa", id, cachedCandidates[musicbrainz.Image]{images}); err != nil {
		log.Printf("cache caa search %q: %v", id, err)
	}
	return images, nil
}

// download asks for a scan, unless somebody downloaded it before.
func (r *scanRun) download(release, file string) ([]byte, error) {
	if data, err := r.s.scanData(release, file); err == nil {
		return data, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	u, ok := r.s.releases.ScanURL(release, file)
	if !ok {
		return nil, musicbrainz.ErrNotFound
	}
	if err := r.wait(); err != nil {
		return nil, err
	}
	return r.s.releases.Download(r.ctx, u)
}
