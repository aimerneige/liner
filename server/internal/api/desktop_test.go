package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"liner/internal/config"
	"liner/internal/store"
)

func desktopConfig() config.Config {
	return config.Config{Desktop: true, SessionTTL: time.Hour, NavidromeURL: "http://127.0.0.1:1", NavidromeUser: "liner", NavidromePassword: "secret"}
}

func TestDesktopNeedsItsSessionButNoLogin(t *testing.T) {
	s := New(desktopConfig(), openTestDB(t), testFiles(t))
	h := s.Router()
	stranger := &browser{t: t, h: h}
	stranger.want(401, "GET", "/api/auth/me", nil)
	// nobody may make themselves at home before the client has started
	for _, r := range [][2]string{{"POST", "/api/auth/setup"}, {"POST", "/api/auth/login"}, {"GET", "/api/auth/setup"}} {
		stranger.want(404, r[0], r[1], map[string]string{"username": "eve", "password": "eve-password"})
	}

	token, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me := &browser{t: t, h: h, cookie: DesktopCookie + "=" + token}
	if m := me.want(200, "GET", "/api/auth/me", nil); m["isAdmin"] != true || m["canEdit"] != true || m["connected"] != true {
		t.Errorf("me: %v", m)
	}
	// what belongs to accounts and servers is not there
	for _, r := range [][2]string{{"GET", "/api/users"}, {"PUT", "/api/settings/navidrome"}, {"DELETE", "/api/auth/me/sessions"}, {"PUT", "/api/auth/me/password"}} {
		me.want(404, r[0], r[1], map[string]string{})
	}

	next, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me.want(401, "GET", "/api/auth/me", nil)
	me.cookie = DesktopCookie + "=" + next
	me.want(200, "GET", "/api/auth/me", nil)
	var n int64
	if s.db.Model(&store.User{}).Count(&n); n != 1 {
		t.Errorf("%d accounts", n)
	}
}

// A data folder copied from a server has accounts and a connection of its own.
func TestDesktopTakesOverAServersData(t *testing.T) {
	db := openTestDB(t)
	for _, u := range [][2]string{{"reader", store.RoleReadOnly}, {"Ann", store.RoleAdmin}} {
		if _, err := store.PutUser(db, u[0], "long-password", u[1]); err != nil {
			t.Fatal(err)
		}
	}
	url, user, token := "http://nas:4533", "ann", "t:s"
	if err := store.SaveSettings(db, map[string]*string{setNavidromeURL: &url, setNavidromeUser: &user, setNavidromeToken: &token}, "ann"); err != nil {
		t.Fatal(err)
	}
	s := New(desktopConfig(), db, testFiles(t))
	session, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me := &browser{t: t, h: s.Router(), cookie: DesktopCookie + "=" + session}
	if m := me.want(200, "GET", "/api/auth/me", nil); m["username"] != "Ann" {
		t.Errorf("logged in as %v", m["username"])
	}
	if cr := s.creds(); cr.Base != "http://127.0.0.1:1" || cr.User != "liner" {
		t.Errorf("connected to %s as %s", cr.Base, cr.User)
	}
}

func TestScanProgress(t *testing.T) {
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"subsonic-response":{"status":"ok","scanStatus":{"scanning":true,"count":1234}}}`))
	}))
	defer nd.Close()
	_, _, admin := newLiner(t, openTestDB(t), config.Config{NavidromeURL: nd.URL, NavidromeUser: "nd", NavidromePassword: "x"})
	if m := admin.want(200, "GET", "/api/library/scan", nil); m["scanning"] != true || m["songs"] != 1234.0 {
		t.Errorf("%v", m)
	}
}
