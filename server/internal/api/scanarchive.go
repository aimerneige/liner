package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/musicbrainz"
	"liner/internal/store"
)

// Keeping scans on the server. By default a scan is only passed on when an
// editor opens it, and nothing of it is kept. When an editor asks, all scans of
// an album's release, or of every release albums are linked to, are
// downloaded once, slowly, and kept for good: turning MusicBrainz or the
// archive off only hides the buttons, and nothing is ever pruned.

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
	Stopped    bool       `json:"stopped,omitempty"`
	Error      string     `json:"error,omitempty"`
	StartedAt  time.Time  `json:"startedAt"`
	FinishedAt *time.Time `json:"finishedAt,omitempty"`

	cancel context.CancelFunc
}

type scanArchive struct {
	mu  sync.Mutex
	job *scanJob
}

func (s *Server) scanArchiveOn() bool { return s.settingOn(setReleases) && s.settingOn(setScanArchive) }

func (s *Server) requireScanArchive(c *gin.Context) bool {
	if !s.scanArchiveOn() {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "keeping scans is turned off in the settings", "code": "scanArchiveOff"})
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
	var m store.AlbumMeta
	if err := s.db.Select("release_id").Where("album_id = ?", c.Param("id")).Limit(1).Find(&m).Error; err != nil {
		fail(c, err)
		return
	}
	if m.ReleaseID == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "the album is not linked to a release", "code": "releaseNotLinked"})
		return
	}
	s.startScanJob(c, &scanJob{Scope: "album", AlbumID: c.Param("id")}, []string{m.ReleaseID}, scanGapAlbum)
}

// archiveLibrary keeps all scans of every release albums are linked to.
func (s *Server) archiveLibrary(c *gin.Context) {
	if !s.requireScanArchive(c) {
		return
	}
	ids, err := store.LinkedReleases(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	s.startScanJob(c, &scanJob{Scope: "library"}, ids, scanGapLibrary)
}

func (s *Server) startScanJob(c *gin.Context, job *scanJob, releases []string, gap time.Duration) {
	s.scans.mu.Lock()
	defer s.scans.mu.Unlock()
	if s.scans.job != nil && s.scans.job.Running {
		c.JSON(http.StatusConflict, gin.H{"error": "scans are being kept already", "code": "scanArchiveBusy"})
		return
	}
	// it outlives the request, and says it is a bulk download
	ctx, cancel := context.WithCancel(musicbrainz.Bulk(context.Background()))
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

func (s *Server) runScanJob(ctx context.Context, job *scanJob, releases []string, gap time.Duration) {
	defer job.cancel()
	run := &scanRun{s: s, ctx: ctx, gap: gap}
	var err error
	for _, id := range releases {
		if err = run.release(job, id); err != nil {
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

// failed counts a failed request; err stops the job when too many failed.
func (r *scanRun) failed(job *scanJob, what string, err error) error {
	log.Printf("keep scan %s: %v", what, err)
	r.s.updateScanJob(job, func(j *scanJob) { j.Failed++ })
	if errors.Is(err, musicbrainz.ErrNotFound) {
		return nil // the archive answered, it just has no such file
	}
	if r.failing++; r.failing >= scanFailLimit {
		return err
	}
	return nil
}

func (r *scanRun) release(job *scanJob, id string) error {
	images, err := r.list(id)
	if err != nil {
		if r.ctx.Err() != nil || errors.Is(err, errScanArchiveOff) {
			return err
		}
		return r.failed(job, id, err)
	}
	kept, err := store.KeptScans(r.s.db, id)
	if err != nil {
		return err
	}
	for i, im := range images {
		types, _ := json.Marshal(im.Types)
		files := []struct {
			name string
			row  store.ReleaseScan
		}{
			{im.Thumb, store.ReleaseScan{ReleaseID: id, File: im.Thumb}},
			{im.File, store.ReleaseScan{ReleaseID: id, File: im.File, Original: true, Thumb: im.Thumb, Types: string(types), Comment: im.Comment, Position: i}},
		}
		for _, f := range files {
			if kept[f.name] {
				r.s.updateScanJob(job, func(j *scanJob) { j.Kept++ })
				continue
			}
			u, ok := r.s.releases.ScanURL(id, f.name)
			if !ok {
				continue
			}
			data, err := r.download(u)
			if err != nil {
				if r.ctx.Err() != nil || errors.Is(err, errScanArchiveOff) {
					return err
				}
				if err := r.failed(job, id+"/"+f.name, err); err != nil {
					return err
				}
				continue
			}
			r.failing = 0
			f.row.Mime = http.DetectContentType(data)
			if err := store.PutScan(r.s.db, r.s.files.Scans, f.row, data); err != nil {
				return err // the disk, not the archive: no use going on
			}
			r.s.updateScanJob(job, func(j *scanJob) { j.Saved++ })
		}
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
		if kept, err := store.KeptScans(r.s.db, id); err == nil && len(kept) > 0 {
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

// download takes a thumbnail from the cache if it is there, else asks.
func (r *scanRun) download(u string) ([]byte, error) {
	if data, _, err := store.GetImage(r.s.db, r.s.files.Remote, u); err == nil {
		if _, ok := detectRemotePicture(data); ok {
			return data, nil
		}
	}
	if err := r.wait(); err != nil {
		return nil, err
	}
	return r.s.releases.Download(r.ctx, u)
}
