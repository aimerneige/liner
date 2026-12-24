package api

import (
	"encoding/json"
	"testing"
	"time"

	"liner/internal/store"
)

func TestReleaseLibrary(t *testing.T) {
	const linked, tagged = "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-00000000000a"
	s, r := testServer(t)
	r.GET("/releases", s.releaseLibrary)
	gone := time.Now()
	for _, v := range []any{
		&[]store.AlbumRef{
			{AlbumID: "a", Name: "One", Artist: "X", Year: 2001},
			{AlbumID: "b", Name: "Two", Artist: "Y", MusicBrainzID: "00000000-0000-4000-8000-00000000000A"},
			{AlbumID: "c", Name: "Three", Artist: "Z", MusicBrainzID: "nonsense"},
			{AlbumID: "d", Name: "Gone", GoneAt: &gone},
			{AlbumID: "e", Name: unknownAlbum},
		},
		&[]store.AlbumMeta{{AlbumID: "a", Title: "Uno", Year: 1999, ReleaseID: linked}, {AlbumID: "d", ReleaseID: linked}},
		&store.Asset{ID: 7, AlbumID: "a", Kind: store.KindCover},
	} {
		if err := s.db.Create(v).Error; err != nil {
			t.Fatal(err)
		}
	}
	w := do(r, "GET", "/releases", "")
	var got struct {
		Enabled bool
		Albums  []releaseAlbumView
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); w.Code != 200 || err != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	want := []releaseAlbumView{
		{ID: "a", Name: "Uno", Artist: "X", Year: 1999, CoverURL: "/api/assets/7", ReleaseID: linked},
		{ID: "b", Name: "Two", Artist: "Y", CoverURL: "/api/cover/b", TaggedReleaseID: tagged},
		{ID: "c", Name: "Three", Artist: "Z", CoverURL: "/api/cover/c"},
	}
	if got.Enabled || len(got.Albums) != len(want) {
		t.Fatalf("%+v", got)
	}
	for i := range want {
		if got.Albums[i] != want[i] {
			t.Errorf("got %+v, want %+v", got.Albums[i], want[i])
		}
	}
}
