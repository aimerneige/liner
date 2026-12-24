package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image/png"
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

// scanServer has an archive with two scans of release scanRelease.
const scanRelease = "00000000-0000-4000-8000-000000000001"

type fakeArchive struct {
	mu    sync.Mutex
	asked map[string][]string // user agents by path
	down  bool
}

func (f *fakeArchive) count(path string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.asked["/release/"+scanRelease+path])
}

func testPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, quarters(w, h)); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func scanServer(t *testing.T) (*Server, http.Handler, *fakeArchive, map[string][]byte) {
	for _, gap := range []*time.Duration{&scanGapAlbum, &scanGapLibrary, &scanGapFailed} {
		old := *gap
		*gap = 0
		t.Cleanup(func() { *gap = old })
	}
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup, s.cfg.EnableScanArchive = true, true
	r.GET("/albums/:id/release/scans", s.albumScans)
	r.POST("/albums/:id/release/scans/:file", s.downloadScan)
	r.GET("/albums/:id/originals", s.listOriginals)
	r.POST("/albums/:id/originals", s.uploadOriginal)
	r.DELETE("/assets/:id", s.deleteAsset)
	r.GET("/releases/:release/scans/:file", s.serveScanThumb)
	r.GET("/scan-archive", s.archiveStatus)
	r.POST("/albums/:id/release/archive", s.archiveAlbum)
	r.POST("/settings/scan-archive", s.archiveLibrary)
	r.PUT("/settings/switch/:key", s.putSwitch)

	files := map[string][]byte{"/12.jpg": testPNG(t, 8, 8), "/13.png": testPNG(t, 6, 4)}
	f := &fakeArchive{asked: map[string][]string{}}
	caa := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		f.asked[r.URL.Path] = append(f.asked[r.URL.Path], r.UserAgent())
		down := f.down
		f.mu.Unlock()
		file, ok := strings.CutPrefix(r.URL.Path, "/release/"+scanRelease)
		switch {
		case down:
			w.WriteHeader(http.StatusServiceUnavailable)
		case ok && file == "":
			fmt.Fprintf(w, `{"images":[{"image":"http://x/release/%s/12.jpg","types":["Front"]},{"image":"http://x/release/%s/13.png","types":["Back"],"comment":"obi"}]}`, scanRelease, scanRelease)
		case files[file] != nil:
			_, _ = w.Write(files[file])
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(caa.Close)
	s.releases.Archive = caa.URL
	return s, r, f, files
}

func originalsOf(t *testing.T, r http.Handler, album string) []OriginalView {
	t.Helper()
	var list struct{ Originals []OriginalView }
	if w := do(r, "GET", "/albums/"+album+"/originals", ""); w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &list) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	return list.Originals
}

func scansOf(t *testing.T, r http.Handler, album string) []scanView {
	t.Helper()
	var list struct{ Images []scanView }
	if w := do(r, "GET", "/albums/"+album+"/release/scans", ""); w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &list) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	return list.Images
}

