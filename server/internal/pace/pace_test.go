package pace

import (
	"context"
	"testing"
	"time"
)

func TestPace(t *testing.T) {
	p := &Pace{Every: 40 * time.Millisecond, Burst: 2}
	start := time.Now()
	for range 4 {
		if err := p.Wait(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if d := time.Since(start); d < 75*time.Millisecond {
		t.Errorf("4 requests in %v", d)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if p.Wait(ctx) == nil {
		t.Error("a cancelled wait must fail")
	}
}
