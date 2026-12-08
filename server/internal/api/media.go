package api

import (
	"net/http"
	"net/url"
	"strconv"
	"strings"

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
	res, err := s.sub.Raw(c.Request.Context(), creds(c), endpoint, params, hdr)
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
	s.proxy(c, "getCoverArt", q, "private, max-age=86400")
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
	etag := `"` + a.SHA256 + `"`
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
	c.Data(http.StatusOK, a.Mime, blob.Data)
}
