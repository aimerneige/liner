package api

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"testing"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// cornerPNG is w×h black (or clear) with a red block in its top-left quarter.
func cornerPNG(t *testing.T, w, h int, bg color.Color) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			if x < w/2 && y < h/2 {
				img.Set(x, y, color.RGBA{255, 0, 0, 255})
			} else {
				img.Set(x, y, bg)
			}
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func isRed(t *testing.T, data []byte, fx, fy float64) bool {
	t.Helper()
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	b := img.Bounds()
	r, g, _, _ := img.At(int(fx*float64(b.Dx())), int(fy*float64(b.Dy()))).RGBA()
	return r > 0xc000 && g < 0x4000
}

func TestRotateImageTurnsClockwise(t *testing.T) {
	src := cornerPNG(t, 80, 40, color.Black)
	for _, tc := range []struct {
		deg, w, h int
		fx, fy    float64
	}{
		{90, 40, 80, .75, .25},
		{180, 80, 40, .75, .75},
		{270, 40, 80, .25, .75},
	} {
		out, mime, err := rotateImage(src, tc.deg)
		if err != nil || mime != "image/jpeg" {
			t.Fatalf("%d: %s %v", tc.deg, mime, err)
		}
		cfg, _, _ := image.DecodeConfig(bytes.NewReader(out))
		if cfg.Width != tc.w || cfg.Height != tc.h {
			t.Errorf("%d: got %dx%d", tc.deg, cfg.Width, cfg.Height)
		}
		for _, fx := range []float64{.25, .75} {
			for _, fy := range []float64{.25, .75} {
				if want := fx == tc.fx && fy == tc.fy; isRed(t, out, fx, fy) != want {
					t.Errorf("%d: red at %v,%v should be %v", tc.deg, fx, fy, want)
				}
			}
		}
	}
	if _, mime, _ := rotateImage(cornerPNG(t, 8, 8, color.Transparent), 90); mime != "image/png" {
		t.Errorf("transparency lost: %s", mime)
	}
}

func TestCoverRotationIgnoresBadValues(t *testing.T) {
	for in, want := range map[string]int{
		``: 0, `{}`: 0, `{"coverRotation":90}`: 90, `{"coverRotation":270}`: 270,
		`{"coverRotation":45}`: 0, `{"coverRotation":"90"}`: 0, `{"coverRotation":-90}`: 0,
	} {
		if got := coverRotation(in); got != want {
			t.Errorf("%s: got %d, want %d", in, got, want)
		}
	}
}

func TestSidewaysAlbumGetsUprightAndPrintedCovers(t *testing.T) {
	s, r := testServer(t)
	do(r, "PUT", "/albums/a/packaging", `{"coverRotation":90}`)
	do(r, "PUT", "/albums/b/packaging", `{"coverRotation":0}`)

	al := func(id string) AlbumView {
		return s.loadExtras([]string{id}).view(subsonic.Album{ID: id, CoverArt: "al-" + id})
	}
	if v := al("a"); v.CoverURL != "/api/cover/al-a?rotate=90" || v.CaseCoverURL != "/api/cover/al-a" {
		t.Errorf("sideways album: %q %q", v.CoverURL, v.CaseCoverURL)
	}
	if v := al("b"); v.CoverURL != "/api/cover/al-b" || v.CaseCoverURL != "" {
		t.Errorf("ordinary album: %q %q", v.CoverURL, v.CaseCoverURL)
	}

	songs := func() []SongView {
		list := []SongView{{ID: "1", AlbumID: "a", CoverURL: "/api/cover/mf-1"}, {ID: "2", AlbumID: "b", CoverURL: "/api/cover/mf-2"}}
		s.decorateSongs(list)
		return list
	}
	if got := songs(); got[0].CoverURL != "/api/cover/mf-1?rotate=90" || got[1].CoverURL != "/api/cover/mf-2" {
		t.Errorf("songs: %q %q", got[0].CoverURL, got[1].CoverURL)
	}

	// an uploaded cover is what the angle was chosen for
	a := &store.Asset{AlbumID: "a", Kind: store.KindCover, Mime: "image/png", SHA256: "x"}
	if err := createAsset(s.db, a, cornerPNG(t, 8, 8, color.Black)); err != nil {
		t.Fatal(err)
	}
	if got := songs(); got[0].CoverURL != assetURL(a.ID)+"?rotate=90" {
		t.Errorf("song with uploaded cover: %q", got[0].CoverURL)
	}
}

func TestRotatedCoverAndAssetAreServed(t *testing.T) {
	s, r := testServer(t)
	r.GET("/cover/:id", s.coverArt)
	r.GET("/assets/:id", s.serveAsset)
	pic := cornerPNG(t, 64, 64, color.Black)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		if q.URL.Query().Get("id") != "a" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"subsonic-response":{"status":"failed"}}`))
			return
		}
		_, _ = w.Write(pic)
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	a := &store.Asset{AlbumID: "a", Kind: store.KindCover, Mime: "image/png", SHA256: "x"}
	if err := createAsset(s.db, a, pic); err != nil {
		t.Fatal(err)
	}

	for _, path := range []string{"/cover/a", "/assets/1"} {
		if w := do(r, "GET", path, ""); w.Code != 200 || !isRed(t, w.Body.Bytes(), .25, .25) {
			t.Errorf("%s: %d, original changed", path, w.Code)
		}
		if w := do(r, "GET", path+"?rotate=90", ""); w.Code != 200 || !isRed(t, w.Body.Bytes(), .75, .25) {
			t.Errorf("%s: %d, not turned clockwise", path, w.Code)
		}
	}
	if x, y := do(r, "GET", "/assets/1", "").Header().Get("ETag"), do(r, "GET", "/assets/1?rotate=90", "").Header().Get("ETag"); x == y {
		t.Errorf("both orientations share ETag %s", x)
	}
	if w := do(r, "GET", "/cover/missing?rotate=90", ""); w.Code != 404 {
		t.Errorf("missing cover: %d", w.Code)
	}
}
