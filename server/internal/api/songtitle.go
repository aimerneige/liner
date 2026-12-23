package api

import (
	"context"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/langtag"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// maxSongNames is how many titles a song can have, one per language.
const maxSongNames = 40

// patchSongTitles replaces the titles of the submitted songs, across all discs,
// in one transaction. The only upstream request is a read of the original album.
func (s *Server) patchSongTitles(c *gin.Context) {
	type names struct {
		// Main is the language shown; empty = the file's title.
		Main   string            `json:"main"`
		Titles map[string]string `json:"titles"`
	}
	var in struct {
		Songs map[string]*names `json:"songs"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || len(in.Songs) == 0 {
		bad(c, "song titles required")
		return
	}
	a, err := s.sub.Album(c.Request.Context(), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	known := make(map[string]bool, len(a.Song))
	for _, song := range a.Song {
		known[song.ID] = true
	}
	var ids []string
	var rows []store.SongName
	for id, song := range in.Songs {
		if !known[id] || id == "" || len(id) > 64 || song == nil || len(song.Titles) > maxSongNames {
			bad(c, "expected titles for a song on this album")
			return
		}
		ids = append(ids, id)
		found := song.Main == ""
		for lang, title := range song.Titles {
			title = strings.TrimSpace(title)
			if langtag.Normalize(lang) != lang || lang == "" {
				bad(c, "not a language tag: "+lang)
				return
			}
			if title == "" || utf8.RuneCountInString(title) > 512 || strings.ContainsAny(title, "\x00\r\n") {
				bad(c, "song titles must be a single line of up to 512 characters")
				return
			}
			found = found || lang == song.Main
			rows = append(rows, store.SongName{SongID: id, Lang: lang, Title: title, Main: lang == song.Main, UpdatedBy: session(c).Username})
		}
		if !found {
			bad(c, "the main language has no title")
			return
		}
	}
	err = s.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("song_id IN ?", ids).Delete(&store.SongName{}).Error; err != nil {
			return err
		}
		if len(rows) > 0 {
			return tx.CreateInBatches(rows, 200).Error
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
	var rows []store.SongName
	s.db.Select("song_id", "lang", "title", "main").Where("song_id IN ?", ids).Find(&rows)
	if len(rows) == 0 {
		return
	}
	names := make(map[string][]store.SongName, len(rows))
	for _, row := range rows {
		names[row.SongID] = append(names[row.SongID], row)
	}
	for i := range songs {
		so := &songs[i]
		for _, n := range names[so.ID] {
			if so.Titles == nil {
				so.Titles = map[string]string{}
			}
			so.Titles[n.Lang] = n.Title
			if n.Main {
				so.TitleLang = n.Lang
				if n.Title != so.Title {
					original := so.Title
					so.OriginalTitle, so.Title = &original, n.Title
				}
			}
		}
	}
}

func hasCJK(s string) bool {
	return strings.ContainsFunc(s, func(r rune) bool {
		return unicode.In(r, unicode.Hiragana, unicode.Katakana, unicode.Hangul, unicode.Han)
	})
}

// lyricTitles are the titles to look a song's lyrics up by, best first. Lyric
// databases mostly list songs under their native title, so one given in Liner
// goes before a file title in Latin letters. The choice is that of nativeTitle
// in web/src/lib/songTitles.ts.
func (s *Server) lyricTitles(ctx context.Context, so subsonic.Song) []string {
	if hasCJK(so.Title) {
		return []string{so.Title}
	}
	var rows []store.SongName
	s.db.WithContext(ctx).Select("lang", "title").Where("song_id = ?", so.ID).Order("lang").Find(&rows)
	native, best := "", 3
	for _, n := range rows {
		rank := 2
		switch n.Lang {
		case "ja":
			rank = 0
		case "ko":
			rank = 1
		}
		if rank < best && hasCJK(n.Title) {
			native, best = n.Title, rank
		}
	}
	if native == "" {
		return []string{so.Title}
	}
	return []string{native, so.Title}
}

// Navidrome can only search original tags. Include matching local titles, in
// whatever language, also those not shown,
// without duplicating hits or persisting a second copy of the music library.
func (s *Server) mergeTitleMatches(ctx context.Context, q string, songs []subsonic.Song, limit int) []subsonic.Song {
	escaped := strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(q)
	var ids []string
	s.db.WithContext(ctx).Model(&store.SongName{}).
		Where("LOWER(title) LIKE LOWER(?) ESCAPE '!'", "%"+escaped+"%").
		Group("song_id").
		Order(clause.OrderBy{Expression: clause.Expr{SQL: "MIN(CASE WHEN LOWER(title) = LOWER(?) THEN 0 ELSE 1 END), song_id", Vars: []any{q}}}).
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
