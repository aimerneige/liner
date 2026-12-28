package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/fanart"
	"liner/internal/musicbrainz"
	"liner/internal/pace"
	"liner/internal/store"
)

// Asking Fanart.tv about every linked album ahead of time. Like the release
// scan it only fills the cache editors read; no picture is downloaded. The
// library list then tells which albums have artwork there.
var (
	fanartScanGap     = 5 * time.Second
	fanartScanBackoff = 2 * time.Minute
)

// fanartScanFailLimit: so many failed albums in a row stop the job.
const fanartScanFailLimit = 5

type fanartScanJob struct {
	Albums int `json:"albums"`
	// Done counts the albums gone through, Found those with artwork.
	Done    int  `json:"done"`
	Found   int  `json:"found"`
	Failed  int  `json:"failed"`
	Running bool `json:"running"`
	// Stopped: cancelled; Error: the code it gave up with.
	Stopped     bool       `json:"stopped,omitempty"`
	Error       string     `json:"error,omitempty"`
	LastFailure string     `json:"lastFailure,omitempty"`
	StartedAt   time.Time  `json:"startedAt"`
	FinishedAt  *time.Time `json:"finishedAt,omitempty"`

	cancel context.CancelFunc
}

type fanartScan struct {
	mu  sync.Mutex
	job *fanartScanJob
}

func (f *fanartScan) update(change func(*fanartScanJob)) {
	f.mu.Lock()
	change(f.job)
	f.mu.Unlock()
}

func (s *Server) fanartScanStatus(c *gin.Context) {
	s.fanartScan.mu.Lock()
	defer s.fanartScan.mu.Unlock()
	c.JSON(200, gin.H{"job": s.fanartScan.job})
}

func (s *Server) startFanartScan(c *gin.Context) {
	if !s.requireFanart(c) {
		return
	}
	all, err := s.albumsToScan()
	if err != nil {
		fail(c, err)
		return
	}
	// Fanart.tv knows albums by release group, which only a linked release names
	albums := make([]scannedAlbum, 0, len(all))
	for _, a := range all {
		if a.linked != "" {
			albums = append(albums, a)
		}
	}
	s.fanartScan.mu.Lock()
	defer s.fanartScan.mu.Unlock()
	if s.fanartScan.job != nil && s.fanartScan.job.Running {
		c.JSON(http.StatusConflict, gin.H{"error": "the library is being looked up already", "code": "releaseScanBusy"})
		return
	}
	// it outlives the request
	ctx, cancel := context.WithCancel(musicbrainz.Bulk(context.Background(), "library-scan"))
	ctx = musicbrainz.Slowly(ctx, &pace.Pace{Every: releaseScanGap, Burst: 1})
	job := &fanartScanJob{Albums: len(albums), Running: true, StartedAt: time.Now().UTC(), cancel: cancel}
	s.fanartScan.job = job
	go s.runFanartScan(ctx, albums)
	c.JSON(http.StatusAccepted, gin.H{"job": job})
}

// stopFanartScan cancels the job. What it found stays cached.
func (s *Server) stopFanartScan(c *gin.Context) {
	s.fanartScan.mu.Lock()
	defer s.fanartScan.mu.Unlock()
	if job := s.fanartScan.job; job != nil && job.Running {
		job.cancel()
	}
	c.JSON(200, gin.H{"job": s.fanartScan.job})
}

func (s *Server) runFanartScan(ctx context.Context, albums []scannedAlbum) {
	gap := &pace.Pace{Every: fanartScanGap, Burst: 1}
	code, failing := "", 0
	for _, a := range albums {
		if ctx.Err() != nil {
			break
		}
		if !s.fanartOn() {
			code = "fanartOff"
			break
		}
		found, err := s.scanFanart(ctx, gap, a.linked)
		if ctx.Err() != nil {
			break
		}
		s.fanartScan.update(func(j *fanartScanJob) {
			j.Done++
			if found {
				j.Found++
			}
			if err != nil {
				j.Failed++
				j.LastFailure = a.name + ": " + err.Error()
			}
		})
		if err == nil {
			failing = 0
			continue
		}
		log.Printf("look up Fanart.tv artwork of %q: %v", a.name, err)
		if errors.Is(err, fanart.ErrKey) {
			code = "fanartKey" // no other album would fare better
			break
		}
		if failing++; failing >= fanartScanFailLimit {
			code = "releaseScanFailed"
			break
		}
		select {
		case <-time.After(fanartScanBackoff):
		case <-ctx.Done():
		}
	}
	s.fanartScan.update(func(j *fanartScanJob) {
		now := time.Now().UTC()
		j.Running, j.FinishedAt, j.Error = false, &now, code
		j.Stopped = ctx.Err() != nil
		j.cancel()
		log.Printf("looking Fanart.tv up: %d of %d albums, %d found, %d failed %s", j.Done, j.Albums, j.Found, j.Failed, code)
	})
}

func (s *Server) scanFanart(ctx context.Context, gap *pace.Pace, release string) (found bool, err error) {
	r, err := s.release(ctx, release)
	if err != nil || r.GroupID == "" {
		return false, ignoreNoRelease(err)
	}
	var failed error // an expired answer hides it
	images, err := cachedSearch(ctx, s, fanartCache+"album", r.GroupID, func() ([]fanart.Image, error) {
		var got []fanart.Image
		if failed = gap.Wait(ctx); failed == nil {
			got, failed = s.fanart.List(ctx, s.fanartKeys(), "album", r.GroupID)
		}
		return got, failed
	})
	if err == nil {
		err = failed
	}
	return len(images) > 0, err
}

type fanartCount struct {
	Cover int `json:"cover,omitempty"`
	Disc  int `json:"disc,omitempty"`
}

// fanartCounts is how many images Fanart.tv is known to have for releases, by
// release ID. It reads the cache only.
func (s *Server) fanartCounts() (map[string]*fanartCount, error) {
	if !s.fanartOn() {
		return nil, nil
	}
	groups := map[string]*fanartCount{}
	err := store.EachSearch(s.db, fanartCache+"album", func(group string, cached cachedCandidates[fanart.Image]) {
		if len(cached.Candidates) == 0 {
			return
		}
		n := &fanartCount{}
		for _, im := range cached.Candidates {
			if im.Kind == store.KindDisc {
				n.Disc++
			} else {
				n.Cover++
			}
		}
		groups[group] = n
	})
	if err != nil || len(groups) == 0 {
		return nil, err
	}
	out := map[string]*fanartCount{}
	err = store.EachSearch(s.db, releaseCache, func(release string, cached cachedCandidates[struct {
		GroupID string `json:"groupId"`
	}]) {
		if len(cached.Candidates) > 0 {
			if n := groups[cached.Candidates[0].GroupID]; n != nil {
				out[release] = n
			}
		}
	})
	return out, err
}
