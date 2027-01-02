package api

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// quarters is red | green over blue | white.
func quarters(w, h int) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			c := color.RGBA{255, 0, 0, 255}
			switch {
			case y >= h/2 && x >= w/2:
				c = color.RGBA{255, 255, 255, 255}
			case y >= h/2:
				c = color.RGBA{0, 0, 255, 255}
			case x >= w/2:
				c = color.RGBA{0, 255, 0, 255}
			}
			img.SetRGBA(x, y, c)
		}
	}
	return img
}

// name of the colour at a fraction of the picture.
func colourAt(img image.Image, fx, fy float64) string {
	b := img.Bounds()
	r, g, bl, _ := img.At(b.Min.X+int(fx*float64(b.Dx())), b.Min.Y+int(fy*float64(b.Dy()))).RGBA()
	out := ""
	for _, c := range []struct {
		v uint32
		n string
	}{{r, "r"}, {g, "g"}, {bl, "b"}} {
		if c.v > 0x9000 {
			out += c.n
		}
	}
	return out
}

func corners(img image.Image) string {
	return strings.Join([]string{colourAt(img, .2, .2), colourAt(img, .8, .2), colourAt(img, .2, .8), colourAt(img, .8, .8)}, " ")
}

func TestRenderCut(t *testing.T) {
	img := quarters(400, 200)
	for _, tc := range []struct {
		cut  pictureCut
		long int
		w, h int
		want string
	}{
		{pictureCut{W: 1, H: 1}, 1000, 400, 200, "r g b rgb"},
		{pictureCut{W: 1, H: 1}, 100, 100, 50, "r g b rgb"},
		{pictureCut{X: .5, W: .5, H: 1}, 1000, 200, 200, "g g rgb rgb"},
		{pictureCut{Rotation: 90, W: 1, H: 1}, 1000, 200, 400, "b r rgb g"},
		{pictureCut{Rotation: 90, W: 1, H: 1}, 100, 50, 100, "b r rgb g"},
		{pictureCut{Rotation: 180, W: 1, H: 1}, 1000, 400, 200, "rgb b g r"},
		{pictureCut{Rotation: 270, W: 1, H: 1}, 1000, 200, 400, "g rgb r b"},
		{pictureCut{Rotation: 90, Y: .5, W: 1, H: .5}, 100, 100, 100, "rgb g rgb g"},
		// slightly tilted, about the middle
		{pictureCut{Rotation: 5, X: .1, Y: .1, W: .8, H: .8}, 120, 120, 67, "r g b rgb"},
	} {
		got := tc.cut.render(img, tc.long)
		if b := got.Bounds(); b.Dx() != tc.w || b.Dy() != tc.h {
			t.Errorf("%+v at %d: %v, want %d × %d", tc.cut, tc.long, b, tc.w, tc.h)
		}
		if c := corners(got); c != tc.want {
			t.Errorf("%+v at %d: %s, want %s", tc.cut, tc.long, c, tc.want)
		}
	}
}

func TestParseCut(t *testing.T) {
	_, a, err := parseCut(`{"h":1.00000001,"w":0.5,"x":0.5,"y":0,"rotation":-90}`)
	if err != nil || a != `{"rotation":270,"x":0.5,"y":0,"w":0.5,"h":1}` {
		t.Errorf("%s %v", a, err)
	}
	for _, bad := range []string{``, `{}`, `{"w":1,"h":0}`, `{"x":0.6,"w":0.5,"h":1}`, `{"w":1,"h":1,"rotation":1e9}`} {
		if _, _, err := parseCut(bad); err == nil {
			t.Errorf("%q accepted", bad)
		}
	}
}

func postForm(r http.Handler, path string, file []byte, fields map[string]string) *httptest.ResponseRecorder {
	return sendForm(r, "POST", path, file, fields)
}

