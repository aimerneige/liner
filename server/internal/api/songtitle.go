package api

import (
	"context"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// patchSongTitles changes only submitted tracks, across all discs, in one
// transaction. The only upstream request is a read of the original album.
func (s *Server) patchSongTitles(c *gin.Context) {
	var in struct {
		Titles map[string]*string `json:"titles"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || len(in.Titles) == 0 {
		bad(c, "song titles required")
		return
	}
	a, err := s.sub.Album(c.Request.Context(), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	originals := make(map[string]string, len(a.Song))
	for _, song := range a.Song {
		originals[song.ID] = song.Title
	}
	var reset []string
	var edits []store.SongTitle
	for id, value := range in.Titles {
		original, ok := originals[id]
		if !ok || id == "" || len(id) > 64 || value == nil {
			bad(c, "expected a title for a song on this album")
			return
		}
		title := strings.TrimSpace(*value)
		if title == "" || title == original {
			reset = append(reset, id)
			continue
		}
		if utf8.RuneCountInString(title) > 512 || strings.ContainsAny(title, "\x00\r\n") {
			bad(c, "song titles must be a single line of up to 512 characters")
			return
		}
		edits = append(edits, store.SongTitle{SongID: id, Title: title, UpdatedBy: session(c).Username})
	}
	err = s.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if len(reset) > 0 {
			if err := tx.Where("song_id IN ?", reset).Delete(&store.SongTitle{}).Error; err != nil {
				return err
			}
		}
		if len(edits) > 0 {
			return tx.Clauses(clause.OnConflict{UpdateAll: true}).CreateInBatches(edits, 200).Error
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.writeAlbum(c, a)
}

func (s *Server) applySongTitles(songs []SongView, ids []string) {
	var rows []store.SongTitle
	s.db.Select("song_id", "title").Where("song_id IN ?", ids).Find(&rows)
	if len(rows) == 0 {
		return
	}
	titles := make(map[string]string, len(rows))
	for _, row := range rows {
		titles[row.SongID] = row.Title
	}
	for i := range songs {
		if title, ok := titles[songs[i].ID]; ok {
			original := songs[i].Title
			songs[i].OriginalTitle = &original
			songs[i].Title = title
		}
	}
}

// Navidrome can only search original tags. Include matching local titles
// without duplicating hits or persisting a second copy of the music library.
func (s *Server) mergeTitleMatches(ctx context.Context, q string, songs []subsonic.Song, limit int) []subsonic.Song {
	escaped := strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(q)
	var ids []string
	s.db.WithContext(ctx).Model(&store.SongTitle{}).
		Where("LOWER(title) LIKE LOWER(?) ESCAPE '!'", "%"+escaped+"%").
		Order(clause.OrderBy{Expression: clause.Expr{SQL: "CASE WHEN LOWER(title) = LOWER(?) THEN 0 ELSE 1 END, song_id", Vars: []any{q}}}).
		Limit(limit).Pluck("song_id", &ids)
	if len(ids) == 0 {
		return songs
	}
	hits := make(map[string]subsonic.Song, len(songs))
	for _, song := range songs {
		hits[song.ID] = song
	}
	// Only resolve missing hits. The Subsonic client's gate caps concurrency.
	matches := make([]subsonic.Song, len(ids))
	var wg sync.WaitGroup
	for i, id := range ids {
		if song, ok := hits[id]; ok {
			matches[i] = song
			delete(hits, id)
			continue
		}
		wg.Go(func() {
			if song, err := s.sub.Song(ctx, s.creds(), id); err == nil && song.ID == id {
				matches[i] = *song
			}
		})
	}
	wg.Wait()
	out := make([]subsonic.Song, 0, limit)
	for _, song := range matches {
		if song.ID != "" {
			out = append(out, song)
		}
	}
	for _, song := range songs {
		if _, ok := hits[song.ID]; ok && len(out) < limit {
			out = append(out, song)
		}
	}
	return out
}
