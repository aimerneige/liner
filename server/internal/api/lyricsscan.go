package api

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// Finding lyrics for every song that has none, one song after the other. Only
// reliable matches are saved, and never over lyrics saved in Liner or in the
// file. Songs without a match are remembered for a while, so a job that was
// interrupted goes on where it stopped when started anew.

// The lyric sources are free services: the pauses are long on purpose. Songs
// that need no search are gone through without one.
var (
	lyricsScanSongGap  = 5 * time.Second
	lyricsScanAlbumGap = 20 * time.Second
	lyricsScanBackoff  = 2 * time.Minute
)

const (
	// lyricsScanFailLimit: so many failed songs in a row stop the job.
	lyricsScanFailLimit = 5
	// lyricsScanRetry is how long a song without a match is not searched again.
	lyricsScanRetry = 30 * 24 * time.Hour
	// lyricsScanCache is the "provider" the songs without a match are kept under.
	lyricsScanCache = "lyrics-scan"
)

type lyricsScanJob struct {
	// First is the source preferred throughout, "" to go by score: a change of
	// the setting does not reach a job that runs.
	First string `json:"first"`
	// Songs counts those without saved lyrics when the job began.
	Songs int `json:"songs"`
	// Done counts the songs gone through, Saved those that got lyrics.
	Done    int  `json:"done"`
	Saved   int  `json:"saved"`
	Failed  int  `json:"failed"`
	Running bool `json:"running"`
	// Stopped: cancelled; Error: the code it gave up with.
	Stopped bool   `json:"stopped,omitempty"`
	Error   string `json:"error,omitempty"`
	// LastFailure says what went wrong with the song that failed last.
	LastFailure string     `json:"lastFailure,omitempty"`
	StartedAt   time.Time  `json:"startedAt"`
	FinishedAt  *time.Time `json:"finishedAt,omitempty"`

	cancel context.CancelFunc
}

type lyricsScan struct {
	mu  sync.Mutex
	job *lyricsScanJob
}

func (l *lyricsScan) update(f func(*lyricsScanJob)) {
	l.mu.Lock()
	f(l.job)
	l.mu.Unlock()
}

// lyricsScanStatus is the job in progress, or the last one.
func (s *Server) lyricsScanStatus(c *gin.Context) {
	s.lyricsScan.mu.Lock()
	defer s.lyricsScan.mu.Unlock()
	c.JSON(200, gin.H{"job": s.lyricsScan.job})
}

func (s *Server) startLyricsScan(c *gin.Context) {
	first, ok := lyricsFirstQuery(c)
	if !ok {
		return
	}
	if first == nil {
		v := s.lyricsFirst()
		first = &v
	}
	var ids []string
	err := s.db.Model(&store.SongRef{}).Where("gone_at IS NULL").
		Where("song_id NOT IN (?)", s.db.Model(&store.Lyric{}).Select("song_id")).
		Where("song_id NOT IN (?)", s.db.Model(&store.SongMark{}).Select("song_id")).
		Order("album_id, disc_no, track, title").Pluck("song_id", &ids).Error
	if err != nil {
		fail(c, err)
		return
	}
	s.lyricsScan.mu.Lock()
	defer s.lyricsScan.mu.Unlock()
	if s.lyricsScan.job != nil && s.lyricsScan.job.Running {
		c.JSON(http.StatusConflict, gin.H{"error": "lyrics are being looked up already", "code": "lyricsScanBusy"})
		return
	}
	// it outlives the request
	ctx, cancel := context.WithCancel(context.Background())
	job := &lyricsScanJob{First: *first, Songs: len(ids), Running: true, StartedAt: time.Now().UTC(), cancel: cancel}
	s.lyricsScan.job = job
	go s.runLyricsScan(ctx, ids, session(c).Username, *first)
	c.JSON(http.StatusAccepted, gin.H{"job": job})
}

// stopLyricsScan cancels the job. The lyrics it found stay.
func (s *Server) stopLyricsScan(c *gin.Context) {
	s.lyricsScan.mu.Lock()
	defer s.lyricsScan.mu.Unlock()
	if job := s.lyricsScan.job; job != nil && job.Running {
		job.cancel()
	}
	c.JSON(200, gin.H{"job": s.lyricsScan.job})
}

