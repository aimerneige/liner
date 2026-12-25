package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"liner/internal/pace"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func waitReleaseScan(t *testing.T, r http.Handler) releaseScanJob {
	t.Helper()
	for range 500 {
		var got struct{ Job releaseScanJob }
		if w := do(r, "GET", "/settings/release-scan", ""); json.Unmarshal(w.Body.Bytes(), &got) != nil {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		if !got.Job.Running {
			return got.Job
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the job did not end")
	return releaseScanJob{}
}

// The whole library is looked up once, nothing is linked, and an editor's own
// search and link are then answered from the cache.
func TestReleaseScan(t *testing.T) {
	gap, backoff := releaseScanGap, releaseScanBackoff
	releaseScanGap, releaseScanBackoff = 0, 0
	t.Cleanup(func() { releaseScanGap, releaseScanBackoff = gap, backoff })
	const found, linked = "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"
	s, r := testServer(t)
	r.GET("/settings/release-scan", s.releaseScanStatus)
	r.POST("/settings/release-scan", s.startReleaseScan)
	r.DELETE("/settings/release-scan", s.stopReleaseScan)
	r.GET("/albums/:id/release/candidates", s.releaseCandidates)
	r.PUT("/albums/:id/release", s.putAlbumRelease)
	if w := do(r, "POST", "/settings/release-scan", ""); w.Code != http.StatusNotImplemented {
		t.Errorf("turned off: %d", w.Code)
	}
	s.cfg.EnableReleaseLookup = true

	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		name := map[string]string{"a": "nexus"}[r.FormValue("id")]
		if name == "" {
			name = "nowhere " + r.FormValue("id")
		}
		fmt.Fprintf(w, `{"subsonic-response":{"status":"ok","album":{"id":%q,"name":%q,"artist":"ClariS","song":[{"id":"s1","title":"nexus","track":1,"duration":290},{"id":"s2","title":"b","track":2,"duration":200}]}}}`, r.FormValue("id"), name)
	}))
	t.Cleanup(nd.Close)
	s.sub = subsonic.New(nd.URL, 0)

	var mu sync.Mutex
	asked, down, agents := 0, false, map[string]bool{}
	count := func() int { mu.Lock(); defer mu.Unlock(); return asked }
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		asked++
		agents[r.UserAgent()] = true
		const media = `"media":[{"position":1,"tracks":[{"position":1,"title":"nexus","length":290000},{"position":2,"title":"b","length":200000}]}]`
		switch {
		case down:
			w.WriteHeader(http.StatusInternalServerError)
		case strings.HasPrefix(r.URL.Path, "/release/"):
			fmt.Fprintf(w, `{"id":%q,"title":"nexus",%s}`, strings.TrimPrefix(r.URL.Path, "/release/"), media)
		case strings.HasPrefix(r.URL.Path, "/release") && strings.Contains(r.FormValue("query"), "nexus"):
			fmt.Fprintf(w, `{"releases":[{"id":%q,"title":"nexus","release-group":{"id":%q}}]}`, found, linked)
		case r.FormValue("release-group") != "":
			fmt.Fprintf(w, `{"releases":[{"id":%q,"title":"nexus",%s}]}`, found, media)
		default:
			fmt.Fprint(w, `{"releases":[]}`)
		}
	}))
	t.Cleanup(mb.Close)
	s.releases.API, s.releases.Pace = mb.URL, &pace.Pace{Burst: 1}

	gone := time.Now()
	s.db.Create(&[]store.AlbumRef{{AlbumID: "a", Name: "nexus"}, {AlbumID: "b", Name: "nowhere b"}, {AlbumID: "c", Name: "linked"}, {AlbumID: "d", GoneAt: &gone}, {AlbumID: "e", Name: unknownAlbum}})
	s.db.Create(&store.AlbumMeta{AlbumID: "c", ReleaseID: linked})

	if w := do(r, "POST", "/settings/release-scan", ""); w.Code != http.StatusAccepted {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", "/settings/release-scan", ""); w.Code != http.StatusConflict {
		t.Errorf("a second job: %d", w.Code)
	}
	if j := waitReleaseScan(t, r); j.Albums != 3 || j.Done != 3 || j.Found != 2 || j.Failed != 0 || j.Error != "" || j.Stopped {
		t.Errorf("%+v", j)
	}
	if len(agents) != 1 || !agents["music-library-client/1.0 (bot; library-scan)"] {
		t.Errorf("agents %v", agents)
	}
	var n int64
	if s.db.Model(&store.AlbumMeta{}).Where("release_id <> ''").Count(&n); n != 1 {
		t.Errorf("%d albums linked", n)
	}

	// from the cache: a second job, a search and a link
	before := count()
	do(r, "POST", "/settings/release-scan", "")
	if j := waitReleaseScan(t, r); j.Done != 3 || j.Found != 2 {
		t.Errorf("again: %+v", j)
	}
	if w := do(r, "GET", "/albums/a/release/candidates", ""); w.Code != 200 || !strings.Contains(w.Body.String(), found) {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if w := do(r, "PUT", "/albums/a/release", `{"id":"`+found+`"}`); w.Code != 200 {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if count() != before {
		t.Errorf("asked %d times more", count()-before)
	}

	// it gives up when MusicBrainz keeps failing
	mu.Lock()
	down = true
	mu.Unlock()
	for i := range 9 {
		s.db.Create(&store.AlbumRef{AlbumID: fmt.Sprint("x", i), Name: "x"})
	}
	do(r, "POST", "/settings/release-scan", "")
	if j := waitReleaseScan(t, r); j.Error != "releaseScanFailed" || j.Failed != releaseScanFailLimit || j.LastFailure == "" {
		t.Errorf("down: %+v", j)
	}

	// and stops when told to
	releaseScanBackoff = time.Hour
	do(r, "POST", "/settings/release-scan", "")
	for range 500 {
		s.releaseScan.mu.Lock()
		failed := s.releaseScan.job.Failed
		s.releaseScan.mu.Unlock()
		if failed > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	do(r, "DELETE", "/settings/release-scan", "")
	if j := waitReleaseScan(t, r); !j.Stopped || j.Error != "" {
		t.Errorf("stopped: %+v", j)
	}
}
