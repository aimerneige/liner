package musicbrainz

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"liner/internal/pace"
)

// A slow job waits before each request, repeated ones too, and holds nobody
// else up.
func TestSlowly(t *testing.T) {
	asked := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if asked++; asked == 1 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write([]byte(`{}`))
	}))
	t.Cleanup(srv.Close)
	c := New(1)
	c.API, c.Pace = srv.URL, &pace.Pace{Burst: 1}
	const id = "00000000-0000-4000-8000-000000000001"
	const gap = 150 * time.Millisecond
	slow := Slowly(context.Background(), &pace.Pace{Every: gap, Burst: 1})

	start := time.Now()
	if _, err := c.Release(slow, id); err != nil || asked != 2 {
		t.Fatalf("asked %d times: %v", asked, err)
	}
	if d := time.Since(start); d < gap {
		t.Errorf("asked again after %v", d)
	}
	start = time.Now()
	if _, err := c.Release(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	if d := time.Since(start); d >= gap {
		t.Errorf("somebody else waited %v", d)
	}
}