func (s *Server) runLyricsScan(ctx context.Context, ids []string, user, first string) {
	code, failing := "", 0
	lastAlbum, searched := "", false // of the last song searched for
	for _, id := range ids {
		if ctx.Err() != nil {
			break
		}
		so, key, err := s.songToScan(ctx, id)
		saved := false
		if err == nil && so != nil {
			// a failure has been waited for already
			if searched && failing == 0 {
				gap := lyricsScanSongGap
				if so.AlbumID != lastAlbum {
					gap = lyricsScanAlbumGap
				}
				pause(ctx, gap)
			}
			if ctx.Err() != nil {
				break
			}
			lastAlbum, searched = so.AlbumID, true
			saved, err = s.scanLyrics(ctx, *so, key, user, first)
		}
		if ctx.Err() != nil && !saved {
			break
		}
		s.lyricsScan.update(func(j *lyricsScanJob) {
			j.Done++
			if saved {
				j.Saved++
			}
			if err != nil {
				j.Failed++
				j.LastFailure = err.Error()
			}
		})
		if err == nil {
			if so != nil { // a song passed over says nothing about the sources
				failing = 0
			}
			continue
		}
		log.Printf("look up lyrics of song %s: %v", id, err)
		if failing++; failing >= lyricsScanFailLimit {
			code = "lyricsScanFailed"
			break
		}
		pause(ctx, lyricsScanBackoff)
	}
	s.lyricsScan.update(func(j *lyricsScanJob) {
		now := time.Now().UTC()
		j.Running, j.FinishedAt, j.Error = false, &now, code
		j.Stopped = ctx.Err() != nil
		j.cancel()
		log.Printf("looking lyrics up: %d of %d songs, %d saved, %d failed %s", j.Done, j.Songs, j.Saved, j.Failed, code)
	})
}

// pause waits for d, or until ctx is cancelled.
func pause(ctx context.Context, d time.Duration) {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
	case <-ctx.Done():
	}
}

// songToScan is the song if it is to be searched for, else nil. The job takes
// hours, so what was so when it began is checked again. key is what the song is
// remembered by when there is no match: it is searched again before long when
// its tags, its titles in Liner or the sources change.
func (s *Server) songToScan(ctx context.Context, id string) (so *subsonic.Song, key string, err error) {
	var ref store.SongRef
	if res := s.db.Where("song_id = ? AND gone_at IS NULL", id).Limit(1).Find(&ref); res.Error != nil || res.RowsAffected == 0 {
		return nil, "", res.Error
	}
	if s.songKind(id) != "" {
		return nil, "", nil
	}
	if _, bound := s.vocalLink(id); bound {
		return nil, "", nil
	}
	if res := s.db.Select("song_id").Where("song_id = ?", id).Limit(1).Find(&store.Lyric{}); res.Error != nil || res.RowsAffected > 0 {
		return nil, "", res.Error
	}
	var album store.AlbumRef
	if err := s.db.Where("album_id = ?", ref.AlbumID).Limit(1).Find(&album).Error; err != nil {
		return nil, "", err
	}
	so = &subsonic.Song{ID: id, AlbumID: ref.AlbumID, Title: ref.Title, Artist: ref.Artist, Album: album.Name, Duration: ref.Duration}
	key = fmt.Sprintf("%t\x00%s\x00%s\x00%s\x00%d", s.settingOn(setNetEase),
		strings.Join(s.lyricTitles(ctx, *so), "\x00"), so.Artist, so.Album, so.Duration)
	var none struct{}
	if at, ok := store.GetSearch(s.db, lyricsScanCache, key, &none); ok && time.Since(at) < lyricsScanRetry {
		return nil, "", nil
	}
	v, err := s.embeddedLyrics(ctx, id)
	if err != nil { // it may have lyrics
		return nil, "", fmt.Errorf("%s: %w", so.Title, err)
	}
	if v.Found {
		return nil, "", nil
	}
	return so, key, nil
}

func (s *Server) scanLyrics(ctx context.Context, so subsonic.Song, key, user, first string) (saved bool, err error) {
	r := s.autoOne(ctx, so, user, false, &first)
	switch {
	case r.Status == "saved":
		return true, nil
	case r.Status == "error":
		return false, errors.New(so.Title + ": " + r.Error)
	case r.Status == "nomatch" && !r.incomplete:
		if err := store.PutSearch(s.db, lyricsScanCache, key, struct{}{}); err != nil {
			log.Printf("remember song %s without lyrics: %v", so.ID, err)
		}
	}
	return false, nil
}
