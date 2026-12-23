package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"liner/internal/subsonic"
)

// When the client goes away, reading from Navidrome stops, but a change that
// was asked for is still made.
func TestWorkOfAClientThatLeft(t *testing.T) {
	for _, x := range []struct {
		method, path, body string
		finished           bool
	}{
		{"GET", "/songs/so", "", false},
		{"POST", "/star", `{"id":"so","on":true}`, true},
		{"POST", "/songs/so/scrobble", "", true},
	} {
		t.Run(x.method+x.path, func(t *testing.T) {
			s, r := testServer(t)
			r.GET("/songs/:id", s.getSong)
			r.POST("/star", s.star)
			r.POST("/songs/:id/scrobble", s.scrobble)
			asked, answer := make(chan struct{}), make(chan struct{})
			nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				close(asked)
				<-answer
				w.Header().Set("Content-Type", "application/json")
				w.Write([]byte(`{"subsonic-response":{"status":"ok","song":{"id":"so","title":"a"}}}`))
			}))
			defer nd.Close()
			s.sub = subsonic.New(nd.URL, 0)

			ctx, leave := context.WithCancel(context.Background())
			defer leave()
			w, done := httptest.NewRecorder(), make(chan struct{})
			go func() {
				defer close(done)
				r.ServeHTTP(w, httptest.NewRequestWithContext(ctx, x.method, x.path, strings.NewReader(x.body)))
			}()
			<-asked
			leave()
			if x.finished {
				select {
				case <-done:
					t.Error("gave up on a change")
				case <-time.After(100 * time.Millisecond):
				}
				close(answer)
				<-done
				if w.Code != 204 {
					t.Errorf("%d %s", w.Code, w.Body)
				}
				return
			}
			select {
			case <-done:
			case <-time.After(5 * time.Second):
				t.Error("still waiting for Navidrome")
			}
			close(answer)
			<-done
		})
	}
}
