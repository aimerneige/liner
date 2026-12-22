package api

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"io/fs"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/image/draw"
	"gorm.io/gorm"

	"liner/internal/store"
)

// assetTx is a transaction that adds or removes assets.
type assetTx struct {
	*gorm.DB
	dropped []string // hashes of deleted assets
}

func (tx *assetTx) deleteAssets(ids ...uint) error {
	if len(ids) == 0 {
		return nil
	}
	var sums []string
	if err := tx.Model(&store.Asset{}).Where("id IN ?", ids).Pluck("sha256", &sums).Error; err != nil {
		return err
	}
	tx.dropped = append(tx.dropped, sums...)
	return tx.Where("id IN ?", ids).Delete(&store.Asset{}).Error
}

// assetTransaction runs fn in a transaction and keeps the picture files in
// step with it. Every change to assets goes through here. When fn adds a
// picture (a, not nil), its file is written first, so no committed row ever
// lacks its file; fn then creates the row. Files nothing refers to any more
// are deleted afterwards.
func (s *Server) assetTransaction(a *store.Asset, data []byte, fn func(tx *assetTx) error) error {
	// A file may be shared: without the lock one request could delete what
	// another is about to refer to.
	s.assetsMu.Lock()
	defer s.assetsMu.Unlock()
	if a != nil {
		if err := s.files.Assets.Put(a.SHA256, data); err != nil {
			return err
		}
	}
	var dropped []string
	err := s.db.Transaction(func(db *gorm.DB) error {
		tx := &assetTx{DB: db}
		err := fn(tx)
		dropped = tx.dropped
		return err
	})
	if err != nil {
		dropped = nil // nothing was deleted
		if a != nil {
			dropped = []string{a.SHA256} // and nothing added
		}
	}
	for _, sum := range dropped {
		s.removeUnusedPicture(sum)
	}
	return err
}

// removeUnusedPicture deletes a picture no asset has. A failure only leaves a
// file behind.
func (s *Server) removeUnusedPicture(sum string) {
	var n int64
	err := s.db.Model(&store.Asset{}).Where("sha256 = ?", sum).Count(&n).Error
	if err == nil && n > 0 {
		return
	}
	if err == nil {
		err = errors.Join(s.files.Assets.Remove(sum), s.files.Thumbs.RemovePrefix(sum+"-"))
	}
	if err != nil {
		log.Printf("remove picture %s: %v", sum, err)
	}
}

// assetSizes are the sizes copies are made in; a request gets the next larger
// one, so few copies of a picture exist.
var assetSizes = []int{128, 256, 512, 1024, 2048}

// querySize is the copy to serve for ?size=, 0 for the original size.
func querySize(c *gin.Context, width, height int) int {
	want, err := strconv.Atoi(c.Query("size"))
	if err != nil || want <= 0 {
		return 0
	}
	for _, n := range assetSizes {
		if n >= want {
			if n >= max(width, height) {
				return 0 // never enlarged
			}
			return n
		}
	}
	return 0
}

// queryCrop is the part of a picture between two thousandths of its width, for
// ?crop=from-to. The cabinet shows only the spine of an OBI or outer case scan.
// Whole thousandths keep the number of copies small.
func queryCrop(c *gin.Context) (from, to int, ok bool) {
	a, b, found := strings.Cut(c.Query("crop"), "-")
	from, err1 := strconv.Atoi(a)
	to, err2 := strconv.Atoi(b)
	ok = found && err1 == nil && err2 == nil && 0 <= from && from < to && to <= 1000 && to-from < 1000
	return from, to, ok
}

// cropRect is that part in pixels, at least one wide.
func cropRect(b image.Rectangle, from, to int) image.Rectangle {
	x0 := min(b.Dx()*from/1000, b.Dx()-1)
	x1 := max(b.Dx()*to/1000, x0+1)
	return image.Rect(b.Min.X+x0, b.Min.Y, b.Min.X+x1, b.Max.Y)
}

