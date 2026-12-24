package api

import (
	"context"
	"net/http"
	"net/url"

	"github.com/gin-gonic/gin"

	"liner/internal/artistimg"
)

const deezerProvider = "deezer-artist"

// artistCandidates is artistImg.Search through the cache.
func (s *Server) artistCandidates(ctx context.Context, name string) ([]artistimg.Candidate, error) {
	return cachedSearch(ctx, s, deezerProvider, name, func() ([]artistimg.Candidate, error) { return s.artistImg.Search(ctx, name) })
}

// remotePicture is artistImg.Download through the cache.
func (s *Server) remotePicture(ctx context.Context, raw string) ([]byte, string, error) {
	return s.cachedPicture(ctx, raw, s.artistImg.Download)
}

// remotePictureURL serves a catalogue picture through Liner, so the picker's
// thumbnails come from the cache rather than the catalogue's CDN.
func remotePictureURL(raw string) string {
	return "/api/artist-images/remote?u=" + url.QueryEscape(raw)
}

func (s *Server) serveRemotePicture(c *gin.Context) {
	if !s.settingOn(setArtistImages) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "artist picture lookup is turned off in the settings", "code": "artistLookupOff"})
		return
	}
	data, mime, err := s.remotePicture(work(c), c.Query("u"))
	writeRemotePicture(c, data, mime, err)
}

func writeRemotePicture(c *gin.Context, data []byte, mime string, err error) {
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	// Last gate before serving remote bytes under Liner's origin: reject anything
	// whose actual bytes or reported type are outside the allowed raster formats.
	detected, ok := detectRemotePicture(data)
	if !ok || !allowedRemotePicture(mime) {
		c.JSON(http.StatusBadGateway, gin.H{"error": "not a picture"})
		return
	}
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	c.Data(http.StatusOK, detected, data)
}
