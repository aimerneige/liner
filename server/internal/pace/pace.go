// Package pace keeps requests to outside services within their limits.
package pace

import (
	"context"
	"sync"
	"time"
)

// Pace spreads requests out: Burst at once, then one per Every.
type Pace struct {
	Every time.Duration
	Burst int

	mu sync.Mutex
	// next is when the next request would be due with no burst.
	next time.Time
}

// Wait returns when the caller may send its request.
func (p *Pace) Wait(ctx context.Context) error {
	p.mu.Lock()
	now := time.Now()
	if p.next.Before(now) {
		p.next = now
	}
	d := p.next.Sub(now) - time.Duration(p.Burst-1)*p.Every
	p.next = p.next.Add(p.Every)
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
