package api

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"

	"liner/internal/fonts"
)

// listFonts lists the fonts in the server's font folder.
func (s *Server) listFonts(c *gin.Context) {
	faces, err := s.fonts.List()
	if err != nil {
		log.Printf("fonts: %v", err)
	}
	if faces == nil {
		faces = []fonts.Face{}
	}
	c.Header("Cache-Control", "no-cache")
	c.JSON(http.StatusOK, gin.H{"fonts": faces})
}

// serveFont sends a font file. Its id changes with the file, so browsers
// keep it for good; it stays private to Liner's users.
func (s *Server) serveFont(c *gin.Context) {
	face, ok := s.fonts.Open(c.Param("id"))
	if !ok {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "no such font", "code": "notFound"})
		return
	}
	f, err := os.Open(face.Path())
	if err != nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "no such font", "code": "notFound"})
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Content-Type", fonts.ContentType(face.Format))
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	c.Header("ETag", `"`+face.ID+`"`)
	http.ServeContent(c.Writer, c.Request, "", st.ModTime(), f)
}
