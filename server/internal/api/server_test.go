package api

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"liner/internal/config"
)

func writeFile(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestWebClientIsServed(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "web", "index.html"), "<html>app")
	writeFile(t, filepath.Join(dir, "web", "assets", "app-1.js"), "js")
	writeFile(t, filepath.Join(dir, "web-secret"), "secret")
	h := New(config.Config{WebDir: filepath.Join(dir, "web")}, openTestDB(t), testFiles(t)).Router()
	get := func(method, path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, path, nil))
		return w
	}
	// pages are the client's; its page is looked for again each time
	for _, p := range []string{"/", "/album/x", "/assets/gone.js", "/assets"} {
		w := get("GET", p)
		if w.Code != 200 || w.Body.String() != "<html>app" || w.Header().Get("Cache-Control") != "no-cache" {
			t.Errorf("%s: %d %q %q", p, w.Code, w.Body, w.Header().Get("Cache-Control"))
		}
	}
	for _, p := range []string{"/../web-secret", "/..%2fweb-secret", "/assets/../../web-secret"} {
		if w := get("GET", p); strings.Contains(w.Body.String(), "secret") {
			t.Errorf("%s leaves the folder: %d %q", p, w.Code, w.Body)
		}
	}
	if w := get("GET", "/assets/app-1.js"); w.Body.String() != "js" || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
		t.Errorf("script: %q %v", w.Body, w.Header())
	}
	for _, x := range [][2]string{{"GET", "/api/nope"}, {"POST", "/album/x"}} {
		if w := get(x[0], x[1]); w.Code != 404 || !strings.Contains(w.Body.String(), `"notFound"`) {
			t.Errorf("%s %s: %d %s", x[0], x[1], w.Code, w.Body)
		}
	}
}

func TestFontsAreForUsers(t *testing.T) {
	dir := t.TempDir()
	_, h, root := newLiner(t, openTestDB(t), config.Config{FontDir: dir})
	if m := root.want(200, "GET", "/api/fonts", nil); len(m["fonts"].([]any)) != 0 {
		t.Fatalf("%v", m)
	}
	types := map[string]string{"A.ttf": "font/ttf", "B.otf": "font/otf", "C.woff": "font/woff", "D.woff2": "font/woff2"}
	for name := range types {
		writeFile(t, filepath.Join(dir, name), "font "+name)
	}
	list := root.want(200, "GET", "/api/fonts", nil)["fonts"].([]any)
	if len(list) != len(types) {
		t.Fatalf("%v", list)
	}
	for _, x := range list {
		f := x.(map[string]any)
		name, path := f["file"].(string), "/api/fonts/"+f["id"].(string)
		w := root.do("GET", path, nil)
		if w.Code != 200 || w.Body.String() != "font "+name || w.Header().Get("Content-Type") != types[name] || !strings.HasPrefix(w.Header().Get("Cache-Control"), "private") {
			t.Errorf("%s: %d %q %v", name, w.Code, w.Body, w.Header())
		}
		(&browser{t: t, h: h}).want(401, "GET", path, nil)
	}
	if m := root.want(404, "GET", "/api/fonts/nope", nil); m["code"] != "notFound" {
		t.Errorf("%v", m)
	}
}
