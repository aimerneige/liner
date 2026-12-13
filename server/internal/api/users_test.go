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

func pngUpload() *multipartBody {
	b := &multipartBody{}
	mw := multipart.NewWriter(&b.Buffer)
	fw, _ := mw.CreateFormFile("file", "a.png")
	_ = png.Encode(fw, image.NewRGBA(image.Rect(0, 0, 8, 8)))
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

func TestRoles(t *testing.T) {
	nd := fakeAccounts(t, map[string]account{"root": {"r", true}, "boss": {"b", true}, "bob": {"o", false}})
	h := New(config.Config{SessionTTL: time.Hour, Editors: "admin", MaxUploadMB: 8, NavidromeURL: nd.URL}, openTestDB(t)).Router()
	root, boss, bob := login(t, h, "root", "r"), login(t, h, "boss", "b"), login(t, h, "bob", "o")
	edit := func(b *browser, code int) {
		t.Helper()
		b.want(code, "PUT", "/api/albums/a/meta", gin.H{"title": "x"})
	}

	// by default Navidrome's admins edit and everyone else only reads
	edit(root, 200)
	edit(bob, 403)
	for _, path := range []string{"/api/settings", "/api/users"} {
		bob.want(403, "GET", path, nil)
		root.want(200, "GET", path, nil)
	}
	bob.want(403, "PUT", "/api/users/role", gin.H{"username": "bob", "role": "admin"})

	// a role takes effect on sessions that are already open
	root.want(200, "PUT", "/api/users/role", gin.H{"username": "bob", "role": "admin"})
	edit(bob, 200)
	root.want(200, "PUT", "/api/users/role", gin.H{"username": "bob", "role": ""})
	edit(bob, 403)
	root.want(200, "PUT", "/api/users/role", gin.H{"username": "boss", "role": "readonly"})
	edit(boss, 403)

	// and cannot be shed by logging in again with another spelling
	again := login(t, h, "BOSS", "b")
	edit(again, 403)
	if me := again.want(200, "GET", "/api/auth/me", nil); me["canEdit"] != false || me["isAdmin"] != false || me["username"] != "boss" {
		t.Fatalf("me: %v", me)
	}

	root.want(400, "PUT", "/api/users/role", gin.H{"username": "Root", "role": "readonly"})
	root.want(400, "PUT", "/api/users/role", gin.H{"username": "bob", "role": "owner"})
	root.want(404, "PUT", "/api/users/role", gin.H{"username": "nobody", "role": "admin"})
}

func TestEditorsAllDoesNotGiveAdministration(t *testing.T) {
	nd := fakeAccounts(t, map[string]account{"root": {"r", true}, "bob": {"o", false}})
	h := New(config.Config{SessionTTL: time.Hour, Editors: "all", NavidromeURL: nd.URL}, openTestDB(t)).Router()
	root, bob := login(t, h, "root", "r"), login(t, h, "bob", "o")
	bob.want(200, "PUT", "/api/albums/a/meta", gin.H{"title": "x"})
	bob.want(403, "GET", "/api/settings", nil)
	root.want(200, "PUT", "/api/users/role", gin.H{"username": "bob", "role": "readonly"})
	bob.want(403, "PUT", "/api/albums/a/meta", gin.H{"title": "x"})
}

func TestAvatar(t *testing.T) {
	nd := fakeAccounts(t, map[string]account{"bob": {"o", false}})
	db := openTestDB(t)
	h := New(config.Config{SessionTTL: time.Hour, Editors: "admin", NavidromeURL: nd.URL}, db).Router()
	bob := login(t, h, "bob", "o")
	count := func() (n int64) {
		db.Model(&store.AssetBlob{}).Count(&n)
		return
	}
	first := bob.want(200, "PUT", "/api/auth/me/avatar", pngUpload())["avatarUrl"]
	url, _ := bob.want(200, "PUT", "/api/auth/me/avatar", pngUpload())["avatarUrl"].(string)
	if url == "" || url == first || count() != 1 {
		t.Fatalf("avatar %q after %q, %d stored", url, first, count())
	}
	bob.want(200, "GET", url, nil)
	login(t, h, "bob", "o") // logging in keeps it
	if me := bob.want(200, "GET", "/api/auth/me", nil); me["avatarUrl"] != url {
		t.Fatalf("me: %v", me)
	}
	bob.want(400, "PUT", "/api/auth/me/avatar", gin.H{})
	if me := bob.want(200, "DELETE", "/api/auth/me/avatar", nil); me["avatarUrl"] != "" || count() != 0 {
		t.Fatalf("after delete: %v", me)
	}
}

func TestSavedSettingsWinOverEnvironment(t *testing.T) {
	old := fakeAccounts(t, map[string]account{"root": {"r", true}, "bob": {"o", false}})
	next := fakeAccounts(t, map[string]account{"root": {"r", true}, "bob": {"o", true}})
	other := fakeAccounts(t, map[string]account{"chief": {"c", true}, "guest": {"g", false}})
	db := openTestDB(t)
	cfg := config.Config{SessionTTL: time.Hour, Editors: "admin", NavidromeURL: old.URL, EnableNetEase: true}
	s := New(cfg, db)
	h := s.Router()
	root, bob := login(t, h, "root", "r"), login(t, h, "bob", "o")
	const path = "/api/settings/navidromeUrl"

	code := func(body gin.H, want string) {
		t.Helper()
		if m := root.want(409, "PUT", path, body); m["code"] != want {
			t.Fatalf("got %v, want code %s", m, want)
		}
		if s.sub.Base() != old.URL {
			t.Fatal("a refused address was put into effect")
		}
	}
	code(gin.H{"value": "http://127.0.0.1:1"}, "unreachable")
	code(gin.H{"value": other.URL}, "needCredentials")
	code(gin.H{"value": other.URL, "username": "chief", "password": "no"}, "wrongCredentials")
	code(gin.H{"value": other.URL, "username": "guest", "password": "g"}, "notAdmin")
	root.want(400, "PUT", path, gin.H{"value": "ftp://x"})

	// same account on the new address: stays logged in, everyone else is out
	root.want(200, "PUT", path, gin.H{"value": next.URL + "/"})
	if s.sub.Base() != next.URL {
		t.Fatalf("base %s", s.sub.Base())
	}
	root.want(200, "GET", "/api/settings", nil)
	bob.want(401, "GET", "/api/auth/me", nil)

	root.want(200, "PUT", "/api/settings/netease", gin.H{"value": false})
	root.want(400, "PUT", "/api/settings/netease", gin.H{"value": "maybe"})
	root.want(404, "PUT", "/api/settings/dsn", gin.H{"value": "x"})

	// both survive a restart, unless told to ignore them
	r2 := New(cfg, db)
	if r2.sub.Base() != next.URL || r2.settingOn(setNetEase) {
		t.Fatalf("after restart: %s netease=%v", r2.sub.Base(), r2.settingOn(setNetEase))
	}
	safe := cfg
	safe.IgnoreSavedSettings = true
	if r3 := New(safe, db); r3.sub.Base() != old.URL || !r3.settingOn(setNetEase) {
		t.Fatal("saved settings were not ignored")
	}

	// another account, then back to the environment's address
	root.want(200, "PUT", path, gin.H{"value": other.URL, "username": "Chief", "password": "c"})
	if me := root.want(200, "GET", "/api/auth/me", nil); me["username"] != "chief" || me["isAdmin"] != true {
		t.Fatalf("me: %v", me)
	}
	root.want(200, "PUT", path, gin.H{"value": nil, "username": "root", "password": "r"})
	if _, saved := s.saved.get(setNavidromeURL); saved || s.sub.Base() != old.URL {
		t.Fatalf("after reset: saved=%v base=%s", saved, s.sub.Base())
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
