package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"liner/internal/lastfm"
	"liner/internal/listenbrainz"
	"liner/internal/store"
)

// fakeListenBrainz knows the token "right", or whatever token says, and
// refuses songs called "bad".
type fakeListenBrainz struct {
	mu     sync.Mutex
	status int // answers with it instead, when set
	token  string
	posts  []string // listen_type and the titles
	bodies []string
}

func (f *fakeListenBrainz) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	known := r.Header.Get("Authorization") == "Token "+f.token
	if f.status != 0 {
		w.WriteHeader(f.status)
		return
	}
	if r.URL.Path == "/1/validate-token" {
		if known {
			fmt.Fprint(w, `{"code":200,"valid":true,"user_name":"listener"}`)
		} else {
			fmt.Fprint(w, `{"code":200,"message":"Token invalid.","valid":false}`)
		}
		return
	}
	if !known {
		w.WriteHeader(401)
		return
	}
	var body struct {
		Type    string                `json:"listen_type"`
		Payload []listenbrainz.Listen `json:"payload"`
	}
	raw := new(strings.Builder)
	_ = json.NewDecoder(r.Body).Decode(&body)
	_ = json.NewEncoder(raw).Encode(body)
	post := body.Type
	for _, l := range body.Payload {
		if l.Track.Title == "bad" {
			w.WriteHeader(400)
			return
		}
		post += " " + l.Track.Title
	}
	f.posts = append(f.posts, post)
	f.bodies = append(f.bodies, raw.String())
	fmt.Fprint(w, `{"status":"ok"}`)
}

func (f *fakeListenBrainz) sent() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return strings.Join(f.posts, "; ")
}