// A scan somebody downloads is an original of the album, whatever the switch
// for downloading all says.
func TestDownloadScan(t *testing.T) {
	s, r, caa, files := scanServer(t)
	s.cfg.EnableScanArchive = false
	if w := do(r, "POST", "/albums/al/release/scans/12.jpg", ""); w.Code != 404 {
		t.Errorf("album without a release: %d %s", w.Code, w.Body)
	}
	for _, al := range []string{"al", "al2"} { // two albums, one release
		s.db.Create(&store.AlbumMeta{AlbumID: al, ReleaseID: scanRelease})
	}
	if list := scansOf(t, r, "al"); len(list) != 2 || list[0].Original != nil {
		t.Fatalf("%+v", list)
	}
	var o OriginalView
	for i, want := range []int{201, 200} {
		w := do(r, "POST", "/albums/al/release/scans/13.png", "")
		if w.Code != want || json.Unmarshal(w.Body.Bytes(), &o) != nil || o.Name != "Back · obi" || o.Width != 6 {
			t.Fatalf("time %d: %d %s", i+1, w.Code, w.Body)
		}
	}
	if list := originalsOf(t, r, "al"); len(list) != 1 || list[0].ID != o.ID {
		t.Errorf("originals %+v", list)
	}
	if list := scansOf(t, r, "al"); list[0].Original != nil || list[1].Original == nil || list[1].Original.ID != o.ID {
		t.Errorf("scans %+v", list)
	}
	// the other album gets it without asking the archive again
	if w := do(r, "POST", "/albums/al2/release/scans/13.png", ""); w.Code != 201 || caa.count("/13.png") != 1 {
		t.Errorf("%d %s, asked %d times", w.Code, w.Body, caa.count("/13.png"))
	}
	if n := filesIn(t, s.files.Assets); len(n) != 1 {
		t.Errorf("files %v", n)
	}
	// one that was uploaded before is not there twice
	up := postForm(r, "/albums/al/originals", files["/12.jpg"], map[string]string{"name": "mine.png"})
	if up.Code != 201 {
		t.Fatal(up.Body)
	}
	if w := do(r, "POST", "/albums/al/release/scans/12.jpg", ""); w.Code != 201 || !strings.Contains(w.Body.String(), "mine.png") {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if list := originalsOf(t, r, "al"); len(list) != 2 {
		t.Errorf("originals %+v", list)
	}
	// deleted, it can be downloaded again
	if w := do(r, "DELETE", fmt.Sprint("/assets/", o.ID), ""); w.Code != 204 {
		t.Errorf("delete: %d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", "/albums/al/release/scans/13.png", ""); w.Code != 201 {
		t.Errorf("again: %d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", "/albums/al/release/scans/99.png", ""); w.Code != 404 {
		t.Errorf("unknown scan: %d", w.Code)
	}
	if w := do(r, "POST", "/albums/al/release/archive", ""); w.Code != http.StatusNotImplemented {
		t.Errorf("all while turned off: %d", w.Code)
	}
}

func TestScanArchive(t *testing.T) {
	s, r, caa, _ := scanServer(t)
	if w := do(r, "POST", "/albums/al/release/archive", ""); w.Code != 404 {
		t.Errorf("album without a release: %d %s", w.Code, w.Body)
	}
	for _, al := range []string{"al", "al2"} {
		s.db.Create(&store.AlbumMeta{AlbumID: al, ReleaseID: scanRelease})
	}
	if w := do(r, "POST", "/settings/scan-archive", ""); w.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", w.Code, w.Body)
	}
	if j := waitScanJob(t, s); j.Releases != 1 || j.Saved != 2 || j.Failed != 0 || j.Error != "" {
		t.Fatalf("job %+v", j)
	}
	if got := caa.asked["/release/"+scanRelease+"/13.png"]; len(got) != 1 || !strings.Contains(got[0], "scan-archive") {
		t.Errorf("asked as %q", got)
	}
	for _, al := range []string{"al", "al2"} {
		if list := originalsOf(t, r, al); len(list) != 2 {
			t.Errorf("originals of %s: %+v", al, list)
		}
	}
	var st struct {
		Kept store.ScanStats
	}
	w := do(r, "GET", "/scan-archive", "")
	if json.Unmarshal(w.Body.Bytes(), &st) != nil || st.Kept.Releases != 1 || st.Kept.Scans != 2 || st.Kept.Bytes == 0 {
		t.Errorf("status %s", w.Body)
	}

	// again: nothing is asked for that is there
	do(r, "POST", "/albums/al/release/archive", "")
	if j := waitScanJob(t, s); j.Saved != 0 || j.Kept != 2 || caa.count("/12.jpg") != 1 {
		t.Errorf("job %+v", j)
	}

	// they are listed while the archive is down
	caa.mu.Lock()
	caa.down = true
	caa.mu.Unlock()
	s.db.Where("1 = 1").Delete(&store.RemoteSearch{})
	if list := scansOf(t, r, "al"); len(list) != 2 || list[1].Original == nil || list[1].Comment != "obi" || list[1].File != "13.png" {
		t.Errorf("list %+v", list)
	}

	// turned off, the buttons go and the scans stay
	do(r, "PUT", "/settings/switch/scanArchive", `{"value":false}`)
	if w := do(r, "POST", "/settings/scan-archive", ""); w.Code != http.StatusNotImplemented || !strings.Contains(w.Body.String(), "scanArchiveOff") {
		t.Errorf("off: %d %s", w.Code, w.Body)
	}
	if list := originalsOf(t, r, "al"); len(list) != 2 {
		t.Errorf("%d scans left", len(list))
	}
}

// Scans an earlier version kept apart become originals of the linked albums;
// those of a release without an album wait for one.
func TestAdoptScans(t *testing.T) {
	s, r, caa, files := scanServer(t)
	const later = "00000000-0000-4000-8000-000000000002"
	for i, x := range []struct{ release, file string }{{scanRelease, "/12.jpg"}, {scanRelease, "/13.png"}, {later, "/12.jpg"}} {
		sum := fmt.Sprintf("%064d", len(files[x.file]))
		thumb := fmt.Sprintf("%063da", i)
		_ = s.files.Scans.Put(sum, files[x.file])
		_ = s.files.Scans.Put(thumb, []byte("small"))
		name := x.file[1:]
		s.db.Create(&store.ReleaseScan{ReleaseID: x.release, File: name, Original: true, Thumb: name[:2] + "-250.jpg", Types: `["Back"]`, SHA256: sum, Position: i})
		s.db.Create(&store.ReleaseScan{ReleaseID: x.release, File: name[:2] + "-250.jpg", SHA256: thumb})
	}
	s.db.Create(&store.AlbumMeta{AlbumID: "al", ReleaseID: scanRelease})
	left := func() (n int64) {
		s.db.Model(&store.ReleaseScan{}).Count(&n)
		return n
	}

	s.adoptScans("")
	if list := originalsOf(t, r, "al"); len(list) != 2 || list[0].Name != "Back" {
		t.Errorf("originals %+v", list)
	}
	if n := filesIn(t, s.files.Scans); left() != 2 || len(n) != 2 {
		t.Errorf("left: %d rows, files %v", left(), n)
	}
	s.db.Create(&store.AlbumMeta{AlbumID: "al2", ReleaseID: later})
	s.adoptScans(later)
	if list := originalsOf(t, r, "al2"); len(list) != 1 {
		t.Errorf("originals %+v", list)
	}
	if n := filesIn(t, s.files.Scans); left() != 0 || len(n) != 0 {
		t.Errorf("left: %d rows, files %v", left(), n)
	}
	if n := len(caa.asked); n != 0 {
		t.Errorf("the archive was asked: %v", caa.asked)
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
	if j.Error != "scanArchiveFailed" || asked != scanFailLimit || j.Done != scanFailLimit-1 || !strings.Contains(j.LastFailure, "HTTP 503") {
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
