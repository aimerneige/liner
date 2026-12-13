package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"strconv"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// Some sleeves are printed sideways: the case has to be turned to read the
// cover. packaging.coverRotation holds how far clockwise (90, 180 or 270) the
// stored picture must be turned to stand upright. Cover URLs then carry
// ?rotate=, so every view gets an upright cover; only the cabinet uses the
// picture as printed (AlbumView.CaseCoverURL).

// maxRotatePixels bounds the memory one rotation may take (4 bytes a pixel, twice).
const maxRotatePixels = 50_000_000

var errTooLarge = errors.New("image is too large to rotate")

func validRotation(deg int) bool { return deg == 90 || deg == 180 || deg == 270 }

// coverRotation reads the setting out of an album's packaging JSON.
func coverRotation(packaging string) int {
	var p struct {
		CoverRotation int `json:"coverRotation"`
	}
	if packaging == "" || json.Unmarshal([]byte(packaging), &p) != nil || !validRotation(p.CoverRotation) {
		return 0
	}
	return p.CoverRotation
}

// rotated adds the rotation to a cover or asset URL that has no query yet.
func rotated(u string, deg int) string {
	if u == "" || deg == 0 {
		return u
	}
	return u + "?rotate=" + strconv.Itoa(deg)
}

// queryRotation is the requested clockwise rotation, 0 when absent or invalid.
func queryRotation(c *gin.Context) int {
	if deg, err := strconv.Atoi(c.Query("rotate")); err == nil && validRotation(deg) {
		return deg
	}
	return 0
}

// uprightSongCovers turns the covers of songs on albums printed sideways. The
// angle belongs to the album's own cover, so an uploaded one replaces the
// picture embedded in the file.
func (s *Server) uprightSongCovers(songs []SongView) {
	seen := map[string]bool{}
	ids := []string{}
	for _, so := range songs {
		if so.AlbumID != "" && !seen[so.AlbumID] {
			seen[so.AlbumID] = true
			ids = append(ids, so.AlbumID)
		}
	}
	if len(ids) == 0 {
		return
	}
	var metas []store.AlbumMeta
	s.db.Select("album_id", "packaging").Where("album_id IN ? AND packaging LIKE ?", ids, "%coverRotation%").Find(&metas)
	turn := map[string]int{}
	ids = ids[:0]
	for _, m := range metas {
		if deg := coverRotation(m.Packaging); deg != 0 {
			turn[m.AlbumID] = deg
			ids = append(ids, m.AlbumID)
		}
	}
	if len(ids) == 0 {
		return
	}
	covers := s.loadExtras(ids).covers
	for i := range songs {
		deg := turn[songs[i].AlbumID]
		if deg == 0 {
			continue
		}
		u := songs[i].CoverURL
		if id := covers[songs[i].AlbumID]; id != 0 {
			u = assetURL(id)
		}
		songs[i].CoverURL = rotated(u, deg)
	}
}

// rotatedCover serves a Navidrome cover turned clockwise by deg.
func (s *Server) rotatedCover(c *gin.Context, q url.Values, deg int, cacheControl string) {
	res, err := s.sub.Raw(c.Request.Context(), s.creds(), "getCoverArt", q, nil)
	if err != nil {
		if c.Request.Context().Err() == nil {
			fail(c, err)
		}
		return
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 64<<20))
	if err != nil {
		if c.Request.Context().Err() == nil {
			fail(c, err)
		}
		return
	}
	out, mime, err := rotateImage(data, deg)
	if err != nil {
		// also covers Subsonic errors, which arrive as JSON/XML with HTTP 200
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "not found"})
		return
	}
	c.Header("Cache-Control", cacheControl)
	c.Data(http.StatusOK, mime, out)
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

	var out bytes.Buffer
	if dst.Opaque() {
		err = jpeg.Encode(&out, dst, &jpeg.Options{Quality: 92})
		return out.Bytes(), "image/jpeg", err
	}
	err = png.Encode(&out, dst)
	return out.Bytes(), "image/png", err
}
