package api

import (
	"bytes"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/config"
	"liner/internal/store"
)

type account struct {
	pass  string
	admin bool
}

// fakeAccounts checks token logins; like the real one it ignores the case of
// user names.
func fakeAccounts(t *testing.T, accounts map[string]account) *httptest.Server {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		name := strings.ToLower(q.Get("u"))
		a, ok := accounts[name]
		sum := md5.Sum([]byte(a.pass + q.Get("s")))
		if !ok || hex.EncodeToString(sum[:]) != q.Get("t") {
			fmt.Fprint(w, `{"subsonic-response":{"status":"failed","error":{"code":40,"message":"Wrong username or password"}}}`)
			return
		}
		fmt.Fprintf(w, `{"subsonic-response":{"status":"ok","user":{"username":%q,"adminRole":%t}}}`, name, a.admin)
	}))
	t.Cleanup(srv.Close)
	return srv
}

type browser struct {
	t      *testing.T
	h      http.Handler
	cookie string
}

func (b *browser) do(method, path string, body any) *httptest.ResponseRecorder {
	b.t.Helper()
	var req *http.Request
	if buf, ok := body.(*multipartBody); ok {
		req = httptest.NewRequest(method, path, &buf.Buffer)
		req.Header.Set("Content-Type", buf.contentType)
	} else {
		raw, _ := json.Marshal(body)
		req = httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
	}
	if b.cookie != "" {
		req.Header.Set("Cookie", b.cookie)
	}
	w := httptest.NewRecorder()
	b.h.ServeHTTP(w, req)
	return w
}

func (b *browser) want(code int, method, path string, body any) map[string]any {
	b.t.Helper()
	w := b.do(method, path, body)
	if w.Code != code {
		b.t.Fatalf("%s %s: got %d, want %d: %s", method, path, w.Code, code, w.Body)
	}
	var m map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &m)
	return m
}

func login(t *testing.T, h http.Handler, user, pass string) *browser {
	t.Helper()
	b := &browser{t: t, h: h}
	w := b.do("POST", "/api/auth/login", gin.H{"username": user, "password": pass})
	if w.Code != 200 {
		t.Fatalf("login %s: %d %s", user, w.Code, w.Body)
	}
	b.cookie = strings.SplitN(w.Header().Get("Set-Cookie"), ";", 2)[0]
	return b
}

type multipartBody struct {
	bytes.Buffer
	contentType string
}

func pngBytes(w, h int) []byte {
	var b bytes.Buffer
	_ = png.Encode(&b, image.NewGray(image.Rect(0, 0, w, h)))
	return b.Bytes()
}

func pngUpload() *multipartBody { return upload(pngBytes(8, 8)) }

func upload(picture []byte) *multipartBody {
	b := &multipartBody{}
	mw := multipart.NewWriter(&b.Buffer)
	fw, _ := mw.CreateFormFile("file", "a.png")
	_, _ = fw.Write(picture)
	mw.Close()
	b.contentType = mw.FormDataContentType()
	return b
}

func openTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := store.Open("sqlite", filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	return db
}

// newLiner starts a server with the administrator root / root-pass.
func newLiner(t *testing.T, db *gorm.DB, cfg config.Config) (*Server, http.Handler, *browser) {
	t.Helper()
	cfg.SessionTTL, cfg.AdminUser, cfg.AdminPassword = time.Hour, "root", "root-pass"
	s := New(cfg, db, testFiles(t))
	h := s.Router()
	return s, h, login(t, h, "root", "root-pass")
}

func TestSetupCreatesFirstAdministratorOnce(t *testing.T) {
	h := New(config.Config{SessionTTL: time.Hour}, openTestDB(t), testFiles(t)).Router()
	b := &browser{t: t, h: h}
	if m := b.want(200, "GET", "/api/auth/setup", nil); m["required"] != true {
		t.Fatalf("setup: %v", m)
	}
	b.want(400, "POST", "/api/auth/setup", gin.H{"username": "root", "password": "short"})
	b.want(400, "POST", "/api/auth/setup", gin.H{"username": " ", "password": "long enough"})
	if m := b.want(200, "POST", "/api/auth/setup", gin.H{"username": "Root", "password": "long enough"}); m["isAdmin"] != true || m["username"] != "Root" {
		t.Fatalf("me: %v", m)
	}
	b.want(409, "POST", "/api/auth/setup", gin.H{"username": "evil", "password": "long enough"})
	if m := b.want(200, "GET", "/api/auth/setup", nil); m["required"] != false {
		t.Fatalf("setup: %v", m)
	}
	login(t, h, "root", "long enough")
	b.want(401, "POST", "/api/auth/login", gin.H{"username": "root", "password": "long enougH"})
	b.want(401, "POST", "/api/auth/login", gin.H{"username": "nobody", "password": "long enough"})
}

