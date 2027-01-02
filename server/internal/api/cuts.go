package api

import (
	"bytes"
	"cmp"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"math"
	"mime/multipart"
	"net/http"
	"slices"
	"strconv"

	"github.com/gin-gonic/gin"
	"golang.org/x/image/draw"
	"golang.org/x/image/math/f64"

	"liner/internal/store"
)

// An uploaded scan is kept as it is, as an original (KindOriginal). A printed
// part made from it has no picture of its own: its asset names the same file
// and says which part of it to use (Asset.Cut). What is shown are compressed
// copies made from the two, which can be made again at any time.

// pictureCut is a part of a picture: the picture is turned clockwise by
// Rotation degrees, then the part taken from the box around it, all measured
// in fractions of that box.
type pictureCut struct {
	Rotation float64 `json:"rotation"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	W        float64 `json:"w"`
	H        float64 `json:"h"`
}

// parseCut reads a cut and brings it into the one form it is stored in, so
// equal cuts are equal texts.
func parseCut(text string) (c pictureCut, canonical string, err error) {
	bad := errors.New("cut must be {rotation, x, y, w, h}, in fractions of the turned picture")
	if json.Unmarshal([]byte(text), &c) != nil {
		return c, "", bad
	}
	const eps = 1e-4
	if c.X < -eps || c.Y < -eps || c.W <= 0 || c.H <= 0 || c.X+c.W > 1+eps || c.Y+c.H > 1+eps || math.Abs(c.Rotation) > 360 {
		return c, "", bad
	}
	round := func(v float64) float64 { return math.Round(v*1e6) / 1e6 }
	c.Rotation = round(math.Mod(c.Rotation+360, 360))
	c.X, c.Y = round(max(0, c.X)), round(max(0, c.Y))
	c.W, c.H = round(min(1-c.X, c.W)), round(min(1-c.Y, c.H))
	if c.W <= 0 || c.H <= 0 {
		return c, "", bad
	}
	out, err := json.Marshal(c)
	return c, string(out), err
}

// cutKey names a cut in the names of its copies.
func cutKey(cut string) string {
	sum := sha256.Sum256([]byte(cut))
	return "r" + hex.EncodeToString(sum[:8])
}

// turn is the sine and cosine of the rotation, exact for quarter turns.
func (c pictureCut) turn() (sin, cos float64) {
	switch c.Rotation {
	case 0:
		return 0, 1
	case 90:
		return 1, 0
	case 180:
		return 0, -1
	case 270:
		return -1, 0
	}
	return math.Sincos(c.Rotation * math.Pi / 180)
}

// box is the size of the box around a turned picture.
func (c pictureCut) box(w, h int) (bw, bh float64) {
	sin, cos := c.turn()
	sin, cos = math.Abs(sin), math.Abs(cos)
	return cos*float64(w) + sin*float64(h), sin*float64(w) + cos*float64(h)
}

// whole: the cut is the picture as it is.
func (c pictureCut) whole() bool {
	return c.Rotation == 0 && c.X == 0 && c.Y == 0 && c.W == 1 && c.H == 1
}

// size is how large the cut is in a picture's own pixels.
func (c pictureCut) size(w, h int) (int, int) {
	bw, bh := c.box(w, h)
	return max(1, int(math.Round(c.W*bw))), max(1, int(math.Round(c.H*bh)))
}

// render makes the cut, its longer side at most long pixels.
func (c pictureCut) render(img image.Image, long int) *image.RGBA {
	b := img.Bounds()
	cw, ch := c.size(b.Dx(), b.Dy())
	scale := min(1, float64(long)/float64(max(cw, ch)))
	dst := image.NewRGBA(image.Rect(0, 0, max(1, int(math.Round(float64(cw)*scale))), max(1, int(math.Round(float64(ch)*scale)))))
	bw, bh := c.box(b.Dx(), b.Dy())
	ax, ay, aw, ah := c.X*bw, c.Y*bh, c.W*bw, c.H*bh
	if c.Rotation == 0 {
		r := image.Rect(int(math.Round(ax)), int(math.Round(ay)), int(math.Round(ax+aw)), int(math.Round(ay+ah)))
		r.Max.X, r.Max.Y = max(r.Max.X, r.Min.X+1), max(r.Max.Y, r.Min.Y+1)
		draw.CatmullRom.Scale(dst, dst.Bounds(), img, r.Add(b.Min).Intersect(b), draw.Src, nil)
		return dst
	}

	// the part of the picture the cut covers: the cut's corners turned back
	sin, cos := c.turn()
	x0, y0, x1, y1 := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, p := range [][2]float64{{ax, ay}, {ax + aw, ay}, {ax, ay + ah}, {ax + aw, ay + ah}} {
		dx, dy := p[0]-bw/2, p[1]-bh/2
		x, y := cos*dx+sin*dy+float64(b.Dx())/2, -sin*dx+cos*dy+float64(b.Dy())/2
		x0, y0, x1, y1 = min(x0, x), min(y0, y), max(x1, x), max(y1, y)
	}
	src := image.Rect(int(math.Floor(x0))-2, int(math.Floor(y0))-2, int(math.Ceil(x1))+2, int(math.Ceil(y1))+2).Add(b.Min).Intersect(b)
	if src.Empty() {
		return dst
	}
	// Shrinking while turning reads very many pixels for each one: shrink first.
	from, at := img, src
	fx, fy := 1.0, 1.0
	if scale < 0.75 {
		small := image.NewRGBA(image.Rect(0, 0, max(1, int(math.Round(float64(src.Dx())*scale))), max(1, int(math.Round(float64(src.Dy())*scale)))))
		draw.CatmullRom.Scale(small, small.Bounds(), img, src, draw.Src, nil)
		from, at = small, small.Bounds()
		fx, fy = float64(src.Dx())/float64(at.Dx()), float64(src.Dy())/float64(at.Dy())
	}
	// from pixel → picture → turned about its middle → cut → dst pixel
	sx, sy := float64(dst.Bounds().Dx())/aw, float64(dst.Bounds().Dy())/ah
	ox := float64(src.Min.X-b.Min.X) - float64(b.Dx())/2 - float64(at.Min.X)*fx
	oy := float64(src.Min.Y-b.Min.Y) - float64(b.Dy())/2 - float64(at.Min.Y)*fy
	draw.CatmullRom.Transform(dst, f64.Aff3{
		sx * cos * fx, -sx * sin * fy, sx * (cos*ox - sin*oy + bw/2 - ax),
		sy * sin * fx, sy * cos * fy, sy * (sin*ox + cos*oy + bh/2 - ay),
	}, from, at, draw.Src, nil)
	return dst
}

// maxCoverPx is plenty for a cover embedded in every song's file.
const maxCoverPx = 2048

// pictureFile is a picture as a file to take away: an uncut one as it is, a
// cut made from the original as JPEG, at most long pixels (0 = all there are).
func (s *Server) pictureFile(sum, cut string, long int) ([]byte, error) {
	if cut == "" {
		return s.files.Assets.Read(sum)
	}
	c, _, err := parseCut(cut)
	if err != nil {
		return nil, err
	}
	img, err := s.renderCut(sum, c, long)
	if err != nil {
		return nil, err
	}
	// corners beside a tilted scan are paper white, not black
	flat := image.NewRGBA(img.Bounds())
	draw.Draw(flat, flat.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), img, image.Point{}, draw.Over)
	var out bytes.Buffer
	err = jpeg.Encode(&out, flat, &jpeg.Options{Quality: 95})
	return out.Bytes(), err
}

func (s *Server) renderCut(sum string, c pictureCut, long int) (*image.RGBA, error) {
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	_, img, release, err := s.openPicture(sum)
	if err != nil {
		return nil, err
	}
	defer release()
	if long <= 0 {
		long = math.MaxInt32
	}
	return c.render(img, long), nil
}

// orientation is how a JPEG says it has to be turned (EXIF, 1 to 8), as
// browsers do before they show it. 1 when it says nothing.
func orientation(data []byte) int {
	if len(data) < 4 || data[0] != 0xff || data[1] != 0xd8 {
		return 1
	}
	for p := 2; p+4 <= len(data) && data[p] == 0xff; {
		marker, n := data[p+1], int(binary.BigEndian.Uint16(data[p+2:]))
		if marker == 0xda || n < 2 || p+2+n > len(data) {
			break
		}
		if seg := data[p+4 : p+2+n]; marker == 0xe1 && bytes.HasPrefix(seg, []byte("Exif\x00\x00")) {
			return tiffOrientation(seg[6:])
		}
		p += 2 + n
	}
	return 1
}

func tiffOrientation(t []byte) int {
	if len(t) < 8 {
		return 1
	}
	var order binary.ByteOrder = binary.LittleEndian
	if t[0] == 'M' {
		order = binary.BigEndian
	}
	at := int64(order.Uint32(t[4:]))
	if at+2 > int64(len(t)) {
		return 1
	}
	n := int64(order.Uint16(t[at:]))
	for i := range n {
		e := at + 2 + i*12
		if e+12 > int64(len(t)) {
			break
		}
		if order.Uint16(t[e:]) == 0x0112 {
			if v := int(order.Uint16(t[e+8:])); v >= 1 && v <= 8 {
				return v
			}
			break
		}
	}
	return 1
}

// oriented turns a decoded picture the way its orientation says.
func oriented(img image.Image, o int) image.Image {
	if o <= 1 || o > 8 {
		return img
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	src, ok := img.(*image.RGBA)
	if !ok || b.Min != (image.Point{}) {
		src = image.NewRGBA(image.Rect(0, 0, w, h))
		draw.Draw(src, src.Bounds(), img, b.Min, draw.Src)
	}
	dw, dh := w, h
	if o >= 5 {
		dw, dh = h, w
	}
	dst := image.NewRGBA(image.Rect(0, 0, dw, dh))
	for y := range h {
		for x := range w {
			dx, dy := x, y
			switch o {
			case 2:
				dx = w - 1 - x
			case 3:
				dx, dy = w-1-x, h-1-y
			case 4:
				dy = h - 1 - y
			case 5:
				dx, dy = y, x
			case 6:
				dx, dy = h-1-y, x
			case 7:
				dx, dy = h-1-y, w-1-x
			case 8:
				dx, dy = y, w-1-x
			}
			si, di := src.PixOffset(x, y), dst.PixOffset(dx, dy)
			copy(dst.Pix[di:di+4], src.Pix[si:si+4])
		}
	}
	return dst
}

// --- originals ---------------------------------------------------------------

type OriginalView struct {
	ID     uint          `json:"id"`
	Name   string        `json:"name"`
	URL    string        `json:"url"`
	Mime   string        `json:"mime"`
	Size   int64         `json:"size"`
	Width  int           `json:"width"`
	Height int           `json:"height"`
	Uses   []OriginalUse `json:"uses"`
	// AI: it is no scan but was made from one by an image model
	AI *store.AIInfo `json:"ai,omitempty"`
	// Restoring: an image model works on it; RestoreError: why it last failed
	Restoring    bool          `json:"restoring,omitempty"`
	RestoreError *restoreError `json:"restoreError,omitempty"`
}

func (s *Server) originalView(a store.Asset, uses []OriginalUse) OriginalView {
	v := OriginalView{ID: a.ID, Name: a.Name, URL: assetURL(a.ID), Mime: a.Mime, Size: a.Size, Width: a.Width, Height: a.Height, Uses: nonNil(uses)}
	if a.Source == store.SourceAI {
		v.AI = &store.AIInfo{}
		_ = json.Unmarshal([]byte(a.SourceInfo), v.AI)
	}
	v.Restoring, v.RestoreError = s.restoring.state(a.ID)
	return v
}

// OriginalUse is a part of the album that is cut from an original.
type OriginalUse struct {
	Kind   string `json:"kind"`
	DiscNo int    `json:"discNo,omitempty"`
	// Page is the number of the page, from 1, in the booklet or in Extra.
	Page  int  `json:"page,omitempty"`
	Extra uint `json:"extra,omitempty"`
}

func (s *Server) originalViews(albumID string) ([]OriginalView, error) {
	var rows, uses []store.Asset
	if err := s.db.Where("album_id = ? AND kind = ?", albumID, store.KindOriginal).Order("id DESC").Find(&rows).Error; err != nil {
		return nil, err
	}
	if err := s.db.Where("album_id = ? AND original_id <> 0", albumID).Order("kind, disc_no, id").Find(&uses).Error; err != nil {
		return nil, err
	}
	var pages []store.BookletPage
	if err := s.db.Select("extra_id", "asset_id").Where("album_id = ?", albumID).Order("extra_id, position, id").Find(&pages).Error; err != nil {
		return nil, err
	}
	pageOf := map[uint]OriginalUse{}
	count := map[uint]int{}
	for _, p := range pages {
		count[p.ExtraID]++
		if p.AssetID != nil {
			pageOf[*p.AssetID] = OriginalUse{Kind: store.KindBooklet, Page: count[p.ExtraID], Extra: p.ExtraID}
		}
	}
	by := map[uint][]OriginalUse{}
	for _, a := range uses {
		u, ok := pageOf[a.ID]
		if !ok {
			u = OriginalUse{Kind: a.Kind, DiscNo: a.DiscNo}
		}
		by[a.OriginalID] = append(by[a.OriginalID], u)
	}
	out := make([]OriginalView, len(rows))
	for i, a := range rows {
		out[i] = s.originalView(a, by[a.ID])
	}
	// what was made from a scan comes right after it
	place := func(o OriginalView) uint {
		if o.AI != nil && o.AI.From != 0 {
			return o.AI.From
		}
		return o.ID
	}
	slices.SortStableFunc(out, func(a, b OriginalView) int {
		if c := cmp.Compare(place(b), place(a)); c != 0 {
			return c
		}
		return cmp.Compare(min(1, a.ID-place(a)), min(1, b.ID-place(b)))
	})
	return out, nil
}

func (s *Server) listOriginals(c *gin.Context) {
	list, err := s.originalViews(c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"originals": list})
}

// readOriginal is the scan a form brings, as an original. False when it is
// answered already.
func (s *Server) readOriginal(c *gin.Context, fh *multipart.FileHeader) (a *store.Asset, data []byte, ok bool) {
	a, data, err := s.readImage(fh)
	if err != nil {
		bad(c, err.Error())
		return nil, nil, false
	}
	if int64(a.Width)*int64(a.Height) > maxPicturePixels {
		c.AbortWithStatusJSON(http.StatusRequestEntityTooLarge, gin.H{"error": errTooLarge.Error(), "code": "pictureTooLarge"})
		return nil, nil, false
	}
	a.Kind, a.Name = store.KindOriginal, c.PostForm("name")
	if a.Name == "" {
		a.Name = fh.Filename
	}
	a.Name = originalName(a.Name)
	return a, data, true
}

// originalName keeps a name to the length there is room for.
func originalName(name string) string {
	if r := []rune(name); len(r) > 200 {
		return string(r[:200])
	}
	return name
}

// uploadOriginal keeps a scan as it is. The same picture uploaded again is the
// one that is there already.
func (s *Server) uploadOriginal(c *gin.Context) {
	fh, err := c.FormFile("file")
	if err != nil {
		bad(c, "file required")
		return
	}
	a, data, ok := s.readOriginal(c, fh)
	if !ok {
		return
	}
	a.AlbumID = c.Param("id")
	s.keepOriginal(c, a, data)
}

// keepOriginal adds an original to its album, unless it is there already, and
// answers with it.
func (s *Server) keepOriginal(c *gin.Context, a *store.Asset, data []byte) {
	err := s.assetTransaction(a, data, func(tx *assetTx) error {
		var same store.Asset
		q := tx.Where("album_id = ? AND kind = ? AND sha256 = ?", a.AlbumID, store.KindOriginal, a.SHA256).Limit(1).Find(&same)
		if q.Error != nil {
			return q.Error
		}
		if q.RowsAffected > 0 {
			*a = same
			return nil
		}
		return tx.Create(a).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, s.originalView(*a, nil))
}

// formPicture is the picture a form brings: a file, or a cut of one of the
// album's originals ("original", "cut"). Nil when there is none; false when it
// is answered already.
func (s *Server) formPicture(c *gin.Context, albumID string) (a *store.Asset, data []byte, ok bool) {
	if id := c.PostForm("original"); id != "" {
		n, err := strconv.ParseUint(id, 10, 64)
		if err != nil {
			bad(c, "bad original")
			return nil, nil, false
		}
		cut, text, err := parseCut(c.PostForm("cut"))
		if err != nil {
			bad(c, err.Error())
			return nil, nil, false
		}
		var o store.Asset
		if err := s.db.First(&o, "id = ? AND album_id = ? AND kind = ?", n, albumID, store.KindOriginal).Error; err != nil {
			fail(c, err)
			return nil, nil, false
		}
		w, h := cut.size(o.Width, o.Height)
		return &store.Asset{OriginalID: o.ID, Cut: text, SHA256: o.SHA256, Mime: "image/jpeg", Width: w, Height: h}, nil, true
	}
	fh, err := c.FormFile("file")
	if err != nil {
		return nil, nil, true
	}
	if a, data, err = s.readImage(fh); err != nil {
		bad(c, err.Error())
		return nil, nil, false
	}
	return a, data, true
}

// createPicture adds the row of a picture, unless the original it is cut from
// was deleted meanwhile.
func (tx *assetTx) createPicture(a *store.Asset) error {
	if a.OriginalID != 0 {
		if err := tx.Select("id").First(&store.Asset{}, "id = ?", a.OriginalID).Error; err != nil {
			return fmt.Errorf("original: %w", err)
		}
	}
	return tx.Create(a).Error
}
