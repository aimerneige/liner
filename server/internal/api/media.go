package api

import (
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// proxy relays a Navidrome binary endpoint, forwarding conditional and range
// request headers and copying the relevant response headers back.
func (s *Server) proxy(c *gin.Context, endpoint string, params url.Values, cacheControl string) {
	hdr := http.Header{}
	for _, h := range []string{"Range", "If-Range", "If-None-Match", "If-Modified-Since"} {
		if v := c.GetHeader(h); v != "" {
			hdr.Set(h, v)
		}
	}
	res, err := s.sub.Raw(c.Request.Context(), s.creds(), endpoint, params, hdr)
	if err != nil {
		if c.Request.Context().Err() != nil {
			return // client went away
		}
		fail(c, err)
		return
	}
	defer res.Body.Close()

	// Subsonic reports errors as JSON/XML with HTTP 200.
	ct := res.Header.Get("Content-Type")
	if res.StatusCode == http.StatusOK && (strings.HasPrefix(ct, "application/json") || strings.HasPrefix(ct, "text/xml") || strings.HasPrefix(ct, "application/xml")) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}

	h := c.Writer.Header()
	for _, k := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Content-Disposition"} {
		if v := res.Header.Get(k); v != "" {
			h.Set(k, v)
		}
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

func (s *Server) coverArt(c *gin.Context) {
	q := url.Values{"id": {c.Param("id")}}
	if sz, err := strconv.Atoi(c.Query("size")); err == nil && sz > 0 {
		q.Set("size", strconv.Itoa(min(sz, 2000)))
	}
	const cacheControl = "private, max-age=86400"
	if deg := queryRotation(c); deg != 0 {
		s.rotatedCover(c, q, deg, cacheControl)
		return
	}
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

func (s *Server) serveAsset(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		bad(c, "bad id")
		return
	}
	var a store.Asset
	if err := s.db.Select("id", "mime", "sha256").First(&a, id).Error; err != nil {
		fail(c, err)
		return
	}
	deg := queryRotation(c)
	etag := `"` + a.SHA256 + `"`
	if deg != 0 {
		etag = `"` + a.SHA256 + "-r" + strconv.Itoa(deg) + `"`
	}
	c.Header("ETag", etag)
	// Asset ids are never reused for different content, so they can be cached forever.
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	if c.GetHeader("If-None-Match") == etag {
		c.Status(http.StatusNotModified)
		return
	}
	var blob store.AssetBlob
	if err := s.db.First(&blob, "asset_id = ?", id).Error; err != nil {
		fail(c, err)
		return
	}
	if deg != 0 {
		data, mime, err := rotateImage(blob.Data, deg)
		if err != nil {
			fail(c, err)
			return
		}
		c.Data(http.StatusOK, mime, data)
		return
	}
	c.Data(http.StatusOK, a.Mime, blob.Data)
}
