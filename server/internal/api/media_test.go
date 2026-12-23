package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/subsonic"
)

// fakeNavidrome transcodes like Navidrome: no ranges until the first stream
// has been read to the end, then ranges from the cache (if it has one).
func fakeNavidrome(t *testing.T, cache bool) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	body := "fLaC" + strings.Repeat("x", 300<<10)
	var cached atomic.Bool
	var streams atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		streams.Add(1)
		w.Header().Set("Content-Type", "audio/flac")
		if r.URL.Query().Get("format") == "" || cached.Load() {
			http.ServeContent(w, r, "", time.Time{}, strings.NewReader(body))
			return
		}
		w.Header().Set("Accept-Ranges", "none")
		_, _ = w.Write([]byte(body))
		cached.Store(cache)
	}))
	t.Cleanup(srv.Close)
	return srv, &streams
}

func getStream(r *gin.Engine, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("GET", path, nil)
	req.Header.Set("Range", "bytes=4-7")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestTranscodedStreamIsSeekableOnFirstPlay(t *testing.T) {
	s, r := testServer(t)
	r.GET("/stream/:id", s.stream)
	nd, _ := fakeNavidrome(t, true)
	s.sub = subsonic.New(nd.URL, 0)

	w := getStream(r, "/stream/a?format=flac")
	if w.Code != http.StatusPartialContent || w.Body.String() != "xxxx" {
		t.Fatalf("want 206 xxxx, got %d (%d bytes)", w.Code, w.Body.Len())
	}
}

func TestTranscodedStreamWithoutCacheStillPlays(t *testing.T) {
	s, r := testServer(t)
	r.GET("/stream/:id", s.stream)
	nd, _ := fakeNavidrome(t, false)
	s.sub = subsonic.New(nd.URL, 0)

	w := getStream(r, "/stream/a?format=flac")
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Body.String(), "fLaC") {
		t.Fatalf("want the whole stream, got %d (%d bytes)", w.Code, w.Body.Len())
	}
}

func TestOriginalStreamIsRelayedDirectly(t *testing.T) {
	s, r := testServer(t)
	r.GET("/stream/:id", s.stream)
	nd, n := fakeNavidrome(t, true)
	s.sub = subsonic.New(nd.URL, 0)

	if w := getStream(r, "/stream/a"); w.Code != http.StatusPartialContent || n.Load() != 1 {
		t.Fatalf("want one 206 request, got %d after %d requests", w.Code, n.Load())
	}
}

// Navidrome guesses a cover's type from bytes that come from the music files.
func TestCoversAreNoPages(t *testing.T) {
	s, r := testServer(t)
	r.GET("/cover/:id", s.coverArt)
	for sent, want := range map[string]string{
		"image/jpeg":               "image/jpeg",
		"image/webp":               "image/webp",
		"text/html; charset=utf-8": "application/octet-stream",
		"image/svg+xml":            "application/octet-stream",
		"IMAGE/SVG+XML; a=b":       "application/octet-stream",
		"application/xhtml+xml":    "application/octet-stream",
		"":                         "application/octet-stream",
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header()["Content-Type"] = []string{sent}
			_, _ = w.Write([]byte("<html><script>alert(1)</script>"))
		}))
		s.sub = subsonic.New(srv.URL, 0)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/cover/a", nil))
		if got := w.Header().Get("Content-Type"); w.Code != 200 || got != want {
			t.Errorf("%q: %d %q, want %q", sent, w.Code, got, want)
		}
		srv.Close()
	}
}