func sendForm(r http.Handler, method, path string, file []byte, fields map[string]string) *httptest.ResponseRecorder {
	var body bytes.Buffer
	m := multipart.NewWriter(&body)
	for k, v := range fields {
		_ = m.WriteField(k, v)
	}
	if file != nil {
		w, _ := m.CreateFormFile("file", "scan.png")
		_, _ = w.Write(file)
	}
	m.Close()
	req := httptest.NewRequest(method, path, &body)
	req.Header.Set("Content-Type", m.FormDataContentType())
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func originalsServer(t *testing.T) (*Server, *gin.Engine) {
	s, r := testServer(t)
	r.GET("/assets/:id", s.serveAsset)
	r.DELETE("/assets/:id", s.deleteAsset)
	r.GET("/albums/:id/originals", s.listOriginals)
	r.POST("/albums/:id/originals", s.uploadOriginal)
	return s, r
}

func TestPartsAreCutFromOriginals(t *testing.T) {
	s, r := originalsServer(t)
	var buf bytes.Buffer
	if err := png.Encode(&buf, quarters(3000, 1500)); err != nil {
		t.Fatal(err)
	}
	scan := buf.Bytes()
	var o OriginalView
	for range 2 { // the second time it is there already
		w := postForm(r, "/albums/a/originals", scan, map[string]string{"name": "背卡.png"})
		if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &o) != nil || o.Name != "背卡.png" {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
	}
	left := map[string]string{"kind": "back", "original": "1", "cut": `{"x":0,"y":0,"w":0.5,"h":1}`}
	w := postForm(r, "/albums/a/assets", nil, left)
	var back AssetView
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &back) != nil || back.Original != o.ID || string(back.Cut) != `{"rotation":0,"x":0,"y":0,"w":0.5,"h":1}` || back.Width != 1500 || back.Height != 1500 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := postForm(r, "/albums/b/assets", nil, left); w.Code != 404 {
		t.Errorf("another album's original: %d", w.Code)
	}
	if w := postForm(r, "/albums/a/booklet", nil, map[string]string{"original": "1", "cut": `{"rotation":90,"x":0,"y":0,"w":1,"h":1}`}); w.Code != 201 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if n := filesIn(t, s.files.Assets); len(n) != 1 {
		t.Errorf("cuts are not stored: %v", n)
	}

	for query, want := range map[string]struct {
		mime, colours string
		w, h          int
	}{
		"":                       {"image/webp", "r r b b", 1500, 1500},
		"?size=200":              {"image/webp", "r r b b", 256, 256},
		"?exact=1":               {"image/png", "r r b b", 1500, 1500},
		"?size=512&crop=500-900": {"image/webp", "r r b b", 204, 512},
	} {
		w := do(r, "GET", back.URL[len("/api"):]+query, "")
		img, _, err := image.Decode(w.Body)
		if err != nil || w.Header().Get("Content-Type") != want.mime {
			t.Fatalf("%q: %d %s %v", query, w.Code, w.Header(), err)
		}
		if b := img.Bounds(); b.Dx() != want.w || b.Dy() != want.h || corners(img) != want.colours {
			t.Errorf("%q: %v %s, want %+v", query, b, corners(img), want)
		}
	}
	if w := do(r, "GET", o.URL[len("/api"):], ""); !bytes.Equal(w.Body.Bytes(), scan) {
		t.Error("the original is not served as it was uploaded")
	}
	exact := do(r, "GET", back.URL[len("/api"):]+"?exact=1", "")
	if h := exact.Header(); !strings.Contains(h.Get("Cache-Control"), "immutable") || h.Get("ETag") == "" || h.Get("Content-Length") != strconv.Itoa(exact.Body.Len()) {
		t.Errorf("a lossless cut may be kept: %v", h)
	}
	var whole AssetView
	w = postForm(r, "/albums/a/assets", nil, map[string]string{"kind": "obi", "original": "1", "cut": `{"x":0,"y":0,"w":1,"h":1}`})
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &whole) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := do(r, "GET", whole.URL[len("/api"):]+"?exact=1", ""); !bytes.Equal(w.Body.Bytes(), scan) || w.Header().Get("Content-Type") != "image/png" {
		t.Error("all of an original without loss is not the file itself")
	}
	do(r, "DELETE", whole.URL[len("/api"):], "")
	if data, err := s.pictureFile(o1(t, s).SHA256, `{"x":0,"y":0,"w":0.5,"h":1}`, 100); err != nil || http.DetectContentType(data) != "image/jpeg" {
		t.Errorf("write-back: %v", err)
	}

	var list struct{ Originals []OriginalView }
	_ = json.Unmarshal(do(r, "GET", "/albums/a/originals", "").Body.Bytes(), &list)
	if len(list.Originals) != 1 || len(list.Originals[0].Uses) != 2 || list.Originals[0].Uses[1].Page+list.Originals[0].Uses[0].Page != 1 {
		t.Fatalf("%+v", list)
	}

	if w := do(r, "DELETE", "/assets/1", ""); w.Code != 409 || !strings.Contains(w.Body.String(), "originalInUse") {
		t.Errorf("in use: %d %s", w.Code, w.Body)
	}
	// a new cut replaces the old one, and its copies go
	left["cut"] = `{"x":0.5,"y":0,"w":0.5,"h":1}`
	postForm(r, "/albums/a/assets", nil, left)
	for _, n := range filesIn(t, s.files.Thumbs) {
		if strings.Contains(n, cutKey(`{"rotation":0,"x":0,"y":0,"w":0.5,"h":1}`)) {
			t.Errorf("copy of the old cut is left: %s", n)
		}
	}
	s.db.Where("kind <> ?", store.KindOriginal).Delete(&store.Asset{})
	if w := do(r, "DELETE", "/assets/1", ""); w.Code != 204 || len(filesIn(t, s.files.Assets)) != 0 {
		t.Errorf("delete: %d %v", w.Code, filesIn(t, s.files.Assets))
	}
}

