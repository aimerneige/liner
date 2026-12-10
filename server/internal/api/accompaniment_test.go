package api

import (
	"encoding/json"
	"testing"
)

func TestAccompanimentCRUDAndDecorate(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil // avoid live Navidrome calls in unit test
	r.GET("/songs/:id/accompaniment", s.getAccompaniment)
	r.PUT("/songs/:id/accompaniment", s.putAccompaniment)
	r.DELETE("/songs/:id/accompaniment", s.deleteAccompaniment)

	// Initially not found
	w := do(r, "GET", "/songs/vocal-1/accompaniment", "")
	if w.Code != 200 {
		t.Fatalf("GET initial: want 200, got %d %s", w.Code, w.Body)
	}
	var view AccompanimentView
	if err := json.Unmarshal(w.Body.Bytes(), &view); err != nil {
		t.Fatal(err)
	}
	if view.Found {
		t.Fatalf("expected Found=false initially, got %+v", view)
	}

	// Validation errors
	for _, body := range []string{
		`{}`,
		`{"accompanimentSongId":"vocal-1"}`,
		`{"accompanimentSongId":"inst-1","offsetMs":50000}`,
		`{"accompanimentSongId":"inst-1","offsetMs":-50000}`,
	} {
		if w := do(r, "PUT", "/songs/vocal-1/accompaniment", body); w.Code != 400 {
			t.Errorf("PUT %s: want 400, got %d %s", body, w.Code, w.Body)
		}
	}

	// Save valid link
	w = do(r, "PUT", "/songs/vocal-1/accompaniment", `{"accompanimentSongId":"inst-1","offsetMs":150}`)
	if w.Code != 200 {
		t.Fatalf("PUT valid: want 200, got %d %s", w.Code, w.Body)
	}
	view = AccompanimentView{}
	if err := json.Unmarshal(w.Body.Bytes(), &view); err != nil {
		t.Fatal(err)
	}
	if !view.Found || view.AccompanimentSongID != "inst-1" || view.OffsetMs != 150 || view.UpdatedBy != "admin" {
		t.Fatalf("unexpected view after PUT: %+v", view)
	}

	// GET returns saved link
	w = do(r, "GET", "/songs/vocal-1/accompaniment", "")
	if w.Code != 200 {
		t.Fatalf("GET saved: want 200, got %d", w.Code)
	}
	view = AccompanimentView{}
	_ = json.Unmarshal(w.Body.Bytes(), &view)
	if !view.Found || view.AccompanimentSongID != "inst-1" || view.OffsetMs != 150 {
		t.Fatalf("unexpected GET view: %+v", view)
	}

	// decorateAccompaniments marks both vocal song and accompaniment song
	songs := []SongView{
		{ID: "vocal-1", Title: "Song A"},
		{ID: "inst-1", Title: "Song A (Instrumental)"},
		{ID: "other-1", Title: "Song B"},
	}
	s.decorateAccompaniments(songs)
	if songs[0].AccompanimentSongID != "inst-1" || songs[0].AccompanimentOffsetMs != 150 || songs[0].IsAccompaniment {
		t.Fatalf("unexpected vocal decoration: %+v", songs[0])
	}
	if !songs[1].IsAccompaniment || songs[1].AccompanimentSongID != "" {
		t.Fatalf("unexpected accompaniment decoration: %+v", songs[1])
	}
	if songs[2].IsAccompaniment || songs[2].AccompanimentSongID != "" {
		t.Fatalf("unexpected other song decoration: %+v", songs[2])
	}

	// Update existing link
	w = do(r, "PUT", "/songs/vocal-1/accompaniment", `{"accompanimentSongId":"inst-2","offsetMs":-80}`)
	if w.Code != 200 {
		t.Fatalf("PUT update: want 200, got %d %s", w.Code, w.Body)
	}
	view = AccompanimentView{}
	_ = json.Unmarshal(w.Body.Bytes(), &view)
	if view.AccompanimentSongID != "inst-2" || view.OffsetMs != -80 {
		t.Fatalf("unexpected updated view: %+v", view)
	}

	// Delete link
	w = do(r, "DELETE", "/songs/vocal-1/accompaniment", "")
	if w.Code != 204 {
		t.Fatalf("DELETE: want 204, got %d", w.Code)
	}
	w = do(r, "GET", "/songs/vocal-1/accompaniment", "")
	view = AccompanimentView{}
	_ = json.Unmarshal(w.Body.Bytes(), &view)
	if view.Found {
		t.Fatalf("expected Found=false after DELETE, got %+v", view)
	}
}
