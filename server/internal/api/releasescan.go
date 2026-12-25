package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/musicbrainz"
	"liner/internal/pace"
	"liner/internal/store"
)

// Looking all albums up in MusicBrainz ahead of time. The answers only go into
// the cache editors' own searches read, so those are answered at once; no album
// is linked. What is cached is not asked for again, so a job that was
// interrupted goes on where it stopped when started anew.

// It is in no hurry: MusicBrainz allows a request a second, but a whole library
// is asked about far more slowly, and slower still after a failure. Editors searching meanwhile do not wait for it.
var (
	releaseScanGap     = 10 * time.Second
	releaseScanBackoff = 2 * time.Minute
)

// releaseScanFailLimit: so many failed albums in a row stop the job.
const releaseScanFailLimit = 5

type releaseScanJob struct {
	Albums int `json:"albums"`
	// Done counts the albums gone through, Found those with a release to pick
	// or linked already.
	Done    int  `json:"done"`
	Found   int  `json:"found"`
	Failed  int  `json:"failed"`
	Running bool `json:"running"`
	// Stopped: cancelled; Error: the code it gave up with.
	Stopped bool   `json:"stopped,omitempty"`
	Error   string `json:"error,omitempty"`
	// LastFailure says what went wrong with the album that failed last.
	LastFailure string     `json:"lastFailure,omitempty"`
	StartedAt   time.Time  `json:"startedAt"`
	FinishedAt  *time.Time `json:"finishedAt,omitempty"`

	cancel context.CancelFunc
}

type releaseScan struct {
	mu  sync.Mutex
	job *releaseScanJob
}

func (r *releaseScan) update(f func(*releaseScanJob)) {
	r.mu.Lock()
	f(r.job)
	r.mu.Unlock()
}

// scannedAlbum is an album to look up, with the releases already named for it.
type scannedAlbum struct {
	id, name, linked, tagged string
}

func (s *Server) albumsToScan() ([]scannedAlbum, error) {
	var albums []store.AlbumRef
	if err := s.db.Where("gone_at IS NULL").Order("album_id").Find(&albums).Error; err != nil {
		return nil, err
	}
	var metas []store.AlbumMeta
	if err := s.db.Select("album_id", "release_id").Where("release_id <> ''").Find(&metas).Error; err != nil {
		return nil, err
	}
	linked := make(map[string]string, len(metas))
	for _, m := range metas {
		linked[m.AlbumID] = m.ReleaseID
	}
	out := make([]scannedAlbum, 0, len(albums))
	for _, a := range albums {
		if strings.TrimSpace(a.Name) != unknownAlbum {
			out = append(out, scannedAlbum{a.AlbumID, a.Name, linked[a.AlbumID], taggedRelease(a)})
		}
	}
	return out, nil
}

// releaseScanStatus is the job in progress, or the last one.
func (s *Server) releaseScanStatus(c *gin.Context) {
	s.releaseScan.mu.Lock()
	defer s.releaseScan.mu.Unlock()
	c.JSON(200, gin.H{"job": s.releaseScan.job})
}

func (s *Server) startReleaseScan(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	albums, err := s.albumsToScan()
	if err != nil {
		fail(c, err)
		return
	}
	s.releaseScan.mu.Lock()
	defer s.releaseScan.mu.Unlock()
	if s.releaseScan.job != nil && s.releaseScan.job.Running {
		c.JSON(http.StatusConflict, gin.H{"error": "the library is being looked up already", "code": "releaseScanBusy"})
		return
	}
	// it outlives the request
	ctx, cancel := context.WithCancel(musicbrainz.Bulk(context.Background(), "library-scan"))
	ctx = musicbrainz.Slowly(ctx, &pace.Pace{Every: releaseScanGap, Burst: 1})
	job := &releaseScanJob{Albums: len(albums), Running: true, StartedAt: time.Now().UTC(), cancel: cancel}
	s.releaseScan.job = job
	go s.runReleaseScan(ctx, albums)
	c.JSON(http.StatusAccepted, gin.H{"job": job})
}

// stopReleaseScan cancels the job. What it found stays cached.
func (s *Server) stopReleaseScan(c *gin.Context) {
	s.releaseScan.mu.Lock()
	defer s.releaseScan.mu.Unlock()
	if job := s.releaseScan.job; job != nil && job.Running {
		job.cancel()
	}
	c.JSON(200, gin.H{"job": s.releaseScan.job})
}

func (s *Server) runReleaseScan(ctx context.Context, albums []scannedAlbum) {
	code, failing := "", 0
	for _, a := range albums {
		if ctx.Err() != nil {
			break
		}
		if !s.settingOn(setReleases) {
			code = "releaseLookupOff"
			break
		}
		found, err := s.scanRelease(ctx, a)
		if ctx.Err() != nil {
			break
		}
		s.releaseScan.update(func(j *releaseScanJob) {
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
		log.Printf("look up release of %q: %v", a.name, err)
		if failing++; failing >= releaseScanFailLimit {
			code = "releaseScanFailed"
			break
		}
		select {
		case <-time.After(releaseScanBackoff):
		case <-ctx.Done():
		}
	}
	s.releaseScan.update(func(j *releaseScanJob) {
		now := time.Now().UTC()
		j.Running, j.FinishedAt, j.Error = false, &now, code
		j.Stopped = ctx.Err() != nil
		j.cancel()
		log.Printf("looking releases up: %d of %d albums, %d found, %d failed %s", j.Done, j.Albums, j.Found, j.Failed, code)
	})
}

// scanRelease caches what an editor linking the album would wait for: the
// candidates, and the details of the release likely to be picked.
func (s *Server) scanRelease(ctx context.Context, a scannedAlbum) (found bool, err error) {
	if a.linked != "" {
		_, err := s.release(ctx, a.linked)
		return true, ignoreNoRelease(err)
	}
	album, err := s.sub.Album(ctx, s.creds(), a.id)
	if err != nil {
		return false, err
	}
	cs, asked, err := s.findReleases(ctx, album, "")
	if err == nil {
		err = asked.err // an expired answer hides it
	}
	if err != nil {
		return len(cs) > 0, err
	}
	likely := []string{a.tagged}
	if len(cs) > 0 && cs[0].Match == musicbrainz.MatchSure && cs[0].ID != a.tagged {
		likely = append(likely, cs[0].ID)
	}
	for _, id := range likely {
		if id == "" {
			continue
		}
		if _, err := s.release(ctx, id); ignoreNoRelease(err) != nil {
			return len(cs) > 0, err
		}
	}
	return len(cs) > 0, nil
}

// ignoreNoRelease: that a release was deleted is an answer too.
func ignoreNoRelease(err error) error {
	if errors.Is(err, musicbrainz.ErrNotFound) {
		return nil
	}
	return err
}
