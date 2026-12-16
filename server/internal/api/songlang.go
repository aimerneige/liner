package api

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"

	"liner/internal/store"
)

// applySongLanguages fills in hand-set languages: the song's own, else its
// album's.
func (s *Server) applySongLanguages(songs []SongView, ids []string) {
	var rows []store.SongLanguage
	s.db.Select("song_id", "language").Where("song_id IN ?", ids).Find(&rows)
	own := make(map[string]string, len(rows))
	for _, r := range rows {
		own[r.SongID] = r.Language
	}
	albums := map[string]bool{}
	for _, so := range songs {
		if own[so.ID] == "" && so.AlbumID != "" {
			albums[so.AlbumID] = true
		}
	}
	byAlbum := map[string]string{}
	if len(albums) > 0 {
		ids := make([]string, 0, len(albums))
		for id := range albums {
			ids = append(ids, id)
		}
		var metas []store.AlbumMeta
		s.db.Select("album_id", "language").Where("album_id IN ? AND language <> ''", ids).Find(&metas)
		for _, m := range metas {
			byAlbum[m.AlbumID] = m.Language
		}
	}
	for i := range songs {
		if l := own[songs[i].ID]; l != "" {
			songs[i].Language, songs[i].LanguageSource = l, "song"
		} else if l := byAlbum[songs[i].AlbumID]; l != "" {
			songs[i].Language, songs[i].LanguageSource = l, "album"
		}
	}
}

// putSongLanguage marks the language of a song; an empty one removes the
// mark, so the album's or the worked-out language applies again.
func (s *Server) putSongLanguage(c *gin.Context) {
	id := c.Param("id")
	var in struct {
		Language string `json:"language"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	lang := strings.TrimSpace(in.Language)
	if lang == "" {
		if err := s.db.Delete(&store.SongLanguage{}, "song_id = ?", id).Error; err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, gin.H{"songId": id, "language": ""})
		return
	}
	if !store.SongLanguages[lang] || len(id) > 64 {
		bad(c, "language must be zh-Hans, zh-Hant, ja, ko, en or empty")
		return
	}
	m := store.SongLanguage{SongID: id, Language: lang, UpdatedAt: time.Now(), UpdatedBy: session(c).Username}
	if err := s.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(&m).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"songId": id, "language": lang})
}

// putAlbumLanguage marks the language of an album's songs, leaving the rest
// of its metadata alone; an empty one goes back to working it out per song.
func (s *Server) putAlbumLanguage(c *gin.Context) {
	var in struct {
		Language string `json:"language"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	lang := strings.TrimSpace(in.Language)
	if lang != "" && !store.SongLanguages[lang] {
		bad(c, "language must be zh-Hans, zh-Hant, ja, ko, en or empty")
		return
	}
	m := store.AlbumMeta{AlbumID: c.Param("id"), Language: lang, UpdatedBy: session(c).Username, UpdatedAt: time.Now()}
	err := s.db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "album_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"language", "updated_at", "updated_by"}),
	}).Create(&m).Error
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"albumId": m.AlbumID, "language": lang})
}
