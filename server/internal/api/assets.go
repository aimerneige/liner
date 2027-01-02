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
	"slices"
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
	dropped []droppedPicture // of deleted assets
}

type droppedPicture struct{ SHA256, Cut string }

func (tx *assetTx) deleteAssets(ids ...uint) error {
	if len(ids) == 0 {
		return nil
	}
	var rows []store.Asset
	if err := tx.Select("sha256", "cut", "original_id").Where("id IN ?", ids).Find(&rows).Error; err != nil {
		return err
	}
	// a cover's own file goes with it
	var files []store.Asset
	for _, a := range rows {
		if a.OriginalID == 0 {
			continue
		}
		var o []store.Asset
		if err := tx.Select("id", "sha256").Where("id = ? AND kind = ?", a.OriginalID, store.KindCoverOriginal).Find(&o).Error; err != nil {
			return err
		}
		files = append(files, o...)
	}
	for _, o := range files {
		rows, ids = append(rows, o), append(slices.Clone(ids), o.ID)
	}
	for _, a := range rows {
		tx.dropped = append(tx.dropped, droppedPicture{a.SHA256, a.Cut})
	}
	return tx.Where("id IN ?", ids).Delete(&store.Asset{}).Error
}

// assetTransaction runs fn in a transaction and keeps the picture files in
// step with it. Every change to assets goes through here. When fn adds a
// picture (a, not nil), its file is written first, so no committed row ever
// lacks its file; fn then creates the row. A cut (data is nil) has its
// original's file. Files nothing refers to any more
// are deleted afterwards.
func (s *Server) assetTransaction(a *store.Asset, data []byte, fn func(tx *assetTx) error) error {
	var files []newPicture
	if data != nil {
		files = []newPicture{{a.SHA256, func() ([]byte, error) { return data, nil }}}
	}
	return s.picturesTransaction(files, a != nil, fn)
}

// newPicture is a file to add. It is read only when its turn comes, since many
// scans together are too large to keep in memory.
type newPicture struct {
	SHA256 string
	read   func() ([]byte, error)
}

// picturesTransaction is assetTransaction for any number of files. added tells
// that fn adds pictures, cuts included.
func (s *Server) picturesTransaction(files []newPicture, added bool, fn func(tx *assetTx) error) error {
	// A file may be shared: without the lock one request could delete what
	// another is about to refer to.
	s.assetsMu.Lock()
	defer s.assetsMu.Unlock()
	for i, f := range files {
		data, err := f.read()
		if err == nil {
			err = s.files.Assets.Put(f.SHA256, data)
		}
		if err != nil {
			for _, f := range files[:i] {
				s.removeUnusedPicture(f.SHA256, "")
			}
			return err
		}
	}
	var dropped []droppedPicture
	err := s.db.Transaction(func(db *gorm.DB) error {
		tx := &assetTx{DB: db}
		err := fn(tx)
		dropped = tx.dropped
		return err
	})
	if err != nil {
		dropped = nil // nothing was deleted
		for _, f := range files {
			dropped = append(dropped, droppedPicture{f.SHA256, ""}) // and nothing added
		}
	}
	for _, p := range dropped {
		s.removeUnusedPicture(p.SHA256, p.Cut)
	}
	if err == nil && added {
		select {
		case s.newPicture <- struct{}{}:
		default: // already told
		}
	}
	return err
}

