package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"liner/internal/config"
)

// A long song is still on its way to the player when its file is to change.
func TestDesktopFreesTheSongThatPlays(t *testing.T) {
	var open atomic.Int32
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/stream") {
			_, _ = w.Write([]byte(`{"subsonic-response":{"status":"ok"}}`))
			return
		}
		open.Add(1)
		defer open.Add(-1)
		w.Header().Set("Content-Type", "audio/flac")
		b := make([]byte, 1<<20)
		for range 200 { // more than fits into the buffers on the way
			if _, err := w.Write(b); err != nil {
				return
			}
		}
	}))
	t.Cleanup(nd.Close)
	s := New(config.Config{Desktop: true, SessionTTL: time.Hour, NavidromeURL: nd.URL, NavidromeUser: "liner", NavidromePassword: "x"}, openTestDB(t), testFiles(t))
	token, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	liner := httptest.NewServer(s.Router())
	t.Cleanup(liner.Close) // after the responses, which it waits for
	play := func() *http.Response {
		t.Helper()
		req, _ := http.NewRequest(http.MethodGet, liner.URL+"/api/stream/1", nil)
		req.Header.Set("Cookie", DesktopCookie+"="+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { res.Body.Close() })
		if _, err := io.ReadFull(res.Body, make([]byte, 1000)); err != nil {
			t.Fatal(err)
		}
		return res
	}

	first := play()
	time.Sleep(100 * time.Millisecond) // the buffers fill up, and it waits
	changed := make(chan func())
	go func() { changed <- s.musicFiles.change() }()
	var done func()
	select {
	case done = <-changed:
	case <-time.After(5 * time.Second):
		t.Fatal("the song was not let go")
	}
	for end := time.Now().Add(5 * time.Second); open.Load() > 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("Navidrome still has the file")
		}
	}
	if _, err := io.Copy(io.Discard, first.Body); err == nil {
		t.Error("the player was told that the song is complete")
	}

	next := make(chan struct{})
	go func() { play(); close(next) }()
	select {
	case <-next:
		t.Fatal("the file was opened while it changes")
	case <-time.After(200 * time.Millisecond):
	}
	done()
	select {
	case <-next:
	case <-time.After(5 * time.Second):
		t.Fatal("playing did not go on after the change")
	}
}
