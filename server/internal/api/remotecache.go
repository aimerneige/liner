package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// Answers of outside catalogues are kept in Liner's database and cache folder so picking,
// re-picking and "fetch all" do not ask again for the same thing.
const (
	remoteSearchTTL      = 180 * 24 * time.Hour // what a catalogue says rarely changes
	remoteEmptySearchTTL = 3 * 24 * time.Hour   // what is missing may appear soon
	remoteSearchKeep     = 2 * remoteSearchTTL  // expired answers stay this long, for when a catalogue cannot be reached
	remoteImageIdle      = 180 * 24 * time.Hour // pictures unused this long are dropped
)

type cachedCandidates[T any] struct {
	Candidates []T `json:"candidates"`
}

// refetchKey marks a request whose answer must not come from the cache.
type refetchKey struct{}

// allowRefetch lets editors ask with ?refetch=1 for what a catalogue says now.
func (s *Server) allowRefetch(c *gin.Context) {
	if c.Query("refetch") == "1" && s.canEdit(session(c)) {
		c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), refetchKey{}, true))
	}
}

func refetching(ctx context.Context) bool { return ctx.Value(refetchKey{}) == true }

// cachedSearch runs a catalogue search through the cache. When the catalogue
// cannot be reached, an expired answer is better than none, except to somebody
// who asked for a new one: they are told, and the cached answer stays.
func cachedSearch[T any](ctx context.Context, s *Server, provider, query string, search func() ([]T, error)) ([]T, error) {
	var cached cachedCandidates[T]
	at, ok := store.GetSearch(s.db, provider, query, &cached)
	ttl := remoteSearchTTL
	if len(cached.Candidates) == 0 {
		ttl = remoteEmptySearchTTL
	}
	if ok && time.Since(at) < ttl && !refetching(ctx) {
		return cached.Candidates, nil
	}
	cs, err := search()
	if err != nil {
		if ok && !refetching(ctx) {
			log.Printf("%s search %q: %v (using cached answer from %s)", provider, query, err, at.Format(time.DateOnly))
			return cached.Candidates, nil
		}
		return nil, err
	}
	if cs == nil {
		cs = []T{}
	}
	if err := store.PutSearch(s.db, provider, query, cachedCandidates[T]{cs}); err != nil {
		log.Printf("cache %s search %q: %v", provider, query, err)
	}
	return cs, nil
}

// allowedRemotePicture reports whether mime is one of the raster image types
// Liner accepts and forwards from remote catalogues.
func allowedRemotePicture(mime string) bool {
	switch mime {
	case "image/jpeg", "image/png", "image/webp", "image/gif":
		return true
	}
	return false
}

// detectRemotePicture identifies data's image MIME type from its actual bytes,
// rejecting anything outside allowedRemotePicture.
func detectRemotePicture(data []byte) (string, bool) {
	mime := http.DetectContentType(data)
	if !allowedRemotePicture(mime) {
		return "", false
	}
	return mime, true
}

// cachedPicture downloads a picture through the cache. download must refuse
// foreign hosts: only URLs it accepted are ever cached, so a hit needs no new check.
func (s *Server) cachedPicture(ctx context.Context, raw string, download func(context.Context, string) ([]byte, error)) ([]byte, string, error) {
	if data, _, err := store.GetImage(s.db, s.files.Remote, raw); err == nil {
		// an entry from before pictures were checked may be anything: ask again
		if mime, ok := detectRemotePicture(data); ok {
			return data, mime, nil
		}
	}
	data, err := download(ctx, raw)
	if err != nil {
		return nil, "", err
	}
	mime, ok := detectRemotePicture(data)
	if !ok {
		return nil, "", errors.New("not a picture")
	}
	if err := store.PutImage(s.db, s.files.Remote, raw, mime, data); err != nil {
		log.Printf("cache picture %s: %v", raw, err)
	}
	return data, mime, nil
}

// pruneRemoteCache drops long-expired searches and long-unused pictures, now and
// then once a day.
func (s *Server) pruneRemoteCache() {
	for {
		now := time.Now().UTC()
		if err := store.PruneRemoteCache(s.db, s.files.Remote, now.Add(-remoteSearchKeep), now.Add(-remoteImageIdle)); err != nil {
			log.Printf("prune remote cache: %v", err)
		}
		time.Sleep(24 * time.Hour)
	}
}
