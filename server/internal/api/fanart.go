package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/fanart"
	"liner/internal/musicbrainz"
	"liner/internal/store"
)

const (
	projectKey  = "fanartProject"
	personalKey = "fanartPersonal"

	// fanartCache and the scope name the cached lists. "fanart-"+scope holds empty
	// answers from before the current image addresses were recognised.
	fanartCache = "fanart-images-"
)

func (s *Server) fanartKeys() fanart.Keys {
	s.saved.mu.RLock()
	defer s.saved.mu.RUnlock()
	if project, ok := s.saved.m[projectKey]; ok {
		return fanart.Keys{Project: project, Personal: s.saved.m[personalKey]}
	}
	return fanart.Keys{Project: s.cfg.FanartProject, Personal: s.cfg.FanartPersonal}
}

func (s *Server) fanartOn() bool {
	return s.settingOn(setReleases) && s.fanartKeys() != (fanart.Keys{})
}

func (s *Server) fanartView() gin.H {
	k := s.fanartKeys()
	_, saved := s.saved.get(projectKey)
	return gin.H{"saved": saved, "project": k.Project != "", "personal": k.Personal != ""}
}

func (s *Server) putFanart(c *gin.Context) {
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	values := map[string]*string{projectKey: nil, personalKey: nil}
	if c.Request.Method == "PUT" {
		var body struct{ Project, Personal *string }
		if c.ShouldBindJSON(&body) != nil || (body.Project == nil && body.Personal == nil) {
			bad(c, "missing Fanart.tv settings")
			return
		}
		keys := s.fanartKeys()
		if body.Project != nil {
			keys.Project = strings.TrimSpace(*body.Project)
		}
		if body.Personal != nil {
			keys.Personal = strings.TrimSpace(*body.Personal)
		}
		for _, k := range []string{keys.Project, keys.Personal} {
			if len(k) > 256 || strings.IndexFunc(k, func(r rune) bool { return r < 33 || r > 126 }) >= 0 {
				bad(c, "invalid Fanart.tv key")
				return
			}
		}
		values[projectKey] = &keys.Project
		values[personalKey] = &keys.Personal
	}
	if s.saveSettings(c, values) {
		c.JSON(200, s.settingsBody())
	}
}

func (s *Server) requireFanart(c *gin.Context) bool {
	if !s.releasesOn(c) {
		return false
	}
	if !s.fanartOn() {
		c.JSON(503, gin.H{"error": "Fanart.tv is not configured", "code": "fanartOff"})
		return false
	}
	return true
}

func (s *Server) fanartArtists(c *gin.Context) {
	if !s.requireFanart(c) {
		return
	}
	q := strings.TrimSpace(c.Query("q"))
	if len(q) > 500 || q == "" {
		bad(c, "artist required")
		return
	}
	matches, err := cachedSearch(work(c), s, "mb-artist", q, func() ([]musicbrainz.ArtistMatch, error) { return s.releases.Artists(work(c), q) })
	if err != nil {
		releaseFailed(c, err)
		return
	}
	c.JSON(200, matches)
}

// The browser supplies an image ID, never a URL. Resolve it against the same
// list for thumbnails and imports, even when the client has kept an old list.
func (s *Server) fanartImages(c *gin.Context) {
	if !s.requireFanart(c) {
		return
	}
	scope, id := c.Param("scope"), c.Param("mbid")
	if (scope != "album" && scope != "artist") || !musicbrainz.IsID(id) {
		bad(c, "invalid MusicBrainz ID or type")
		return
	}
	images, err := cachedSearch(work(c), s, fanartCache+scope, id, func() ([]fanart.Image, error) { return s.fanart.List(work(c), s.fanartKeys(), scope, id) })
	if err != nil {
		status := http.StatusBadGateway
		if errors.Is(err, fanart.ErrLimited) {
			status = 429
		}
		body := gin.H{"error": err.Error()}
		if errors.Is(err, fanart.ErrKey) {
			body["code"] = "fanartKey"
		}
		c.JSON(status, body)
		return
	}
	if c.Param("image") == "" {
		c.JSON(200, images)
		return
	}
	for _, im := range images {
		if im.ID.String() != c.Param("image") || im.Kind != c.Param("kind") {
			continue
		}
		if c.Request.Method == "GET" {
			data, mime, err := s.cachedPicture(work(c), im.Preview(), s.fanart.Download)
			writeRemotePicture(c, data, mime, err)
		} else {
			s.importFanart(c, im)
		}
		return
	}
	c.JSON(404, gin.H{"error": "unknown Fanart.tv image", "code": "notFound"})
}

func (s *Server) importFanart(c *gin.Context, im fanart.Image) {
	var body struct {
		Owner string
		Disc  int
	}
	if c.ShouldBindJSON(&body) != nil || body.Owner == "" || len(body.Owner) > 64 {
		bad(c, "invalid owner")
		return
	}
	if im.Kind == store.KindDisc {
		if body.Disc < 1 || body.Disc > 9999 {
			bad(c, "disc number required")
			return
		}
	} else {
		body.Disc = 0
	}
	if c.Param("scope") == "album" {
		var m store.AlbumMeta
		if err := s.db.Select("release_id").Where("album_id = ?", body.Owner).Limit(1).Find(&m).Error; err != nil {
			fail(c, err)
			return
		}
		if m.ReleaseID == "" {
			bad(c, "album is not linked")
			return
		}
		r, err := s.release(work(c), m.ReleaseID)
		if err != nil {
			releaseFailed(c, err)
			return
		}
		if r.GroupID != c.Param("mbid") {
			bad(c, "album release changed")
			return
		}
	}
	data, err := s.fanart.Download(work(c), im.URL)
	if err != nil {
		c.JSON(502, gin.H{"error": err.Error()})
		return
	}
	a, err := imageAsset(data)
	if err != nil {
		bad(c, err.Error())
		return
	}
	info, _ := json.Marshal(im)
	a.Source, a.SourceInfo, a.Kind = "fanart", string(info), im.Kind
	if c.Param("scope") == "album" {
		a.AlbumID, a.DiscNo = body.Owner, body.Disc
	} else {
		a.ArtistID = body.Owner
	}
	if err := s.saveArtwork(a, data); err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, assetView(*a))
}
