package api

import (
	"bytes"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"testing"

	"liner/internal/subsonic"
)

func TestArtistViewPrefersThePictureThroughLiner(t *testing.T) {
	v := artistView(subsonic.Artist{ID: "ar1", CoverArt: "ar-ar1_0", ArtistImageURL: "http://navidrome:4533/share/img/x"})
	if v.ImageURL != "" || v.CoverURL != "/api/cover/ar-ar1_0" {
		t.Errorf("with cover art: %+v", v)
	}
	v = artistView(subsonic.Artist{ID: "ar1", ArtistImageURL: "https://example.com/a.jpg"})
	if v.ImageURL != "https://example.com/a.jpg" {
		t.Errorf("without cover art: %+v", v)
	}
}

func TestArtistImageUploadOverridesNavidromeAndDeletes(t *testing.T) {
	s, r := testServer(t)
	r.POST("/artists/:id/image", s.uploadArtistImage)
	r.DELETE("/artists/:id/image", s.deleteArtistImage)

	upload := func() {
		var img bytes.Buffer
		_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 8, 8)))
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		fw, _ := mw.CreateFormFile("file", "a.png")
		fw.Write(img.Bytes())
		mw.Close()
		req := httptest.NewRequest("POST", "/artists/ar1/image", &body)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != 201 {
			t.Fatalf("upload: %d %s", w.Code, w.Body)
		}
	}
	upload()
	upload() // replaces, does not pile up

	vs := []ArtistView{{ID: "ar1", ImageURL: "/navidrome.jpg"}, {ID: "ar2", ImageURL: "/navidrome2.jpg"}}
	s.withArtistImages(vs)
	if vs[0].ImageSource != "upload" || vs[0].ImageURL == "/navidrome.jpg" || vs[1].ImageURL != "/navidrome2.jpg" || vs[1].ImageSource != "" {
		t.Fatalf("views %+v", vs)
	}
	var n int64
	s.db.Table("assets").Where("artist_id = ?", "ar1").Count(&n)
	if n != 1 {
		t.Fatalf("%d artist assets", n)
	}

	if w := do(r, "DELETE", "/artists/ar1/image", ""); w.Code != 204 {
		t.Fatalf("delete: %d", w.Code)
	}
	vs = []ArtistView{{ID: "ar1", ImageURL: "/navidrome.jpg"}}
	s.withArtistImages(vs)
	if vs[0].ImageURL != "/navidrome.jpg" {
		t.Fatalf("after delete %+v", vs)
	}
}
