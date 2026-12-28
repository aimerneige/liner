package api

import (
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/musicbrainz"
	"liner/internal/store"
)

type releaseAlbumView struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Artist   string `json:"artist"`
	Year     int    `json:"year,omitempty"`
	CoverURL string `json:"coverUrl"`
	// ReleaseID is the release an editor linked the album to.
	ReleaseID string `json:"releaseId,omitempty"`
	// TaggedReleaseID is the one the files' tags name. It is only a suggestion:
	// nothing is taken from it before an editor links it.
	TaggedReleaseID string `json:"taggedReleaseId,omitempty"`
	// Fanart counts the images Fanart.tv is known to have, nil if none.
	Fanart *fanartCount `json:"fanart,omitempty"`
}

// taggedRelease is the release the files' tags name, "" if none.
func taggedRelease(a store.AlbumRef) string {
	if id := strings.ToLower(strings.TrimSpace(a.MusicBrainzID)); musicbrainz.IsID(id) {
		return id
	}
	return ""
}

// releaseLibrary lists all albums with the MusicBrainz release of each, if any.
// It reads Liner's database only and never asks MusicBrainz.
func (s *Server) releaseLibrary(c *gin.Context) {
	var albums []store.AlbumRef
	var metas []store.AlbumMeta
	var covers []store.Asset
	for _, err := range []error{
		s.db.Where("gone_at IS NULL").Order("album_id").Find(&albums).Error,
		s.db.Select("album_id", "title", "artist", "year", "release_id").Find(&metas).Error,
		s.db.Select("id", "album_id").Where("kind = ?", store.KindCover).Find(&covers).Error,
	} {
		if err != nil {
			fail(c, err)
			return
		}
	}
	artwork, err := s.fanartCounts()
	if err != nil {
		fail(c, err)
		return
	}
	meta := make(map[string]store.AlbumMeta, len(metas))
	for _, m := range metas {
		meta[m.AlbumID] = m
	}
	cover := make(map[string]string, len(covers))
	for _, a := range covers {
		cover[a.AlbumID] = assetURL(a.ID)
	}
	out := make([]releaseAlbumView, 0, len(albums))
	for _, a := range albums {
		if strings.TrimSpace(a.Name) == unknownAlbum {
			continue
		}
		v := releaseAlbumView{ID: a.AlbumID, Name: a.Name, Artist: a.Artist, Year: a.Year, CoverURL: cover[a.AlbumID]}
		if v.CoverURL == "" {
			v.CoverURL = coverURL(a.AlbumID) // Navidrome takes an album's id as well
		}
		m := meta[a.AlbumID]
		if m.Title != "" {
			v.Name = m.Title
		}
		if m.Artist != "" {
			v.Artist = m.Artist
		}
		if m.Year != 0 {
			v.Year = m.Year
		}
		v.ReleaseID = m.ReleaseID
		v.TaggedReleaseID = taggedRelease(a)
		v.Fanart = artwork[m.ReleaseID]
		out = append(out, v)
	}
	c.JSON(200, gin.H{"enabled": s.settingOn(setReleases), "albums": out})
}
