package api

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/image/draw"

	"liner/internal/store"
)

const (
	jpegCoverSize = 512 // unless ?size= says otherwise
	maxJPEGCover  = 2048
)

var errNoCover = errors.New("no cover")

// sendJPEGCover answers with an album's cover as a baseline JPEG at most size
// long: small displays can show little else. asset is the uploaded cover, or
// 0 for Navidrome's with the id art.
func (s *Server) sendJPEGCover(c *gin.Context, asset uint, art string) {
	size := jpegCoverSize
	if v := c.Query("size"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			bad(c, "size must be a number of pixels")
			return
		}
		size = min(n, maxJPEGCover)
	}
	data, err := s.coverData(c, asset, art, size)
	if errors.Is(err, errNoCover) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found", "code": "notFound"})
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	out, err := s.jpegOf(data, size)
	if err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "the picture could not be read", "code": "pictureUnreadable"})
		return
	}
	c.Header("Content-Type", "image/jpeg")
	c.Header("Cache-Control", "private, no-cache")
	c.Header("ETag", fmt.Sprintf(`"%x"`, sha256.Sum256(out)))
	http.ServeContent(c.Writer, c.Request, "", time.Time{}, bytes.NewReader(out))
}

// coverData is the cover's file, or a copy no smaller than size.
func (s *Server) coverData(c *gin.Context, asset uint, art string, size int) ([]byte, error) {
	if asset != 0 {
		var a store.Asset
		if err := s.db.Select("id", "mime", "sha256", "width", "height", "cut").First(&a, asset).Error; err != nil {
			return nil, err
		}
		if p, ok := copyOf(a, assetSize(size), 0, 1000); ok {
			return s.assetCopy(a.SHA256, p)
		}
		return s.files.Assets.Read(a.SHA256)
	}
	res, err := s.sub.Raw(c.Request.Context(), s.creds(), "getCoverArt", url.Values{"id": {art}, "size": {strconv.Itoa(size)}}, nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	// Subsonic reports errors as JSON with HTTP 200
	if res.StatusCode != http.StatusOK || mediaType(res.Header.Get("Content-Type")) == "application/octet-stream" {
		return nil, errNoCover
	}
	return io.ReadAll(io.LimitReader(res.Body, 64<<20))
}

func (s *Server) jpegOf(data []byte, size int) ([]byte, error) {
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	img, release, err := s.decodePicture(data)
	if err != nil {
		return nil, err
	}
	defer release()
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if long := max(w, h); long > size {
		w, h = max(1, w*size/long), max(1, h*size/long)
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(dst, dst.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src) // JPEG has no transparency
	draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Over, nil)
	var out bytes.Buffer
	err = jpeg.Encode(&out, dst, &jpeg.Options{Quality: copyQuality})
	return out.Bytes(), err
}
