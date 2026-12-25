package api

import (
	"image"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func withToken(h http.Handler, token, method, path string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, nil)
	r.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func newToken(b *browser, name string, scopes ...string) (token, id string) {
	b.t.Helper()
	if scopes == nil {
		scopes = []string{scopeLibrary}
	}
	m := b.want(201, "POST", "/api/auth/me/tokens", gin.H{"name": name, "scopes": scopes})
	return m["token"].(string), m["info"].(map[string]any)["id"].(string)
}

func TestTokens(t *testing.T) {
	l := &ndLibrary{albums: []subsonic.Album{{ID: "al", Name: "Album", Artist: "A", ArtistID: "ar", CoverArt: "al-1"}}}
	s, h, root := withLibrary(t, l, config.Config{})
	db := s.db
	want := func(token string, code int, method, path string) string {
		t.Helper()
		w := withToken(h, token, method, path)
		if w.Code != code {
			t.Fatalf("%s %s: %d, want %d: %s", method, path, w.Code, code, w.Body)
		}
		return w.Body.String()
	}
	root.want(201, "POST", "/api/users", gin.H{"username": "Bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	for _, name := range []string{"", "  ", strings.Repeat("x", 61), "a\nb"} {
		bob.want(400, "POST", "/api/auth/me/tokens", gin.H{"name": name, "scopes": []string{"library"}})
	}
	bob.want(400, "POST", "/api/auth/me/tokens", gin.H{"name": "x"})
	bob.want(400, "POST", "/api/auth/me/tokens", gin.H{"name": "x", "scopes": []string{"library", "admin"}})
	token, id := newToken(bob, " Display ")
	mine, _ := newToken(root, "mine")

	body := want(token, 200, "GET", "/api/v1/albums")
	if !strings.Contains(body, `"title":"Album"`) || !strings.Contains(body, `"coverUrl":"/api/v1/albums/al/cover"`) {
		t.Errorf("albums: %s", body)
	}
	w := bob.do("GET", "/api/auth/me/tokens", nil)
	if b := w.Body.String(); strings.Contains(b, token) || strings.Contains(b, "mine") || !strings.Contains(b, `"name":"Display"`) || !strings.Contains(b, "lastUsedAt") {
		t.Errorf("list: %s", b)
	}
	var n int64
	db.Model(&store.APIToken{}).Where("id = ?", token).Count(&n)
	if n != 0 {
		t.Error("the token is stored as it is")
	}

	// an administrator's token opens nothing but the public API, and only the
	// public API takes one
	for _, path := range []string{"/api/auth/me", "/api/albums", "/api/settings", "/api/auth/me/tokens"} {
		want(mine, 401, "GET", path)
	}
	want(mine, 404, "POST", "/api/v1/albums")
	root.want(401, "GET", "/api/v1/albums", nil)
	want(strings.TrimPrefix(root.cookie, cookieName+"="), 401, "GET", "/api/v1/albums")
	want(token+"x", 401, "GET", "/api/v1/albums")
	db.Model(&store.APIToken{}).Where("id = ?", id).Update("scopes", "other")
	want(token, 403, "GET", "/api/v1/albums")
	db.Model(&store.APIToken{}).Where("id = ?", id).Update("scopes", scopeLibrary)

	root.want(204, "DELETE", "/api/auth/me/tokens/"+id, nil) // not root's
	want(token, 200, "GET", "/api/v1/albums")
	bob.want(204, "PUT", "/api/auth/me/password", gin.H{"current": "bob-pass", "password": "bob-pass-2"})
	want(token, 200, "GET", "/api/v1/albums")
	bob.want(204, "DELETE", "/api/auth/me/tokens/"+id, nil)
	want(token, 401, "GET", "/api/v1/albums")

	token, _ = newToken(bob, "again")
	root.want(200, "PATCH", "/api/users", gin.H{"username": "bob", "password": "bob-pass-3"})
	want(token, 401, "GET", "/api/v1/albums")
	token, _ = newToken(login(t, h, "bob", "bob-pass-3"), "last")
	root.want(204, "DELETE", "/api/users?username=bob", nil)
	want(token, 401, "GET", "/api/v1/albums")
	want(mine, 200, "GET", "/api/v1/albums")

	for range maxTokens - 1 {
		newToken(root, "more")
	}
	root.want(409, "POST", "/api/auth/me/tokens", gin.H{"name": "one too many", "scopes": []string{"library"}})
}

func TestDesktopHasNoPublicAPI(t *testing.T) {
	s := New(config.Config{Desktop: true}, openTestDB(t), testFiles(t))
	if w := withToken(s.Router(), tokenPrefix+"x", "GET", "/api/v1/albums"); w.Code != 404 {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

func TestPublicLibrary(t *testing.T) {
	l := &ndLibrary{
		albums: []subsonic.Album{{ID: "al", Name: "Album", Artist: "A", ArtistID: "ar", CoverArt: "al-1"}},
		songs:  []subsonic.Song{{ID: "so", Title: "Song", Album: "Album", AlbumID: "al", Artist: "A", Duration: 60}},
	}
	_, h, root := withLibrary(t, l, config.Config{MaxUploadMB: 1})
	token, _ := newToken(root, "x")
	root.want(200, "PUT", "/api/songs/so/lyrics", gin.H{"content": "[00:01.00]la", "format": "lrc", "translations": []gin.H{{"lang": "en", "content": "[00:01.00]ah", "ai": true}}})
	for path, part := range map[string]string{
		"/songs/so":        `"title":"Song"`,
		"/songs/so/lyrics": `"translations":[{"lang":"en","ai":true,`,
		"/artists":         `"name":"A"`,
		"/search?q=":       `"songs":[]`,
		"/search?q=Song":   `"id":"so"`,
	} {
		if w := withToken(h, token, "GET", "/api/v1"+path); w.Code != 200 || !strings.Contains(w.Body.String(), part) {
			t.Errorf("%s: %d %s", path, w.Code, w.Body)
		}
	}
	if w := withToken(h, token, "GET", "/api/v1/songs/none"); w.Code != 404 {
		t.Errorf("missing song: %d", w.Code)
	}

	// the uploaded cover comes first, and is looked up again each time
	up := &multipartBody{}
	mw := multipart.NewWriter(&up.Buffer)
	_ = mw.WriteField("kind", store.KindCover)
	fw, _ := mw.CreateFormFile("file", "a.png")
	_, _ = fw.Write(pngBytes(8, 8))
	mw.Close()
	up.contentType = mw.FormDataContentType()
	root.want(201, "POST", "/api/albums/al/assets", up)
	w := withToken(h, token, "GET", "/api/v1/albums/al/cover?size=128")
	if w.Code != 200 || w.Body.String() == "cover" || w.Header().Get("Cache-Control") != "private, no-cache" {
		t.Errorf("cover: %d %v", w.Code, w.Header())
	}
	w = withToken(h, token, "GET", "/api/v1/albums/al/cover?format=jpeg&size=4")
	cfg, format, err := image.DecodeConfig(w.Body)
	if w.Code != 200 || err != nil || format != "jpeg" || cfg.Width != 4 || w.Header().Get("Content-Type") != "image/jpeg" {
		t.Errorf("JPEG cover: %d %v %v %s %v", w.Code, w.Header(), cfg, format, err)
	}
}
