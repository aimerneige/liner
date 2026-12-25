package api

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/gin-gonic/gin"

	"liner/internal/config"
)

// testPage is an open Liner page that answers every command with code.
type testPage struct {
	conn *websocket.Conn
	code string
	got  chan deviceCommand
	end  chan error
}

func dial(srv *httptest.Server, b *browser, origin string) (*websocket.Conn, *http.Response, error) {
	return websocket.Dial(context.Background(), srv.URL+"/api/devices/connect", &websocket.DialOptions{
		HTTPHeader: http.Header{"Cookie": {b.cookie}, "Origin": {origin}},
	})
}

func (p *testPage) send(t *testing.T, m any) {
	t.Helper()
	data, _ := json.Marshal(m)
	if err := p.conn.Write(context.Background(), websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
}

func openPage(t *testing.T, srv *httptest.Server, b *browser, id, name, code string) *testPage {
	t.Helper()
	conn, _, err := dial(srv, b, srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	p := &testPage{conn: conn, code: code, got: make(chan deviceCommand, 9), end: make(chan error, 1)}
	p.send(t, gin.H{"type": "hello", "id": strings.Repeat(id, 32), "name": name})
	go func() {
		for {
			_, data, err := conn.Read(context.Background())
			if err != nil {
				p.end <- err
				return
			}
			var c deviceCommand
			_ = json.Unmarshal(data, &c)
			p.got <- c
			if c.Type == "command" {
				answer, _ := json.Marshal(gin.H{"type": "answer", "id": c.ID, "code": code, "data": gin.H{"from": name}})
				_ = conn.Write(context.Background(), websocket.MessageText, answer)
			}
		}
	}()
	return p
}

func (p *testPage) plays(t *testing.T, song string, playing bool) {
	t.Helper()
	p.send(t, gin.H{"type": "state", "state": gin.H{
		"song": gin.H{"id": song, "title": "T" + song, "albumId": "al"}, "playing": playing, "position": 10, "duration": 100, "rate": 1, "volume": 0.5,
		"lyric": gin.H{"text": "la"},
	}})
}

func until(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for range 300 {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("never happened: %s", what)
}

func TestDevices(t *testing.T) {
	s, h, root := newLiner(t, openTestDB(t), config.Config{})
	srv := httptest.NewServer(h)
	defer srv.Close()
	defer s.CloseConnections()
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	token, tokenID := newToken(root, "x", scopeControl)
	watch, _ := newToken(root, "y", scopePlayback)
	call := func(token string, code int, method, path, body string) map[string]any {
		t.Helper()
		r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("%s %s: %d, want %d: %s", method, path, w.Code, code, w.Body)
		}
		var m map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &m)
		return m
	}
	song := func(path string) any {
		m := call(watch, 200, "GET", path, "")
		so, _ := m["song"].(map[string]any)
		return so["id"]
	}
	devices := func() int { return len(call(watch, 200, "GET", "/devices", "")["devices"].([]any)) }

	// other sites and strangers cannot connect
	for _, x := range []struct {
		b      *browser
		origin string
		code   int
	}{{root, "http://evil.example", 403}, {root, "", 403}, {&browser{}, srv.URL, 401}} {
		if _, res, err := dial(srv, x.b, x.origin); err == nil || res.StatusCode != x.code {
			t.Errorf("origin %q: %v", x.origin, err)
		}
	}

	if m := call(watch, 404, "GET", "/now-playing", ""); m["code"] != "noDevice" {
		t.Errorf("no device: %v", m)
	}
	a := openPage(t, srv, root, "a", "Desk", "")
	b := openPage(t, srv, root, "b", "Phone", "autoplayBlocked")
	other := openPage(t, srv, bob, "a", "Bob's", "") // the same id, another user
	other.plays(t, "secret", true)
	until(t, "two devices", func() bool { return devices() == 2 })

	// both may play; the one that began last is meant
	a.plays(t, "1", true)
	until(t, "a plays", func() bool { return song("/now-playing") == "1" })
	b.plays(t, "2", true)
	until(t, "b plays", func() bool { return song("/now-playing") == "2" })
	if id := song("/now-playing?device=" + strings.Repeat("a", 32)); id != "1" {
		t.Errorf("named device: %v", id)
	}
	b.plays(t, "2", false)
	until(t, "b stops", func() bool { return song("/now-playing") == "1" })
	time.Sleep(50 * time.Millisecond)
	m := call(watch, 200, "GET", "/now-playing", "")
	if p := m["position"].(float64); p <= 10 || p > 15 || m["name"] != "Desk" || m["lyric"].(map[string]any)["text"] != "la" ||
		m["song"].(map[string]any)["coverUrl"] != "/api/v1/albums/al/cover" {
		t.Errorf("now playing: %v", m)
	}

	// commands
	call(watch, 403, "POST", "/player/pause", "")
	call(token, 200, "POST", "/player/play", `{"albumId":"al","songId":"3"}`)
	if c := <-a.got; c.Command != "play" || c.AlbumID != "al" || c.SongID != "3" {
		t.Errorf("command: %+v", c)
	}
	call(token, 200, "POST", "/player/pause", "")
	call(token, 200, "POST", "/player/seek", `{"position":0}`)
	<-a.got
	if c := <-a.got; c.Value == nil || *c.Value != 0 {
		t.Errorf("seek: %+v", c)
	}
	for _, x := range [][2]string{{"seek", ""}, {"seek", `{"position":-1}`}, {"volume", `{"volume":2}`}, {"play", "x"}} {
		call(token, 400, "POST", "/player/"+x[0], x[1])
	}
	if m := call(token, 409, "POST", "/player/play?device="+strings.Repeat("b", 32), ""); m["code"] != "autoplayBlocked" {
		t.Errorf("blocked: %v", m)
	}
	call(token, 404, "POST", "/player/play?device=nope", "")
	if len(other.got) != 0 {
		t.Error("another user's page got a command")
	}

	// pages control and rename each other, and hand over what they play
	at := func(id, what string) string { return "/api/devices/" + strings.Repeat(id, 32) + "/" + what }
	root.want(200, "POST", at("a", "player/rename"), gin.H{"name": " Living room "})
	if c := <-a.got; c.Command != "rename" || c.Name != "Living room" {
		t.Errorf("rename: %+v", c)
	}
	a.send(t, gin.H{"type": "name", "name": "Living room"})
	until(t, "the new name", func() bool { return call(watch, 200, "GET", "/now-playing", "")["name"] == "Living room" })
	root.want(404, "POST", at("a", "player/handover"), nil)
	bob.want(404, "POST", at("b", "player/pause"), nil)
	<-b.got
	root.want(400, "POST", at("a", "transfer"), gin.H{"from": strings.Repeat("a", 32)})
	root.want(409, "POST", at("b", "transfer"), gin.H{"from": strings.Repeat("a", 32)})
	if x, y := <-a.got, <-b.got; x.Command != "handover" || y.Command != "take" || string(y.Data) != `{"from":"Desk"}` || len(a.got) != 0 {
		t.Errorf("refused transfer: %+v, %+v %s", x, y, y.Data)
	}
	c := openPage(t, srv, root, "c", "Kitchen", "")
	until(t, "three devices", func() bool { return devices() == 3 })
	root.want(200, "POST", at("c", "transfer"), gin.H{"from": strings.Repeat("a", 32)})
	if x, y, z := <-a.got, <-c.got, <-a.got; x.Command != "handover" || y.Command != "take" || z.Command != "pause" {
		t.Errorf("transfer: %+v, %+v, %+v", x, y, z)
	}

	// a page that watches is told of the devices, and of each change
	c.send(t, gin.H{"type": "watch", "on": true})
	if m := <-c.got; m.Type != "devices" {
		t.Errorf("watching: %+v", m)
	}
	b.plays(t, "2", false)
	if m := <-c.got; m.Type != "devices" {
		t.Errorf("watching: %+v", m)
	}
	_ = c.conn.CloseNow()
	until(t, "c gone", func() bool { return devices() == 2 })

	// the event stream follows, until its token is deleted
	req, _ := http.NewRequest("GET", srv.URL+"/api/v1/events", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("events: %v %v", res, err)
	}
	defer res.Body.Close()
	lines := bufio.NewScanner(res.Body)
	next := func(part string) {
		t.Helper()
		for lines.Scan() {
			if strings.Contains(lines.Text(), part) {
				return
			}
		}
		t.Fatalf("no event with %s", part)
	}
	next(`"id":"1"`)
	a.plays(t, "4", true)
	next(`"id":"4"`)
	root.want(204, "DELETE", "/api/auth/me/tokens/"+tokenID, nil)
	for lines.Scan() {
	}

	// a page with the same id takes over; ending the session ends both
	a2 := openPage(t, srv, root, "a", "Desk again", "")
	if err := <-a.end; websocket.CloseStatus(err) != 4000 {
		t.Errorf("replaced: %v", err)
	}
	until(t, "still two", func() bool { return devices() == 2 })
	root.want(204, "POST", "/api/auth/logout", nil)
	for _, p := range []*testPage{a2, b} {
		if err := <-p.end; websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
			t.Errorf("logged out: %v", err)
		}
	}
	until(t, "none left", func() bool { return devices() == 0 })
	s.CloseConnections()
	if err := <-other.end; websocket.CloseStatus(err) != websocket.StatusGoingAway {
		t.Errorf("stopping: %v", err)
	}
}
