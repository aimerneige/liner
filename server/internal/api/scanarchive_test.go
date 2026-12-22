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

	"liner/internal/store"
)

func waitScanJob(t *testing.T, s *Server) scanJob {
	t.Helper()
	for range 500 {
		s.scans.mu.Lock()
		j := *s.scans.job
		s.scans.mu.Unlock()
		if !j.Running {
			return j
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the job did not end")
	return scanJob{}
}

func TestScanArchive(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	png := "\x89PNG\r\n\x1a\n" + strings.Repeat("x", 32)
	for _, gap := range []*time.Duration{&scanGapAlbum, &scanGapLibrary, &scanGapFailed} {
		old := *gap
		*gap = 0
		t.Cleanup(func() { *gap = old })
	}
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup, s.cfg.EnableScanArchive = true, true
	r.GET("/releases/:release/scans", s.releaseScans)
	r.GET("/releases/:release/scans/:file", s.serveReleaseScan)
	r.GET("/scan-archive", s.archiveStatus)
	r.POST("/albums/:id/release/archive", s.archiveAlbum)
	r.POST("/settings/scan-archive", s.archiveLibrary)
	r.PUT("/settings/switch/:key", s.putSwitch)

	var mu sync.Mutex
	asked := map[string][]string{} // user agents by path
	down := false
	caa := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		asked[r.URL.Path] = append(asked[r.URL.Path], r.UserAgent())
		isDown := down
		mu.Unlock()
		switch {
		case isDown:
			w.WriteHeader(http.StatusServiceUnavailable)
		case r.URL.Path == "/release/"+id:
			fmt.Fprintf(w, `{"images":[{"image":"http://x/release/%s/12.jpg","types":["Front"]},{"image":"http://x/release/%s/13.png","types":["Back"],"comment":"obi"}]}`, id, id)
		case strings.HasPrefix(r.URL.Path, "/release/"+id+"/"):
			fmt.Fprint(w, png+r.URL.Path)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(caa.Close)
	s.releases.Archive = caa.URL
	count := func(path string) int {
		mu.Lock()
		defer mu.Unlock()
		return len(asked[path])
	}
	kept := func() int64 {
		var n int64
		s.db.Model(&store.ReleaseScan{}).Count(&n)
		return n
	}

	// by default a scan is passed on and nothing of it kept
	if w := do(r, "GET", "/releases/"+id+"/scans/12.jpg", ""); w.Code != 200 || !strings.HasSuffix(w.Body.String(), "/12.jpg") {
		t.Fatalf("scan: %d %s", w.Code, w.Body)
	}
	if n := kept(); n != 0 {
		t.Fatalf("%d scans kept without being asked", n)
	}
	if ua := asked["/release/"+id+"/12.jpg"][0]; !strings.Contains(ua, "(bot)") {
		t.Errorf("user agent %q", ua)
	}

	if w := do(r, "POST", "/albums/al/release/archive", ""); w.Code != 404 {
		t.Errorf("album without a release: %d %s", w.Code, w.Body)
	}
	for _, al := range []string{"al", "al2"} { // two albums, one release
		s.db.Create(&store.AlbumMeta{AlbumID: al, ReleaseID: id})
	}
	if w := do(r, "POST", "/settings/scan-archive", ""); w.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", w.Code, w.Body)
	}
	if j := waitScanJob(t, s); j.Releases != 1 || j.Saved != 4 || j.Failed != 0 || j.Error != "" {
		t.Fatalf("job %+v", j)
	}
	for _, p := range []string{"/release/" + id + "/13.png", "/release/" + id + "/13-250.jpg"} {
		if got := asked[p]; len(got) != 1 || !strings.Contains(got[0], "scan-archive") {
			t.Errorf("%s asked as %q", p, got)
		}
	}
	var st struct {
		Kept store.ScanStats
	}
	w := do(r, "GET", "/scan-archive", "")
	if json.Unmarshal(w.Body.Bytes(), &st) != nil || st.Kept.Releases != 1 || st.Kept.Scans != 2 || st.Kept.Bytes == 0 {
		t.Errorf("status %s", w.Body)
	}

	// again: nothing is asked for that is kept
	before := count("/release/" + id + "/12.jpg")
	do(r, "POST", "/albums/al/release/archive", "")
	if j := waitScanJob(t, s); j.Saved != 0 || j.Kept != 4 || count("/release/"+id+"/12.jpg") != before {
		t.Errorf("job %+v", j)
	}

	// kept scans are served and listed while the archive is down
	mu.Lock()
	down = true
	mu.Unlock()
	s.db.Where("1 = 1").Delete(&store.RemoteSearch{})
	if w := do(r, "GET", "/releases/"+id+"/scans/13.png", ""); w.Code != 200 || !strings.HasSuffix(w.Body.String(), "/13.png") {
		t.Errorf("kept scan: %d %s", w.Code, w.Body)
	}
	var list struct {
		Images []scanView
	}
	w = do(r, "GET", "/releases/"+id+"/scans", "")
	if json.Unmarshal(w.Body.Bytes(), &list) != nil || len(list.Images) != 2 || !list.Images[1].Kept || list.Images[1].Comment != "obi" {
		t.Errorf("list: %d %s", w.Code, w.Body)
	}

	// turned off, the buttons go and the scans stay
	do(r, "PUT", "/settings/switch/scanArchive", `{"value":false}`)
	if w := do(r, "POST", "/settings/scan-archive", ""); w.Code != http.StatusNotImplemented || !strings.Contains(w.Body.String(), "scanArchiveOff") {
		t.Errorf("off: %d %s", w.Code, w.Body)
	}
	if n := kept(); n != 4 {
		t.Errorf("%d scans left", n)
	}
	if w := do(r, "GET", "/releases/"+id+"/scans/12-250.jpg", ""); w.Code != 200 {
		t.Errorf("kept thumbnail: %d", w.Code)
	}
}

// A failing archive stops the job after a few tries rather than going on.
func TestScanArchiveGivesUp(t *testing.T) {
	for _, gap := range []*time.Duration{&scanGapAlbum, &scanGapLibrary, &scanGapFailed} {
		old := *gap
		*gap = 0
		t.Cleanup(func() { *gap = old })
	}
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup, s.cfg.EnableScanArchive = true, true
	r.POST("/settings/scan-archive", s.archiveLibrary)
	var mu sync.Mutex
	asked := 0
	caa := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		asked++
		mu.Unlock()
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	t.Cleanup(caa.Close)
	s.releases.Archive = caa.URL
	for i := range 9 {
		s.db.Create(&store.AlbumMeta{AlbumID: fmt.Sprint("al", i), ReleaseID: fmt.Sprintf("00000000-0000-4000-8000-00000000000%d", i)})
	}
	do(r, "POST", "/settings/scan-archive", "")
	j := waitScanJob(t, s)
	mu.Lock()
	defer mu.Unlock()
	if j.Error != "scanArchiveFailed" || asked != scanFailLimit || j.Done != scanFailLimit-1 {
		t.Errorf("job %+v, asked %d times", j, asked)
	}
}

func TestStopScanArchive(t *testing.T) {
	old := scanGapLibrary
	scanGapLibrary = time.Hour // the job waits before its second request
	t.Cleanup(func() { scanGapLibrary = old })
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup, s.cfg.EnableScanArchive = true, true
	r.POST("/settings/scan-archive", s.archiveLibrary)
	r.DELETE("/scan-archive/job", s.stopArchive)
	if w := do(r, "DELETE", "/scan-archive/job", ""); w.Code != 200 || w.Body.String() != `{"job":null}` {
		t.Fatalf("nothing to stop: %d %s", w.Code, w.Body)
	}
	const id = "00000000-0000-4000-8000-000000000001"
	asked := make(chan string, 10)
	caa := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked <- r.URL.Path
		fmt.Fprintf(w, `{"images":[{"image":"http://x/release/%s/12.jpg","types":["Front"]}]}`, id)
	}))
	t.Cleanup(caa.Close)
	s.releases.Archive = caa.URL
	s.db.Create(&store.AlbumMeta{AlbumID: "al", ReleaseID: id})
	if w := do(r, "POST", "/settings/scan-archive", ""); w.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", w.Code, w.Body)
	}
	<-asked
	if w := do(r, "DELETE", "/scan-archive/job", ""); w.Code != 200 {
		t.Fatalf("stop: %d %s", w.Code, w.Body)
	}
	if j := waitScanJob(t, s); !j.Stopped || j.Error != "" || j.Saved != 0 {
		t.Errorf("job %+v", j)
	}
	if len(asked) != 0 {
		t.Errorf("went on to %s", <-asked)
	}
}