func TestRoles(t *testing.T) {
	_, h, root := newLiner(t, openTestDB(t), config.Config{})
	root.want(201, "POST", "/api/users", gin.H{"username": "Bob", "password": "bob-pass", "role": "readonly"})
	root.want(409, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "admin"})
	root.want(400, "POST", "/api/users", gin.H{"username": "eve", "password": "eve-pass", "role": "owner"})
	bob := login(t, h, "BOB", "bob-pass")
	edit := func(b *browser, code int) {
		t.Helper()
		b.want(code, "PUT", "/api/albums/a/meta", gin.H{"title": "x"})
	}

	edit(root, 200)
	edit(bob, 403)
	bob.want(403, "POST", "/api/star", gin.H{"id": "a", "on": true})
	bob.want(403, "GET", "/api/settings", nil)
	bob.want(403, "GET", "/api/users", nil)
	bob.want(403, "PATCH", "/api/users", gin.H{"username": "bob", "role": "admin"})
	bob.want(403, "DELETE", "/api/users?username=root", nil)

	// a role takes effect on sessions that are already open
	root.want(200, "PATCH", "/api/users", gin.H{"username": "bob", "role": "admin"})
	edit(bob, 200)
	root.want(200, "PATCH", "/api/users", gin.H{"username": "bob", "role": "readonly"})
	edit(bob, 403)

	// administrators cannot lock themselves out
	root.want(400, "PATCH", "/api/users", gin.H{"username": "Root", "role": "readonly"})
	root.want(400, "DELETE", "/api/users?username=root", nil)
	root.want(404, "PATCH", "/api/users", gin.H{"username": "nobody", "role": "admin"})

	// deleting ends the sessions, also for a later account of the same name
	root.want(204, "DELETE", "/api/users?username=bob", nil)
	bob.want(401, "GET", "/api/auth/me", nil)
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "new-pass", "role": "admin"})
	bob.want(401, "GET", "/api/auth/me", nil)
}

func TestPasswords(t *testing.T) {
	_, h, root := newLiner(t, openTestDB(t), config.Config{})
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	here, there := login(t, h, "bob", "bob-pass"), login(t, h, "bob", "bob-pass")

	here.want(409, "PUT", "/api/auth/me/password", gin.H{"current": "wrong", "password": "bob-pass-2"})
	here.want(400, "PUT", "/api/auth/me/password", gin.H{"current": "bob-pass", "password": "short"})
	here.want(204, "PUT", "/api/auth/me/password", gin.H{"current": "bob-pass", "password": "bob-pass-2"})
	here.want(200, "GET", "/api/auth/me", nil)
	there.want(401, "GET", "/api/auth/me", nil)
	here.want(401, "POST", "/api/auth/login", gin.H{"username": "bob", "password": "bob-pass"})

	root.want(200, "PATCH", "/api/users", gin.H{"username": "bob", "password": "bob-pass-3"})
	here.want(401, "GET", "/api/auth/me", nil)
	login(t, h, "bob", "bob-pass-3")
	if w := root.do("GET", "/api/users", nil); strings.Contains(w.Body.String(), "$2") {
		t.Fatalf("password hash in %s", w.Body)
	}
}

func TestAvatar(t *testing.T) {
	db := openTestDB(t)
	_, h, root := newLiner(t, db, config.Config{})
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	count := func() (n int64) {
		db.Model(&store.Asset{}).Count(&n)
		return
	}
	first := bob.want(200, "PUT", "/api/auth/me/avatar", pngUpload())["avatarUrl"]
	url, _ := bob.want(200, "PUT", "/api/auth/me/avatar", pngUpload())["avatarUrl"].(string)
	if url == "" || url == first || count() != 1 {
		t.Fatalf("avatar %q after %q, %d stored", url, first, count())
	}
	bob.want(200, "GET", url, nil)
	bob.want(400, "PUT", "/api/auth/me/avatar", gin.H{})
	// few bytes, but many pixels
	bob.want(200, "PUT", "/api/auth/me/avatar", upload(pngBytes(2048, 2048)))
	bob.want(400, "PUT", "/api/auth/me/avatar", upload(pngBytes(2049, 2048)))
	if me := bob.want(200, "DELETE", "/api/auth/me/avatar", nil); me["avatarUrl"] != "" || count() != 0 {
		t.Fatalf("after delete: %v", me)
	}
	bob.want(200, "PUT", "/api/auth/me/avatar", pngUpload())
	root.want(204, "DELETE", "/api/users?username=bob", nil)
	if count() != 0 {
		t.Fatal("a deleted user's picture is still stored")
	}
}

