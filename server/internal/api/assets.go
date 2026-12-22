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

	"github.com/deepteams/webp"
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
	if err == nil && a != nil {
		select {
		case s.newPicture <- struct{}{}:
		default: // already told
		}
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

// querySize is the copy to serve for ?size=, 0 for the original.
func querySize(c *gin.Context) int {
	want, err := strconv.Atoi(c.Query("size"))
	if err != nil || want <= 0 {
		return 0
	}
	for _, n := range assetSizes {
		if n >= want {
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
	from, to, cropped := queryCrop(c)
	if !cropped {
		from, to = 0, 1000
	}
	copied, isCopy := copyOf(a, querySize(c), from, to)
	name := a.SHA256
	if isCopy {
		name = copied.name
	}
	c.Header("ETag", `"`+name+`"`)
	// Asset ids are never reused for different content, so they can be cached forever.
	c.Header("Cache-Control", "private, max-age=31536000, immutable")
	if c.GetHeader("If-None-Match") == `"`+name+`"` {
		c.Status(http.StatusNotModified)
		return
	}
	if isCopy {
		data, err := s.assetCopy(a.SHA256, copied)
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

// pictureCopy is a compressed (WebP) copy of an asset or of a part of it.
type pictureCopy struct {
	name string // its file in the cache
	size int    // the longer side
	part image.Rectangle
}

// copyOf is the copy of a, at most size long, of the part between two
// thousandths of its width (0 and 1000: all of it); size 0 keeps the scale.
// False when the original is served instead: asked for, or as good.
func copyOf(a store.Asset, size, from, to int) (pictureCopy, bool) {
	whole := image.Rect(0, 0, a.Width, a.Height)
	if whole.Empty() {
		return pictureCopy{}, false
	}
	p := pictureCopy{name: a.SHA256, part: cropRect(whole, from, to)}
	p.size = max(p.part.Dx(), p.part.Dy())
	shrunk := size > 0 && size < p.size // never enlarged
	if p.part == whole {
		if size == 0 || !shrunk && (a.Mime == "image/webp" || a.Mime == "image/gif") {
			return pictureCopy{}, false
		}
	} else {
		p.name += fmt.Sprintf("-c%d-%d", from, to)
	}
	if shrunk {
		p.size = size
	}
	p.name += fmt.Sprintf("-w%d", p.size)
	return p, true
}

// assetCopy returns a copy of a picture, making it when it is not in the cache.
func (s *Server) assetCopy(sum string, p pictureCopy) ([]byte, error) {
	if data, err := s.files.Thumbs.Read(p.name); err == nil {
		return data, nil
	}
	// decoded pictures are large: only a few at a time
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	if data, err := s.files.Thumbs.Read(p.name); err == nil {
		return data, nil // made while this request waited
	}
	data, err := s.files.Assets.Read(sum)
	if err != nil {
		return nil, err
	}
	img, err := decodeImage(data)
	if err != nil {
		return nil, err
	}
	out, err := makeCopy(data, img, p)
	if err != nil {
		return nil, err
	}
	if err := s.files.Thumbs.Put(p.name, out); err != nil {
		log.Printf("cache picture %s: %v", p.name, err)
	}
	return out, nil
}

func decodeImage(data []byte) (image.Image, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if int64(cfg.Width)*int64(cfg.Height) > maxRotatePixels {
		return nil, errTooLarge
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	return img, err
}

// copyQuality keeps small print clean; the original is there for a closer look.
const copyQuality = 85

// makeCopy makes a copy of the picture img, decoded from data.
func makeCopy(data []byte, img image.Image, p pictureCopy) ([]byte, error) {
	b := img.Bounds()
	part := p.part.Add(b.Min).Intersect(b)
	long := max(part.Dx(), part.Dy())
	same := part == b && long <= p.size
	if !same {
		size := min(p.size, long)
		dst := image.NewRGBA(image.Rect(0, 0, max(1, part.Dx()*size/long), max(1, part.Dy()*size/long)))
		draw.CatmullRom.Scale(dst, dst.Bounds(), img, part, draw.Src, nil)
		img = dst
	}
	var out bytes.Buffer
	if err := webp.Encode(&out, img, &webp.EncoderOptions{Quality: copyQuality, Method: 4}); err != nil {
		return nil, err
	}
	if same && out.Len() >= len(data) {
		return data, nil // compressed well enough already
	}
	return out.Bytes(), nil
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
