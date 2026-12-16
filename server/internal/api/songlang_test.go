package api

import (
	"testing"

	"liner/internal/store"
)

func TestSongLanguages(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil
	r.PUT("/songs/:id/language", s.putSongLanguage)

	if w := do(r, "PUT", "/songs/s1/language", `{"language":"fr"}`); w.Code != 400 {
		t.Fatalf("bad language: want 400, got %d", w.Code)
	}
	if w := do(r, "PUT", "/albums/a1/meta", `{"title":"","language":"klingon"}`); w.Code != 400 {
		t.Fatalf("bad album language: want 400, got %d", w.Code)
	}
	if w := do(r, "PUT", "/albums/a1/meta", `{"title":"","language":"ja"}`); w.Code != 200 {
		t.Fatalf("album language: %d %s", w.Code, w.Body)
	}
	if w := do(r, "PUT", "/songs/s1/language", `{"language":"zh-Hant"}`); w.Code != 200 {
		t.Fatalf("song language: %d %s", w.Code, w.Body)
	}

	// the song's own mark wins over the album's; other songs get the album's
	songs := []SongView{{ID: "s1", AlbumID: "a1"}, {ID: "s2", AlbumID: "a1"}, {ID: "s3", AlbumID: "a2"}}
	s.decorateSongs(songs)
	got := [][2]string{}
	for _, so := range songs {
		got = append(got, [2]string{so.Language, so.LanguageSource})
	}
	want := [][2]string{{"zh-Hant", "song"}, {"ja", "album"}, {"", ""}}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("decorate: got %v, want %v", got, want)
		}
	}

	// saving the album without a language keeps it; an empty one clears it
	if w := do(r, "PUT", "/albums/a1/meta", `{"title":"New"}`); w.Code != 200 {
		t.Fatalf("meta: %d", w.Code)
	}
	var m store.AlbumMeta
	s.db.First(&m, "album_id = ?", "a1")
	if m.Language != "ja" || m.Title != "New" {
		t.Fatalf("meta without language: %+v", m)
	}
	do(r, "PUT", "/albums/a1/meta", `{"title":"New","language":""}`)
	do(r, "PUT", "/songs/s1/language", `{"language":""}`)
	songs = []SongView{{ID: "s1", AlbumID: "a1"}}
	s.decorateSongs(songs)
	if songs[0].Language != "" {
		t.Fatalf("cleared: %+v", songs[0])
	}
}
