package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// coverServer has a fake Navidrome with three albums: "bare" without a cover,
// "ph" answered with the placeholder and "full" with a real cover. Deezer knows
// "bare" and "ph" exactly, and iTunes only a re-recording of "full".
func coverServer(t *testing.T) (*Server, *gin.Engine) {
	s, r := testServer(t)
	r.GET("/api/album-covers/remote", s.serveRemoteCover)
	r.GET("/albums/:id/cover/candidates", s.albumCoverCandidates)
	r.POST("/albums/:id/cover/fetch", s.fetchAlbumCover)
	s.cfg.EnableCoverLookup = true

	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id")
		switch {
		case strings.Contains(r.URL.Path, "getAlbum"):
			cover := map[string]string{"bare": "", "ph": "al-ph", "full": "al-full"}[id]
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"subsonic-response":{"status":"ok","album":{"id":%q,"name":%q,"artist":"Aimer","coverArt":%q,"songCount":2}}}`, id, id, cover)
		case strings.Contains(r.URL.Path, "getCoverArt"):
			w.Header().Set("Content-Type", "image/webp")
			if id == "al-full" {
				w.Write([]byte("real picture"))
			} else {
				w.Write([]byte("placeholder!")) // as long as the real one
			}
		}
	}))
	t.Cleanup(nd.Close)
	cr := s.creds()
	cr.Base = nd.URL
	s.navidrome.Store(&cr)

	var img bytes.Buffer
	_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 4, 4)))
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Host {
		case "api.deezer.com":
			q := strings.TrimPrefix(r.URL.Query().Get("q"), "Aimer ")
			if q == "full" {
				w.Write([]byte(`{"data":[]}`))
				return
			}
			fmt.Fprintf(w, `{"data":[{"title":%q,"cover_xl":"https://cdn-images.dzcdn.net/%s.jpg","nb_tracks":2,"artist":{"name":"Aimer"}}]}`, q, url.PathEscape(q))
		case "itunes.apple.com":
			w.Write([]byte(`{"results":[{"artistName":"Aimer","collectionName":"full (Version 2020)","artworkUrl100":"https://is1-ssl.mzstatic.com/f.jpg/100x100bb.jpg"}]}`))
		default:
			w.Write(img.Bytes())
		}
	}))
	t.Cleanup(web.Close)
	target, _ := url.Parse(web.URL)
	s.covers.HTTP.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		r = r.Clone(r.Context())
		r.Host = r.URL.Host
		r.URL.Scheme, r.URL.Host = target.Scheme, target.Host
		return http.DefaultTransport.RoundTrip(r)
	})
	return s, r
}

func TestFetchMissingCovers(t *testing.T) {
	s, r := coverServer(t)
	for _, id := range []string{"bare", "ph"} {
		w := do(r, "POST", "/albums/"+id+"/cover/fetch", `{"onlyMissing":true}`)
		var a AssetView
		_ = json.Unmarshal(w.Body.Bytes(), &a)
		if w.Code != 201 || a.Source != "deezer" || a.Kind != "cover" || a.Width != 4 {
			t.Fatalf("%s: %d %s", id, w.Code, w.Body)
		}
	}
	// now it has one, and the library's own cover is kept too
	for _, id := range []string{"bare", "full"} {
		if w := do(r, "POST", "/albums/"+id+"/cover/fetch", `{"onlyMissing":true}`); w.Code != 200 || !strings.Contains(w.Body.String(), "skipped") {
			t.Fatalf("%s: %d %s", id, w.Code, w.Body)
		}
	}
	// a re-recording is offered, not taken
	if w := do(r, "POST", "/albums/full/cover/fetch", `{}`); w.Code != 404 {
		t.Fatalf("uncertain match: %d %s", w.Code, w.Body)
	}
	if w := do(r, "GET", "/albums/full/cover/candidates", ""); w.Code != 200 || !strings.Contains(w.Body.String(), "Version 2020") || strings.Contains(w.Body.String(), `"exact":true`) {
		t.Fatalf("candidates: %d %s", w.Code, w.Body)
	}
	// picking replaces a fetched cover
	if w := do(r, "POST", "/albums/bare/cover/fetch", `{"url":"https://is1-ssl.mzstatic.com/f.jpg/1200x1200bb.jpg"}`); w.Code != 201 || !strings.Contains(w.Body.String(), `"itunes"`) {
		t.Fatalf("pick: %d %s", w.Code, w.Body)
	}
	var n int64
	s.db.Model(&store.Asset{}).Where("album_id = ?", "bare").Count(&n)
	if n != 1 {
		t.Fatalf("%d covers", n)
	}
	if w := do(r, "POST", "/albums/bare/cover/fetch", `{"url":"https://evil.example/x.jpg"}`); w.Code != http.StatusBadGateway {
		t.Fatalf("foreign host: %d", w.Code)
	}
}

func TestFetchNeverReplacesUploadedCover(t *testing.T) {
	s, r := coverServer(t)
	s.db.Create(&store.Asset{AlbumID: "bare", Kind: store.KindCover})
	for _, body := range []string{`{}`, `{"url":"https://cdn-images.dzcdn.net/x.jpg"}`} {
		if w := do(r, "POST", "/albums/bare/cover/fetch", body); w.Code != http.StatusConflict {
			t.Fatalf("%s: %d %s", body, w.Code, w.Body)
		}
	}
}

func TestCoverLookupCanBeTurnedOff(t *testing.T) {
	s, r := coverServer(t)
	s.cfg.EnableCoverLookup = false
	for _, p := range [][2]string{{"POST", "/albums/bare/cover/fetch"}, {"GET", "/albums/bare/cover/candidates"}, {"GET", "/api/album-covers/remote?u=x"}} {
		if w := do(r, p[0], p[1], ""); w.Code != http.StatusNotImplemented {
			t.Fatalf("%s: %d", p[1], w.Code)
		}
	}
}

func TestRemoteCoverRejectsNonImages(t *testing.T) {
	s, r := testServer(t)
	s.cfg.EnableCoverLookup = true
	r.GET("/api/album-covers/remote", s.serveRemoteCover)
	htmlBody := []byte("<!doctype html><html><body><script>alert(1)</script></body></html>")
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(htmlBody)
	}))
	t.Cleanup(web.Close)
	target, _ := url.Parse(web.URL)
	s.covers.HTTP.Transport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		req = req.Clone(req.Context())
		req.URL.Scheme, req.URL.Host = target.Scheme, target.Host
		return http.DefaultTransport.RoundTrip(req)
	})

	u := "https://s.mzstatic.com/htmlResources/page.html"
	w := do(r, "GET", "/api/album-covers/remote?u="+url.QueryEscape(u), "")
	if w.Code != http.StatusBadGateway || strings.Contains(w.Header().Get("Content-Type"), "text/html") || strings.Contains(w.Body.String(), "<script>") {
		t.Fatalf("html upstream: %d %q %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	var cached int64
	s.db.Model(&store.RemoteImage{}).Count(&cached)
	if cached != 0 {
		t.Fatalf("cached %d non-image entries, want 0", cached)
	}

	staleURL := "https://is1-ssl.mzstatic.com/stale.html"
	if err := store.PutImage(s.db, s.files.Remote, staleURL, "text/html", htmlBody); err != nil {
		t.Fatal(err)
	}
	w = do(r, "GET", "/api/album-covers/remote?u="+url.QueryEscape(staleURL), "")
	if w.Code != http.StatusBadGateway || strings.Contains(w.Header().Get("Content-Type"), "text/html") || strings.Contains(w.Body.String(), "<script>") {
		t.Fatalf("stale html cache: %d %q %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
}
