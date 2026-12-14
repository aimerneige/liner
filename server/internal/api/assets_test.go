package api

import (
	"bytes"
	"errors"
	"image"
	"image/color"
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
		{"?rotate=90&size=80", 64, 128}, {"?rotate=90", 300, 600},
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

func TestAssetCachingAndMissingFile(t *testing.T) {
	s, r := testServer(t)
	r.GET("/assets/:id", s.serveAsset)
	a := addAsset(t, s, cornerPNG(t, 300, 300, color.Black))
	for _, q := range []string{"", "?size=80", "?rotate=90"} {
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