func TestPlaysAreSentToListenBrainz(t *testing.T) {
	s, r := testServer(t)
	lb := &fakeListenBrainz{token: "right"}
	srv := httptest.NewServer(lb)
	t.Cleanup(srv.Close)
	s.listenBrainz.Base = srv.URL
	r.POST("/stats/events", s.postStatsEvents)
	r.GET("/scrobbling", s.sendScrobbleAccounts)
	r.PUT("/scrobbling/listenbrainz", s.linkListenBrainz)
	r.DELETE("/scrobbling/:service", s.unlinkScrobbling)
	if _, err := store.PutUser(s.db, "admin", "password1", store.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	play := func(id, title string, start time.Time, listened float64) {
		t.Helper()
		body := fmt.Sprintf(`{"plays":[{"id":"play-%s","songId":%q,"startedAt":%q,"endedAt":%q,"listened":%v,"title":%q,"artist":"A","album":"Al","track":2,"duration":200}]}`,
			id, "song-"+id, start.Format(time.RFC3339Nano), start.Add(300*time.Second).Format(time.RFC3339Nano), listened, title)
		if w := do(r, "POST", "/stats/events", body); w.Code != 204 {
			t.Fatalf("post: %d %s", w.Code, w.Body)
		}
	}
	want := func(code int, method, path, body, part string) {
		t.Helper()
		if w := do(r, method, path, body); w.Code != code || !strings.Contains(w.Body.String(), part) {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
	}
	account := func() (a store.ScrobbleAccount) {
		s.db.First(&a)
		return a
	}
	link := func(token string) {
		want(200, "PUT", "/scrobbling/listenbrainz", `{"token":"`+token+`"}`, `"name":"listener"`)
	}

	play("0000", "before", now.Add(-time.Hour), 200) // nobody asked for it
	want(200, "GET", "/scrobbling", "", `"listenbrainz":{}}`)
	want(400, "PUT", "/scrobbling/listenbrainz", `{"token":"wrong"}`, "listenBrainzToken")
	want(400, "PUT", "/scrobbling/listenbrainz", `{"token":"a\nb"}`, "listenBrainzToken")
	lb.status = 503
	want(502, "PUT", "/scrobbling/listenbrainz", `{"token":"right"}`, "listenBrainzUnreachable")
	lb.status = 0
	link("right")
	if w := do(r, "GET", "/scrobbling", ""); strings.Contains(w.Body.String(), "right") {
		t.Fatalf("the token is shown: %s", w.Body)
	}
	s.db.Model(&store.ScrobbleAccount{}).Where("1 = 1").Update("linked_at", now.Add(-30*time.Minute))

	play("0001", "early", now.Add(-40*time.Minute), 200)
	play("0002", "short", now.Add(-20*time.Minute), 99)
	s.db.Create(&store.SongMark{SongID: "song-0003", Kind: store.SongKindAccompaniment})
	play("0003", "karaoke", now.Add(-19*time.Minute), 200)
	play("0004", "one", now.Add(-18*time.Minute), 100)
	play("0004", "one", now.Add(-18*time.Minute), 190) // heard on
	want(200, "GET", "/scrobbling", "", `"waiting":1`)

	ctx := context.Background()
	lb.status = 500
	if err := s.sendWaiting(ctx, account()); err == nil {
		t.Fatal("no error")
	}
	want(200, "GET", "/scrobbling", "", `"waiting":1`)
	lb.status = 0
	if err := s.sendWaiting(ctx, account()); err != nil || lb.sent() != "single one" {
		t.Fatalf("%v %q", err, lb.sent())
	}
	if b := lb.bodies[0]; !strings.Contains(b, fmt.Sprintf(`"listened_at":%d`, now.Add(-18*time.Minute).Unix())) || !strings.Contains(b, `"duration":200`) || !strings.Contains(b, `"release_name":"Al"`) {
		t.Fatal(b)
	}

	// once each, and one that is refused does not hold up the others
	play("0004", "one", now.Add(-18*time.Minute), 200)
	play("0005", "two", now.Add(-17*time.Minute), 200)
	play("0006", "bad", now.Add(-16*time.Minute), 200)
	play("0007", "three", now.Add(-15*time.Minute), 200)
	if err := s.sendWaiting(ctx, account()); err != nil || lb.sent() != "single one; single two; single three" {
		t.Fatalf("%v %q", err, lb.sent())
	}
	want(200, "GET", "/scrobbling", "", `"listenbrainz":{"name":"listener"}}`)

	// the token was changed at ListenBrainz: plays wait for the new one
	lb.token = "newer"
	play("0008", "four", now.Add(-14*time.Minute), 200)
	bg, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() { s.SendScrobbles(bg); close(done) }()
	eventually := func(what string, ok func() bool) {
		t.Helper()
		for range 200 {
			if ok() {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatalf("%s: %q %+v", what, lb.sent(), account())
	}
	eventually("refused", func() bool { return account().Refused })
	want(200, "GET", "/scrobbling", "", `"refused":true,"waiting":1`)
	linked := account().LinkedAt
	link("newer")
	eventually("sent after linking again", func() bool { return strings.HasSuffix(lb.sent(), "; single four") })
	if a := account(); a.Refused || !a.LinkedAt.Equal(linked) {
		t.Fatalf("%+v", a)
	}
	stop()
	<-done

	play("0009", "five", now.Add(-13*time.Minute), 200)
	want(200, "DELETE", "/scrobbling/listenbrainz", "", `"listenbrainz":{}}`)
	var n int64
	if s.db.Model(&store.Scrobble{}).Count(&n); n != 0 {
		t.Fatalf("%d plays kept", n)
	}
}

func TestDeletingAUserForgetsTheirScrobbling(t *testing.T) {
	s, _ := testServer(t)
	for _, u := range []string{"a", "b"} {
		s.db.Create(&store.ScrobbleAccount{UserKey: u, Service: store.ServiceListenBrainz, Name: u})
		s.db.Create(&store.Scrobble{PlayID: "play-" + u, Service: store.ServiceListenBrainz, UserKey: u})
	}
	if err := store.UnlinkScrobbles(s.db, "a", ""); err != nil {
		t.Fatal(err)
	}
	var left []string
	s.db.Model(&store.Scrobble{}).Pluck("user_key", &left)
	if len(left) != 1 || left[0] != "b" {
		t.Fatal(left)
	}
}

// fakeLastFM accepts signed calls of "key" with "secret". Songs called "old"
// and "tomorrow" are ignored, the latter for the day.
type fakeLastFM struct {
	mu      sync.Mutex
	allowed bool
	session string
	posts   []string
	full    bool
}

func (f *fakeLastFM) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	_ = r.ParseForm()
	v := r.PostForm
	sig := v.Get("api_sig")
	v.Del("api_sig")
	v.Del("format")
	switch {
	case v.Get("api_key") != "key" && v.Get("api_key") != "key2":
		w.WriteHeader(403)
		fmt.Fprint(w, `{"error":10,"message":"Invalid API key"}`)
	case sig != lastfm.Sign(v, "secret"):
		w.WriteHeader(403)
		fmt.Fprint(w, `{"error":13,"message":"Invalid method signature supplied"}`)
	case v.Get("method") == "auth.getToken":
		fmt.Fprint(w, `{"token":"tok"}`)
	case v.Get("method") == "auth.getSession" && v.Get("token") != "tok":
		fmt.Fprint(w, `{"error":4,"message":"Invalid token"}`)
	case v.Get("method") == "auth.getSession" && !f.allowed:
		fmt.Fprint(w, `{"error":14,"message":"not authorized"}`)
	case v.Get("method") == "auth.getSession":
		fmt.Fprintf(w, `{"session":{"name":"fan","key":%q,"subscriber":0}}`, f.session)
	case v.Get("sk") != f.session:
		fmt.Fprint(w, `{"error":9,"message":"Invalid session key"}`)
	case v.Get("method") == "track.scrobble":
		var results []string
		for i := 0; v.Has(fmt.Sprintf("track[%d]", i)); i++ {
			title, code := v.Get(fmt.Sprintf("track[%d]", i)), 0
			switch {
			case title == "old":
				code = 3
			case title == "tomorrow" && f.full:
				code = 5
			default:
				f.posts = append(f.posts, title+" "+v.Get(fmt.Sprintf("timestamp[%d]", i)))
			}
			results = append(results, fmt.Sprintf(`{"ignoredMessage":{"code":"%d","#text":""}}`, code))
		}
		list := strings.Join(results, ",")
		if len(results) > 1 {
			list = "[" + list + "]"
		}
		fmt.Fprintf(w, `{"scrobbles":{"scrobble":%s}}`, list)
	}
}

func TestPlaysAreSentToLastFM(t *testing.T) {
	s, r := testServer(t)
	fm := &fakeLastFM{session: "sk1"}
	srv := httptest.NewServer(fm)
	t.Cleanup(srv.Close)
	s.lastFM.Base = srv.URL
	r.POST("/stats/events", s.postStatsEvents)
	r.GET("/scrobbling", s.sendScrobbleAccounts)
	r.POST("/scrobbling/lastfm/token", s.askLastFM)
	r.PUT("/scrobbling/lastfm", s.linkLastFM)
	r.DELETE("/scrobbling/:service", s.unlinkScrobbling)
	r.PUT("/settings/lastfm", s.putLastFMKeys)
	r.DELETE("/settings/lastfm", s.putLastFMKeys)
	if _, err := store.PutUser(s.db, "admin", "password1", store.RoleAdmin); err != nil {
		t.Fatal(err)
	}
	want := func(code int, method, path, body, part string) {
		t.Helper()
		w := do(r, method, path, body)
		if w.Code != code || !strings.Contains(w.Body.String(), part) {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
		if strings.Contains(w.Body.String(), "secret") || strings.Contains(w.Body.String(), "sk1") {
			t.Fatalf("a secret is shown: %s", w.Body)
		}
	}
	now := time.Now().UTC()
	play := func(id, title string, minutes, duration int) {
		t.Helper()
		start := now.Add(-time.Duration(minutes) * time.Minute)
		body := fmt.Sprintf(`{"plays":[{"id":"play-%s","songId":%q,"startedAt":%q,"endedAt":%q,"listened":%d,"title":%q,"artist":"A","duration":%d}]}`,
			id, "song-"+id, start.Format(time.RFC3339Nano), start.Add(300*time.Second).Format(time.RFC3339Nano), duration, title, duration)
		want(204, "POST", "/stats/events", body, "")
	}
	account := func() (a store.ScrobbleAccount) {
		s.db.First(&a, "service = ?", store.ServiceLastFM)
		return a
	}
	const link = `{"token":"tok"}`

	want(200, "GET", "/scrobbling", "", `{"lastfm":{},"listenbrainz":{}}`)
	want(409, "POST", "/scrobbling/lastfm/token", "", "lastfmNoKey")
	want(400, "PUT", "/settings/lastfm", `{"key":"key","secret":"wrong"}`, "lastfmKey")
	want(400, "PUT", "/settings/lastfm", `{"key":"key"}`, "lastfmKey")
	want(200, "PUT", "/settings/lastfm", `{"key":" key ","secret":"secret"}`, `"lastfm":{"ready":true}`)
	want(200, "POST", "/scrobbling/lastfm/token", "", `https://www.last.fm/api/auth/?api_key=key\u0026token=tok`)
	want(400, "PUT", "/scrobbling/lastfm", link, "lastfmNotAllowed")
	want(400, "PUT", "/scrobbling/lastfm", `{"token":"other"}`, "lastfmExpired")
	fm.allowed = true
	want(200, "PUT", "/scrobbling/lastfm", link, `"name":"fan"`)
	s.db.Model(&store.ScrobbleAccount{}).Where("1 = 1").Update("linked_at", now.Add(-50*time.Minute))
	// both services at once, each on its own
	s.db.Create(&store.ScrobbleAccount{UserKey: "admin", Service: store.ServiceListenBrainz, Name: "x", Token: "t", LinkedAt: now.Add(-50 * time.Minute)})

	fm.full = true
	play("0001", "one", 40, 200)
	play("0002", "jingle", 39, 30) // too short for Last.fm
	play("0003", "old", 38, 200)
	play("0004", "tomorrow", 37, 200)
	play("0005", "two", 36, 31)
	at := func(title string, minutes int) string {
		return fmt.Sprintf("%s %d", title, now.Add(-time.Duration(minutes)*time.Minute).Unix())
	}
	sent := at("one", 40) + "; " + at("two", 36)
	ctx := context.Background()
	if err := s.sendWaiting(ctx, account()); err == nil || strings.Join(fm.posts, "; ") != sent {
		t.Fatalf("%v %q", err, fm.posts)
	}
	want(200, "GET", "/scrobbling", "", `"lastfm":{"name":"fan","waiting":1,"ready":true},"listenbrainz":{"name":"x","waiting":5}`)
	fm.full = false
	if err := s.sendWaiting(ctx, account()); err != nil || strings.Join(fm.posts, "; ") != sent+"; "+at("tomorrow", 37) {
		t.Fatalf("%v %q", err, fm.posts)
	}

	// the permission was withdrawn; what waits goes out after linking again
	fm.session = "sk2"
	play("0006", "three", 20, 200)
	if err := s.sendWaiting(ctx, account()); !errors.Is(err, errScrobbleAccount) {
		t.Fatal(err)
	}
	want(200, "PUT", "/scrobbling/lastfm", link, `"waiting":1`)
	if err := s.sendWaiting(ctx, account()); err != nil || len(fm.posts) != 4 {
		t.Fatalf("%v %q", err, fm.posts)
	}

	// without keys nothing is lost; with those of another application one links again
	want(200, "DELETE", "/settings/lastfm", "", `"lastfm":{"name":"fan"}`)
	want(200, "PUT", "/settings/lastfm", `{"key":"key2","secret":"secret"}`, `"name":"fan","refused":true`)
	want(200, "PUT", "/settings/lastfm", `{"key":"key","secret":"secret"}`, `"lastfm":{"name":"fan","ready":true}`)

	want(404, "DELETE", "/scrobbling/other", "", "notFound")
	want(200, "DELETE", "/scrobbling/lastfm", "", `"lastfm":{"ready":true},"listenbrainz":{"name":"x","waiting":6}`)
}
