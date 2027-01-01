package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
)

// send logs in, or tries to, from the address with extra headers.
func send(h http.Handler, addr, path, body string, header ...string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", path, strings.NewReader(body))
	req.RemoteAddr = addr
	for i := 0; i < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

const (
	loginPath = "/api/auth/login"
	right     = `{"username":"root","password":"root-pass"}`
	wrong     = `{"username":"root","password":"wrong"}`
)

func wantCode(t *testing.T, w *httptest.ResponseRecorder, code int) {
	t.Helper()
	if w.Code != code {
		t.Fatalf("got %d, want %d: %s", w.Code, code, w.Body)
	}
}

func TestLoginLimitSurvivesOwnLogins(t *testing.T) {
	_, h, root := newLiner(t, openTestDB(t), config.Config{})
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	for i := range 10 {
		if i == 9 {
			wantCode(t, send(h, "203.0.113.1:1", loginPath, `{"username":"bob","password":"bob-pass"}`), 200)
		}
		wantCode(t, send(h, "203.0.113.1:1", loginPath, wrong), 401)
	}
	wantCode(t, send(h, "203.0.113.1:1", loginPath, right), 429)
	wantCode(t, send(h, "203.0.113.2:1", loginPath, right), 200)
	// others at the same address, as behind Docker, can still log in
	wantCode(t, send(h, "203.0.113.1:1", loginPath, `{"username":"bob","password":"bob-pass"}`), 200)
	// another spelling is the same account
	wantCode(t, send(h, "203.0.113.1:1", loginPath, `{"username":" ROOT ","password":"root-pass"}`), 429)
}

func TestLoginLimitOfAnAddress(t *testing.T) {
	l := newFailLimiter(2, 5)
	for i := range 5 {
		if name := fmt.Sprint("user", i); l.blocked("203.0.113.1", name) || !l.settle("203.0.113.1", name, false) {
			t.Fatalf("blocked after %d", i)
		}
	}
	if !l.blocked("203.0.113.1", "another") || l.settle("203.0.113.1", "another", true) {
		t.Error("goes on through all the accounts")
	}
	if l.blocked("203.0.113.2", "another") {
		t.Error("another address is blocked")
	}
}

func TestLoginLimitHoldsForParallelAttempts(t *testing.T) {
	_, h, _ := newLiner(t, openTestDB(t), config.Config{})
	var mu sync.Mutex
	var wg sync.WaitGroup
	codes := map[int]int{}
	for range 40 {
		wg.Go(func() {
			w := send(h, "203.0.113.1:1", loginPath, wrong)
			mu.Lock()
			defer mu.Unlock()
			codes[w.Code]++
		})
	}
	wg.Wait()
	if codes[401] != 10 || codes[429] != 30 {
		t.Fatalf("answers: %v", codes)
	}
}

func TestLimiterKey(t *testing.T) {
	for in, want := range map[string]string{
		"203.0.113.1":        "203.0.113.1",
		"::ffff:203.0.113.1": "203.0.113.1",
		"2001:db8:1:2:3::4":  "2001:db8:1:2::/64",
		"fe80::1%eth0":       "fe80::/64",
		"":                   "",
	} {
		if got := limiterKey(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}

func TestLoginLimitIgnoresMadeUpAddresses(t *testing.T) {
	t.Setenv("LINER_TRUST_PROXY", "true")
	_, h, _ := newLiner(t, openTestDB(t), config.Config{TrustedProxies: config.Load().TrustedProxies})
	// the proxy appends the real address to what the client sent
	try := func(i int, client string) *httptest.ResponseRecorder {
		return send(h, "172.20.0.1:1", loginPath, wrong, "X-Forwarded-For", strings.Repeat("9", i%2+1)+".1.1.1, "+client)
	}
	for i := range 10 {
		wantCode(t, try(i, "203.0.113.1"), 401)
	}
	wantCode(t, try(3, "203.0.113.1"), 429)
	wantCode(t, try(3, "203.0.113.2"), 401)
	// a client that is no proxy is not believed
	for range 10 {
		wantCode(t, send(h, "198.51.100.1:1", loginPath, wrong, "X-Forwarded-For", "203.0.113.3"), 401)
	}
	wantCode(t, send(h, "198.51.100.1:1", loginPath, wrong, "X-Forwarded-For", "203.0.113.4"), 429)
}

func TestCrossOriginRequests(t *testing.T) {
	h := New(config.Config{}, openTestDB(t), testFiles(t)).Router()
	const path = "/api/auth/setup"
	const evil = `{"username":"evil","password":"evil-pass"}`
	from := "192.0.2.1:1"
	wantCode(t, send(h, from, path, evil, "Sec-Fetch-Site", "cross-site"), 403)
	wantCode(t, send(h, from, path, evil, "Sec-Fetch-Site", "same-site", "X-Forwarded-Host", "x", "Origin", "http://x"), 403)
	wantCode(t, send(h, from, path, evil, "Origin", "http://evil.example"), 403)
	// httptest's Host is example.com
	wantCode(t, send(h, from, path, `{}`, "Origin", "http://example.com"), 400)
	wantCode(t, send(h, from, path, `{}`, "Sec-Fetch-Site", "same-origin", "Origin", "http://other"), 400)
	wantCode(t, send(h, from, path, `{}`, "Origin", "http://music.lan", "X-Forwarded-Host", "music.lan"), 400)
}

func TestLoginBodyIsLimited(t *testing.T) {
	_, h, _ := newLiner(t, openTestDB(t), config.Config{})
	wantCode(t, send(h, "192.0.2.1:1", loginPath, strings.Repeat(" ", 20<<10)+right), 400)
}

func TestSessionCookie(t *testing.T) {
	db := openTestDB(t)
	_, h, _ := newLiner(t, db, config.Config{})
	plain := send(h, "192.0.2.1:1", loginPath, right).Result().Cookies()[0]
	if plain.Secure || !plain.HttpOnly || plain.SameSite != http.SameSiteLaxMode {
		t.Fatalf("cookie %+v", plain)
	}
	if c := send(h, "192.0.2.1:1", loginPath, right, "X-Forwarded-Proto", "https").Result().Cookies()[0]; !c.Secure {
		t.Fatalf("cookie over HTTPS %+v", c)
	}
	var ids []string
	db.Model(&store.Session{}).Pluck("id", &ids)
	for _, id := range ids {
		if id == plain.Value {
			t.Fatal("the database holds the token")
		}
		// what the database holds is no token
		b := &browser{t: t, h: h, cookie: cookieName + "=" + id}
		b.want(401, "GET", "/api/auth/me", nil)
	}
	b := &browser{t: t, h: h, cookie: cookieName + "=" + plain.Value}
	b.want(200, "GET", "/api/auth/me", nil)
	b.want(204, "POST", "/api/auth/logout", nil)
	b.want(401, "GET", "/api/auth/me", nil)
}

// The version helps whoever reports a problem; who is not signed in must not
// learn from it which holes are still open.
func TestVersionOnlyWhenSignedIn(t *testing.T) {
	_, h, root := newLiner(t, openTestDB(t), config.Config{Version: "1.2.3-test"})
	if m := root.want(200, "GET", "/api/auth/me", nil); m["version"] != "1.2.3-test" {
		t.Errorf("me: %v", m)
	}
	stranger := &browser{t: t, h: h}
	for _, path := range []string{"/api/health", "/api/auth/me", "/api/auth/setup", "/"} {
		if body := stranger.do("GET", path, nil).Body.String(); strings.Contains(body, "1.2.3-test") {
			t.Errorf("%s: %s", path, body)
		}
	}
}

// liner reset-admin deletes sessions from another process.
func TestSessionEndedElsewhere(t *testing.T) {
	db := openTestDB(t)
	s, _, root := newLiner(t, db, config.Config{})
	root.want(200, "GET", "/api/auth/me", nil)
	db.Where("1 = 1").Delete(&store.Session{})
	for id, e := range s.sessions.m {
		e.read = e.read.Add(-sessionRecheck)
		s.sessions.m[id] = e
	}
	root.want(401, "GET", "/api/auth/me", nil)
}
