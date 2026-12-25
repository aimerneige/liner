package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestLyricsScan(t *testing.T) {
	song, album, backoff := lyricsScanSongGap, lyricsScanAlbumGap, lyricsScanBackoff
	if song != 5*time.Second || album != 20*time.Second {
		t.Errorf("pauses of %v and %v", song, album)
	}
	lyricsScanSongGap, lyricsScanAlbumGap, lyricsScanBackoff = 40*time.Millisecond, 160*time.Millisecond, 0
	transport := http.DefaultTransport
	t.Cleanup(func() {
		lyricsScanSongGap, lyricsScanAlbumGap, lyricsScanBackoff = song, album, backoff
		http.DefaultTransport = transport
	})
	s, r := testServer(t)
	s.lyrics.SetNetEase(false)
	r.GET("/scan", s.lyricsScanStatus)
	r.POST("/scan", s.startLyricsScan)
	r.DELETE("/scan", s.stopLyricsScan)

	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("id") == "infile" {
			io.WriteString(w, `{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[{"synced":false,"line":[{"value":"in the file"}]}]}}}`)
			return
		}
		io.WriteString(w, `{"subsonic-response":{"status":"ok","lyricsList":{}}}`)
	}))
	t.Cleanup(nd.Close)
	s.sub = subsonic.New(nd.URL, 0)

	type search struct {
		title string
		at    time.Time
	}
	var mu sync.Mutex
	var asked []search
	down := false
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		if !strings.HasPrefix(req.URL.Path, "/api/") {
			return transport.RoundTrip(req)
		}
		mu.Lock()
		defer mu.Unlock()
		title := req.URL.Query().Get("track_name")
		if title == "" {
			title = req.URL.Query().Get("q")
		}
		asked = append(asked, search{title, time.Now()})
		if down {
			return &http.Response{StatusCode: 500, Body: io.NopCloser(strings.NewReader(""))}, nil
		}
		data := `[]`
		if strings.Contains(title, "Known") {
			data = `[{"id":12,"trackName":"Known","artistName":"Artist","duration":180,"syncedLyrics":"[00:01.00]one\n[00:04.00]two"}]`
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	// the first request for each song
	songs := func() (titles []string, at []time.Time) {
		mu.Lock()
		defer mu.Unlock()
		for _, a := range asked {
			name := ""
			for _, n := range []string{"Known", "Obscure", "Later", "Broken"} {
				if strings.Contains(a.title, n) {
					name = n
				}
			}
			if len(titles) == 0 || titles[len(titles)-1] != name {
				titles, at = append(titles, name), append(at, a.at)
			}
		}
		asked = nil
		return titles, at
	}
	run := func() lyricsScanJob {
		t.Helper()
		if w := do(r, "POST", "/scan", ""); w.Code != http.StatusAccepted {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		return waitLyricsScan(t, r)
	}

	gone := time.Now()
	s.db.Create(&[]store.AlbumRef{{AlbumID: "a", Name: "One"}, {AlbumID: "b", Name: "Two"}})
	ref := func(id, album, title string, track int) store.SongRef {
		return store.SongRef{SongID: id, AlbumID: album, Title: title, Artist: "Artist", Track: track, Duration: 180}
	}
	left := ref("left", "a", "Left", 7)
	left.GoneAt = &gone
	s.db.Create(&[]store.SongRef{
		ref("known", "a", "Known", 1), ref("infile", "a", "In file", 2), ref("karaoke", "a", "Karaoke", 3),
		ref("bound", "a", "Bound", 4), ref("mine", "a", "Mine", 5), ref("obscure", "a", "Obscure", 6), left,
		ref("later", "b", "Later", 1),
	})
	s.db.Create(&store.SongMark{SongID: "karaoke", Kind: store.SongKindAccompaniment})
	s.db.Create(&store.SongAccompaniment{SongID: "known", AccompanimentSongID: "bound"})
	s.db.Create(&store.Lyric{SongID: "mine", Content: "my own", Format: "text", Source: "manual"})

	if w := do(r, "POST", "/scan", ""); w.Code != http.StatusAccepted {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", "/scan", ""); w.Code != http.StatusConflict {
		t.Errorf("a second job: %d", w.Code)
	}
	if j := waitLyricsScan(t, r); j.Songs != 5 || j.Done != 5 || j.Saved != 1 || j.Failed != 0 || j.Error != "" || j.Stopped {
		t.Errorf("%+v", j)
	}
	titles, at := songs()
	if !slices.Equal(titles, []string{"Known", "Obscure", "Later"}) {
		t.Fatalf("searched for %q", titles)
	}
	if d := at[1].Sub(at[0]); d < lyricsScanSongGap {
		t.Errorf("%v between songs", d)
	}
	if d := at[2].Sub(at[1]); d < lyricsScanAlbumGap {
		t.Errorf("%v between albums", d)
	}
	if v, err := s.storedLyrics("known"); err != nil || v.Source != "lrclib" {
		t.Errorf("%+v %v", v, err)
	}
	if v, _ := s.storedLyrics("mine"); v.Content != "my own" {
		t.Errorf("replaced: %+v", v)
	}
	if _, err := s.storedLyrics("infile"); err == nil {
		t.Error("lyrics in the file were hidden by others")
	}

	// started again, it does not ask for the same songs
	if j := run(); j.Songs != 4 || j.Done != 4 || j.Saved != 0 {
		t.Errorf("again: %+v", j)
	}
	if titles, _ := songs(); len(titles) != 0 {
		t.Errorf("searched again for %q", titles)
	}

	// it gives up when the sources keep failing, and forgets nothing was found
	mu.Lock()
	down = true
	mu.Unlock()
	for i := range lyricsScanFailLimit + 2 {
		s.db.Create(&[]store.SongRef{ref("x"+string(rune('0'+i)), "c", "Broken "+string(rune('0'+i)), i)})
	}
	for range 2 {
		if j := run(); j.Error != "lyricsScanFailed" || j.Failed != lyricsScanFailLimit || j.LastFailure == "" {
			t.Errorf("down: %+v", j)
		}
	}

	// and stops when told to, also while it waits
	lyricsScanBackoff = time.Hour
	do(r, "POST", "/scan", "")
	for range 500 {
		s.lyricsScan.mu.Lock()
		failed := s.lyricsScan.job.Failed
		s.lyricsScan.mu.Unlock()
		if failed > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	do(r, "DELETE", "/scan", "")
	if j := waitLyricsScan(t, r); !j.Stopped || j.Error != "" {
		t.Errorf("stopped: %+v", j)
	}
}

func waitLyricsScan(t *testing.T, r http.Handler) lyricsScanJob {
	t.Helper()
	for range 500 {
		var got struct{ Job lyricsScanJob }
		if w := do(r, "GET", "/scan", ""); json.Unmarshal(w.Body.Bytes(), &got) != nil {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		if !got.Job.Running {
			return got.Job
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the job did not end")
	return lyricsScanJob{}
}
