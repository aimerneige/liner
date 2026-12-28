package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"

	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// The MusicBrainz release an album is. An editor picks it from the candidates;
// only its id is saved, and what MusicBrainz says about it is cached. Its scans
// come from the Cover Art Archive, see scans.go.

// releaseView is an album's release as the client gets it.
type releaseView struct {
	musicbrainz.Release
	// Songs are the release's tracks by the ids of the album's songs.
	Songs map[string]musicbrainz.Track `json:"songs"`
}

func (s *Server) releasesOn(c *gin.Context) bool {
	if !s.settingOn(setReleases) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "MusicBrainz is turned off in the settings", "code": "releaseLookupOff"})
		return false
	}
	return true
}

// releaseAlbum describes the album to look for, with the names corrected in
// Liner, if any.
func (s *Server) releaseAlbum(a *subsonic.Album) musicbrainz.Album {
	v := s.loadExtras([]string{a.ID}).view(*a)
	al := musicbrainz.Album{Title: v.Name, Artist: v.Artist}
	for _, so := range a.Song {
		no, _ := so.Disc()
		al.Songs = append(al.Songs, musicbrainz.Song{ID: so.ID, Disc: no, No: so.Track, Title: so.Title, Length: float64(so.Duration)})
	}
	return al
}

func releaseFailed(c *gin.Context, err error) {
	if errors.Is(err, musicbrainz.ErrNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error(), "code": "noRelease"})
		return
	}
	c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
}

// askedReleases is what MusicBrainz itself answered, if it was asked.
type askedReleases struct {
	// partial is what was found in spite of err.
	partial []musicbrainz.Candidate
	err     error
}

// findReleases lists the releases the album may be, from the cache if it can.
func (s *Server) findReleases(ctx context.Context, a *subsonic.Album, text string) (cs []musicbrainz.Candidate, asked askedReleases, err error) {
	al := s.releaseAlbum(a)
	// the answer depends on all of the album
	key, _ := json.Marshal([]any{text, al})
	cs, err = cachedSearch(ctx, s, "mb-find", string(key), func() ([]musicbrainz.Candidate, error) {
		asked.partial, asked.err = s.releases.Find(ctx, al, text)
		return asked.partial, asked.err
	})
	return cs, asked, err
}

func (s *Server) releaseCandidates(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	text := strings.TrimSpace(c.Query("q"))
	if len(text) > 500 {
		bad(c, "search text too long")
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	cs, asked, err := s.findReleases(work(c), a, text)
	if err != nil && len(asked.partial) > 0 && !refetching(work(c)) {
		// good enough to pick from, but not to be kept
		log.Printf("release search for %q: %v (showing the other results)", a.Name, err)
		cs, err = asked.partial, nil
	}
	if err != nil {
		releaseFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"candidates": cs})
}

// releaseCache names the cached details of releases, by release ID.
const releaseCache = "mb-release-links"

// release answers from the cache when it can. Asking for it anew also forgets its
// scans and other editions, which are asked for again when somebody wants them.
func (s *Server) release(ctx context.Context, id string) (*musicbrainz.Release, error) {
	rs, err := cachedSearch(ctx, s, releaseCache, id, func() ([]musicbrainz.Release, error) {
		r, err := s.releases.Release(ctx, id)
		if err != nil {
			return nil, err
		}
		return []musicbrainz.Release{*r}, nil
	})
	if err != nil {
		return nil, err
	}
	if len(rs) == 0 {
		return nil, musicbrainz.ErrNotFound
	}
	if refetching(ctx) {
		for _, provider := range []string{"caa", "mb-editions"} {
			if err := store.DropSearch(s.db, provider, id); err != nil {
				return nil, err
			}
		}
	}
	return &rs[0], nil
}

func (s *Server) writeRelease(c *gin.Context, a *subsonic.Album, id string) {
	r, err := s.release(work(c), id)
	if err != nil {
		releaseFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"release": releaseView{Release: *r, Songs: r.Tracks(s.releaseAlbum(a))}})
}

// getAlbumRelease answers {"release": null} for an album without one.
func (s *Server) getAlbumRelease(c *gin.Context) {
	var m store.AlbumMeta
	if err := s.db.Select("release_id").Where("album_id = ?", c.Param("id")).Limit(1).Find(&m).Error; err != nil {
		fail(c, err)
		return
	}
	if m.ReleaseID == "" || !s.settingOn(setReleases) {
		c.JSON(200, gin.H{"release": nil})
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	s.writeRelease(c, a, m.ReleaseID)
}

// putAlbumRelease says which release the album is; an empty id takes it back.
func (s *Server) putAlbumRelease(c *gin.Context) {
	var body struct {
		ID string `json:"id"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.ID != "" && !musicbrainz.IsID(body.ID) {
		bad(c, "id must be a MusicBrainz release id or empty")
		return
	}
	if body.ID != "" && !s.releasesOn(c) {
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	if body.ID != "" {
		// an id that does not exist must not be saved
		if _, err := s.release(work(c), body.ID); err != nil {
			releaseFailed(c, err)
			return
		}
	}
	m := store.AlbumMeta{AlbumID: a.ID, ReleaseID: body.ID, UpdatedBy: session(c).Username, UpdatedAt: time.Now()}
	err = s.db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "album_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"release_id", "updated_at", "updated_by"}),
	}).Create(&m).Error
	if err != nil {
		fail(c, err)
		return
	}
	if body.ID == "" {
		c.JSON(200, gin.H{"release": nil})
		return
	}
	s.adoptScans(body.ID)
	s.writeRelease(c, a, body.ID)
}
