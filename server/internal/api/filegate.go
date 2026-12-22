package api

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// fileGate keeps Navidrome out of the music files while Liner changes them.
//
// Windows neither replaces nor moves a file that is open, and Navidrome has
// the song that plays open for as long as the player takes to fetch it, which
// for a long song is until it ends. So in the desktop client a change first
// ends the responses that come from music files and holds back new ones. The
// player asks for the rest by itself. A server, where the listeners are
// someone else, does not use it.
type fileGate struct {
	mu   sync.RWMutex // held for writing while files change
	open sync.WaitGroup

	endMu sync.Mutex
	ends  map[*fileUse]struct{}
}

type fileUse struct{ end func() }

// use registers a response that reads music files, waiting for a change to
// finish first. The context ends when the response has to; call done after it.
func (g *fileGate) use(c *gin.Context) (ctx context.Context, done func()) {
	g.mu.RLock()
	defer g.mu.RUnlock()
	ctx, cancel := context.WithCancel(c.Request.Context())
	u := &fileUse{end: func() {
		cancel()
		// it may be waiting for a player that has enough for now
		_ = http.NewResponseController(c.Writer).SetWriteDeadline(time.Now())
	}}
	g.endMu.Lock()
	if g.ends == nil {
		g.ends = map[*fileUse]struct{}{}
	}
	g.ends[u] = struct{}{}
	g.endMu.Unlock()
	g.open.Add(1)
	return ctx, func() {
		cancel()
		g.endMu.Lock()
		delete(g.ends, u)
		g.endMu.Unlock()
		g.open.Done()
	}
}

// change has the files to itself until the returned function is called.
func (g *fileGate) change() (done func()) {
	g.mu.Lock()
	g.endMu.Lock()
	for u := range g.ends {
		u.end()
	}
	g.endMu.Unlock()
	g.open.Wait()
	return g.mu.Unlock
}

// changesFiles is for the requests that write into the music folder.
func (s *Server) changesFiles(c *gin.Context) {
	if s.cfg.Desktop {
		defer s.musicFiles.change()()
	}
	c.Next()
}
