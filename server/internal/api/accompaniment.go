package api

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/store"
)

type AccompanimentView struct {
	Found               bool      `json:"found"`
	SongID              string    `json:"songId,omitempty"`
	AccompanimentSongID string    `json:"accompanimentSongId,omitempty"`
	OffsetMs            int       `json:"offsetMs"`
	Accompaniment       *SongView `json:"accompaniment,omitempty"`
	UpdatedAt           string    `json:"updatedAt,omitempty"`
	UpdatedBy           string    `json:"updatedBy,omitempty"`
}

func (s *Server) accompanimentView(c *gin.Context, row store.SongAccompaniment) AccompanimentView {
	v := AccompanimentView{
		Found:               true,
		SongID:              row.SongID,
		AccompanimentSongID: row.AccompanimentSongID,
		OffsetMs:            row.OffsetMs,
		UpdatedAt:           row.UpdatedAt.Format(time.RFC3339),
		UpdatedBy:           row.UpdatedBy,
	}
	if s.sub != nil && session(c) != nil {
		ctx, cancel := context.WithTimeout(c, 8*time.Second)
		defer cancel()
		if so, err := s.sub.Song(ctx, creds(c), row.AccompanimentSongID); err == nil && so != nil {
			sv := songView(*so)
			v.Accompaniment = &sv
		}
	}
	return v
}

func (s *Server) getAccompaniment(c *gin.Context) {
	id := c.Param("id")
	var row store.SongAccompaniment
	if err := s.db.First(&row, "song_id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(200, AccompanimentView{Found: false})
			return
		}
		fail(c, err)
		return
	}
	c.JSON(200, s.accompanimentView(c, row))
}

func (s *Server) putAccompaniment(c *gin.Context) {
	songID := c.Param("id")
	var in struct {
		AccompanimentSongID string `json:"accompanimentSongId"`
		OffsetMs            int    `json:"offsetMs"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	accID := strings.TrimSpace(in.AccompanimentSongID)
	if accID == "" || len(accID) > 64 {
		bad(c, "accompanimentSongId required")
		return
	}
	if accID == songID {
		bad(c, "accompaniment song cannot be the same as the song")
		return
	}
	if in.OffsetMs < -30000 || in.OffsetMs > 30000 {
		bad(c, "offsetMs must be between -30000 and 30000")
		return
	}
	row := store.SongAccompaniment{
		SongID:              songID,
		AccompanimentSongID: accID,
		OffsetMs:            in.OffsetMs,
		UpdatedAt:           time.Now(),
		UpdatedBy:           session(c).Username,
	}
	if err := s.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, s.accompanimentView(c, row))
}

func (s *Server) deleteAccompaniment(c *gin.Context) {
	if err := s.db.Delete(&store.SongAccompaniment{}, "song_id = ?", c.Param("id")).Error; err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

func (s *Server) decorateAccompaniments(songs []SongView) {
	if len(songs) == 0 {
		return
	}
	ids := make([]string, len(songs))
	for i, so := range songs {
		ids[i] = so.ID
	}
	var rows []store.SongAccompaniment
	s.db.Where("song_id IN ? OR accompaniment_song_id IN ?", ids, ids).Find(&rows)
	if len(rows) == 0 {
		return
	}
	bySong := make(map[string]store.SongAccompaniment, len(rows))
	isAcc := make(map[string]bool, len(rows))
	for _, r := range rows {
		bySong[r.SongID] = r
		isAcc[r.AccompanimentSongID] = true
	}
	for i := range songs {
		if r, ok := bySong[songs[i].ID]; ok {
			songs[i].AccompanimentSongID = r.AccompanimentSongID
			songs[i].AccompanimentOffsetMs = r.OffsetMs
		}
		if isAcc[songs[i].ID] {
			songs[i].IsAccompaniment = true
		}
	}
}