func TestNavidromeConnection(t *testing.T) {
	one := fakeAccounts(t, map[string]account{"svc": {"one", false}})
	two := fakeAccounts(t, map[string]account{"music": {"two", false}})
	db := openTestDB(t)
	cfg := config.Config{NavidromeURL: one.URL, EnableNetEase: true}
	s, _, root := newLiner(t, db, cfg)
	const path = "/api/settings/navidrome"

	// an address alone is no connection; Liner itself still works
	if me := root.want(200, "GET", "/api/auth/me", nil); me["connected"] != false {
		t.Fatalf("me: %v", me)
	}
	if m := root.want(503, "GET", "/api/albums", nil); m["code"] != "notConnected" {
		t.Fatalf("albums: %v", m)
	}

	refuse := func(body gin.H, want string) {
		t.Helper()
		if m := root.want(409, "PUT", path, body); m["code"] != want || strings.Contains(fmt.Sprint(m["error"]), "t=") {
			t.Fatalf("got %v, want code %s", m, want)
		}
		if s.creds().User != "" {
			t.Fatal("a refused connection was put into effect")
		}
	}
	refuse(gin.H{"url": "http://127.0.0.1:1", "username": "svc", "password": "one"}, "unreachable")
	refuse(gin.H{"url": one.URL, "username": "svc", "password": "no"}, "wrongCredentials")
	root.want(400, "PUT", path, gin.H{"url": one.URL, "username": "svc"})
	root.want(400, "PUT", path, gin.H{"url": "ftp://x", "username": "svc", "password": "one"})

	root.want(200, "PUT", path, gin.H{"url": two.URL + "/app/", "username": "music", "password": "two"})
	if cr := s.creds(); cr.Base != two.URL || cr.User != "music" {
		t.Fatalf("creds %+v", cr)
	}
	root.want(200, "GET", "/api/albums", nil)
	if w := root.do("GET", "/api/settings", nil); strings.Contains(w.Body.String(), s.creds().Token) {
		t.Fatalf("token in %s", w.Body)
	}

	root.want(200, "PUT", "/api/settings/switch/netease", gin.H{"value": false})
	root.want(400, "PUT", "/api/settings/switch/netease", gin.H{"value": "maybe"})
	root.want(404, "PUT", "/api/settings/switch/dsn", gin.H{"value": true})

	// saved values survive a restart and win over the environment
	env := cfg
	env.NavidromeUser, env.NavidromePassword = "svc", "one"
	s2, _, root2 := newLiner(t, db, env)
	if s2.creds().Base != two.URL || s2.creds().User != "music" || s2.settingOn(setNetEase) {
		t.Fatalf("after restart: %+v", s2.creds())
	}
	root2.want(200, "DELETE", path, nil)
	if s2.creds().Base != one.URL || s2.creds().User != "svc" {
		t.Fatalf("after reset: %+v", s2.creds())
	}
	root2.want(200, "GET", "/api/albums", nil)

	// Navidrome refusing Liner's account must not log the Liner user out
	env.NavidromePassword = "changed"
	_, _, root3 := newLiner(t, db, env)
	if m := root3.want(502, "GET", "/api/albums", nil); m["code"] != "navidromeLogin" {
		t.Fatalf("albums: %v", m)
	}
}

func TestNormalizeBaseURL(t *testing.T) {
	for in, want := range map[string]string{
		"navidrome:4533":                      "http://navidrome:4533",
		" https://m.example.com/ ":            "https://m.example.com",
		"http://h:4533/app/#/album/recently":  "http://h:4533",
		"https://example.com/music/":          "https://example.com/music",
		"https://example.com/music/app/?a=b#": "https://example.com/music",
		"":                                    "",
		"ftp://x":                             "",
		"http://u:p@x":                        "",
		"http://:4533":                        "",
	} {
		got, err := normalizeBaseURL(in)
		if got != want || (err == nil) != (want != "") {
			t.Errorf("%q: got %q, %v; want %q", in, got, err, want)
		}
	}
}
