package api

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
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

func TestWithoutCoverRotationKeepsTheRest(t *testing.T) {
	for in, want := range map[string]string{
		`{"coverRotation":90}`:                   ``,
		`{"coverRotation":90,"obiEnabled":true}`: `{"obiEnabled":true}`,
	} {
		if got, err := withoutCoverRotation(in); err != nil || got != want {
			t.Errorf("%s: got %q %v, want %q", in, got, err, want)
		}
	}
}

func TestUploadedFrontIsTheCaseCover(t *testing.T) {
	s, _ := testServer(t)
	al := func(id string) AlbumView {
		return s.loadExtras([]string{id}).view(subsonic.Album{ID: id, CoverArt: "al-" + id})
	}
	if v := al("a"); v.CoverURL != "/api/cover/al-a" || v.CaseCoverURL != "" {
		t.Errorf("no uploads: %q %q", v.CoverURL, v.CaseCoverURL)
	}
	pic := cornerPNG(t, 8, 8, color.Black)
	front, _ := imageAsset(pic)
	front.AlbumID, front.Kind = "a", store.KindFront
	if err := s.assetTransaction(front, pic, func(tx *assetTx) error { return tx.Create(front).Error }); err != nil {
		t.Fatal(err)
	}
	// the printed front leaves the album cover alone
	if v := al("a"); v.CoverURL != "/api/cover/al-a" || v.CaseCoverURL != assetURL(front.ID) {
		t.Errorf("with a front: %q %q", v.CoverURL, v.CaseCoverURL)
	}
}

func TestSidewaysCoverIsSplitIntoFrontAndUprightCover(t *testing.T) {
	s, r := testServer(t)
	do(r, "PUT", "/albums/a/packaging", `{"coverRotation":90,"obiEnabled":true}`)
	do(r, "PUT", "/albums/b/packaging", `{"coverRotation":270}`)
	printed := addAsset(t, s, cornerPNG(t, 80, 40, color.Black)) // album a

	s.migrateCoverRotation()

	var assets []store.Asset
	s.db.Order("id").Find(&assets)
	if len(assets) != 2 || assets[0].ID != printed.ID || assets[0].Kind != store.KindFront || assets[1].Kind != store.KindCover {
		t.Fatalf("assets: %+v", assets)
	}
	if assets[1].Width != 40 || assets[1].Height != 80 {
		t.Errorf("cover not turned: %dx%d", assets[1].Width, assets[1].Height)
	}
	data, err := s.files.Assets.Read(assets[1].SHA256)
	if err != nil || !isRed(t, data, .75, .25) {
		t.Errorf("cover not turned clockwise: %v", err)
	}
	var metas []store.AlbumMeta
	s.db.Order("album_id").Find(&metas)
	if len(metas) != 2 || metas[0].Packaging != `{"obiEnabled":true}` || metas[1].Packaging != "" {
		t.Errorf("packaging: %+v", metas)
	}
	// running again changes nothing
	s.migrateCoverRotation()
	var n int64
	s.db.Model(&store.Asset{}).Count(&n)
	if n != 2 {
		t.Errorf("second run: %d assets", n)
	}
}
