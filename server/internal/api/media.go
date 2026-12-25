package api

import (
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// mediaType is the type to relay a cover or song with. Navidrome guesses a
// cover's from its bytes, which come from the music files: a page or an SVG
// among them must not run as part of Liner when its address is opened.
func mediaType(ct string) string {
	t, _, err := mime.ParseMediaType(ct)
	if err == nil && t != "image/svg+xml" {
		if kind, _, _ := strings.Cut(t, "/"); kind == "image" || kind == "audio" || kind == "video" || t == "application/ogg" {
			return ct
		}
	}
	return "application/octet-stream"
}

// proxy relays a Navidrome binary endpoint, forwarding conditional and range
// request headers and copying the relevant response headers back.
func (s *Server) proxy(c *gin.Context, endpoint string, params url.Values, cacheControl string) {
	hdr := http.Header{}
	for _, h := range []string{"Range", "If-Range", "If-None-Match", "If-Modified-Since"} {
		if v := c.GetHeader(h); v != "" {
			hdr.Set(h, v)
		}
	}
	ctx := c.Request.Context()
	if s.cfg.Desktop {
		use, done := s.musicFiles.use(c)
		defer done()
		ctx = use
	}
	res, err := s.sub.Raw(ctx, s.creds(), endpoint, params, hdr)
	if err != nil {
		if ctx.Err() != nil {
			return // client went away, or the file is about to change
		}
		fail(c, err)
		return
	}
	defer res.Body.Close()

	// Subsonic reports errors as JSON/XML with HTTP 200.
	ct := res.Header.Get("Content-Type")
	if res.StatusCode == http.StatusOK && (strings.HasPrefix(ct, "application/json") || strings.HasPrefix(ct, "text/xml") || strings.HasPrefix(ct, "application/xml")) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found", "code": "notFound"})
		return
	}

	h := c.Writer.Header()
	for _, k := range []string{"Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Content-Disposition"} {
		if v := res.Header.Get(k); v != "" {
			h.Set(k, v)
		}
	}
	// a 304 has no body, and its headers would replace those the browser kept
	if res.StatusCode != http.StatusNotModified {
		h.Set("Content-Type", mediaType(ct))
	}
	if cacheControl != "" {
		h.Set("Cache-Control", cacheControl)
	}
	c.Status(res.StatusCode)
	if c.Request.Method == http.MethodHead {
		return
	}
	buf := make([]byte, 64<<10)
	for {
		n, rerr := res.Body.Read(buf)
		if n > 0 {
			if _, werr := c.Writer.Write(buf[:n]); werr != nil {
				return
			}
			c.Writer.Flush()
		}
		if rerr != nil {
			return // io.EOF or upstream error; either way the response is done
		}
	}
}

func (s *Server) coverArt(c *gin.Context) { s.sendCover(c, c.Param("id")) }

// sendCover relays the picture Navidrome has for id.
func (s *Server) sendCover(c *gin.Context, id string) {
	q := url.Values{"id": {id}}
	if sz, err := strconv.Atoi(c.Query("size")); err == nil && sz > 0 {
		q.Set("size", strconv.Itoa(min(sz, 2000)))
	}
	const cacheControl = "private, max-age=86400"
	s.proxy(c, "getCoverArt", q, cacheControl)
}

// transcodePoll is the pause between checks that Navidrome has finished
// writing a transcode it already sent completely.
const transcodePoll = 150 * time.Millisecond

// awaitTranscode returns once Navidrome can serve the transcode by byte range.
// While ffmpeg is still running Navidrome answers "Accept-Ranges: none" and
// ignores Range, so the browser could not seek; after the stream has been read
// to the end it comes from Navidrome's transcoding cache with range support.
// Transcoding runs at hundreds of times real time, so this takes about a
// second, once per song. Errors are left for the real request to report, and
// with the cache disabled playback still works, only without seeking.
func (s *Server) awaitTranscode(c *gin.Context, q url.Values) {
	ctx := c.Request.Context()
	for try := range 4 {
		if try > 0 {
			select {
			case <-time.After(transcodePoll):
			case <-ctx.Done():
				return
			}
		}
		res, err := s.sub.Raw(ctx, s.creds(), "stream", q, http.Header{"Range": {"bytes=0-0"}})
		if err != nil {
			return
		}
		pending := res.StatusCode == http.StatusOK && res.Header.Get("Accept-Ranges") == "none"
		if pending {
			_, err = io.Copy(io.Discard, res.Body)
		}
		res.Body.Close()
		if !pending || err != nil {
			return
		}
	}
}

func (s *Server) stream(c *gin.Context) {
	q := url.Values{"id": {c.Param("id")}}
	if v := c.Query("maxBitRate"); v != "" {
		q.Set("maxBitRate", v)
	}
	if v := c.Query("format"); v != "" {
		q.Set("format", v)
	}
	if v := c.Query("format"); v == "" || v == "raw" {
		q.Set("estimateContentLength", "true")
	} else if c.Request.Method != http.MethodHead {
		s.awaitTranscode(c, q)
		if c.Request.Context().Err() != nil {
			return // client went away
		}
	}
	s.proxy(c, "stream", q, "private, no-transform")
}
