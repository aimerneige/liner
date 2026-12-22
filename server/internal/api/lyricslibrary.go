package api

import (
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

type libraryLyric struct {
	Source       string `json:"source"`
	Format       string `json:"format"`
	Instrumental bool   `json:"instrumental,omitempty"`
	Romaji       bool   `json:"romaji,omitempty"`
	OffsetMs     int    `json:"offsetMs,omitempty"`
	UpdatedAt    string `json:"updatedAt"`
}

type libraryTranslation struct {
	Lang string `json:"lang"`
	AI   bool   `json:"ai,omitempty"`
}

type librarySong struct {
	ID       string `json:"id"`
	AlbumID  string `json:"albumId"`
	Title    string `json:"title"`
	Artist   string `json:"artist"`
	Disc     int    `json:"disc"`
	Track    int    `json:"track"`
	Duration int    `json:"duration"`
	// Lyrics: what Liner saved; nil when it has none (Navidrome may still
	// have lyrics embedded in the file).
	Lyrics       *libraryLyric        `json:"lyrics,omitempty"`
	Translations []libraryTranslation `json:"translations,omitempty"`
	Kind         string               `json:"kind,omitempty"`
}

type libraryAlbum struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Artist string `json:"artist"`
	Year   int    `json:"year,omitempty"`
}

// lyricsLibrary is the lyric status of the songs of one album (?album=),
// or of the whole library, without any lyric text.
func (s *Server) lyricsLibrary(c *gin.Context) {
	var albums []store.AlbumRef
	var songs []store.SongRef
	albumQ, songQ := s.db.Where("gone_at IS NULL"), s.db.Where("gone_at IS NULL")
	if id := c.Query("album"); id != "" {
		albumQ, songQ = albumQ.Where("album_id = ?", id), songQ.Where("album_id = ?", id)
	}
	var lyrics []struct {
		SongID, Source, Format  string
		Instrumental, HasRomaji bool
		OffsetMs                int
		UpdatedAt               time.Time
	}
	var translations []store.LyricTranslation
	var marks []store.SongMark
	for _, err := range []error{
		albumQ.Find(&albums).Error,
		songQ.Order("album_id, disc_no, track, title").Find(&songs).Error,
		s.db.Model(&store.Lyric{}).Select("song_id, source, format, instrumental, romaji <> '' AS has_romaji, offset_ms, updated_at").Scan(&lyrics).Error,
		s.db.Select("song_id, lang, ai").Order("song_id, lang, ai").Find(&translations).Error,
		s.db.Select("song_id, kind").Find(&marks).Error,
	} {
		if err != nil {
			fail(c, err)
			return
		}
	}
	ly := make(map[string]*libraryLyric, len(lyrics))
	for _, l := range lyrics {
		ly[l.SongID] = &libraryLyric{
			Source: l.Source, Format: l.Format, Instrumental: l.Instrumental, Romaji: l.HasRomaji,
			OffsetMs: l.OffsetMs, UpdatedAt: l.UpdatedAt.Format(time.RFC3339),
		}
	}
	trs := map[string][]libraryTranslation{}
	for _, t := range translations {
		trs[t.SongID] = append(trs[t.SongID], libraryTranslation{Lang: t.Lang, AI: t.AI})
	}
	kinds := make(map[string]string, len(marks))
	for _, m := range marks {
		kinds[m.SongID] = m.Kind
	}
	outAlbums := make([]libraryAlbum, 0, len(albums))
	for _, a := range albums {
		outAlbums = append(outAlbums, libraryAlbum{ID: a.AlbumID, Name: a.Name, Artist: a.Artist, Year: a.Year})
	}
	outSongs := make([]librarySong, 0, len(songs))
	for _, so := range songs {
		outSongs = append(outSongs, librarySong{
			ID: so.SongID, AlbumID: so.AlbumID, Title: so.Title, Artist: so.Artist, Disc: so.DiscNo, Track: so.Track,
			Duration: so.Duration, Lyrics: ly[so.SongID], Translations: trs[so.SongID], Kind: kinds[so.SongID],
		})
	}
	c.JSON(200, gin.H{"albums": outAlbums, "songs": outSongs})
}
