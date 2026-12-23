package api

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"testing"

	"liner/internal/store"
)

func pngOf(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestBoxPicture(t *testing.T) {
	s, r := originalsServer(t)
	r.PUT("/shelf/boxes/:id/picture", s.putBoxPicture)
	r.DELETE("/shelf/boxes/:id/picture", s.deleteBoxPicture)
	arrange := func(boxes string) {
		t.Helper()
		if w := do(r, "PUT", "/shelf/order", `{"items":[{"album":"a"},{"album":"b"}],"boxes":`+boxes+`}`); w.Code != 200 {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
	}
	box := func() BoxView {
		t.Helper()
		var got struct{ Boxes []BoxView }
		if w := do(r, "GET", "/shelf", ""); w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || len(got.Boxes) != 1 {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		return got.Boxes[0]
	}
	// rows and files: the scan and what is cut from it share a file
	kept := func(rows int64, files int) {
		t.Helper()
		var n int64
		s.db.Model(&store.Asset{}).Count(&n)
		if f := filesIn(t, s.files.Assets); n != rows || len(f) != files {
			t.Fatalf("%d rows and files %v, want %d and %d", n, f, rows, files)
		}
	}
	colours := func(url string) string {
		t.Helper()
		img, _, err := image.Decode(do(r, "GET", url[len("/api"):]+"?size=256", "").Body)
		if err != nil {
			t.Fatal(err)
		}
		return corners(img)
	}
	left, right := map[string]string{"cut": `{"x":0,"y":0,"w":0.5,"h":1}`}, map[string]string{"cut": `{"x":0.5,"y":0,"w":0.5,"h":1}`}
	scan, other := pngOf(t, quarters(400, 200)), pngOf(t, quarters(200, 200))
	const path, set = "/shelf/boxes/x/picture", `[{"id":"x","name":"Set","albums":["a","b"]}]`

	if w := sendForm(r, "PUT", path, scan, left); w.Code != 404 {
		t.Fatalf("no such box: %d %s", w.Code, w.Body)
	}
	kept(0, 0)
	arrange(set)
	if w := sendForm(r, "PUT", path, nil, left); w.Code != 400 {
		t.Fatalf("nothing to cut: %d %s", w.Code, w.Body)
	}
	if w := sendForm(r, "PUT", path, scan, nil); w.Code != 400 {
		t.Fatalf("no cut: %d %s", w.Code, w.Body)
	}
	kept(0, 0)

	if w := sendForm(r, "PUT", path, scan, left); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	first := box()
	if c := colours(first.Image); c != "r r b b" {
		t.Errorf("the left half is %s", c)
	}
	if c := colours(first.Original); c != "r g b rgb" {
		t.Errorf("the scan is %s", c)
	}
	kept(2, 1)

	// arranging keeps it, and cannot choose another
	arrange(`[{"id":"x","name":"New name","picture":99,"albums":["b","a"]}]`)
	if b := box(); b.Image != first.Image || b.Name != "New name" {
		t.Errorf("after arranging: %+v", b)
	}
	// another part of the same scan
	if w := sendForm(r, "PUT", path, nil, right); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	again := box()
	if c := colours(again.Image); c != "g g rgb rgb" || again.Original != first.Original || again.Image == first.Image {
		t.Errorf("cut again: %s %+v", c, again)
	}
	kept(2, 1)
	// another scan takes its place
	if w := sendForm(r, "PUT", path, other, left); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	kept(2, 1)
	if w := do(r, "DELETE", path, ""); w.Code != 204 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if b := box(); b.Image != "" || b.Original != "" {
		t.Errorf("removed: %+v", b)
	}
	kept(0, 0)

	// it goes with the box, but not while the box is only out of sight
	if w := sendForm(r, "PUT", path, scan, left); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := do(r, "PUT", "/shelf/order", `{"items":[{"album":"c"}],"boxes":[]}`); w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if b := box(); b.Image == "" {
		t.Errorf("a box nobody sees lost its picture: %+v", b)
	}
	kept(2, 1)
	arrange(`[]`)
	kept(0, 0)
}
