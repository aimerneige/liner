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

// What is found while MusicBrainz fails halfway is shown, but asked for again
// the next time.
func TestPartialCandidatesAreNotCached(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup = true
	r.GET("/albums/:id/release/candidates", s.releaseCandidates)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"subsonic-response":{"status":"ok","album":{"id":"al","name":"nexus","artist":"ClariS","song":[{"id":"a","title":"nexus","track":1,"duration":290},{"id":"b","title":"b","track":2,"duration":200}]}}}`)
	}))
	t.Cleanup(nd.Close)
	s.sub = subsonic.New(nd.URL, 0)
	searches := 0
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/discid/") {
			fmt.Fprintf(w, `{"releases":[{"id":%q,"title":"nexus","media":[{"position":1,"tracks":[{"position":1,"title":"nexus","length":290000},{"position":2,"title":"b","length":200000}]}]}]}`, id)
			return
		}
		searches++
		w.WriteHeader(http.StatusInternalServerError)
	}))
	t.Cleanup(mb.Close)
	s.releases.API = mb.URL
	last := 0
	for range 2 {
		w := do(r, "GET", "/albums/al/release/candidates", "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), id) {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		if searches == last {
			t.Error("a partial answer was kept")
		}
		last = searches
	}
}

func TestAlbumRelease(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup = true
	r.Use(s.allowRefetch)
	r.GET("/albums/:id/release", s.getAlbumRelease)
	r.PUT("/albums/:id/release", s.putAlbumRelease)
	r.GET("/albums/:id/release/scans", s.albumScans)
	r.GET("/releases/:release/scans/:file", s.serveScanThumb)

	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"subsonic-response":{"status":"ok","album":{"id":"al","name":"nexus","artist":"ClariS","songCount":1,"song":[{"id":"so","title":"nexus","track":1,"duration":290}]}}}`)
	}))
	t.Cleanup(nd.Close)
	s.sub = subsonic.New(nd.URL, 0)
	asked, archive, down := 0, 0, false
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/mb/release/"+id):
			asked++
			if down {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			fmt.Fprintf(w, `{"id":%q,"title":"nexus","media":[{"position":1,"tracks":[{"position":1,"title":"Nexus!","length":293000}]}]}`, id)
		case r.URL.Path == "/caa/release/"+id:
			archive++
			if archive == 1 {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			fmt.Fprintf(w, `{"images":[{"image":"http://x/release/%s/12.jpg","types":["Front"]}]}`, id)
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

	// the archive is only asked for scans when somebody wants them
	if archive != 0 {
		t.Errorf("archive asked %d times before that", archive)
	}
	scans := "/albums/al/release/scans"
	if w := do(r, "GET", scans, ""); w.Code != 404 || archive != 0 {
		t.Errorf("scans without a release: %d %s", w.Code, w.Body)
	}
	get("PUT", `{"id":"`+id+`"}`, 200)
	if w := do(r, "GET", scans, ""); w.Code != 502 || !strings.Contains(w.Body.String(), "scansFailed") || !strings.Contains(w.Body.String(), "/release/"+id) {
		t.Errorf("failing archive: %d %s", w.Code, w.Body)
	}
	for range 2 {
		if w := do(r, "GET", scans, ""); w.Code != 200 || !strings.Contains(w.Body.String(), `"12.jpg"`) {
			t.Errorf("scans: %d %s", w.Code, w.Body)
		}
	}
	if archive != 2 {
		t.Errorf("archive asked %d times, want a failure and one answer that is kept", archive)
	}
	// asking anew passes the cache, also for what belongs to the release
	s.users.m["admin"] = &store.User{Role: store.RoleAdmin}
	asked = 0
	if w := do(r, "GET", scans+"?refetch=1", ""); w.Code != 200 || archive != 3 {
		t.Errorf("scans anew: %d, archive asked %d times", w.Code, archive)
	}
	refetch := func(want int) {
		t.Helper()
		if w := do(r, "GET", "/albums/al/release?refetch=1", ""); w.Code != want {
			t.Errorf("release anew: %d %s", w.Code, w.Body)
		}
	}
	refetch(200)
	if do(r, "GET", scans, ""); asked != 1 || archive != 4 {
		t.Errorf("release asked for %d times, archive %d", asked, archive)
	}
	// a failure is told, and what was known is kept
	down = true
	refetch(502)
	get("GET", "", 200)
	do(r, "GET", scans, "")
	if got.Release == nil || asked != 2 || archive != 4 {
		t.Errorf("after a failure: %+v, asked %d times, archive %d", got.Release, asked, archive)
	}
	// readers get the cached answer
	s.users.m["admin"] = &store.User{}
	refetch(200)
	if asked != 2 {
		t.Error("a reader passed the cache")
	}
	// whole scans are not passed on, only thumbnails
	for _, file := range []string{"passwd", "12.jpg"} {
		if w := do(r, "GET", "/releases/"+id+"/scans/"+file, ""); w.Code != 400 {
			t.Errorf("%s: %d", file, w.Code)
		}
	}
	s.cfg.EnableReleaseLookup = false
	get("PUT", `{"id":"`+id+`"}`, 501)
	if w := do(r, "GET", scans, ""); w.Code != 501 {
		t.Errorf("scans while turned off: %d", w.Code)
	}
}
