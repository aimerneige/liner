package api

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"liner/internal/store"
)

func postImage(r http.Handler, path string, w, h int) *httptest.ResponseRecorder {
	var img bytes.Buffer
	_ = png.Encode(&img, image.NewRGBA(image.Rect(0, 0, w, h)))
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, _ := mw.CreateFormFile("file", "p.png")
	_, _ = fw.Write(img.Bytes())
	_ = mw.Close()
	req := httptest.NewRequest("POST", path, &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func TestPhotosPileUpListAndDelete(t *testing.T) {
	s, r := testServer(t)
	r.GET("/photos", s.listPhotos)
	r.POST("/albums/:id/photos", s.uploadAlbumPhoto)
	r.POST("/artists/:id/photos", s.uploadArtistPhoto)
	r.DELETE("/assets/:id", s.deleteAsset)

	upload := func(path string, w, h int) PhotoView {
		t.Helper()
		rec := postImage(r, path, w, h)
		if rec.Code != 201 {
			t.Fatalf("upload %s: %d %s", path, rec.Code, rec.Body)
		}
		var v PhotoView
		_ = json.Unmarshal(rec.Body.Bytes(), &v)
		return v
	}
	a1 := upload("/albums/al1/photos", 16, 9)
	a2 := upload("/albums/al1/photos", 9, 16) // a second one adds, never replaces
	ar := upload("/artists/ar1/photos", 4, 4)
	if a1.AlbumID != "al1" || a2.Width != 9 || ar.ArtistID != "ar1" || ar.AlbumID != "" {
		t.Fatalf("views %+v %+v %+v", a1, a2, ar)
	}

	list := func(q string) []PhotoView {
		t.Helper()
		w := do(r, "GET", "/photos?"+q, "")
		if w.Code != 200 {
			t.Fatalf("list: %d %s", w.Code, w.Body)
		}
		var out struct{ Photos []PhotoView }
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return out.Photos
	}
	// album first, then artists in the order asked, each owner once
	got := list("artist=ar1&album=al1&artist=ar1&artist=none")
	if len(got) != 3 || got[0].ID != a1.ID || got[1].ID != a2.ID || got[2].ID != ar.ID {
		t.Fatalf("list %+v", got)
	}
	if len(list("")) != 0 {
		t.Fatal("empty query lists photos")
	}

	if w := do(r, "DELETE", "/assets/"+strconv.Itoa(int(a1.ID)), ""); w.Code != 204 {
		t.Fatalf("delete: %d", w.Code)
	}
	if got := list("album=al1"); len(got) != 1 || got[0].ID != a2.ID {
		t.Fatalf("after delete %+v", got)
	}
}

func TestPhotosAreCapped(t *testing.T) {
	s, r := testServer(t)
	r.POST("/artists/:id/photos", s.uploadArtistPhoto)
	for i := 0; i < maxPhotos; i++ {
		s.db.Create(&store.Asset{Kind: store.KindPhoto, ArtistID: "ar1", SHA256: "x"})
	}
	if w := postImage(r, "/artists/ar1/photos", 2, 2); w.Code != 409 {
		t.Fatalf("over the cap: %d %s", w.Code, w.Body)
	}
	var n int64
	s.db.Model(&store.Asset{}).Where("artist_id = ?", "ar1").Count(&n)
	if n != maxPhotos {
		t.Fatalf("%d photos", n)
	}
	// another artist is not held back
	if w := postImage(r, "/artists/ar2/photos", 2, 2); w.Code != 201 {
		t.Fatalf("other artist: %d %s", w.Code, w.Body)
	}
}
