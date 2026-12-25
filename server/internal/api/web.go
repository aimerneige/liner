package api

import (
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

// mountWeb serves the built SPA (if present) with an index.html fallback.
func (s *Server) mountWeb(r *gin.Engine) {
	dir := s.cfg.WebDir
	index := filepath.Join(dir, "index.html")
	if _, err := os.Stat(index); err != nil {
		log.Printf("web client not found at %s (API only; run the Vite dev server or build web/)", dir)
		r.NoRoute(func(c *gin.Context) { c.JSON(404, gin.H{"error": "not found", "code": "notFound"}) })
		return
	}
	abs, _ := filepath.Abs(dir)
	r.NoRoute(func(c *gin.Context) {
		p := c.Request.URL.Path
		if strings.HasPrefix(p, "/api/") || (c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead) {
			c.JSON(404, gin.H{"error": "not found", "code": "notFound"})
			return
		}
		f := filepath.Join(abs, filepath.Clean("/"+p))
		if st, err := os.Stat(f); err == nil && !st.IsDir() && strings.HasPrefix(f, abs) {
			if strings.HasPrefix(p, "/assets/") {
				c.Header("Cache-Control", "public, max-age=31536000, immutable")
				if serveCompressed(c, f) {
					return
				}
			}
			if strings.HasSuffix(p, ".html") || p == "/theme-init.js" || p == "/sw.js" {
				c.Header("Cache-Control", "no-cache") // unhashed: revalidate on each load
			}
			if strings.HasSuffix(p, ".webmanifest") {
				c.Header("Cache-Control", "no-cache")
				c.Header("Content-Type", "application/manifest+json") // not a type every system knows
			}
			c.File(f)
			return
		}
		c.Header("Cache-Control", "no-cache")
		// part of an earlier build, asked for by a page opened before an update:
		// the client's page in its place would pass for a script
		if strings.HasPrefix(p, "/assets/") {
			c.JSON(404, gin.H{"error": "not found", "code": "notFound"})
			return
		}
		c.File(index)
	})
}

// serveCompressed answers with the copy of a file that web/scripts/compress.mjs
// made, if there is one the browser takes.
func serveCompressed(c *gin.Context, file string) bool {
	ctype := mime.TypeByExtension(filepath.Ext(file))
	if ctype == "" {
		return false
	}
	for _, enc := range [...]struct{ name, ext string }{{"br", ".br"}, {"gzip", ".gz"}} {
		f, err := os.Open(file + enc.ext)
		if err != nil {
			continue
		}
		defer f.Close()
		// caches must keep the answers apart, also when this one is plain
		c.Writer.Header().Set("Vary", "Accept-Encoding")
		st, err := f.Stat()
		if err != nil || c.GetHeader("Range") != "" || !accepts(c.GetHeader("Accept-Encoding"), enc.name) {
			continue
		}
		c.Header("Content-Type", ctype)
		c.Header("Content-Encoding", enc.name)
		http.ServeContent(c.Writer, c.Request, "", st.ModTime(), f)
		return true
	}
	return false
}

// accepts tells whether an Accept-Encoding header names an encoding, other
// than to refuse it (q=0).
func accepts(header, encoding string) bool {
	for part := range strings.SplitSeq(header, ",") {
		name, params, _ := strings.Cut(part, ";")
		if !strings.EqualFold(strings.TrimSpace(name), encoding) {
			continue
		}
		q, ok := strings.CutPrefix(strings.ReplaceAll(strings.ToLower(params), " ", ""), "q=")
		if !ok {
			return true
		}
		v, err := strconv.ParseFloat(q, 64)
		return err == nil && v > 0
	}
	return false
}
