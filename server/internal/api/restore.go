package api

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"log"
	"math"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/image/draw"

	"liner/internal/llm"
	"liner/internal/store"
)

// An image model can make a clean picture from a poor scan. The scan stays as it
// is; the result is one more original of the album, with the source SourceAI, and
// every view of it or of a part cut from it says so. It is saved as soon as it
// is there, as it may have cost money, whether or not the page is still open.

// restoring knows the scans image models work on. It is lost on a restart, as
// is the work.
type restoring struct {
	mu   *sync.Mutex
	jobs map[uint]restoreJob // by the id of the scan
	// slots limit how many run at once, for the memory their pictures take
	slots chan struct{}
}

type restoreJob struct {
	running bool
	err     *restoreError
	ended   time.Time
}

type restoreError struct {
	Error string `json:"error"`
	Code  string `json:"code"`
}

// restoreErrorKept is how long a failure is shown.
const restoreErrorKept = time.Hour

func newRestoring() restoring {
	return restoring{mu: &sync.Mutex{}, jobs: map[uint]restoreJob{}, slots: make(chan struct{}, 2)}
}

func (r restoring) state(id uint) (running bool, err *restoreError) {
	r.mu.Lock()
	defer r.mu.Unlock()
	j := r.jobs[id]
	if j.err != nil && time.Since(j.ended) > restoreErrorKept {
		delete(r.jobs, id)
		return false, nil
	}
	return j.running, j.err
}

// start is false when the scan is being worked on already.
func (r restoring) start(id uint) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.jobs[id].running {
		return false
	}
	r.jobs[id] = restoreJob{running: true}
	return true
}

func (r restoring) end(id uint, err *restoreError) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if err == nil {
		delete(r.jobs, id)
		return
	}
	r.jobs[id] = restoreJob{err: err, ended: time.Now()}
}

// madeByAI are the originals among those the pictures are cut from that an
// image model made.
func (s *Server) madeByAI(cuts []store.Asset) map[uint]bool {
	var ids, ai []uint
	for _, a := range cuts {
		if a.OriginalID != 0 {
			ids = append(ids, a.OriginalID)
		}
	}
	out := map[uint]bool{}
	if len(ids) == 0 {
		return out
	}
	s.db.Model(&store.Asset{}).Where("id IN ? AND source = ?", ids, store.SourceAI).Pluck("id", &ai)
	for _, id := range ai {
		out[id] = true
	}
	return out
}

// albumOriginal is the original of the album with this id; false when the request is
// answered already.
func (s *Server) albumOriginal(c *gin.Context, id any) (o store.Asset, ok bool) {
	if err := s.db.First(&o, "id = ? AND album_id = ? AND kind = ?", id, c.Param("id"), store.KindOriginal).Error; err != nil {
		fail(c, err)
		return o, false
	}
	return o, true
}

