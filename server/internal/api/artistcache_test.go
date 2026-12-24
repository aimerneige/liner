package api

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/artistimg"
	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// fakeDeezer answers the search API and the image CDN, counting requests.
func fakeDeezer(t *testing.T, s *Server) (search, pics *atomic.Int32, down *atomic.Bool) {
	search, pics, down = new(atomic.Int32), new(atomic.Int32), new(atomic.Bool)
	var img bytes.Buffer
	_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 4, 4)))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			http.Error(w, "down", 503)
			return
		}
		if r.URL.Path == "/search/artist" {
			search.Add(1)
			w.Write([]byte(`{"data":[{"name":"YOASOBI","picture_xl":"https://e-cdns-images.dzcdn.net/images/artist/abc/1000x1000.jpg","picture_big":"https://e-cdns-images.dzcdn.net/images/artist/abc/500x500.jpg","nb_fan":9}]}`))
			return
		}
		pics.Add(1)
		w.Write(img.Bytes())
	}))
	t.Cleanup(srv.Close)
	target, _ := url.Parse(srv.URL)
	d := artistimg.NewDeezer()
	// send every host (api.deezer.com, *.dzcdn.net) to the fake server
	d.HTTP = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		r = r.Clone(r.Context())
		r.URL.Scheme, r.URL.Host = target.Scheme, target.Host
		return http.DefaultTransport.RoundTrip(r)
	})}
	s.artistImg = d
	s.cfg.EnableArtistLookup = true
	return
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestArtistLookupsAreCachedInDatabase(t *testing.T) {
	s, r := testServer(t)
	search, pics, down := fakeDeezer(t, s)
	r.GET("/api/artist-images/remote", s.serveRemotePicture)
	ctx := context.Background()

	for range 3 {
		cs, err := s.artistCandidates(ctx, "YOASOBI")
		if err != nil || len(cs) != 1 || !cs[0].Exact {
			t.Fatalf("candidates %+v %v", cs, err)
		}
	}
	if n := search.Load(); n != 1 {
		t.Fatalf("%d searches, want 1", n)
	}

	thumb := remotePictureURL("https://e-cdns-images.dzcdn.net/images/artist/abc/500x500.jpg")
	for range 3 {
		w := do(r, "GET", thumb, "")
		if w.Code != 200 || w.Header().Get("Content-Type") != "image/png" {
			t.Fatalf("thumb: %d %s", w.Code, w.Body)
		}
	}
	if n := pics.Load(); n != 1 {
		t.Fatalf("%d picture downloads, want 1", n)
	}
	// the cache never fetches hosts Download refuses
	if w := do(r, "GET", remotePictureURL("https://evil.example/x.jpg"), ""); w.Code != http.StatusBadGateway {
		t.Fatalf("foreign host: %d", w.Code)
	}

	// an expired answer outlives pruning, is refreshed, and still used while Deezer is down
	s.db.Model(&store.RemoteSearch{}).Where("1 = 1").Update("fetched_at", time.Now().Add(-remoteSearchTTL-48*time.Hour))
	if err := store.PruneRemoteCache(s.db, s.files.Remote, time.Now().Add(-remoteSearchKeep), time.Now().Add(-remoteImageIdle)); err != nil {
		t.Fatal(err)
	}
	down.Store(true)
	if cs, err := s.artistCandidates(ctx, "YOASOBI"); err != nil || len(cs) != 1 {
		t.Fatalf("stale fallback %+v %v", cs, err)
	}
	down.Store(false)
	if _, err := s.artistCandidates(ctx, "YOASOBI"); err != nil || search.Load() != 2 {
		t.Fatalf("refresh: %v, %d searches", err, search.Load())
	}

	// pruning drops long-unused pictures
	s.db.Model(&store.RemoteImage{}).Where("1 = 1").Update("used_at", time.Now().Add(-2*remoteImageIdle))
	if err := store.PruneRemoteCache(s.db, s.files.Remote, time.Now().Add(-remoteSearchKeep), time.Now().Add(-remoteImageIdle)); err != nil {
		t.Fatal(err)
	}
	var n int64
	s.db.Model(&store.RemoteImage{}).Count(&n)
	if n != 0 {
		t.Fatalf("%d pictures after prune", n)
	}
}

