package api

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"liner/internal/config"
	"liner/internal/store"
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
	for _, p := range []string{"/", "/album/x", "/assets"} {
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
	// a script of an earlier build is gone, not the client's page
	for _, x := range [][2]string{{"GET", "/api/nope"}, {"POST", "/album/x"}, {"GET", "/assets/gone.js"}} {
		if w := get(x[0], x[1]); w.Code != 404 || !strings.Contains(w.Body.String(), `"notFound"`) {
			t.Errorf("%s %s: %d %s", x[0], x[1], w.Code, w.Body)
		}
	}
}

func TestCompressedCopiesAreServed(t *testing.T) {
	dir := t.TempDir()
	for name, data := range map[string]string{"index.html": "<html>app", "assets/a.js": "plain", "assets/a.js.br": "br", "assets/a.js.gz": "gz", "assets/b.js": "plain"} {
		writeFile(t, filepath.Join(dir, name), data)
	}
	h := New(config.Config{WebDir: dir}, openTestDB(t), testFiles(t)).Router()
	for _, x := range []struct{ path, accept, rng, body, encoding, vary string }{
		{"/assets/a.js", "gzip, deflate, br, zstd", "", "br", "br", "Accept-Encoding"},
		{"/assets/a.js", "gzip, deflate", "", "gz", "gzip", "Accept-Encoding"},
		{"/assets/a.js", "br;q=0, gzip;q=0.5", "", "gz", "gzip", "Accept-Encoding"},
		{"/assets/a.js", "", "", "plain", "", "Accept-Encoding"},
		{"/assets/a.js", "br", "bytes=0-1", "pl", "", "Accept-Encoding"},
		{"/assets/b.js", "br", "", "plain", "", ""},
	} {
		r := httptest.NewRequest("GET", x.path, nil)
		r.Header.Set("Accept-Encoding", x.accept)
		if x.rng != "" {
			r.Header.Set("Range", x.rng)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		hd := w.Header()
		if w.Body.String() != x.body || hd.Get("Content-Encoding") != x.encoding || hd.Get("Vary") != x.vary ||
			!strings.HasPrefix(hd.Get("Content-Type"), "text/javascript") || !strings.Contains(hd.Get("Cache-Control"), "immutable") {
			t.Errorf("%+v: %d %q %v", x, w.Code, w.Body, hd)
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

func TestInternalErrorsStayInTheLog(t *testing.T) {
	gone := httptest.NewServer(nil)
	gone.Close()
	db := openTestDB(t)
	_, _, root := newLiner(t, db, config.Config{NavidromeURL: gone.URL, NavidromeUser: "nd", NavidromePassword: "x"})
	m := root.want(502, "GET", "/api/songs/s1", nil)
	if m["code"] != "navidromeUnreachable" || strings.Contains(m["error"].(string), "127.0.0.1") {
		t.Errorf("Navidrome: %v", m)
	}
	if err := db.Migrator().DropTable(&store.BookletPage{}); err != nil {
		t.Fatal(err)
	}
	m = root.want(500, "DELETE", "/api/booklet/1", nil)
	if m["code"] != "internal" || strings.Contains(m["error"].(string), "table") {
		t.Errorf("database: %v", m)
	}
}

func TestSecurityHeaders(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "index.html"), "<html>app")
	writeFile(t, filepath.Join(dir, "theme-init.js"), "/* theme */")
	writeFile(t, filepath.Join(dir, "manifest.webmanifest"), "{}")
	writeFile(t, filepath.Join(dir, "sw.js"), "/* worker */")
	writeFile(t, filepath.Join(dir, "assets", "app-1.js"), "js")
	h := New(config.Config{WebDir: dir}, openTestDB(t), testFiles(t)).Router()
	get := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}

	for _, path := range []string{"/api/health", "/api/nope"} {
		hd := get(path).Header()
		if hd.Get("X-Content-Type-Options") != "nosniff" ||
			hd.Get("X-Frame-Options") != "SAMEORIGIN" ||
			hd.Get("Referrer-Policy") != "same-origin" ||
			hd.Get("Content-Security-Policy") != apiCSP ||
			hd.Get("Strict-Transport-Security") != "" {
			t.Errorf("%s headers: %v", path, hd)
		}
	}

	for _, path := range []string{"/", "/theme-init.js", "/assets/app-1.js"} {
		hd := get(path).Header()
		if hd.Get("X-Content-Type-Options") != "nosniff" ||
			hd.Get("X-Frame-Options") != "SAMEORIGIN" ||
			hd.Get("Referrer-Policy") != "same-origin" ||
			hd.Get("Content-Security-Policy") != webCSP ||
			hd.Get("Strict-Transport-Security") != "" {
			t.Errorf("%s headers: %v", path, hd)
		}
	}

	// Unhashed theme-init.js must not be served with immutable long-term caching.
	if cc := get("/theme-init.js").Header().Get("Cache-Control"); cc != "no-cache" {
		t.Errorf("theme-init.js Cache-Control = %q, want no-cache", cc)
	}
	if hd := get("/sw.js").Header(); hd.Get("Cache-Control") != "no-cache" || !strings.Contains(hd.Get("Content-Type"), "javascript") {
		t.Errorf("sw.js headers: %v", hd)
	}
	if hd := get("/manifest.webmanifest").Header(); hd.Get("Cache-Control") != "no-cache" || hd.Get("Content-Type") != "application/manifest+json" {
		t.Errorf("manifest headers: %v", hd)
	}
}

func TestWebFonts(t *testing.T) {
	data := t.TempDir()
	dir := filepath.Join(data, "webfonts", "dotgothic16@5.3.2")
	writeFile(t, filepath.Join(dir, "400.css"), "css")
	writeFile(t, filepath.Join(dir, "400.css.gz"), "gz")
	writeFile(t, filepath.Join(dir, "files", "a-1.woff2"), "wOF2")
	writeFile(t, filepath.Join(data, "webfonts", "secret.css"), "secret")
	_, h, root := newLiner(t, openTestDB(t), config.Config{DataDir: data})
	var sheet string
	for _, f := range root.want(200, "GET", "/api/webfonts", nil)["fonts"].([]any) {
		if f := f.(map[string]any); f["id"] == "dotgothic16" {
			sheet = f["sheets"].([]any)[0].(string)
		} else if len(f["sheets"].([]any)) != 0 {
			t.Errorf("%v is not there", f)
		}
	}
	if sheet != "/api/webfonts/files/dotgothic16@5.3.2/400.css" {
		t.Fatal(sheet)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", sheet, nil))
	if w.Code != 401 {
		t.Errorf("without a login: %d", w.Code)
	}
	root.want(404, "GET", "/api/webfonts/files/dotgothic16@5.3.2/500.css", nil)
	root.want(404, "GET", "/api/webfonts/files/dotgothic16@5.3.2/../secret.css", nil)
	root.want(404, "POST", "/api/webfonts", map[string]any{"ids": []string{"nope"}})
	root.want(200, "DELETE", "/api/webfonts/job", nil)
	root.want(200, "DELETE", "/api/webfonts/fonts/dotgothic16", nil)
	root.want(404, "GET", sheet, nil)
}
