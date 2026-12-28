package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"liner/internal/pace"
	"liner/internal/store"
)

// Linked albums are asked about once, only the list is kept, and the library
// and an editor's own lookup are then answered from the cache.
func TestFanartScan(t *testing.T) {
	gap, backoff, slow := fanartScanGap, fanartScanBackoff, releaseScanGap
	fanartScanGap, fanartScanBackoff, releaseScanGap = 0, 0, 0
	t.Cleanup(func() { fanartScanGap, fanartScanBackoff, releaseScanGap = gap, backoff, slow })
	id := func(n int) string { return fmt.Sprintf("00000000-0000-4000-8000-%012d", n) }
	s, r := testServer(t)
	r.PUT("/settings/fanart", s.putFanart)
	r.GET("/settings/fanart-scan", s.fanartScanStatus)
	r.POST("/settings/fanart-scan", s.startFanartScan)
	r.DELETE("/settings/fanart-scan", s.stopFanartScan)
	r.GET("/fanart/:scope/:mbid", s.fanartImages)
	r.GET("/releases", s.releaseLibrary)
	s.cfg.EnableReleaseLookup = true
	if w := do(r, "POST", "/settings/fanart-scan", ""); w.Code != 503 || !strings.Contains(w.Body.String(), "fanartOff") {
		t.Errorf("no key: %d %s", w.Code, w.Body)
	}
	do(r, "PUT", "/settings/fanart", `{"personal":"k"}`)

	// release n belongs to group 100+n
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var n int
		fmt.Sscanf(r.URL.Path[len(r.URL.Path)-12:], "%d", &n)
		fmt.Fprintf(w, `{"id":%q,"title":"x","release-group":{"id":%q}}`, id(n), id(100+n))
	}))
	t.Cleanup(mb.Close)
	s.releases.API, s.releases.Pace = mb.URL, &pace.Pace{Burst: 1}
	var asked, status atomic.Int64
	status.Store(200)
	s.fanart.HTTP.Transport = fanartTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "webservice.fanart.tv" {
			t.Errorf("asked %s", r.URL)
		}
		asked.Add(1)
		code, body := int(status.Load()), "{}"
		if code == 200 && !strings.HasSuffix(r.URL.Path, id(101)) {
			code = 404
		} else if code == 200 {
			body = fmt.Sprintf(`{"albums":[{"release_group_id":%q,"albumcover":[{"id":"1","url":"https://assets.fanart.tv/fanart/a.jpg"},{"id":"2","url":"https://assets.fanart.tv/fanart/b.jpg"}],"cdart":[{"id":"3","url":"https://assets.fanart.tv/fanart/c.png","disc":"1"}]}]}`, id(101))
		}
		return &http.Response{StatusCode: code, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	wait := func() (j fanartScanJob) {
		t.Helper()
		for range 500 {
			var got struct{ Job fanartScanJob }
			if w := do(r, "GET", "/settings/fanart-scan", ""); json.Unmarshal(w.Body.Bytes(), &got) != nil {
				t.Fatal(w.Body)
			}
			if !got.Job.Running {
				return got.Job
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("the job did not end")
		return
	}
	link := func(album string, n int) {
		s.db.Create(&store.AlbumRef{AlbumID: album, Name: album})
		s.db.Create(&store.AlbumMeta{AlbumID: album, ReleaseID: id(n)})
	}
	link("a", 1)
	link("b", 2)
	s.db.Create(&store.AlbumRef{AlbumID: "c", Name: "not linked"})

	for range 2 {
		if w := do(r, "POST", "/settings/fanart-scan", ""); w.Code != http.StatusAccepted {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		if j := wait(); j.Albums != 2 || j.Done != 2 || j.Found != 1 || j.Failed != 0 || j.Error != "" {
			t.Errorf("%+v", j)
		}
	}
	do(r, "GET", "/fanart/album/"+id(101), "")
	if asked.Load() != 2 {
		t.Errorf("asked %d times", asked.Load())
	}
	if w := do(r, "GET", "/releases", ""); strings.Count(w.Body.String(), `"fanart":`) != 1 || !strings.Contains(w.Body.String(), `"fanart":{"cover":2,"disc":1}`) {
		t.Error(w.Body)
	}
	var assets int64
	if s.db.Model(&store.Asset{}).Count(&assets); assets != 0 {
		t.Errorf("%d images imported", assets)
	}

	// a refused key stops it at once, other failures after a few albums
	for i := range 9 {
		link(fmt.Sprint("x", i), 10+i)
	}
	status.Store(401)
	do(r, "POST", "/settings/fanart-scan", "")
	if j := wait(); j.Error != "fanartKey" || j.Failed != 1 {
		t.Errorf("key: %+v", j)
	}
	status.Store(500)
	do(r, "POST", "/settings/fanart-scan", "")
	if j := wait(); j.Error != "releaseScanFailed" || j.Failed != fanartScanFailLimit || j.LastFailure == "" {
		t.Errorf("down: %+v", j)
	}
	fanartScanBackoff = time.Hour
	do(r, "POST", "/settings/fanart-scan", "")
	if w := do(r, "POST", "/settings/fanart-scan", ""); w.Code != http.StatusConflict {
		t.Errorf("a second job: %d", w.Code)
	}
	do(r, "DELETE", "/settings/fanart-scan", "")
	if j := wait(); !j.Stopped || j.Error != "" {
		t.Errorf("stopped: %+v", j)
	}
}
