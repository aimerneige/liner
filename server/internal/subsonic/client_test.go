package subsonic

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestConcurrencyGate(t *testing.T) {
	var inFlight, peak atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := inFlight.Add(1)
		for {
			p := peak.Load()
			if n <= p || peak.CompareAndSwap(p, n) {
				break
			}
		}
		time.Sleep(20 * time.Millisecond)
		inFlight.Add(-1)
		_, _ = w.Write([]byte(`{"subsonic-response":{"status":"ok"}}`))
	}))
	defer srv.Close()

	c := New(srv.URL, 3)
	var wg sync.WaitGroup
	for range 30 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := c.Call(context.Background(), Creds{User: "u"}, "ping", nil, nil); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if p := peak.Load(); p > 3 {
		t.Fatalf("peak in-flight %d, want <= 3", p)
	}

	// Raw frees its slot once headers arrive, even with the body still open.
	res, err := c.Raw(context.Background(), Creds{User: "u"}, "stream", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if n := len(c.gate); n != 0 {
		t.Fatalf("Raw kept %d slots after headers", n)
	}

	// Waiting for a slot honours cancellation.
	for range 3 {
		c.gate <- struct{}{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	if err := c.Call(ctx, Creds{User: "u"}, "ping", nil, nil); err == nil {
		t.Fatal("expected context error while gate is full")
	}
}
