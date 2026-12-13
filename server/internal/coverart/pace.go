package coverart

import (
	"context"
	"sync"
	"time"
)

// pace spreads requests out: burst at once, then one per every.
type pace struct {
	every time.Duration
	burst int

	mu sync.Mutex
	// next is when the next request would be due with no burst.
	next time.Time
}

// wait returns when the caller may send its request.
func (p *pace) wait(ctx context.Context) error {
	p.mu.Lock()
	now := time.Now()
	if p.next.Before(now) {
		p.next = now
	}
	d := p.next.Sub(now) - time.Duration(p.burst-1)*p.every
	p.next = p.next.Add(p.every)
	p.mu.Unlock()
	if d <= 0 {
		return ctx.Err()
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
