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
	// Kinds are the song kinds after a change to the links, by song id.
	Kinds map[string]string `json:"kinds,omitempty"`
}

func (s *Server) lookupSong(c *gin.Context, id string) *SongView {
	if s.sub == nil || session(c) == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(work(c), 8*time.Second)
	defer cancel()
	if so, err := s.sub.Song(ctx, s.creds(), id); err == nil && so != nil {
		songs := []SongView{songView(*so)}
		s.applySongTitles(songs, []string{so.ID})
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

func (s *Server) writeAccompaniment(c *gin.Context, songID string, kinds map[string]string) {
	v, err := s.accompanimentView(c, songID)
	if err != nil {
		fail(c, err)
		return
	}
	v.Kinds = kinds
	c.JSON(200, v)
}

func (s *Server) getAccompaniment(c *gin.Context) { s.writeAccompaniment(c, c.Param("id"), nil) }

// markLinked marks a newly linked accompaniment as one. A mark set by hand
// stays a hand-set mark.
func markLinked(tx *gorm.DB, accID, by string) error {
	var rows []store.SongMark
	if err := tx.Where("song_id = ?", accID).Limit(1).Find(&rows).Error; err != nil {
		return err
	}
	m := store.SongMark{SongID: accID, FromLink: true}
	if len(rows) > 0 {
		m = rows[0]
	}
	if m.Kind == store.SongKindAccompaniment {
		return nil
	}
	m.Kind, m.UpdatedAt, m.UpdatedBy = store.SongKindAccompaniment, time.Now(), by
	return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&m).Error
}

// unmarkUnlinked removes the mark that linking gave a song, once it is the
// accompaniment of no song.
func unmarkUnlinked(tx *gorm.DB, accID string) error {
	var n int64
	if err := tx.Model(&store.SongAccompaniment{}).Where("accompaniment_song_id = ?", accID).Count(&n).Error; err != nil || n > 0 {
		return err
	}
	return tx.Where("song_id = ? AND from_link = ?", accID, true).Delete(&store.SongMark{}).Error
}

// kindsOf is the kind of every one of the songs, "" for the unmarked.
func (s *Server) kindsOf(ids ...string) map[string]string {
	marked, out := s.songKinds(ids), make(map[string]string, len(ids))
	for _, id := range ids {
		out[id] = marked[id]
	}
	return out
}

// saveLink upserts the link song → acc and keeps the accompaniment marks in
// step, returning the kinds of the songs whose links changed. Fields left nil
// keep their stored value when the same pair is already linked; the marks are
// then left alone too.
func (s *Server) saveLink(c *gin.Context, songID, accID string, offsetMs *int, showLyrics *bool, exclusive bool) (map[string]string, bool) {
	songID, accID = strings.TrimSpace(songID), strings.TrimSpace(accID)
	if songID == "" || accID == "" || len(accID) > 64 || len(songID) > 64 {
		bad(c, "song ids required")
		return nil, false
	}
	if accID == songID {
		bad(c, "accompaniment song cannot be the same as the song")
		return nil, false
	}
	if offsetMs != nil && (*offsetMs < -30000 || *offsetMs > 30000) {
		bad(c, "offsetMs must be between -30000 and 30000")
		return nil, false
	}
	row := store.SongAccompaniment{SongID: songID, AccompanimentSongID: accID}
	var old store.SongAccompaniment
	linked := s.db.First(&old, "song_id = ?", songID).Error == nil
	same := linked && old.AccompanimentSongID == accID
	if same {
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
		if exclusive {
			if err := tx.Where("accompaniment_song_id = ? AND song_id <> ?", accID, songID).Delete(&store.SongAccompaniment{}).Error; err != nil {
				return err
			}
		}
		if err := tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&row).Error; err != nil || same {
			return err
		}
		if linked {
			if err := unmarkUnlinked(tx, old.AccompanimentSongID); err != nil {
				return err
			}
		}
		return markLinked(tx, accID, row.UpdatedBy)
	})
	if err != nil {
		fail(c, err)
		return nil, false
	}
	switch {
	case same:
		return nil, true
	case linked:
		return s.kindsOf(accID, old.AccompanimentSongID), true
	}
	return s.kindsOf(accID), true
}

// unlink removes the links that match and the marks they gave, and writes the
// kinds of the songs that were accompaniments.
func (s *Server) unlink(c *gin.Context, where string, id string) {
	var accs []string
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&store.SongAccompaniment{}).Where(where, id).Distinct().Pluck("accompaniment_song_id", &accs).Error; err != nil {
			return err
		}
		if err := tx.Where(where, id).Delete(&store.SongAccompaniment{}).Error; err != nil {
			return err
		}
		for _, acc := range accs {
			if err := unmarkUnlinked(tx, acc); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"kinds": s.kindsOf(accs...)})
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
	if kinds, ok := s.saveLink(c, c.Param("id"), in.AccompanimentSongID, in.OffsetMs, in.ShowLyrics, false); ok {
		s.writeAccompaniment(c, c.Param("id"), kinds)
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
	s.writeAccompaniment(c, c.Param("id"), nil)
}

func (s *Server) deleteAccompaniment(c *gin.Context) {
	s.unlink(c, "song_id = ?", c.Param("id"))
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
	if kinds, ok := s.saveLink(c, in.VocalSongID, c.Param("id"), nil, in.ShowLyrics, true); ok {
		s.writeAccompaniment(c, c.Param("id"), kinds)
	}
}

func (s *Server) deleteVocal(c *gin.Context) {
	s.unlink(c, "accompaniment_song_id = ?", c.Param("id"))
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
