package api

import (
	"slices"
	"testing"
	"time"

	"liner/internal/store"
)

// The same spellings as in web/src/lib/genre.test.ts.
func TestFoldGenre(t *testing.T) {
	for key, spellings := range map[string][]string{
		"jpop":     {"JPop", "J-POP", "J-Pop", "JPOP", "j pop", " J_Pop ", "Ｊ－ＰＯＰ", "J‐Pop", "J–Pop", "J−Pop", "J　Pop"},
		"hiphop":   {"Hip-Hop", "Hip Hop", "HipHop"},
		"pop":      {"Pop", "pop"},
		"r&b":      {"R&B", "r & b"},
		"rnb":      {"RnB"},
		"pop/rock": {"Pop/Rock", "Pop / Rock"},
		"ロック(日本)":  {"ロック (日本)", "ロック（日本）"},
		"サウンドトラック": {"サウンドトラック", "ｻｳﾝﾄﾞﾄﾗｯｸ"},
		"-":        {"-", " - "},
		"":         {"", "  "},
	} {
		for _, s := range spellings {
			if got := foldGenre(s); got != key {
				t.Errorf("foldGenre(%q) = %q, want %q", s, got, key)
			}
		}
	}
}

func TestStatsPutSpellingsOfAGenreTogether(t *testing.T) {
	at := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	var plays []store.Play
	for _, g := range []string{"J-POP", "J-POP", "JPop", "Pop", "Pop", "instrumental", "Instrumental", "Instrumental", "", " "} {
		at = at.Add(5 * time.Minute)
		plays = append(plays, store.Play{SongID: "s", AlbumID: "a", StartedAt: at, EndedAt: at.Add(time.Minute), Listened: 60, Counted: true, Genre: g})
	}
	genres := func(views map[string]AlbumView) []statsBucket {
		return summarize(plays, nil, playKeys{}, views, time.Time{}, at.Add(time.Hour), time.UTC).Genres
	}

	// the library's spelling goes first, as in the cabinet, then that of the plays
	views := map[string]AlbumView{"a": {Genre: "JPop"}, "b": {Genre: "JPop"}, "c": {Genre: "J-POP"}, "d": {}}
	want := []statsBucket{{"Instrumental", 3, 180}, {"JPop", 3, 180}, {"Pop", 2, 120}}
	if got := genres(views); !slices.Equal(got, want) {
		t.Errorf("genres: %+v, want %+v", got, want)
	}
	// Navidrome is away
	want[1].Key = "J-POP"
	if got := genres(nil); !slices.Equal(got, want) {
		t.Errorf("genres without the library: %+v, want %+v", got, want)
	}
	if plays[2].Genre != "JPop" {
		t.Errorf("the play was changed: %q", plays[2].Genre)
	}
}