// removeUnusedPicture deletes a picture no asset has, or just the copies of a
// cut of it that none has. A failure only leaves a file behind.
func (s *Server) removeUnusedPicture(sum, cut string) {
	var n int64
	err := s.db.Model(&store.Asset{}).Where("sha256 = ?", sum).Count(&n).Error
	if err == nil && n > 0 {
		if cut == "" {
			return
		}
		if err = s.db.Model(&store.Asset{}).Where("sha256 = ? AND cut = ?", sum, cut).Count(&n).Error; err == nil && n == 0 {
			err = s.files.Thumbs.RemovePrefix(sum + "-" + cutKey(cut) + "-")
		}
		if err != nil {
			log.Printf("remove copies of picture %s: %v", sum, err)
		}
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
	return assetSize(want)
}

// assetSize is the smallest size copies come in that is no less than want, 0
// for the full size.
func assetSize(want int) int {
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
	// Asset ids are never reused for different content, so they can be cached forever.
	s.sendAsset(c, uint(id), "private, max-age=31536000, immutable")
}

func (s *Server) sendAsset(c *gin.Context, id uint, cacheControl string) {
	var a store.Asset
	if err := s.db.Select("id", "mime", "sha256", "width", "height", "cut").First(&a, id).Error; err != nil {
		fail(c, err)
		return
	}
	if a.Cut != "" && c.Query("exact") != "" {
		s.serveExactCut(c, a, cacheControl)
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
	c.Header("Cache-Control", cacheControl)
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
		if cropped || a.Cut != "" || errors.Is(err, fs.ErrNotExist) {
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

// serveExactCut serves a cut without loss and at the original's resolution, to
// put pictures together from and for cases shown with their originals. One that
// is all of the original is that file. Only the browser keeps it.
func (s *Server) serveExactCut(c *gin.Context, a store.Asset, cacheControl string) {
	cut, _, err := parseCut(a.Cut)
	if err != nil {
		s.failPicture(c, a, err)
		return
	}
	tag := `"` + a.SHA256 + "-" + cutKey(a.Cut) + `-exact"`
	c.Header("ETag", tag)
	c.Header("Cache-Control", cacheControl)
	if c.GetHeader("If-None-Match") == tag {
		c.Status(http.StatusNotModified)
		return
	}
	var data []byte
	if cut.whole() {
		data, err = s.files.Assets.Read(a.SHA256)
	} else {
		data, err = s.exactCut(a.SHA256, cut)
	}
	if err != nil {
		s.failPicture(c, a, err)
		return
	}
	// the type is recognised from the data
	http.ServeContent(c.Writer, c.Request, "", time.Time{}, bytes.NewReader(data))
}

// exactCut is a cut as PNG. It is made before any of it is sent: a slow
// connection would hold the picture, many times as large, in memory.
func (s *Server) exactCut(sum string, cut pictureCut) ([]byte, error) {
	img, err := s.renderCut(sum, cut, 0)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	err = (&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(&out, img)
	return out.Bytes(), err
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
	// part of whole, which is the picture or, with a cut, that cut of it
	part, whole image.Rectangle
	cut         *pictureCut
}

// maxCutCopy is the largest copy of a cut. The original itself is only served
// under its own address, which the page of the album's originals opens.
const maxCutCopy = 4096

// copyOf is the copy of a, at most size long, of the part between two
// thousandths of its width (0 and 1000: all of it); size 0 keeps the scale.
// False when the original is served instead: asked for, or as good.
func copyOf(a store.Asset, size, from, to int) (pictureCopy, bool) {
	whole := image.Rect(0, 0, a.Width, a.Height)
	if whole.Empty() {
		return pictureCopy{}, false
	}
	p := pictureCopy{name: a.SHA256, part: cropRect(whole, from, to), whole: whole}
	p.size = max(p.part.Dx(), p.part.Dy())
	if a.Cut != "" {
		cut, _, err := parseCut(a.Cut)
		if err != nil {
			return pictureCopy{}, false
		}
		p.cut = &cut
		p.name += "-" + cutKey(a.Cut)
		if size == 0 {
			size = maxCutCopy
		}
	}
	shrunk := size > 0 && size < p.size // never enlarged
	if p.part == whole {
		if p.cut == nil && (size == 0 || !shrunk && (a.Mime == "image/webp" || a.Mime == "image/gif")) {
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
	data, img, release, err := s.openPicture(sum)
	if err != nil {
		return nil, err
	}
	defer release()
	out, err := makeCopy(data, img, p)
	if err != nil {
		return nil, err
	}
	if err := s.files.Thumbs.Put(p.name, out); err != nil {
		log.Printf("cache picture %s: %v", p.name, err)
	}
	return out, nil
}

const (
	// maxPicturePixels bounds the memory a decoded picture takes: a 600 dpi
	// scan of an A3 sheet has 70 million.
	maxPicturePixels = 100_000_000
	// Pictures larger than largePixels are decoded one at a time.
	largePixels = 25_000_000
)

// openPicture reads and decodes a picture, the way up it is to be seen. The
// caller holds a place in s.resizing, and calls release when done with it.
func (s *Server) openPicture(sum string) (data []byte, img image.Image, release func(), err error) {
	if data, err = s.files.Assets.Read(sum); err != nil {
		return nil, nil, nil, err
	}
	img, release, err = s.decodePicture(data)
	return data, img, release, err
}

// decodePicture is openPicture for a picture that is read already.
func (s *Server) decodePicture(data []byte) (img image.Image, release func(), err error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, nil, err
	}
	n := int64(cfg.Width) * int64(cfg.Height)
	if n > maxPicturePixels {
		return nil, nil, errTooLarge
	}
	release = func() {}
	if n > largePixels {
		s.largePicture.Lock()
		release = s.largePicture.Unlock
	}
	if img, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		release()
		return nil, nil, err
	}
	return oriented(img, orientation(data)), release, nil
}

// copyQuality keeps small print clean; the original is there for a closer look.
const copyQuality = 85

// makeCopy makes a copy of the picture img, decoded from data. One turned by
// its orientation stays so: the copies have none.
func makeCopy(data []byte, img image.Image, p pictureCopy) ([]byte, error) {
	part := p.part
	if p.cut != nil {
		// no larger than this part of it is needed
		long, of := max(p.whole.Dx(), p.whole.Dy()), max(part.Dx(), part.Dy())
		img = p.cut.render(img, min(long, (min(p.size, of)*long+of-1)/of))
		w, h := img.Bounds().Dx(), img.Bounds().Dy()
		x0 := min(part.Min.X*w/p.whole.Dx(), w-1)
		part = image.Rect(x0, 0, max(x0+1, part.Max.X*w/p.whole.Dx()), h)
	}
	b := img.Bounds()
	if p.part == p.whole {
		part = b // whatever size the database has
	}
	part = part.Add(b.Min).Intersect(b)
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
	if same && p.cut == nil && out.Len() >= len(data) {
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
