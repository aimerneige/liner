package api

import (
	"encoding/json"
	"testing"
)

func TestAccompanimentBidirectionalAndBorrowedLyrics(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil
	r.GET("/songs/:id/accompaniment", s.getAccompaniment)
	r.PUT("/songs/:id/accompaniment", s.putAccompaniment)
	r.PATCH("/songs/:id/accompaniment", s.patchAccompaniment)
	r.PUT("/songs/:id/vocal", s.putVocal)
	r.DELETE("/songs/:id/vocal", s.deleteVocal)
	r.PUT("/songs/:id/kind", s.putSongKind)
	r.GET("/songs/:id/lyrics", s.getLyrics)
	r.PUT("/songs/:id/lyrics", s.putLyrics)

	get := func(path string, v any) {
		t.Helper()
		w := do(r, "GET", path, "")
		if w.Code != 200 {
			t.Fatalf("GET %s: %d %s", path, w.Code, w.Body)
		}
		if err := json.Unmarshal(w.Body.Bytes(), v); err != nil {
			t.Fatal(err)
		}
	}

	if w := do(r, "PUT", "/songs/vocal/lyrics", `{"content":"[00:10.00]hello","offsetMs":100}`); w.Code != 200 {
		t.Fatalf("save lyrics: %d", w.Code)
	}
	if w := do(r, "PATCH", "/songs/vocal/accompaniment", `{"showLyrics":true}`); w.Code != 404 {
		t.Fatalf("patch without link: want 404, got %d", w.Code)
	}

	// bind from the accompaniment's side
	if w := do(r, "PUT", "/songs/inst/vocal", `{"vocalSongId":"vocal"}`); w.Code != 200 {
		t.Fatalf("put vocal: %d %s", w.Code, w.Body)
	}
	var vocalView, accView AccompanimentView
	get("/songs/vocal/accompaniment", &vocalView)
	get("/songs/inst/accompaniment", &accView)
	if !vocalView.Found || vocalView.AccompanimentSongID != "inst" || vocalView.ShowLyrics {
		t.Fatalf("vocal side: %+v", vocalView)
	}
	if accView.Found || accView.VocalLink == nil || accView.VocalLink.VocalSongID != "vocal" {
		t.Fatalf("accompaniment side: %+v", accView)
	}

	// switch off: the accompaniment has no lyrics, even though it is marked
	_ = do(r, "PUT", "/songs/inst/kind", `{"kind":"accompaniment"}`)
	var ly LyricsView
	get("/songs/inst/lyrics", &ly)
	if ly.Found || ly.Kind != "accompaniment" {
		t.Fatalf("lyrics with switch off: %+v", ly)
	}

	// offset set from the song's side survives re-saving without one
	_ = do(r, "PUT", "/songs/vocal/accompaniment", `{"accompanimentSongId":"inst","offsetMs":300}`)
	if w := do(r, "PATCH", "/songs/vocal/accompaniment", `{"showLyrics":true}`); w.Code != 200 {
		t.Fatalf("patch: %d %s", w.Code, w.Body)
	}
	_ = do(r, "PUT", "/songs/vocal/accompaniment", `{"accompanimentSongId":"inst"}`)
	vocalView = AccompanimentView{}
	get("/songs/vocal/accompaniment", &vocalView)
	if !vocalView.ShowLyrics || vocalView.OffsetMs != 300 {
		t.Fatalf("settings lost on re-save: %+v", vocalView)
	}

	// switch on: the song's lyrics, shifted by the link offset
	ly = LyricsView{}
	get("/songs/inst/lyrics", &ly)
	if !ly.Found || ly.BorrowedFrom != "vocal" || ly.OffsetMs != 100-300 || ly.Stored || ly.Content == "" {
		t.Fatalf("borrowed lyrics: %+v", ly)
	}

	songs := []SongView{{ID: "vocal"}, {ID: "inst"}}
	s.decorateSongs(songs)
	if songs[1].VocalSongID != "vocal" || !songs[1].IsAccompaniment || songs[0].AccompanimentSongID != "inst" {
		t.Fatalf("decorate: %+v", songs)
	}

	// one accompaniment may serve two songs; binding from its side keeps one
	_ = do(r, "PUT", "/songs/single/accompaniment", `{"accompanimentSongId":"inst"}`)
	var n int64
	s.db.Table("song_accompaniments").Where("accompaniment_song_id = ?", "inst").Count(&n)
	if n != 2 {
		t.Fatalf("shared accompaniment: want 2 links, got %d", n)
	}
	_ = do(r, "PUT", "/songs/inst/vocal", `{"vocalSongId":"vocal"}`)
	s.db.Table("song_accompaniments").Where("accompaniment_song_id = ?", "inst").Count(&n)
	if n != 1 {
		t.Fatalf("after binding from accompaniment: want 1 link, got %d", n)
	}

	if w := do(r, "DELETE", "/songs/inst/vocal", ""); w.Code != 204 {
		t.Fatalf("delete vocal: %d", w.Code)
	}
	vocalView = AccompanimentView{}
	get("/songs/vocal/accompaniment", &vocalView)
	if vocalView.Found {
		t.Fatalf("link should be gone: %+v", vocalView)
	}
}
