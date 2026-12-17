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

// A link binds a song to its accompaniment track. It can be set from either
// side: from the song (PUT /songs/:id/accompaniment) or from the
// accompaniment (PUT /songs/:id/vocal). One accompaniment may serve several
// songs (e.g. a single and its album version); binding from the
// accompaniment's side makes it serve only that song.

// VocalLinkView is the link seen from the accompaniment's side.
type VocalLinkView struct {
	VocalSongID string    `json:"vocalSongId"`
	OffsetMs    int       `json:"offsetMs"`
	ShowLyrics  bool      `json:"showLyrics"`
	Vocal       *SongView `json:"vocal,omitempty"`
}

type AccompanimentView struct {
	Found               bool      `json:"found"`
	SongID              string    `json:"songId,omitempty"`
	AccompanimentSongID string    `json:"accompanimentSongId,omitempty"`
	OffsetMs            int       `json:"offsetMs"`
	ShowLyrics          bool      `json:"showLyrics"`
	Accompaniment       *SongView `json:"accompaniment,omitempty"`
	UpdatedAt           string    `json:"updatedAt,omitempty"`
	UpdatedBy           string    `json:"updatedBy,omitempty"`
	// VocalLink is set when this song is itself an accompaniment.
	VocalLink *VocalLinkView `json:"vocalLink,omitempty"`
}

func (s *Server) lookupSong(c *gin.Context, id string) *SongView {
	if s.sub == nil || session(c) == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(c, 8*time.Second)
	defer cancel()
	if so, err := s.sub.Song(ctx, s.creds(), id); err == nil && so != nil {
		songs := []SongView{songView(*so)}
		s.applySongTitles(songs, []string{so.ID})
		s.uprightSongCovers(songs)
		return &songs[0]
	}
	return nil
}

// vocalLink is the link whose accompaniment is songID (newest if several).
func (s *Server) vocalLink(songID string) (store.SongAccompaniment, bool) {
	var row store.SongAccompaniment
	err := s.db.Where("accompaniment_song_id = ?", songID).Order("updated_at DESC").First(&row).Error
	return row, err == nil
}

func (s *Server) accompanimentView(c *gin.Context, songID string) (AccompanimentView, error) {
	v := AccompanimentView{SongID: songID}
	var row store.SongAccompaniment
	err := s.db.First(&row, "song_id = ?", songID).Error
	switch {
	case err == nil:
		v.Found = true
		v.AccompanimentSongID = row.AccompanimentSongID
		v.OffsetMs = row.OffsetMs
		v.ShowLyrics = row.ShowLyrics
		v.UpdatedAt = row.UpdatedAt.Format(time.RFC3339)
		v.UpdatedBy = row.UpdatedBy
		v.Accompaniment = s.lookupSong(c, row.AccompanimentSongID)
	case !errors.Is(err, gorm.ErrRecordNotFound):
		return v, err
	}
	if r, ok := s.vocalLink(songID); ok {
		v.VocalLink = &VocalLinkView{VocalSongID: r.SongID, OffsetMs: r.OffsetMs, ShowLyrics: r.ShowLyrics, Vocal: s.lookupSong(c, r.SongID)}
	}
	return v, nil
}

func (s *Server) writeAccompaniment(c *gin.Context, songID string) {
	v, err := s.accompanimentView(c, songID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, v)
}

func (s *Server) getAccompaniment(c *gin.Context) { s.writeAccompaniment(c, c.Param("id")) }

