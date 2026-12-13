package api

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/artistimg"
	"liner/internal/store"
)

// withArtistImages puts Liner's own artist pictures (uploaded or fetched)
// over Navidrome's.
func (s *Server) withArtistImages(vs []ArtistView) {
	if len(vs) == 0 {
		return
	}
	ids := make([]string, len(vs))
	for i, v := range vs {
		ids[i] = v.ID
	}
	var rows []store.Asset
	s.db.Select("id", "artist_id", "source").Where("kind = ? AND artist_id IN ?", store.KindArtist, ids).Find(&rows)
	by := make(map[string]store.Asset, len(rows))
	for _, r := range rows {
		by[r.ArtistID] = r
	}
	for i := range vs {
		if a, ok := by[vs[i].ID]; ok {
			vs[i].ImageURL = assetURL(a.ID)
			vs[i].ImageSource = "upload"
			if a.Source != "" {
				vs[i].ImageSource = a.Source
			}
		}
	}
}

// saveArtistImage replaces the artist's picture.
func (s *Server) saveArtistImage(artistID string, a *store.Asset, data []byte) error {
	a.ArtistID, a.Kind = artistID, store.KindArtist
	return s.db.Transaction(func(tx *gorm.DB) error {
		var old []uint
		tx.Model(&store.Asset{}).Where("kind = ? AND artist_id = ?", store.KindArtist, artistID).Pluck("id", &old)
		if err := deleteAssets(tx, old); err != nil {
			return err
		}
		return createAsset(tx, a, data)
	})
}

func artistImageJSON(a *store.Asset) gin.H {
	src := a.Source
	if src == "" {
		src = "upload"
	}
	return gin.H{"imageUrl": assetURL(a.ID), "imageSource": src, "width": a.Width, "height": a.Height}
}

func (s *Server) uploadArtistImage(c *gin.Context) {
	fh, err := c.FormFile("file")
	if err != nil {
		bad(c, "file required")
		return
	}
	a, data, err := s.readImage(fh)
	if err != nil {
		bad(c, err.Error())
		return
	}
	if err := s.saveArtistImage(c.Param("id"), a, data); err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, artistImageJSON(a))
}

func (s *Server) deleteArtistImage(c *gin.Context) {
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var ids []uint
		tx.Model(&store.Asset{}).Where("kind = ? AND artist_id = ?", store.KindArtist, c.Param("id")).Pluck("id", &ids)
		return deleteAssets(tx, ids)
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

// artistName resolves the artist through Navidrome, so lookups use the
// library's spelling and unknown ids are refused.
func (s *Server) artistName(c *gin.Context) (string, bool) {
	if !s.settingOn(setArtistImages) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "artist picture lookup is turned off in the settings"})
		return "", false
	}
	a, err := s.sub.Artist(c, s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return "", false
	}
	return a.Name, true
}

func (s *Server) artistImageCandidates(c *gin.Context) {
	name, ok := s.artistName(c)
	if !ok {
		return
	}
	cs, err := s.artistCandidates(c, name)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	out := make([]artistimg.Candidate, len(cs))
	for i, x := range cs {
		x.Thumb = remotePictureURL(x.Thumb)
		out[i] = x
	}
	c.JSON(200, gin.H{"name": name, "candidates": out})
}

// fetchArtistImage stores a catalogue picture: the one picked from the
// candidates (url), or the best exact name match.
func (s *Server) fetchArtistImage(c *gin.Context) {
	var body struct {
		URL string `json:"url"`
	}
	_ = c.ShouldBindJSON(&body)
	name, ok := s.artistName(c)
	if !ok {
		return
	}
	pic := body.URL
	var err error
	if pic == "" {
		var cs []artistimg.Candidate
		if cs, err = s.artistCandidates(c, name); err == nil {
			var best artistimg.Candidate
			best, err = artistimg.Best(cs)
			pic = best.Picture
		}
	}
	var data []byte
	if err == nil {
		data, _, err = s.remotePicture(c, pic)
	}
	if errors.Is(err, artistimg.ErrNotFound) {
		c.JSON(404, gin.H{"error": "没有找到名字完全一致的艺术家，可以从候选中挑选或手动上传"})
		return
	}
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	a, err := imageAsset(data)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	a.Source = "deezer"
	if err := s.saveArtistImage(c.Param("id"), a, data); err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, artistImageJSON(a))
}
