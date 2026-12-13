package api

import (
	"context"
	"log"
	"net/http"
	"net/url"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/artistimg"
	"liner/internal/store"
)

// Deezer answers are kept in Liner's database so picking, re-picking and
// "fetch all" do not ask Deezer again for the same artist or picture.
const (
	artistSearchTTL      = 30 * 24 * time.Hour // a catalogue's photos rarely change
	artistEmptySearchTTL = 3 * 24 * time.Hour  // the artist may appear soon
	remoteImageIdle      = 90 * 24 * time.Hour // pictures unused this long are dropped
	deezerProvider       = "deezer-artist"
)

type cachedCandidates struct {
	Candidates []artistimg.Candidate `json:"candidates"`
}

// artistCandidates is artistImg.Search through the cache. When Deezer cannot
// be reached, an expired answer is better than none.
func (s *Server) artistCandidates(ctx context.Context, name string) ([]artistimg.Candidate, error) {
	var cached cachedCandidates
	at, ok := store.GetSearch(s.db, deezerProvider, name, &cached)
	ttl := artistSearchTTL
	if len(cached.Candidates) == 0 {
		ttl = artistEmptySearchTTL
	}
	if ok && time.Since(at) < ttl {
		return cached.Candidates, nil
	}
	cs, err := s.artistImg.Search(ctx, name)
	if err != nil {
		if ok {
			log.Printf("deezer search %q: %v (using cached answer from %s)", name, err, at.Format(time.DateOnly))
			return cached.Candidates, nil
		}
		return nil, err
	}
	if cs == nil {
		cs = []artistimg.Candidate{}
	}
	if err := store.PutSearch(s.db, deezerProvider, name, cachedCandidates{cs}); err != nil {
		log.Printf("cache deezer search %q: %v", name, err)
	}
	return cs, nil
}

// remotePicture is artistImg.Download through the cache. Only URLs that passed
// Download's host check are ever cached, so a hit needs no new check.
func (s *Server) remotePicture(ctx context.Context, raw string) ([]byte, string, error) {
	if data, mime, err := store.GetImage(s.db, raw); err == nil {
		return data, mime, nil
	}
	data, err := s.artistImg.Download(ctx, raw)
	if err != nil {
		return nil, "", err
	}
	mime := http.DetectContentType(data)
	if err := store.PutImage(s.db, raw, mime, data); err != nil {
		log.Printf("cache picture %s: %v", raw, err)
	}
	return data, mime, nil
}

// remotePictureURL serves a catalogue picture through Liner, so the picker's
// thumbnails come from the cache rather than the catalogue's CDN.
func remotePictureURL(raw string) string {
	return "/api/artist-images/remote?u=" + url.QueryEscape(raw)
}

func (s *Server) serveRemotePicture(c *gin.Context) {
	if !s.settingOn(setArtistImages) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "artist picture lookup is turned off in the settings"})
		return
	}
	data, mime, err := s.remotePicture(c, c.Query("u"))
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	c.Data(http.StatusOK, mime, data)
}

// pruneRemoteCache drops expired searches and long-unused pictures, now and
// then once a day.
func (s *Server) pruneRemoteCache() {
	for {
		now := time.Now().UTC()
		if err := store.PruneRemoteCache(s.db, now.Add(-artistSearchTTL), now.Add(-remoteImageIdle)); err != nil {
			log.Printf("prune remote cache: %v", err)
		}
		time.Sleep(24 * time.Hour)
	}
}
