package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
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

// The drive with the music is unplugged, and plugged in again.
func TestMusicFolderGoesAndComesBack(t *testing.T) {
	cfg := desktopConfig()
	cfg.MusicDir = filepath.Join(t.TempDir(), "music")
	s := New(cfg, openTestDB(t), testFiles(t))
	session, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me := &browser{t: t, h: s.Router(), cookie: DesktopCookie + "=" + session}
	if m := me.want(200, "GET", "/api/desktop/music-folder", nil); m["missing"] != true || m["folder"] != cfg.MusicDir {
		t.Errorf("without it: %v", m)
	}
	if err := os.Mkdir(cfg.MusicDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if m := me.want(200, "GET", "/api/desktop/music-folder", nil); m["missing"] != false {
		t.Errorf("with it: %v", m)
	}
	_, _, web := newLiner(t, openTestDB(t), config.Config{})
	web.want(404, "GET", "/api/desktop/music-folder", nil)
}

func TestDesktopBackupRoute(t *testing.T) {
	// Absent when not running in desktop mode.
	_, _, webAdmin := newLiner(t, openTestDB(t), config.Config{})
	webAdmin.want(404, "GET", "/api/backup", nil)

	// Prepare a real data folder with a live SQLite database.
	data := filepath.Join(t.TempDir(), "data")
	db, err := store.Open("sqlite", filepath.Join(data, "liner", "liner.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if sqlDB, err := db.DB(); err == nil {
			sqlDB.Close()
		}
	})
	cfg := desktopConfig()
	cfg.DesktopData = data
	cfg.DesktopVersion = "2.3.4"
	s := New(cfg, db, testFiles(t))
	h := s.Router()

	// 401 without session.
	(&browser{t: t, h: h}).want(401, "GET", "/api/backup", nil)

	token, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me := &browser{t: t, h: h, cookie: DesktopCookie + "=" + token}
	w := me.do("GET", "/api/backup", nil)
	if w.Code != 200 {
		t.Fatalf("backup status %d: %s", w.Code, w.Body)
	}
	if ct := w.Header().Get("Content-Type"); ct != "application/zip" {
		t.Errorf("Content-Type = %q", ct)
	}
	wantDisp := fmt.Sprintf(`attachment; filename="Liner-backup-%s.zip"`, time.Now().Format("2006-01-02"))
	if cd := w.Header().Get("Content-Disposition"); cd != wantDisp {
		t.Errorf("Content-Disposition = %q, want %q", cd, wantDisp)
	}
	if cc := w.Header().Get("Cache-Control"); cc != "no-store" {
		t.Errorf("Cache-Control = %q", cc)
	}
	zr, err := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
	if err != nil {
		t.Fatalf("invalid zip: %v", err)
	}
	if len(zr.File) < 2 || zr.File[0].Name != "liner-backup.json" {
		t.Fatalf("unexpected zip entries: %d", len(zr.File))
	}
	rc, err := zr.File[0].Open()
	if err != nil {
		t.Fatal(err)
	}
	var manifest map[string]any
	if err := json.NewDecoder(rc).Decode(&manifest); err != nil {
		t.Fatal(err)
	}
	rc.Close()
	if manifest["app"] != "Liner" || manifest["version"] != "2.3.4" {
		t.Errorf("manifest: %v", manifest)
	}
}

func TestDesktopBackupErrors(t *testing.T) {
	// Failure before the first byte answers with JSON code "backupFailed".
	cfg := desktopConfig()
	cfg.DesktopData = filepath.Join(t.TempDir(), "missing")
	s := New(cfg, openTestDB(t), testFiles(t))
	token, err := s.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me := &browser{t: t, h: s.Router(), cookie: DesktopCookie + "=" + token}
	if m := me.want(500, "GET", "/api/backup", nil); m["code"] != "backupFailed" {
		t.Errorf("before first byte: %v", m)
	}

	// So does a broken database: they are copied before anything is sent.
	badData := filepath.Join(t.TempDir(), "data")
	writeFile(t, filepath.Join(badData, "liner", "a.webp"), string(bytes.Repeat([]byte("w"), 32<<10)))
	writeFile(t, filepath.Join(badData, "liner", "liner.db"), "not a sqlite database")
	cfg.DesktopData = badData
	s2 := New(cfg, openTestDB(t), testFiles(t))
	token2, err := s2.LocalSession()
	if err != nil {
		t.Fatal(err)
	}
	me = &browser{t: t, h: s2.Router(), cookie: DesktopCookie + "=" + token2}
	if m := me.want(500, "GET", "/api/backup", nil); m["code"] != "backupFailed" {
		t.Errorf("broken database: %v", m)
	}

	// Failure after the first byte aborts the HTTP connection instead of
	// ending the chunked response cleanly: a file that cannot be read, after
	// one larger than the zip and HTTP buffers.
	if err := os.Remove(filepath.Join(badData, "liner", "liner.db")); err != nil {
		t.Fatal(err)
	}
	locked := filepath.Join(badData, "liner", "b.webp")
	writeFile(t, locked, "x")
	if err := os.Chmod(locked, 0); err != nil {
		t.Fatal(err)
	}
	if f, err := os.Open(locked); err == nil {
		f.Close()
		t.Skip("permissions do not stop this user")
	}
	ts := httptest.NewServer(s2.Router())
	defer ts.Close()
	req, err := http.NewRequest("GET", ts.URL+"/api/backup", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Cookie", DesktopCookie+"="+token2)
	res, err := ts.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		t.Fatalf("status = %d, want 200 before mid-stream abort", res.StatusCode)
	}
	if _, err := io.ReadAll(res.Body); err == nil {
		t.Fatal("expected aborted connection after mid-stream backup failure")
	}
}
