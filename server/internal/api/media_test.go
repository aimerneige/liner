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
