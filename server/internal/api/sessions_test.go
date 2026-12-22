package api

import (
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
)

func sessionsOf(b *browser) []map[string]any {
	b.t.Helper()
	var out []map[string]any
	for _, x := range b.want(200, "GET", "/api/auth/me/sessions", nil)["sessions"].([]any) {
		out = append(out, x.(map[string]any))
	}
	return out
}

func TestSessionList(t *testing.T) {
	db := openTestDB(t)
	_, h, root := newLiner(t, db, config.Config{})
	root.want(201, "POST", "/api/users", gin.H{"username": "Bob", "password": "bob-pass", "role": "readonly"})
	a, b, c := login(t, h, "bob", "bob-pass"), login(t, h, "bob", "bob-pass"), login(t, h, "bob", "bob-pass")
	expired := &store.Session{ID: "old", Username: "bob", ExpiresAt: time.Now().UTC().Add(-time.Hour)}
	if err := db.Create(expired).Error; err != nil {
		t.Fatal(err)
	}

	list := sessionsOf(a)
	if len(list) != 3 || list[0]["current"] != true || list[1]["current"] != false || list[2]["current"] != false {
		t.Fatalf("sessions %v", list)
	}
	// nobody ends another user's session
	root.want(204, "DELETE", "/api/auth/me/sessions/"+list[0]["id"].(string), nil)
	a.want(200, "GET", "/api/auth/me", nil)

	b.want(200, "GET", "/api/auth/me", nil) // now cached
	a.want(204, "DELETE", "/api/auth/me/sessions/"+sessionsOf(b)[0]["id"].(string), nil)
	b.want(401, "GET", "/api/auth/me", nil)
	c.want(200, "GET", "/api/auth/me", nil)

	d := login(t, h, "bob", "bob-pass")
	a.want(204, "DELETE", "/api/auth/me/sessions", nil)
	c.want(401, "GET", "/api/auth/me", nil)
	d.want(401, "GET", "/api/auth/me", nil)
	if list := sessionsOf(a); len(list) != 1 {
		t.Fatalf("sessions %v", list)
	}
	root.want(200, "GET", "/api/auth/me", nil)
}

func TestSessionUse(t *testing.T) {
	db := openTestDB(t)
	s, h, _ := newLiner(t, db, config.Config{})
	db.Where("1 = 1").Delete(&store.Session{})
	token := send(h, "192.0.2.1:1", loginPath, right, "User-Agent", "Firefox").Result().Cookies()[0].Value
	b := &browser{t: t, h: h, cookie: cookieName + "=" + token}
	read := func() (row store.Session) {
		t.Helper()
		if err := db.First(&row).Error; err != nil {
			t.Fatal(err)
		}
		return row
	}
	if r := read(); r.UserAgent != "Firefox" || r.LastSeenAt == nil {
		t.Fatalf("session %+v", r)
	}
	// a recent use is not written again, an old one is
	for _, x := range []struct {
		ago     time.Duration
		written bool
	}{{time.Minute, false}, {time.Hour, true}} {
		db.Model(&store.Session{}).Where("1 = 1").Update("last_seen_at", time.Now().UTC().Add(-x.ago))
		s.sessions.clear()
		b.want(200, "GET", "/api/auth/me", nil)
		if got := time.Since(*read().LastSeenAt) < 30*time.Second; got != x.written {
			t.Fatalf("%v ago: written %v", x.ago, got)
		}
	}
	// a session of an older version
	db.Model(&store.Session{}).Where("1 = 1").Updates(map[string]any{"last_seen_at": nil, "user_agent": ""})
	s.sessions.clear()
	if list := sessionsOf(b); len(list) != 1 || list[0]["userAgent"] != "" {
		t.Fatalf("sessions %v", list)
	}
	if read().LastSeenAt == nil {
		t.Fatal("use not noted")
	}
}
