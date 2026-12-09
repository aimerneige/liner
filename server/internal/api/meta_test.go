package api

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
)

func testServer(t *testing.T) (*Server, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := store.Open("sqlite", filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(config.Config{Editors: "admin", MaxUploadMB: 8}, db)
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set("session", &store.Session{Username: "admin", IsAdmin: true}) })
	r.PUT("/albums/:id/meta", s.putAlbumMeta)
	r.PUT("/shelf/order", s.putShelfOrder)
	r.PUT("/albums/:id/packaging", s.putPackaging)
	return s, r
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
