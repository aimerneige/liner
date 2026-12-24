package api

import (
	"errors"
	"io/fs"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/webfonts"
)

// webFontStatus lists the lyric fonts that can be downloaded to the server,
// which of them are there, and how a download is going.
func (s *Server) webFontStatus(c *gin.Context) {
	items, job := s.webFonts.Status()
	for i := range items {
		for j, sheet := range items[i].Sheets {
			items[i].Sheets[j] = "/api/webfonts/files/" + sheet
		}
	}
	type jobState struct {
		webfonts.Job
		Error string `json:"error,omitempty"`
	}
	var state *jobState
	if job != nil {
		state = &jobState{*job, webFontError(job.Err)}
	}
	c.Header("Cache-Control", "no-cache")
	c.JSON(http.StatusOK, gin.H{"fonts": items, "job": state})
}

func webFontError(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, webfonts.ErrUnreachable):
		return "webFontUnreachable"
	case errors.Is(err, webfonts.ErrDamaged):
		return "webFontDamaged"
	case isDiskFull(err):
		return "diskFull"
	}
	return "internal"
}

// installWebFonts starts downloading fonts; the client then asks for the status.
func (s *Server) installWebFonts(c *gin.Context) {
	var in struct {
		IDs []string `json:"ids"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "bad request", "code": "badRequest"})
		return
	}
	if err := s.webFonts.Install(in.IDs); err != nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": err.Error(), "code": "notFound"})
		return
	}
	s.webFontStatus(c)
}

func (s *Server) stopWebFonts(c *gin.Context) {
	s.webFonts.Stop()
	s.webFontStatus(c)
}

func (s *Server) removeWebFont(c *gin.Context) {
	switch err := s.webFonts.Remove(c.Param("id")); {
	case errors.Is(err, webfonts.ErrUnknown):
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": err.Error(), "code": "notFound"})
	case errors.Is(err, fs.ErrPermission): // also a file being read, on Windows
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": err.Error(), "code": "fileInUse"})
	case err != nil:
		fail(c, err)
	default:
		s.webFontStatus(c)
	}
}

// serveWebFont sends a downloaded font's stylesheet or one of its files. The
// version is part of the path, so browsers keep them for good.
func (s *Server) serveWebFont(c *gin.Context) {
	file, ok := s.webFonts.File(strings.TrimPrefix(c.Param("path"), "/"))
	if ok {
		st, err := os.Stat(file)
		ok = err == nil && st.Mode().IsRegular()
	}
	if !ok {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "no such font", "code": "notFound"})
		return
	}
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	if strings.HasSuffix(file, ".css") {
		if serveCompressed(c, file) {
			return
		}
		c.Header("Content-Type", "text/css; charset=utf-8")
	} else {
		c.Header("Content-Type", "font/woff2")
	}
	c.File(file)
}
