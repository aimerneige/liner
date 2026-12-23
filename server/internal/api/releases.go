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
// come from the Cover Art Archive, which is only asked when the editor wants
// them, and are cut in the browser like uploads.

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
	al := s.releaseAlbum(a)
	// the answer depends on all of the album
	key, _ := json.Marshal([]any{text, al})
	var partial []musicbrainz.Candidate
	cs, err := cachedSearch(work(c), s, "mb-find", string(key), func() (found []musicbrainz.Candidate, err error) {
		found, err = s.releases.Find(work(c), al, text)
		partial = found
		return found, err
	})
	if err != nil && len(partial) > 0 && !refetching(work(c)) {
		// good enough to pick from, but not to be kept
		log.Printf("release search for %q: %v (showing the other results)", al.Title, err)
		cs, err = partial, nil
	}
	if err != nil {
		releaseFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"candidates": cs})
}

// release answers from the cache when it can. Asking for it anew also forgets its
// scans and other editions, which are asked for again when somebody wants them.
func (s *Server) release(ctx context.Context, id string) (*musicbrainz.Release, error) {
	rs, err := cachedSearch(ctx, s, "mb-release-links", id, func() ([]musicbrainz.Release, error) {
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

// scanView is a scan as the client gets it.
type scanView struct {
	musicbrainz.Image
	// Kept: the whole scan is kept on the server.
	Kept bool `json:"kept,omitempty"`
}

// releaseScans lists a release's scans. When the archive cannot be reached,
// the scans kept on the server still are.
func (s *Server) releaseScans(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	id := c.Param("release")
	if !musicbrainz.IsID(id) {
		bad(c, "not a MusicBrainz release id")
		return
	}
	kept, err := store.KeptScans(s.db, id)
	if err != nil {
		fail(c, err)
		return
	}
	images, err := cachedSearch(work(c), s, "caa", id, func() ([]musicbrainz.Image, error) { return s.releases.Images(work(c), id) })
	if err != nil {
		originals, kerr := store.KeptOriginals(s.db, id)
		if kerr != nil || len(originals) == 0 {
			log.Printf("scans of release %s: %v", id, err)
			c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "code": "scansFailed"})
			return
		}
		log.Printf("scans of release %s: %v (showing the kept ones)", id, err)
		images = make([]musicbrainz.Image, len(originals))
		for i, o := range originals {
			images[i] = musicbrainz.Image{File: o.File, Thumb: o.Thumb, Types: o.Types, Comment: o.Comment}
		}
	}
	out := make([]scanView, len(images))
	for i, im := range images {
		out[i] = scanView{Image: im, Kept: kept[im.File]}
	}
	c.JSON(200, gin.H{"images": out})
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
	s.writeRelease(c, a, body.ID)
}

// serveReleaseScan passes on a scan: from the server if it is kept there,
// else from the archive. Thumbnails are cached; whole scans are asked for
// once, to be cut and uploaded, and not kept unless an editor asks for that,
// see scanarchive.go.
func (s *Server) serveReleaseScan(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	u, ok := s.releases.ScanURL(c.Param("release"), c.Param("file"))
	if !ok {
		bad(c, "no such scan")
		return
	}
	if data, mime, err := store.GetScan(s.db, s.files.Scans, c.Param("release"), c.Param("file")); err == nil {
		writeRemotePicture(c, data, mime, nil)
		return
	} else if !errors.Is(err, store.ErrNotCached) {
		log.Printf("kept scan %s/%s: %v", c.Param("release"), c.Param("file"), err)
	}
	if strings.Contains(c.Param("file"), "-") {
		data, mime, err := s.cachedPicture(work(c), u, s.releases.Download)
		writeRemotePicture(c, data, mime, err)
		return
	}
	data, err := s.releases.Download(work(c), u)
	writeRemotePicture(c, data, http.DetectContentType(data), err)
}
