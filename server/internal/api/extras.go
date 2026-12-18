package api

import (
	"slices"
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// Extras are what comes with an album besides the booklet: photo books, cards,
// lottery tickets. Every change answers with all extras of the album. Their
// pages are edited and deleted like the booklet's (/booklet/:pageId).

type ExtraView struct {
	ID          uint              `json:"id"`
	Kind        string            `json:"kind"`
	Title       string            `json:"title"`
	Format      string            `json:"format"`
	Opens       string            `json:"opens"`
	SingleSided bool              `json:"singleSided,omitempty"`
	Pages       []BookletPageView `json:"pages"`
}

func (s *Server) extraViews(albumID string) []ExtraView {
	var rows []store.Extra
	s.db.Where("album_id = ?", albumID).Order("position, id").Find(&rows)
	out := make([]ExtraView, len(rows))
	if len(rows) == 0 {
		return out
	}
	pages := s.pageViews("album_id = ? AND extra_id <> 0", albumID)
	for i, x := range rows {
		out[i] = ExtraView{ID: x.ID, Kind: x.Kind, Title: x.Title, Format: x.Format, Opens: x.Opens, SingleSided: x.SingleSided, Pages: nonNil(pages[x.ID])}
	}
	return out
}

// extraBody is a new extra, or what to change of one.
type extraBody struct {
	Kind        *string `json:"kind"`
	Title       *string `json:"title"`
	Format      *string `json:"format"`
	Opens       *string `json:"opens"`
	SingleSided *bool   `json:"singleSided"`
}

// bindExtra reads the request into x, or answers what is wrong with it.
func bindExtra(c *gin.Context, x *store.Extra) bool {
	var body extraBody
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return false
	}
	if body.Title != nil {
		x.Title = strings.TrimSpace(*body.Title)
		if len([]rune(x.Title)) > 200 {
			bad(c, "a title has at most 200 characters")
			return false
		}
	}
	for _, f := range []struct {
		name    string
		value   *string
		to      *string
		allowed []string
	}{
		{"kind", body.Kind, &x.Kind, store.ExtraKinds},
		{"format", body.Format, &x.Format, store.ExtraFormats},
		{"opens", body.Opens, &x.Opens, []string{"side", "top"}},
	} {
		if f.value != nil {
			*f.to = *f.value
		}
		if !slices.Contains(f.allowed, *f.to) {
			bad(c, f.name+" must be one of "+strings.Join(f.allowed, ", "))
			return false
		}
	}
	if body.SingleSided != nil {
		x.SingleSided = *body.SingleSided
	}
	return true
}

func (s *Server) createExtra(c *gin.Context) {
	x := store.Extra{AlbumID: c.Param("id"), Format: "card", Opens: "side"}
	if !bindExtra(c, &x) {
		return
	}
	var last store.Extra
	if s.db.Where("album_id = ?", x.AlbumID).Order("position DESC").Limit(1).Find(&last).RowsAffected > 0 {
		x.Position = last.Position + 1
	}
	if err := s.db.Create(&x).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, gin.H{"extras": s.extraViews(x.AlbumID)})
}

// extra finds the extra a request names, or answers that there is none.
func (s *Server) extra(c *gin.Context) (x store.Extra, ok bool) {
	if err := s.db.First(&x, "id = ?", c.Param("extraId")).Error; err != nil {
		fail(c, err)
		return x, false
	}
	return x, true
}

func (s *Server) updateExtra(c *gin.Context) {
	x, ok := s.extra(c)
	if !ok || !bindExtra(c, &x) {
		return
	}
	if err := s.db.Save(&x).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"extras": s.extraViews(x.AlbumID)})
}

func (s *Server) deleteExtra(c *gin.Context) {
	x, ok := s.extra(c)
	if !ok {
		return
	}
	err := s.assetTransaction(nil, nil, func(tx *assetTx) error {
		var pictures []uint
		pages := tx.Model(&store.BookletPage{}).Where("extra_id = ? AND asset_id IS NOT NULL", x.ID)
		if err := pages.Pluck("asset_id", &pictures).Error; err != nil {
			return err
		}
		if err := tx.deleteAssets(pictures...); err != nil {
			return err
		}
		if err := tx.Where("extra_id = ?", x.ID).Delete(&store.BookletPage{}).Error; err != nil {
			return err
		}
		return tx.Delete(&x).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"extras": s.extraViews(x.AlbumID)})
}

func (s *Server) reorderExtras(c *gin.Context) {
	albumID := c.Param("id")
	s.reorder(c, &store.Extra{}, albumID, func() gin.H { return gin.H{"extras": s.extraViews(albumID)} })
}

func (s *Server) createExtraPage(c *gin.Context) {
	if x, ok := s.extra(c); ok {
		s.createPage(c, x.AlbumID, x.ID)
	}
}

func (s *Server) reorderExtraPages(c *gin.Context) {
	if x, ok := s.extra(c); ok {
		s.reorder(c, &store.BookletPage{}, x.AlbumID, func() gin.H { return s.pagesOf(x.AlbumID, x.ID) })
	}
}
