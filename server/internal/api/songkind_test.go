package api

import (
	"encoding/json"
	"testing"

	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestSongKindMarkBlocksLyrics(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil
	r.PUT("/songs/:id/kind", s.putSongKind)
	r.GET("/songs/:id/lyrics", s.getLyrics)
	r.PUT("/songs/:id/lyrics", s.putLyrics)

	if w := do(r, "PUT", "/songs/s1/kind", `{"kind":"vocal"}`); w.Code != 400 {
		t.Fatalf("bad kind: want 400, got %d", w.Code)
	}
	if w := do(r, "PUT", "/songs/s1/lyrics", `{"content":"[00:01.00]hi"}`); w.Code != 200 {
		t.Fatalf("save lyrics: %d %s", w.Code, w.Body)
	}
	if w := do(r, "PUT", "/songs/s1/kind", `{"kind":"instrumental"}`); w.Code != 200 {
		t.Fatalf("mark: %d %s", w.Code, w.Body)
	}

	// marked: stored lyrics are hidden and new ones refused
	w := do(r, "GET", "/songs/s1/lyrics", "")
	var v LyricsView
	_ = json.Unmarshal(w.Body.Bytes(), &v)
	if v.Found || !v.Instrumental || v.Kind != "instrumental" {
		t.Fatalf("marked lyrics view: %+v", v)
	}
	if w := do(r, "PUT", "/songs/s1/lyrics", `{"content":"x"}`); w.Code != 409 {
		t.Fatalf("save while marked: want 409, got %d", w.Code)
	}
	if res := s.autoOne(t.Context(), subsonic.Song{ID: "s1"}, "admin", true, nil); res.Status != "skipped" {
		t.Fatalf("auto: want skipped, got %+v", res)
	}

	songs := []SongView{{ID: "s1", HasLyrics: true}, {ID: "s2"}}
	s.decorateSongs(songs)
	if songs[0].Kind != "instrumental" || songs[0].HasLyrics || songs[1].Kind != "" {
		t.Fatalf("decorate: %+v", songs)
	}

	// switching kind updates in place, empty clears it and lyrics come back
	if w := do(r, "PUT", "/songs/s1/kind", `{"kind":"accompaniment"}`); w.Code != 200 {
		t.Fatalf("re-mark: %d", w.Code)
	}
	if k := s.songKind("s1"); k != store.SongKindAccompaniment {
		t.Fatalf("kind after re-mark: %q", k)
	}
	if w := do(r, "PUT", "/songs/s1/kind", `{"kind":""}`); w.Code != 200 {
		t.Fatalf("unmark: %d", w.Code)
	}
	v = LyricsView{}
	_ = json.Unmarshal(do(r, "GET", "/songs/s1/lyrics", "").Body.Bytes(), &v)
	if !v.Found || v.Kind != "" {
		t.Fatalf("after unmark: %+v", v)
	}
}
