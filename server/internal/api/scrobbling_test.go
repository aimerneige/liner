package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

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
	r.DELETE("/scrobbling/listenbrainz", s.unlinkListenBrainz)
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
	want(200, "GET", "/scrobbling", "", `{"listenbrainz":{}}`)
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
	want(200, "GET", "/scrobbling", "", `{"listenbrainz":{"name":"listener"}}`)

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
	want(200, "DELETE", "/scrobbling/listenbrainz", "", `{"listenbrainz":{}}`)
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
