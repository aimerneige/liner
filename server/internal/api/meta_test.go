package api

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func testServer(t *testing.T) (*Server, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := store.Open("sqlite", filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(config.Config{MaxUploadMB: 8, NavidromeUser: "nd", NavidromePassword: "x"}, db, testFiles(t))
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set("session", &store.Session{Username: "admin"}) })
	r.PUT("/albums/:id/meta", s.putAlbumMeta)
	r.PUT("/shelf/order", s.putShelfOrder)
	r.GET("/shelf", s.getShelf)
	r.PUT("/albums/:id/packaging", s.putPackaging)
	r.POST("/albums/:id/assets", s.uploadAsset)
	r.POST("/albums/:id/booklet", s.createBookletPage)
	r.PATCH("/booklet/:pageId", s.updateBookletPage)
	return s, r
}

func testFiles(t *testing.T) *store.Files {
	t.Helper()
	f, err := store.OpenFiles(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func do(r http.Handler, method, path, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	return w
}

func TestMetaPackagingAndShelfOrderAreIndependent(t *testing.T) {
	s, r := testServer(t)

	if w := do(r, "PUT", "/shelf/order", `{"ids":["b","a"]}`); w.Code != 200 {
		t.Fatalf("shelf order: %d %s", w.Code, w.Body)
	}
	if w := do(r, "PUT", "/albums/a/packaging", `{"obiEnabled":true,"spineWidthMm":7.5}`); w.Code != 200 {
		t.Fatalf("packaging: %d %s", w.Code, w.Body)
	}
	if w := do(r, "PUT", "/albums/a/meta", `{"color":"#112233"}`); w.Code != 200 {
		t.Fatalf("meta: %d %s", w.Code, w.Body)
	}
	var m store.AlbumMeta
	s.db.First(&m, "album_id = ?", "a")
	if m.ShelfOrder == nil || *m.ShelfOrder != 1 {
		t.Fatalf("shelf order lost by meta save: %v", m.ShelfOrder)
	}
	if m.Color != "#112233" || !strings.Contains(m.Packaging, `"obiEnabled":true`) {
		t.Fatalf("meta save lost packaging or colour: %+v", m)
	}

	// re-arranging keeps the metadata
	do(r, "PUT", "/shelf/order", `{"ids":["a","b"]}`)
	s.db.First(&m, "album_id = ?", "a")
	if *m.ShelfOrder != 0 || m.Color != "#112233" {
		t.Fatalf("shelf order save clobbered meta: %+v", m)
	}

	for _, body := range []string{
		`[1,2]`,
		`"x"`,
		`{"x":"` + strings.Repeat("a", maxPackagingBytes) + `"}`,
	} {
		if w := do(r, "PUT", "/albums/a/packaging", body); w.Code != 400 {
			t.Errorf("packaging %.30s…: want 400, got %d", body, w.Code)
		}
	}
	if w := do(r, "PUT", "/shelf/order", `{"ids":["a","a"]}`); w.Code != 400 {
		t.Errorf("duplicate ids: want 400, got %d", w.Code)
	}
}

func doForm(r http.Handler, method, path string, fields map[string]string) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for k, v := range fields {
		_ = mw.WriteField(k, v)
	}
	_ = mw.Close()
	w := httptest.NewRecorder()
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	r.ServeHTTP(w, req)
	return w
}

func TestShelfSpineAssets(t *testing.T) {
	s, _ := testServer(t)
	folds := []store.Asset{
		{AlbumID: "a", Kind: store.KindSpine},
		{AlbumID: "a", Kind: store.KindSpineRight},
		{AlbumID: "b", Kind: store.KindSpineRight},
	}
	if err := s.db.Create(&folds).Error; err != nil {
		t.Fatal(err)
	}
	extras := s.loadExtras([]string{"a", "b"})
	a := extras.view(subsonic.Album{ID: "a"})
	b := extras.view(subsonic.Album{ID: "b"})
	if a.SpineURL != assetURL(folds[0].ID) || a.RightSpineURL != assetURL(folds[1].ID) ||
		b.SpineURL != "" || b.RightSpineURL != assetURL(folds[2].ID) {
		t.Fatalf("incorrect shelf folds: a=(%q, %q), b=(%q, %q)", a.SpineURL, a.RightSpineURL, b.SpineURL, b.RightSpineURL)
	}
}

func TestSlipcaseAsset(t *testing.T) {
	s, r := testServer(t)
	var img bytes.Buffer
	if err := png.Encode(&img, image.NewRGBA(image.Rect(0, 0, 30, 12))); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("kind", "slipcase")
	f, _ := mw.CreateFormFile("file", "slip.png")
	_, _ = f.Write(img.Bytes())
	_ = mw.Close()
	w := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/albums/a/assets", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	r.ServeHTTP(w, req)
	if w.Code != 201 {
		t.Fatalf("upload slipcase: %d %s", w.Code, w.Body)
	}
	// the cabinet list needs it for the spine on the shelf
	if v := s.loadExtras([]string{"a"}).view(subsonic.Album{ID: "a"}); v.SlipcaseURL == "" {
		t.Fatalf("slipcase missing from album view: %+v", v)
	}
}

func TestBookletPageSongBinding(t *testing.T) {
	_, r := testServer(t)

	w := doForm(r, "POST", "/albums/alb1/booklet", map[string]string{"title": "Track 1", "songId": "song-1"})
	if w.Code != 201 {
		t.Fatalf("create booklet page: %d %s", w.Code, w.Body)
	}
	var resp struct {
		Booklet []BookletPageView `json:"booklet"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Booklet) != 1 || resp.Booklet[0].SongID != "song-1" {
		t.Fatalf("unexpected booklet after create: %+v", resp.Booklet)
	}
	id := strconv.FormatUint(uint64(resp.Booklet[0].ID), 10)

	// Rebind to song-2
	w = doForm(r, "PATCH", "/booklet/"+id, map[string]string{"songId": "song-2"})
	if w.Code != 200 {
		t.Fatalf("patch booklet page: %d %s", w.Code, w.Body)
	}
	resp.Booklet = nil
	_ = json.Unmarshal(w.Body.Bytes(), &resp)
	if len(resp.Booklet) != 1 || resp.Booklet[0].SongID != "song-2" {
		t.Fatalf("expected song-2, got %+v", resp.Booklet)
	}

	// Updating title without songId preserves songId
	w = doForm(r, "PATCH", "/booklet/"+id, map[string]string{"title": "Renamed"})
	if w.Code != 200 {
		t.Fatalf("patch title: %d %s", w.Code, w.Body)
	}
	resp.Booklet = nil
	_ = json.Unmarshal(w.Body.Bytes(), &resp)
	if resp.Booklet[0].Title != "Renamed" || resp.Booklet[0].SongID != "song-2" {
		t.Fatalf("songId should be preserved: %+v", resp.Booklet[0])
	}

	// Clear songId
	w = doForm(r, "PATCH", "/booklet/"+id, map[string]string{"songId": ""})
	if w.Code != 200 {
		t.Fatalf("clear songId: %d %s", w.Code, w.Body)
	}
	resp.Booklet = nil
	_ = json.Unmarshal(w.Body.Bytes(), &resp)
	if resp.Booklet[0].SongID != "" {
		t.Fatalf("expected empty songId, got %+v", resp.Booklet[0])
	}
}

func TestShelfDividersAndFlatAlbums(t *testing.T) {
	s, r := testServer(t)
	body := `{"items":[{"album":"a"},{"divider":{"label":" J-Pop ","newShelf":true}},{"album":"b","flat":true},{"album":"c","flat":true},{"divider":{"label":""}}]}`
	if w := do(r, "PUT", "/shelf/order", body); w.Code != 200 {
		t.Fatalf("shelf order: %d %s", w.Code, w.Body)
	}
	var b store.AlbumMeta
	s.db.First(&b, "album_id = ?", "b")
	if b.ShelfOrder == nil || *b.ShelfOrder != 2 || !b.ShelfFlat {
		t.Fatalf("flat album b: %+v", b)
	}
	w := do(r, "GET", "/shelf", "")
	var got struct{ Dividers []store.ShelfDivider }
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || len(got.Dividers) != 2 {
		t.Fatalf("dividers: %s", w.Body)
	}
	if d := got.Dividers[0]; d.Pos != 1 || d.Label != "J-Pop" || !d.NewShelf {
		t.Fatalf("first divider: %+v", d)
	}

	// saving again replaces the dividers; the older form keeps them
	do(r, "PUT", "/shelf/order", `{"items":[{"divider":{"label":"x"}},{"album":"b"}]}`)
	do(r, "PUT", "/shelf/order", `{"ids":["c"]}`)
	w = do(r, "GET", "/shelf", "")
	_ = json.Unmarshal(w.Body.Bytes(), &got)
	if len(got.Dividers) != 1 || got.Dividers[0].Label != "x" || got.Dividers[0].Pos != 0 {
		t.Fatalf("dividers after resave: %+v", got.Dividers)
	}
	s.db.First(&b, "album_id = ?", "b")
	if b.ShelfFlat || *b.ShelfOrder != 1 {
		t.Fatalf("b stood up again at 1: %+v", b)
	}

	for _, bad := range []string{
		`{"items":[]}`,
		`{"items":[{"album":"a"},{"album":"a"}]}`,
		`{"items":[{"album":"a","divider":{"label":"x"}}]}`,
		`{"items":[{"divider":{"label":"` + strings.Repeat("长", 41) + `"}}]}`,
	} {
		if w := do(r, "PUT", "/shelf/order", bad); w.Code != 400 {
			t.Errorf("%.40s: want 400, got %d", bad, w.Code)
		}
	}
}

func TestShelfBoxes(t *testing.T) {
	s, r := testServer(t)
	boxes := func() []store.ShelfBox {
		t.Helper()
		var got struct{ Boxes []store.ShelfBox }
		if w := do(r, "GET", "/shelf", ""); w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || got.Boxes == nil {
			t.Fatalf("shelf: %d %s", w.Code, w.Body)
		}
		return got.Boxes
	}
	put := func(body string) {
		t.Helper()
		if w := do(r, "PUT", "/shelf/order", body); w.Code != 200 {
			t.Fatalf("shelf order: %d %s", w.Code, w.Body)
		}
	}
	want := func(want ...store.ShelfBox) {
		t.Helper()
		if got := boxes(); len(got) != len(want) || len(want) > 0 && !reflect.DeepEqual(got, want) {
			t.Fatalf("boxes %+v, want %+v", got, want)
		}
	}
	want()
	set := store.ShelfBox{ID: "x", Name: "Set", Cover: "b", Albums: []string{"b", "c"}}
	put(`{"items":[{"album":"a"},{"album":"b"},{"album":"c"}],"boxes":[{"id":"x","name":" Set ","cover":"b","albums":["b","c"]}]}`)
	want(set)
	var c store.AlbumMeta
	s.db.First(&c, "album_id = ?", "c")
	if c.ShelfOrder == nil || *c.ShelfOrder != 2 {
		t.Fatalf("an album in a box has its place too: %+v", c)
	}

	// a page from before there were boxes, or one that only sends the order
	put(`{"items":[{"album":"c"},{"album":"b"},{"album":"a"}]}`)
	put(`{"ids":["a","b","c"]}`)
	want(set)

	// c is gone from Navidrome for now: it stays in the box, and so does a box nobody sees
	put(`{"items":[{"album":"a"},{"album":"b"}],"boxes":[{"id":"x","name":"Set","cover":"b","albums":["b"]}]}`)
	want(set)
	put(`{"items":[{"album":"a"}],"boxes":[]}`)
	want(set)

	// the cover's album taken out, then the box taken apart
	put(`{"items":[{"album":"a"},{"album":"b"},{"album":"c"}],"boxes":[{"id":"x","name":"Set","cover":"b","albums":["c"]}]}`)
	want(store.ShelfBox{ID: "x", Name: "Set", Albums: []string{"c"}})
	put(`{"items":[{"album":"a"},{"album":"b"},{"album":"c"}],"boxes":[]}`)
	want()

	for _, bad := range []string{
		`[{"id":"","albums":["a"]}]`,
		`[{"id":"x","albums":[]}]`,
		`[{"id":"x","albums":["a"]},{"id":"x","albums":["b"]}]`,
		`[{"id":"x","albums":["a"]},{"id":"y","albums":["a"]}]`,
		`[{"id":"x","albums":["elsewhere"]}]`,
		`[{"id":"x","name":"` + strings.Repeat("长", maxBoxName+1) + `","albums":["a"]}]`,
	} {
		if w := do(r, "PUT", "/shelf/order", `{"items":[{"album":"b"},{"album":"a"}],"boxes":`+bad+`}`); w.Code != 400 {
			t.Errorf("%.60s: want 400, got %d", bad, w.Code)
		}
	}
	// a refused save changes nothing
	var a store.AlbumMeta
	if s.db.First(&a, "album_id = ?", "a"); *a.ShelfOrder != 0 {
		t.Fatalf("a refused save moved a to %d", *a.ShelfOrder)
	}
	want()
}
