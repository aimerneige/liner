package api

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"liner/internal/store"
)

// addAsset stores data as the cover of album a.
func addAsset(t *testing.T, s *Server, data []byte) *store.Asset {
	t.Helper()
	a, err := imageAsset(data)
	if err != nil {
		t.Fatal(err)
	}
	a.AlbumID, a.Kind = "a", store.KindCover
	if err := s.assetTransaction(a, data, func(tx *assetTx) error { return tx.Create(a).Error }); err != nil {
		t.Fatal(err)
	}
	return a
}

func filesIn(t *testing.T, d store.FileDir) (names []string) {
	t.Helper()
	err := filepath.WalkDir(string(d), func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			names = append(names, e.Name())
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return
}

func TestPictureFilesFollowTheirAssets(t *testing.T) {
	s, r := testServer(t)
	r.GET("/assets/:id", s.serveAsset)
	pic := cornerPNG(t, 300, 300, color.Black)
	a, b := addAsset(t, s, pic), addAsset(t, s, pic)
	if n := filesIn(t, s.files.Assets); len(n) != 1 || n[0] != a.SHA256 {
		t.Fatalf("the same picture twice: files %v", n)
	}
	do(r, "GET", assetPath(a)+"?size=100", "")
	if n := filesIn(t, s.files.Thumbs); len(n) != 1 {
		t.Fatalf("copies: %v", n)
	}
	remove := func(a *store.Asset) {
		if err := s.assetTransaction(nil, nil, func(tx *assetTx) error { return tx.deleteAssets(a.ID) }); err != nil {
			t.Fatal(err)
		}
	}
	remove(a)
	if w := do(r, "GET", assetPath(b), ""); w.Code != 200 || !bytes.Equal(w.Body.Bytes(), pic) {
		t.Fatalf("deleting one asset broke the other: %d", w.Code)
	}
	remove(b)
	if x, y := filesIn(t, s.files.Assets), filesIn(t, s.files.Thumbs); len(x)+len(y) != 0 {
		t.Fatalf("left behind: %v %v", x, y)
	}
}

func TestFailedAssetTransactionChangesNoFiles(t *testing.T) {
	s, _ := testServer(t)
	old := addAsset(t, s, cornerPNG(t, 8, 8, color.Black))
	fail := errors.New("no")
	for _, data := range [][]byte{cornerPNG(t, 9, 9, color.Black), cornerPNG(t, 8, 8, color.Black)} {
		a, _ := imageAsset(data)
		err := s.assetTransaction(a, data, func(tx *assetTx) error {
			if err := tx.deleteAssets(old.ID); err != nil {
				return err
			}
			if err := tx.Create(a).Error; err != nil {
				return err
			}
			return fail
		})
		if !errors.Is(err, fail) {
			t.Fatal(err)
		}
		if n := filesIn(t, s.files.Assets); len(n) != 1 || n[0] != old.SHA256 {
			t.Fatalf("files after rollback: %v", n)
		}
	}
}

func TestAssetSizes(t *testing.T) {
	s, r := testServer(t)
	r.GET("/assets/:id", s.serveAsset)
	pic := cornerPNG(t, 600, 300, color.Black)
	a := addAsset(t, s, pic)
	for _, tc := range []struct {
		query string
		w, h  int
	}{
		{"", 600, 300}, {"?size=80", 128, 64}, {"?size=256", 256, 128}, {"?size=300", 512, 256},
		{"?size=600", 600, 300}, {"?size=5000", 600, 300}, {"?size=-1", 600, 300}, {"?size=x", 600, 300},
	} {
		for range 2 { // made, then from the cache
			w := do(r, "GET", assetPath(a)+tc.query, "")
			cfg, _, err := image.DecodeConfig(bytes.NewReader(w.Body.Bytes()))
			if w.Code != 200 || err != nil || cfg.Width != tc.w || cfg.Height != tc.h {
				t.Errorf("%q: %d, %dx%d %v, want %dx%d", tc.query, w.Code, cfg.Width, cfg.Height, err, tc.w, tc.h)
			}
			if ct := w.Header().Get("Content-Type"); !strings.HasPrefix(ct, "image/") {
				t.Errorf("%q: type %q", tc.query, ct)
			}
		}
	}
	// the cache folder may be deleted while Liner runs
	if err := os.RemoveAll(string(s.files.Thumbs)); err != nil {
		t.Fatal(err)
	}
	if w := do(r, "GET", assetPath(a)+"?size=80", ""); w.Code != 200 {
		t.Errorf("after emptying the cache: %d", w.Code)
	}
}

func TestAssetCrop(t *testing.T) {
	s, r := testServer(t)
	r.GET("/assets/:id", s.serveAsset)
	// an unfolded strip: a red spine between two blue flaps
	strip := image.NewRGBA(image.Rect(0, 0, 1000, 800))
	for y := range 800 {
		for x := range 1000 {
			c := color.RGBA{B: 255, A: 255}
			if x >= 400 && x < 500 {
				c = color.RGBA{R: 255, A: 255}
			}
			strip.Set(x, y, c)
		}
	}
	var pic bytes.Buffer
	if err := png.Encode(&pic, strip); err != nil {
		t.Fatal(err)
	}
	a := addAsset(t, s, pic.Bytes())
	for _, tc := range []struct {
		query string
		w, h  int
	}{
		{"?size=512&crop=400-500", 64, 512}, {"?crop=400-500", 100, 800}, {"?size=2000&crop=400-500", 100, 800},
		// not a part of the picture: ignored
		{"?crop=0-1000", 1000, 800}, {"?crop=500-400", 1000, 800}, {"?crop=-5-400", 1000, 800}, {"?crop=x", 1000, 800}, {"?crop=1-1001", 1000, 800},
	} {
		for range 2 { // made, then from the cache
			w := do(r, "GET", assetPath(a)+tc.query, "")
			img, _, err := image.Decode(bytes.NewReader(w.Body.Bytes()))
			if w.Code != 200 || err != nil {
				t.Fatalf("%q: %d %v", tc.query, w.Code, err)
			}
			if b := img.Bounds(); b.Dx() != tc.w || b.Dy() != tc.h {
				t.Errorf("%q: %v, want %dx%d", tc.query, b, tc.w, tc.h)
			}
			if red, _, blue, _ := img.At(tc.w/2, tc.h/2).RGBA(); tc.w < 1000 && (red < 0xe000 || blue > 0x2000) {
				t.Errorf("%q does not show the spine", tc.query)
			}
		}
	}
	if err := s.assetTransaction(nil, nil, func(tx *assetTx) error { return tx.deleteAssets(a.ID) }); err != nil {
		t.Fatal(err)
	}
	if n := filesIn(t, s.files.Thumbs); len(n) != 0 {
		t.Errorf("left behind: %v", n)
	}
}

func TestAssetCachingAndMissingFile(t *testing.T) {
	s, r := testServer(t)
	r.GET("/assets/:id", s.serveAsset)
	a := addAsset(t, s, cornerPNG(t, 300, 300, color.Black))
	for _, q := range []string{"", "?size=80"} {
		etag := do(r, "GET", assetPath(a)+q, "").Header().Get("ETag")
		req := httptest.NewRequest("GET", assetPath(a)+q, nil)
		req.Header.Set("If-None-Match", etag)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if etag == "" || w.Code != http.StatusNotModified {
			t.Errorf("%q: etag %s, %d", q, etag, w.Code)
		}
	}
	if err := s.files.Assets.Remove(a.SHA256); err != nil {
		t.Fatal(err)
	}
	w := do(r, "GET", assetPath(a), "")
	if w.Code != 404 || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("ETag") != "" {
		t.Errorf("missing file: %d %v", w.Code, w.Header())
	}
}

func assetPath(a *store.Asset) string { return strings.TrimPrefix(assetURL(a.ID), "/api") }