func TestFetchArtistImage(t *testing.T) {
	nd := &ndLibrary{albums: []subsonic.Album{
		{ID: "a", Name: "The Book", ArtistID: "yo", Artist: "YOASOBI"}, {ID: "b", Name: "Lemon", ArtistID: "ke", Artist: "Kenshi"}}}
	s, _, root := withLibrary(t, nd, config.Config{MaxUploadMB: 1})
	root.want(501, "POST", "/api/artists/yo/image/fetch", nil) // turned off
	fakeDeezer(t, s)

	m := root.want(200, "GET", "/api/artists/yo/image/candidates", nil)
	cs := m["candidates"].([]any)
	if m["name"] != "YOASOBI" || len(cs) != 1 || !strings.HasPrefix(cs[0].(map[string]any)["thumb"].(string), "/api/artist-images/remote?u=") {
		t.Fatalf("%v", m)
	}
	if m := root.want(201, "POST", "/api/artists/yo/image/fetch", nil); m["imageSource"] != "deezer" || m["width"] != 4.0 {
		t.Fatalf("%v", m)
	}
	// Deezer only knows somebody else: nobody is given their picture unasked
	if m := root.want(404, "POST", "/api/artists/ke/image/fetch", nil); m["code"] != "noExactArtist" {
		t.Fatalf("%v", m)
	}
	root.want(502, "POST", "/api/artists/ke/image/fetch", map[string]string{"url": "https://evil.example/x.jpg"})
	picked := map[string]string{"url": "https://e-cdns-images.dzcdn.net/images/artist/abc/1000x1000.jpg"}
	root.want(201, "POST", "/api/artists/ke/image/fetch", picked)
	root.want(201, "POST", "/api/artists/ke/image/fetch", picked) // in place of the first
	var n int64
	if s.db.Model(&store.Asset{}).Where("kind = ? AND source = ?", store.KindArtist, "deezer").Count(&n); n != 2 {
		t.Errorf("%d pictures of two artists", n)
	}
}

func TestRemoteArtistPictureRejectsNonImages(t *testing.T) {
	s, r := testServer(t)
	s.cfg.EnableArtistLookup = true
	r.GET("/api/artist-images/remote", s.serveRemotePicture)
	htmlBody := []byte("<!doctype html><html><body><script>alert(1)</script></body></html>")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		// Upstream lies about Content-Type; bytes must decide.
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write(htmlBody)
	}))
	t.Cleanup(srv.Close)
	target, _ := url.Parse(srv.URL)
	d := artistimg.NewDeezer()
	d.HTTP.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		req = req.Clone(req.Context())
		req.URL.Scheme, req.URL.Host = target.Scheme, target.Host
		return http.DefaultTransport.RoundTrip(req)
	})
	s.artistImg = d

	u := "https://e-cdns-images.dzcdn.net/images/artist/html/500x500.jpg"
	w := do(r, "GET", remotePictureURL(u), "")
	if w.Code != http.StatusBadGateway || strings.Contains(w.Header().Get("Content-Type"), "text/html") || strings.Contains(w.Body.String(), "<script>") {
		t.Fatalf("html upstream: %d %q %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	var cached int64
	s.db.Model(&store.RemoteImage{}).Count(&cached)
	if cached != 0 {
		t.Fatalf("cached %d non-image entries, want 0", cached)
	}

	// Stale non-image cache entries must never be served.
	staleURL := "https://e-cdns-images.dzcdn.net/images/artist/stale/500x500.jpg"
	if err := store.PutImage(s.db, s.files.Remote, staleURL, "text/html", htmlBody); err != nil {
		t.Fatal(err)
	}
	w = do(r, "GET", remotePictureURL(staleURL), "")
	if w.Code != http.StatusBadGateway || strings.Contains(w.Header().Get("Content-Type"), "text/html") || strings.Contains(w.Body.String(), "<script>") {
		t.Fatalf("stale html cache: %d %q %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}

	// Direct writeRemotePicture gate (used by uncached release scans too).
	r.GET("/test-gate", func(c *gin.Context) {
		writeRemotePicture(c, htmlBody, http.DetectContentType(htmlBody), nil)
	})
	w = do(r, "GET", "/test-gate", "")
	if w.Code != http.StatusBadGateway || strings.Contains(w.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("direct gate: %d %q %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
}
