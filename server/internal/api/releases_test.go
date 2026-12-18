package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestAlbumRelease(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup = true
	r.GET("/albums/:id/release", s.getAlbumRelease)
	r.PUT("/albums/:id/release", s.putAlbumRelease)
	r.GET("/releases/:release/scans/:file", s.serveReleaseScan)

	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"subsonic-response":{"status":"ok","album":{"id":"al","name":"nexus","artist":"ClariS","songCount":1,"song":[{"id":"so","title":"nexus","track":1,"duration":290}]}}}`)
	}))
	t.Cleanup(nd.Close)
	s.sub = subsonic.New(nd.URL, 0)
	asked := 0
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/mb/release/"+id):
			asked++
			fmt.Fprintf(w, `{"id":%q,"title":"nexus","media":[{"position":1,"tracks":[{"position":1,"title":"Nexus!","length":293000}]}]}`, id)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(mb.Close)
	s.releases.API, s.releases.Archive = mb.URL+"/mb", mb.URL+"/caa"

	var got struct {
		Release *struct {
			ID    string
			Songs map[string]struct{ Title string }
		}
	}
	get := func(method, body string, want int) {
		t.Helper()
		w := do(r, method, "/albums/al/release", body)
		got.Release = nil
		if w.Code != want || json.Unmarshal(w.Body.Bytes(), &got) != nil {
			t.Fatalf("%s %s: %d %s", method, body, w.Code, w.Body)
		}
	}
	get("GET", "", 200)
	if got.Release != nil {
		t.Error("a release before one was picked")
	}
	get("PUT", `{"id":"nonsense"}`, 400)
	get("PUT", `{"id":"00000000-0000-4000-8000-000000000009"}`, 404) // does not exist
	do(r, "PUT", "/albums/al/meta", `{"title":"Mine"}`)
	get("PUT", `{"id":"`+id+`"}`, 200)
	if got.Release == nil || got.Release.Songs["so"].Title != "Nexus!" {
		t.Errorf("release %+v", got.Release)
	}
	get("GET", "", 200)
	if got.Release == nil || got.Release.ID != id || asked != 1 {
		t.Errorf("release %+v, asked %d times", got.Release, asked)
	}
	// saving details and saving the release leave each other alone
	do(r, "PUT", "/albums/al/meta", `{"title":"Mine 2"}`)
	var m store.AlbumMeta
	s.db.First(&m, "album_id = ?", "al")
	if m.Title != "Mine 2" || m.ReleaseID != id {
		t.Errorf("meta %+v", m)
	}
	get("PUT", `{"id":""}`, 200)
	s.db.First(&m, "album_id = ?", "al")
	if m.Title != "Mine 2" || m.ReleaseID != "" {
		t.Errorf("meta %+v", m)
	}

	if w := do(r, "GET", "/releases/"+id+"/scans/passwd", ""); w.Code != 400 {
		t.Errorf("scan: %d", w.Code)
	}
	s.cfg.EnableReleaseLookup = false
	get("PUT", `{"id":"`+id+`"}`, 501)
}
