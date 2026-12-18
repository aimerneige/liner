package api

import (
	"encoding/json"
	"maps"
	"testing"

	"liner/internal/store"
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
	if w.Code != 200 {
		t.Fatalf("DELETE: want 200, got %d", w.Code)
	}
	w = do(r, "GET", "/songs/vocal-1/accompaniment", "")
	view = AccompanimentView{}
	_ = json.Unmarshal(w.Body.Bytes(), &view)
	if view.Found {
		t.Fatalf("expected Found=false after DELETE, got %+v", view)
	}
}

func TestLinkingKeepsAccompanimentMarksInStep(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil
	r.PUT("/songs/:id/accompaniment", s.putAccompaniment)
	r.DELETE("/songs/:id/accompaniment", s.deleteAccompaniment)
	r.PUT("/songs/:id/vocal", s.putVocal)
	r.DELETE("/songs/:id/vocal", s.deleteVocal)
	r.PUT("/songs/:id/kind", s.putSongKind)

	// step sends a request and checks the kinds it reports, then the stored ones
	step := func(method, path, body string, reported, stored map[string]string) {
		t.Helper()
		w := do(r, method, path, body)
		if w.Code != 200 {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
		var got struct{ Kinds map[string]string }
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if !maps.Equal(got.Kinds, reported) {
			t.Fatalf("%s %s: reported %v, want %v", method, path, got.Kinds, reported)
		}
		for id, want := range stored {
			if k := s.songKind(id); k != want {
				t.Fatalf("%s %s: kind of %s is %q, want %q", method, path, id, k, want)
			}
		}
	}
	type m = map[string]string
	const acc = store.SongKindAccompaniment
	link := func(id string) string { return `{"accompanimentSongId":"` + id + `"}` }

	step("PUT", "/songs/v1/accompaniment", link("a1"), m{"a1": acc}, m{"a1": acc, "v1": ""})
	// another accompaniment: the mark moves along
	step("PUT", "/songs/v1/accompaniment", link("a2"), m{"a1": "", "a2": acc}, m{"a1": "", "a2": acc})
	// shared by two songs: stays until the last one lets go
	step("PUT", "/songs/v2/accompaniment", link("a2"), m{"a2": acc}, m{"a2": acc})
	step("DELETE", "/songs/v1/accompaniment", "", m{"a2": acc}, m{"a2": acc})
	step("DELETE", "/songs/v2/accompaniment", "", m{"a2": ""}, m{"a2": ""})
	step("DELETE", "/songs/v2/accompaniment", "", nil, nil)

	// from the accompaniment's side
	step("PUT", "/songs/a1/vocal", `{"vocalSongId":"v1"}`, m{"a1": acc}, m{"a1": acc})
	step("DELETE", "/songs/a1/vocal", "", m{"a1": ""}, m{"a1": ""})

	// a mark set by hand survives unlinking, also when set after linking
	step("PUT", "/songs/a1/kind", `{"kind":"accompaniment"}`, nil, nil)
	step("PUT", "/songs/v1/accompaniment", link("a1"), m{"a1": acc}, nil)
	step("DELETE", "/songs/v1/accompaniment", "", m{"a1": acc}, m{"a1": acc})
	step("PUT", "/songs/v1/accompaniment", link("a3"), m{"a3": acc}, nil)
	step("PUT", "/songs/a3/kind", `{"kind":"instrumental"}`, nil, nil)
	// saving the offset of the same link leaves the marks alone
	step("PUT", "/songs/v1/accompaniment", `{"accompanimentSongId":"a3","offsetMs":40}`, nil, m{"a3": store.SongKindInstrumental})
	step("DELETE", "/songs/v1/accompaniment", "", m{"a3": store.SongKindInstrumental}, nil)
	// linking pure music as an accompaniment makes it one
	step("PUT", "/songs/v1/accompaniment", link("a3"), m{"a3": acc}, m{"a3": acc})
}