// saveLink upserts the link song → acc. Fields left nil keep their stored
// value when the same pair is already linked.
func (s *Server) saveLink(c *gin.Context, songID, accID string, offsetMs *int, showLyrics *bool, exclusive bool) bool {
	songID, accID = strings.TrimSpace(songID), strings.TrimSpace(accID)
	if songID == "" || accID == "" || len(accID) > 64 || len(songID) > 64 {
		bad(c, "song ids required")
		return false
	}
	if accID == songID {
		bad(c, "accompaniment song cannot be the same as the song")
		return false
	}
	if offsetMs != nil && (*offsetMs < -30000 || *offsetMs > 30000) {
		bad(c, "offsetMs must be between -30000 and 30000")
		return false
	}
	row := store.SongAccompaniment{SongID: songID, AccompanimentSongID: accID}
	var old store.SongAccompaniment
	if s.db.First(&old, "song_id = ?", songID).Error == nil && old.AccompanimentSongID == accID {
		row.OffsetMs, row.ShowLyrics = old.OffsetMs, old.ShowLyrics
	}
	if offsetMs != nil {
		row.OffsetMs = *offsetMs
	}
	if showLyrics != nil {
		row.ShowLyrics = *showLyrics
	}
	row.UpdatedAt, row.UpdatedBy = time.Now(), session(c).Username
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if !exclusive {
			return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error
		}
		if err := tx.Where("accompaniment_song_id = ? AND song_id <> ?", accID, songID).Delete(&store.SongAccompaniment{}).Error; err != nil {
			return err
		}
		return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error
	})
	if err != nil {
		fail(c, err)
		return false
	}
	return true
}

func (s *Server) putAccompaniment(c *gin.Context) {
	var in struct {
		AccompanimentSongID string `json:"accompanimentSongId"`
		OffsetMs            *int   `json:"offsetMs"`
		ShowLyrics          *bool  `json:"showLyrics"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	if strings.TrimSpace(in.AccompanimentSongID) == "" {
		bad(c, "accompanimentSongId required")
		return
	}
	if s.saveLink(c, c.Param("id"), in.AccompanimentSongID, in.OffsetMs, in.ShowLyrics, false) {
		s.writeAccompaniment(c, c.Param("id"))
	}
}

// patchAccompaniment changes settings of an existing link of the song.
func (s *Server) patchAccompaniment(c *gin.Context) {
	var in struct {
		ShowLyrics *bool `json:"showLyrics"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || in.ShowLyrics == nil {
		bad(c, "showLyrics required")
		return
	}
	res := s.db.Model(&store.SongAccompaniment{}).Where("song_id = ?", c.Param("id")).
		Updates(map[string]any{"show_lyrics": *in.ShowLyrics, "updated_at": time.Now(), "updated_by": session(c).Username})
	if res.Error != nil {
		fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		c.AbortWithStatusJSON(404, gin.H{"error": "song has no accompaniment", "code": "notFound"})
		return
	}
	s.writeAccompaniment(c, c.Param("id"))
}

func (s *Server) deleteAccompaniment(c *gin.Context) {
	if err := s.db.Delete(&store.SongAccompaniment{}, "song_id = ?", c.Param("id")).Error; err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

// putVocal binds the song, as an accompaniment, to the song it accompanies.
func (s *Server) putVocal(c *gin.Context) {
	var in struct {
		VocalSongID string `json:"vocalSongId"`
		ShowLyrics  *bool  `json:"showLyrics"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	if strings.TrimSpace(in.VocalSongID) == "" {
		bad(c, "vocalSongId required")
		return
	}
	if s.saveLink(c, in.VocalSongID, c.Param("id"), nil, in.ShowLyrics, true) {
		s.writeAccompaniment(c, c.Param("id"))
	}
}

func (s *Server) deleteVocal(c *gin.Context) {
	if err := s.db.Delete(&store.SongAccompaniment{}, "accompaniment_song_id = ?", c.Param("id")).Error; err != nil {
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
	s.db.Where("song_id IN ? OR accompaniment_song_id IN ?", ids, ids).Order("updated_at").Find(&rows)
	if len(rows) == 0 {
		return
	}
	bySong := make(map[string]store.SongAccompaniment, len(rows))
	vocalOf := make(map[string]store.SongAccompaniment, len(rows))
	for _, r := range rows {
		bySong[r.SongID] = r
		vocalOf[r.AccompanimentSongID] = r // newest wins
	}
	for i := range songs {
		if r, ok := bySong[songs[i].ID]; ok {
			songs[i].AccompanimentSongID = r.AccompanimentSongID
			songs[i].AccompanimentOffsetMs = r.OffsetMs
			songs[i].AccompanimentShowLyrics = r.ShowLyrics
		}
		if r, ok := vocalOf[songs[i].ID]; ok {
			songs[i].IsAccompaniment = true
			songs[i].VocalSongID = r.SongID
			songs[i].VocalShowLyrics = r.ShowLyrics
		}
	}
}
