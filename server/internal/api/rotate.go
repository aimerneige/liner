package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/draw"
	"log"
	"net/http"

	"liner/internal/store"
)

// Albums used to keep one picture for both the album cover and the printed
// booklet front, and packaging.coverRotation said how far clockwise to turn it
// for everything but the case. The two are separate pictures now: the one that
// was turned becomes the printed front (KindFront) and an upright copy becomes
// the album cover.

// maxRotatePixels bounds the memory one rotation may take (4 bytes a pixel, twice).
const maxRotatePixels = 50_000_000

var errTooLarge = errors.New("image is too large: 100 megapixels at most")

func validRotation(deg int) bool { return deg == 90 || deg == 180 || deg == 270 }

// coverRotation reads the old setting out of an album's packaging JSON.
func coverRotation(packaging string) int {
	var p struct {
		CoverRotation int `json:"coverRotation"`
	}
	if packaging == "" || json.Unmarshal([]byte(packaging), &p) != nil || !validRotation(p.CoverRotation) {
		return 0
	}
	return p.CoverRotation
}

// withoutCoverRotation is the packaging JSON with the old setting taken out.
func withoutCoverRotation(packaging string) (string, error) {
	var p map[string]json.RawMessage
	if err := json.Unmarshal([]byte(packaging), &p); err != nil {
		return "", err
	}
	delete(p, "coverRotation")
	if len(p) == 0 {
		return "", nil
	}
	out, err := json.Marshal(p)
	return string(out), err
}

// migrateCoverRotation splits every sideways cover into a printed front and an
// upright album cover, then drops the setting. An album whose cover came from
// Navidrome keeps it as it is: there is no picture of Liner's own to turn.
func (s *Server) migrateCoverRotation() {
	var metas []store.AlbumMeta
	if err := s.db.Select("album_id", "packaging").Where("packaging LIKE ?", "%coverRotation%").Find(&metas).Error; err != nil {
		log.Printf("cover rotation migration: %v", err)
		return
	}
	for _, m := range metas {
		if err := s.splitSidewaysCover(m.AlbumID, coverRotation(m.Packaging), m.Packaging); err != nil {
			log.Printf("cover rotation migration, album %s: %v", m.AlbumID, err)
		}
	}
}

func (s *Server) splitSidewaysCover(albumID string, deg int, packaging string) error {
	next, err := withoutCoverRotation(packaging)
	if err != nil {
		return err
	}
	var cover store.Asset
	found := s.db.Where("album_id = ? AND kind = ?", albumID, store.KindCover).Limit(1).Find(&cover).RowsAffected > 0
	var fronts int64
	s.db.Model(&store.Asset{}).Where("album_id = ? AND kind = ?", albumID, store.KindFront).Count(&fronts)
	if !found || deg == 0 || fronts > 0 {
		return s.db.Model(&store.AlbumMeta{}).Where("album_id = ?", albumID).Update("packaging", next).Error
	}
	data, err := s.files.Assets.Read(cover.SHA256)
	if err != nil {
		return err
	}
	turned, _, err := rotateImage(data, deg)
	if err != nil {
		return err
	}
	upright, err := imageAsset(turned)
	if err != nil {
		return err
	}
	upright.AlbumID, upright.Kind, upright.Source = albumID, store.KindCover, cover.Source
	return s.assetTransaction(upright, turned, func(tx *assetTx) error {
		if err := tx.Model(&store.Asset{}).Where("id = ?", cover.ID).Updates(map[string]any{"kind": store.KindFront, "source": ""}).Error; err != nil {
			return err
		}
		if err := tx.Create(upright).Error; err != nil {
			return err
		}
		return tx.Model(&store.AlbumMeta{}).Where("album_id = ?", albumID).Update("packaging", next).Error
	})
}

// rotateImage turns an encoded image clockwise by 90, 180 or 270 degrees.
// Opaque pictures come back as JPEG, ones with transparency as PNG.
func rotateImage(data []byte, deg int) ([]byte, string, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, "", err
	}
	if int64(cfg.Width)*int64(cfg.Height) > maxRotatePixels {
		return nil, "", errTooLarge
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", err
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	src := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(src, src.Bounds(), img, b.Min, draw.Src)

	dw, dh := h, w
	if deg == 180 {
		dw, dh = w, h
	}
	dst := image.NewRGBA(image.Rect(0, 0, dw, dh))
	for y := range h {
		for x := range w {
			var dx, dy int
			switch deg {
			case 90:
				dx, dy = h-1-y, x
			case 180:
				dx, dy = w-1-x, h-1-y
			default: // 270
				dx, dy = y, w-1-x
			}
			si, di := src.PixOffset(x, y), dst.PixOffset(dx, dy)
			copy(dst.Pix[di:di+4], src.Pix[si:si+4])
		}
	}

	out, err := encodeImage(dst)
	return out, http.DetectContentType(out), err
}
