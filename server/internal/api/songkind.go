package api

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"

	"liner/internal/store"
)

var songKinds = map[string]bool{store.SongKindAccompaniment: true, store.SongKindInstrumental: true}

// songKind is the hand-set kind of a song, or "" when it is not marked.
func (s *Server) songKind(songID string) string {
	var m store.SongMark
	if err := s.db.Select("kind").First(&m, "song_id = ?", songID).Error; err != nil {
		return ""
	}
	return m.Kind
}

func (s *Server) songKinds(ids []string) map[string]string {
	out := map[string]string{}
	if len(ids) == 0 {
		return out
	}
	var rows []store.SongMark
	s.db.Select("song_id", "kind").Where("song_id IN ?", ids).Find(&rows)
	for _, r := range rows {
		out[r.SongID] = r.Kind
	}
	return out
}

// putSongKind marks a song as an accompaniment or instrumental; an empty kind
// removes the mark.
func (s *Server) putSongKind(c *gin.Context) {
	id := c.Param("id")
	var in struct {
		Kind string `json:"kind"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	kind := strings.TrimSpace(in.Kind)
	if kind == "" {
		if err := s.db.Delete(&store.SongMark{}, "song_id = ?", id).Error; err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"songId": id, "kind": ""})
		return
	}
	if !songKinds[kind] {
		bad(c, "kind must be accompaniment, instrumental or empty")
		return
	}
	m := store.SongMark{SongID: id, Kind: kind, UpdatedAt: time.Now(), UpdatedBy: session(c).Username}
	if err := s.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(&m).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"songId": id, "kind": kind})
}

// decorateSongs adds Liner-side per-song data (titles, marks, accompaniment links,
// upright covers).
func (s *Server) decorateSongs(songs []SongView) {
	if len(songs) == 0 {
		return
	}
	ids := make([]string, len(songs))
	for i, so := range songs {
		ids[i] = so.ID
	}
	s.applySongTitles(songs, ids)
	kinds := s.songKinds(ids)
	for i := range songs {
		if k := kinds[songs[i].ID]; k != "" {
			songs[i].Kind = k
			songs[i].HasLyrics = false // marked songs show no lyrics
		}
	}
	s.applySongLanguages(songs, ids)
	s.decorateAccompaniments(songs)
	s.uprightSongCovers(songs)
}