// restoreOriginal has an image model work on a scan in the background. The list
// of originals tells how it goes.
func (s *Server) restoreOriginal(c *gin.Context) {
	var in struct {
		Model   string `json:"model"` // "" = the default
		Upscale bool   `json:"upscale"`
		Size    int    `json:"size"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || in.Size != 2 && in.Size != 4 {
		bad(c, "size must be 2 or 4")
		return
	}
	o, ok := s.albumOriginal(c, c.Param("original"))
	if !ok {
		return
	}
	if o.Source == store.SourceAI {
		bad(c, "this is no scan: start from the one it was made from")
		return
	}
	cfg, ok := s.modelConfig(c, imageModels, in.Model)
	if !ok {
		return
	}
	if !cfg.Ready() {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "no image model is configured", "code": "imageModelMissing"})
		return
	}
	if in.Upscale && !llm.CanUpscale(cfg) {
		bad(c, "this model cannot only enlarge")
		return
	}
	if s.restoring.start(o.ID) {
		go func() {
			err := s.restore(context.Background(), o, cfg, llm.ImageTask{Upscale: in.Upscale, Size: in.Size})
			if err != nil {
				log.Printf("restore scan %d with %s: %v", o.ID, cfg.Model, err)
			}
			s.restoring.end(o.ID, restoreFailure(err))
		}()
	}
	c.JSON(http.StatusAccepted, gin.H{"ok": true})
}

func restoreFailure(err error) *restoreError {
	var e *llm.Error
	switch {
	case err == nil:
		return nil
	case errors.Is(err, llm.ErrRefused):
		return &restoreError{"the model refused this picture", "pictureRefused"}
	case errors.Is(err, llm.ErrShape):
		return &restoreError{err.Error(), "pictureShape"}
	case errors.Is(err, errNoPicture):
		return &restoreError{err.Error(), "pictureNotMade"}
	case errors.As(err, &e):
		return &restoreError{e.Msg, "llmFailed"}
	case errors.Is(err, fs.ErrNotExist):
		return &restoreError{"the picture's file is missing", "notFound"}
	}
	return &restoreError{"the picture could not be processed", "pictureUnreadable"}
}

var errNoPicture = errors.New("the model returned no usable picture")

func (s *Server) restore(ctx context.Context, o store.Asset, cfg llm.Config, task llm.ImageTask) error {
	s.restoring.slots <- struct{}{}
	defer func() { <-s.restoring.slots }()
	// the largest that gains from it: an enlarged picture has twice the side
	long := 4096
	if task.Upscale {
		long = 2048
	}
	pic, err := s.pictureToSend(o.SHA256, long)
	if err != nil {
		return err
	}
	data, err := s.llmClient.Image(ctx, cfg, pic, task)
	if err != nil {
		return err
	}
	a, err := scanAsset(data)
	if err != nil {
		log.Printf("picture made from scan %d: %v", o.ID, err)
		return errNoPicture
	}
	a.AlbumID, a.Kind, a.Name = o.AlbumID, store.KindOriginal, aiName(o.Name)
	a.Source, a.SourceInfo = store.SourceAI, store.AIInfo{Model: cfg.Model, From: o.ID, Upscaled: task.Upscale}.Text()
	return s.assetTransaction(a, data, func(tx *assetTx) error {
		// the album may have got another id meanwhile
		var now []store.Asset
		if err := tx.Select("album_id").Where("id = ?", o.ID).Find(&now).Error; err != nil {
			return err
		}
		if len(now) > 0 {
			a.AlbumID = now[0].AlbumID
		}
		return tx.Create(a).Error
	})
}

// aiName is what a picture made from a scan is called. "AI" is the same in every
// language, so the name alone tells it from the scan too.
func aiName(scan string) string {
	switch ext := path.Ext(scan); strings.ToLower(ext) {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif":
		scan = strings.TrimSuffix(scan, ext)
	}
	const mark = " (AI)"
	if r := []rune(scan); len(r) > 200-len(mark) {
		scan = string(r[:200-len(mark)])
	}
	return scan + mark
}

// losslessPixels: a picture up to this size is sent as PNG.
const losslessPixels = 2_500_000

// pictureToSend is a scan for a model: at most long pixels, the right way up, on
// white, and without anything else the file holds, like where a photo was taken.
func (s *Server) pictureToSend(sum string, long int) (llm.Picture, error) {
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	_, img, release, err := s.openPicture(sum)
	if err != nil {
		return llm.Picture{}, err
	}
	defer release()
	b := img.Bounds()
	scale := min(1, float64(long)/float64(max(b.Dx(), b.Dy())))
	side := func(n int) int { return max(1, int(math.Round(float64(n)*scale))) }
	dst := image.NewRGBA(image.Rect(0, 0, side(b.Dx()), side(b.Dy())))
	draw.Draw(dst, dst.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	if scale == 1 {
		draw.Draw(dst, dst.Bounds(), img, b.Min, draw.Over)
	} else {
		draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Over, nil)
	}
	pic := llm.Picture{Width: dst.Bounds().Dx(), Height: dst.Bounds().Dy()}
	var out bytes.Buffer
	if pic.Width*pic.Height <= losslessPixels {
		pic.Mime, err = "image/png", png.Encode(&out, dst)
	} else {
		pic.Mime, err = "image/jpeg", jpeg.Encode(&out, dst, &jpeg.Options{Quality: 95})
	}
	pic.Data = out.Bytes()
	return pic, err
}

// sameShape: a cut of one is the same part of the other. Models do not always
// keep the last few pixels.
func sameShape(a, b store.Asset) bool {
	if a.Width <= 0 || a.Height <= 0 || b.Width <= 0 || b.Height <= 0 {
		return false
	}
	return math.Abs(math.Log(float64(a.Width)*float64(b.Height)/(float64(a.Height)*float64(b.Width)))) <= 0.03
}

// swapOriginal has all parts cut from one original cut from another instead, in
// the same place: from a scan to what a model made of it, or back.
func (s *Server) swapOriginal(c *gin.Context) {
	var in struct {
		With uint `json:"with"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || in.With == 0 {
		bad(c, "with required")
		return
	}
	from, ok := s.albumOriginal(c, c.Param("original"))
	if !ok {
		return
	}
	to, ok := s.albumOriginal(c, in.With)
	if !ok {
		return
	}
	if !sameShape(from, to) {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "the two pictures have different proportions", "code": "originalShape"})
		return
	}
	n := 0
	err := s.picturesTransaction(nil, true, func(tx *assetTx) error {
		if err := tx.Select("id").First(&store.Asset{}, "id = ?", to.ID).Error; err != nil {
			return err // deleted meanwhile
		}
		var parts []store.Asset
		if err := tx.Where("original_id = ?", from.ID).Order("id").Find(&parts).Error; err != nil {
			return err
		}
		n = len(parts)
		for _, old := range parts {
			cut, _, err := parseCut(old.Cut)
			if err != nil {
				return err
			}
			// a picture's address is never used for another one, so the part is a new one
			a := old
			a.ID, a.CreatedAt, a.OriginalID, a.SHA256 = 0, time.Time{}, to.ID, to.SHA256
			a.Width, a.Height = cut.size(to.Width, to.Height)
			if err := tx.Create(&a).Error; err != nil {
				return err
			}
			if err := tx.Model(&store.BookletPage{}).Where("asset_id = ?", old.ID).Update("asset_id", a.ID).Error; err != nil {
				return err
			}
			if err := tx.deleteAssets(old.ID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"count": n})
}