func (s *Server) serveAsset(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		bad(c, "bad id")
		return
	}
	var a store.Asset
	if err := s.db.Select("id", "mime", "sha256", "width", "height").First(&a, id).Error; err != nil {
		fail(c, err)
		return
	}
	name := a.SHA256
	from, to, cropped := queryCrop(c)
	shown := image.Rect(0, 0, a.Width, a.Height)
	if cropped && !shown.Empty() {
		shown = cropRect(shown, from, to)
		name += fmt.Sprintf("-c%d-%d", from, to)
	} else {
		from, to, cropped = 0, 1000, false
	}
	size := querySize(c, shown.Dx(), shown.Dy())
	if size != 0 {
		name += "-s" + strconv.Itoa(size)
	}
	c.Header("ETag", `"`+name+`"`)
	// Asset ids are never reused for different content, so they can be cached forever.
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	if c.GetHeader("If-None-Match") == `"`+name+`"` {
		c.Status(http.StatusNotModified)
		return
	}
	if name != a.SHA256 {
		data, err := s.assetCopy(a.SHA256, name, size, from, to)
		if err == nil {
			// the type is recognised from the data
			http.ServeContent(c.Writer, c.Request, "", time.Time{}, bytes.NewReader(data))
			return
		}
		// the whole picture is no stand-in for a part of it
		if cropped || errors.Is(err, fs.ErrNotExist) {
			s.failPicture(c, a, err)
			return
		}
		log.Printf("resize picture %d: %v (serving the original)", a.ID, err)
	}
	f, err := s.files.Assets.Open(a.SHA256)
	if err != nil {
		s.failPicture(c, a, err)
		return
	}
	defer f.Close()
	c.Header("Content-Type", a.Mime)
	http.ServeContent(c.Writer, c.Request, "", time.Time{}, f)
}

func (s *Server) failPicture(c *gin.Context, a store.Asset, err error) {
	// the error must not be cached like the picture
	c.Writer.Header().Del("ETag")
	c.Header("Cache-Control", "no-store")
	log.Printf("picture %d: %v", a.ID, err)
	if errors.Is(err, fs.ErrNotExist) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "the picture's file is missing", "code": "notFound"})
		return
	}
	c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "the picture could not be read", "code": "pictureUnreadable"})
}

// assetCopy returns the smaller copy called name, making it when it is not in
// the cache. See shrinkImage for the rest.
func (s *Server) assetCopy(sum, name string, size, from, to int) ([]byte, error) {
	if data, err := s.files.Thumbs.Read(name); err == nil {
		return data, nil
	}
	// decoded pictures are large: only a few at a time
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	if data, err := s.files.Thumbs.Read(name); err == nil {
		return data, nil // made while this request waited
	}
	data, err := s.files.Assets.Read(sum)
	if err != nil {
		return nil, err
	}
	if data, err = shrinkImage(data, size, from, to); err != nil {
		return nil, err
	}
	if err := s.files.Thumbs.Put(name, data); err != nil {
		log.Printf("cache picture %s: %v", name, err)
	}
	return data, nil
}

// shrinkImage takes the part of an encoded image between two thousandths of
// its width (0 and 1000: all of it) and scales it so that its longer side is
// size; 0 or a larger size keeps the scale.
func shrinkImage(data []byte, size, from, to int) ([]byte, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if int64(cfg.Width)*int64(cfg.Height) > maxRotatePixels {
		return nil, errTooLarge
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	b := cropRect(img.Bounds(), from, to)
	long := max(b.Dx(), b.Dy())
	if size <= 0 || long <= size {
		if b == img.Bounds() {
			return data, nil
		}
		size = long
	}
	dst := image.NewRGBA(image.Rect(0, 0, max(1, b.Dx()*size/long), max(1, b.Dy()*size/long)))
	draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Src, nil)
	return encodeImage(dst)
}

// encodeImage writes opaque pictures as JPEG, ones with transparency as PNG.
func encodeImage(img *image.RGBA) ([]byte, error) {
	var out bytes.Buffer
	var err error
	if img.Opaque() {
		err = jpeg.Encode(&out, img, &jpeg.Options{Quality: 92})
	} else {
		err = png.Encode(&out, img)
	}
	return out.Bytes(), err
}