// An uploaded album cover is a digital picture: its file is kept with it, not
// among the scans.
func TestUploadedCoverIsNoPrint(t *testing.T) {
	s, r := originalsServer(t)
	rows := func() (n int64) {
		s.db.Model(&store.Asset{}).Count(&n)
		return n
	}
	form := map[string]string{"kind": "cover", "cut": `{"x":0,"y":0,"w":0.5,"h":1}`}
	var cover AssetView
	for _, w := range []int{40, 60} { // the second takes the place of the first
		res := postForm(r, "/albums/a/assets", testPNG(t, w, 20), form)
		if res.Code != 201 || json.Unmarshal(res.Body.Bytes(), &cover) != nil || cover.Width != w/2 || cover.Original == 0 {
			t.Fatalf("%d %s", res.Code, res.Body)
		}
		if n := filesIn(t, s.files.Assets); rows() != 2 || len(n) != 1 {
			t.Errorf("%d rows, files %v", rows(), n)
		}
	}
	if list := originalsOf(t, r, "a"); len(list) != 0 {
		t.Errorf("among the scans: %+v", list)
	}
	if w := do(r, "DELETE", fmt.Sprint("/assets/", cover.ID), ""); w.Code != 204 || rows() != 0 || len(filesIn(t, s.files.Assets)) != 0 {
		t.Errorf("delete: %d, %d rows left", w.Code, rows())
	}
}

func o1(t *testing.T, s *Server) (a store.Asset) {
	t.Helper()
	if err := s.db.First(&a, 1).Error; err != nil {
		t.Fatal(err)
	}
	return a
}

// A phone's photo lies on its side and says so; browsers turn it upright, so
// cuts measured there must be made from it upright too.
func TestOrientation(t *testing.T) {
	var plain bytes.Buffer
	if err := jpeg.Encode(&plain, quarters(400, 200), nil); err != nil {
		t.Fatal(err)
	}
	exif := []byte("Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00\x06\x00\x00\x00\x00\x00\x00")
	data := append([]byte{0xff, 0xd8, 0xff, 0xe1}, binary.BigEndian.AppendUint16(nil, uint16(len(exif)+2))...)
	data = append(append(data, exif...), plain.Bytes()[2:]...)
	if orientation(data) != 6 || orientation(plain.Bytes()) != 1 {
		t.Fatalf("orientation %d, %d", orientation(data), orientation(plain.Bytes()))
	}
	s, _ := testServer(t)
	a := addAsset(t, s, data)
	if a.Width != 200 || a.Height != 400 {
		t.Errorf("%d × %d", a.Width, a.Height)
	}
	_, img, release, err := s.openPicture(a.SHA256)
	if err != nil {
		t.Fatal(err)
	}
	release()
	if got := corners(img); got != "b r rgb g" { // turned clockwise
		t.Error(got)
	}
}
