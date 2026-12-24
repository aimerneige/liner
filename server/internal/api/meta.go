package api

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"mime/multipart"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	_ "golang.org/x/image/webp"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/store"
)

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func (s *Server) putAlbumMeta(c *gin.Context) {
	var body struct {
		Title  string `json:"title"`
		Artist string `json:"artist"`
		// absent keeps the date
		ReleaseDate *string `json:"releaseDate"`
		Year        int     `json:"year"`
		Genre       string  `json:"genre"`
		Color       string  `json:"color"`
		Ink         string  `json:"ink"`
		Notes       string  `json:"notes"`
		ObiText     string  `json:"obiText"`
		// absent keeps the album's language
		Language *string `json:"language"`
		// absent keeps the mark
		Digital *bool `json:"digital"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	if body.Language != nil && *body.Language != "" && !store.SongLanguages[*body.Language] {
		bad(c, "language must be zh-Hans, zh-Hant, ja, ko, en or empty")
		return
	}
	for _, col := range []string{body.Color, body.Ink} {
		if col != "" && !hexColor.MatchString(col) {
			bad(c, "colours must be #rrggbb")
			return
		}
	}
	if body.Year != 0 && (body.Year < 1000 || body.Year > 9999) {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "the year must have four digits", "code": "badYear"})
		return
	}
	date := ""
	if body.ReleaseDate != nil && strings.TrimSpace(*body.ReleaseDate) != "" {
		var ok bool
		if date, ok = parseReleaseDate(*body.ReleaseDate); !ok {
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "the release date must be YYYY, YYYY-MM or YYYY-MM-DD", "code": "badReleaseDate"})
			return
		}
	}
	m := store.AlbumMeta{
		AlbumID: c.Param("id"), Title: strings.TrimSpace(body.Title), Artist: strings.TrimSpace(body.Artist),
		ReleaseDate: date, Year: body.Year, Genre: strings.TrimSpace(body.Genre), Color: body.Color, Ink: body.Ink,
		Notes: body.Notes, ObiText: strings.TrimSpace(body.ObiText),
		UpdatedBy: session(c).Username, UpdatedAt: time.Now(),
	}
	// packaging (PUT /packaging) and shelf_order (PUT /shelf/order) have their
	// own endpoints and must survive metadata edits
	cols := []string{"title", "artist", "year", "genre", "color", "ink", "notes", "obi_text", "updated_at", "updated_by"}
	if body.ReleaseDate != nil {
		cols = append(cols, "release_date")
	}
	if body.Language != nil {
		m.Language = *body.Language
		cols = append(cols, "language")
	}
	if body.Digital != nil {
		m.Digital = *body.Digital
		cols = append(cols, "digital")
	}
	err := s.db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "album_id"}},
		DoUpdates: clause.AssignmentColumns(cols),
	}).Create(&m).Error
	if err != nil {
		fail(c, err)
		return
	}
	s.db.First(&m, "album_id = ?", m.AlbumID)
	c.JSON(200, m)
}

// putPackaging stores the packaging settings (OBI, spine width, disc formats,
// generated artwork style) without touching the rest of the album's metadata.
func (s *Server) putPackaging(c *gin.Context) {
	raw, err := c.GetRawData()
	if err != nil {
		bad(c, err.Error())
		return
	}
	packaging, err := normalizePackaging(raw)
	if err != nil {
		bad(c, err.Error())
		return
	}
	m := store.AlbumMeta{AlbumID: c.Param("id"), Packaging: packaging, UpdatedBy: session(c).Username, UpdatedAt: time.Now()}
	err = s.db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "album_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"packaging", "updated_at", "updated_by"}),
	}).Create(&m).Error
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"packaging": json.RawMessage(orNull(packaging))})
}

func orNull(s string) string {
	if s == "" {
		return "null"
	}
	return s
}

const maxPackagingBytes = 32 << 10

// normalizePackaging accepts null/empty or a JSON object of bounded size.
func normalizePackaging(raw json.RawMessage) (string, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return "", nil
	}
	if len(raw) > maxPackagingBytes {
		return "", errors.New("packaging is too large")
	}
	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err != nil {
		return "", errors.New("packaging must be a JSON object")
	}
	b, _ := json.Marshal(obj)
	return string(b), nil
}

// shelfItem is one place in the cabinet: an album (standing or lying flat)
// or a divider.
type shelfItem struct {
	Album   string `json:"album,omitempty"`
	Flat    bool   `json:"flat,omitempty"`
	Divider *struct {
		Label    string `json:"label"`
		NewShelf bool   `json:"newShelf"`
	} `json:"divider,omitempty"`
}

const (
	maxShelfItems = 100000
	maxBoxName    = 100
)

// getShelf returns the cabinet's dividers and box sets; album positions come
// with the albums.
func (s *Server) getShelf(c *gin.Context) {
	dividers := []store.ShelfDivider{}
	if err := s.db.Order("pos, id").Find(&dividers).Error; err != nil {
		fail(c, err)
		return
	}
	boxes, err := store.ShelfBoxes(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	views, err := s.boxViews(boxes)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"dividers": dividers, "boxes": views})
}

// putShelfOrder arranges the cabinet: items in order get positions 0..n-1;
// albums not listed keep their position. With items, the dividers are
// replaced by the ones listed; the older {ids} form leaves them alone and
// stands every listed album up. The albums of a box set are items like any
// other, next to each other; boxes says which ones share a box. Without boxes
// the box sets stay as they are.
func (s *Server) putShelfOrder(c *gin.Context) {
	var body struct {
		IDs   []string          `json:"ids"`
		Items []shelfItem       `json:"items"`
		Boxes *[]store.ShelfBox `json:"boxes"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	withDividers := body.Items != nil
	if !withDividers {
		for _, id := range body.IDs {
			body.Items = append(body.Items, shelfItem{Album: id})
		}
	}
	if len(body.Items) == 0 || len(body.Items) > maxShelfItems {
		bad(c, "items must be a non-empty list")
		return
	}
	seen := map[string]bool{}
	var dividers []store.ShelfDivider
	for i, it := range body.Items {
		if it.Divider != nil {
			label := strings.TrimSpace(it.Divider.Label)
			if it.Album != "" || len([]rune(label)) > 40 {
				bad(c, "a divider has no album and a label of at most 40 characters")
				return
			}
			dividers = append(dividers, store.ShelfDivider{Pos: i, Label: label, NewShelf: it.Divider.NewShelf})
			continue
		}
		if it.Album == "" || len(it.Album) > 64 || seen[it.Album] {
			bad(c, "ids must be unique album ids")
			return
		}
		seen[it.Album] = true
	}
	if body.Boxes != nil {
		for i, b := range *body.Boxes {
			name := strings.TrimSpace(b.Name)
			if len([]rune(name)) > maxBoxName {
				bad(c, fmt.Sprintf("a box has a name of at most %d characters", maxBoxName))
				return
			}
			(*body.Boxes)[i].Name = name
		}
	}
	user := session(c).Username
	err := s.assetTransaction(nil, nil, func(tx *assetTx) error {
		for i, it := range body.Items {
			if it.Album == "" {
				continue
			}
			pos := i
			row := store.AlbumMeta{AlbumID: it.Album, ShelfOrder: &pos, ShelfFlat: it.Flat, UpdatedBy: user, UpdatedAt: time.Now()}
			if err := tx.Clauses(clause.OnConflict{
				Columns:   []clause.Column{{Name: "album_id"}},
				DoUpdates: clause.AssignmentColumns([]string{"shelf_order", "shelf_flat"}),
			}).Create(&row).Error; err != nil {
				return err
			}
		}
		if body.Boxes != nil {
			gone, err := store.ReplaceShelfBoxes(tx.DB, *body.Boxes, seen, user)
			if err != nil {
				return err
			}
			if err := tx.deleteBoxPictures(gone...); err != nil {
				return err
			}
		}
		if !withDividers {
			return nil
		}
		if err := tx.Where("1 = 1").Delete(&store.ShelfDivider{}).Error; err != nil {
			return err
		}
		if len(dividers) == 0 {
			return nil
		}
		return tx.CreateInBatches(dividers, 200).Error
	})
	if errors.Is(err, store.ErrBoxes) {
		bad(c, err.Error())
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}

// readImage validates an uploaded image and returns its bytes and metadata.
func (s *Server) readImage(fh *multipart.FileHeader) (*store.Asset, []byte, error) {
	return readImageMax(fh, s.cfg.MaxUploadMB)
}

func readImageMax(fh *multipart.FileHeader, maxMB int64) (*store.Asset, []byte, error) {
	limit := maxMB << 20
	if fh.Size > limit {
		return nil, nil, fmt.Errorf("image exceeds %d MB", maxMB)
	}
	f, err := fh.Open()
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, nil, err
	}
	if int64(len(data)) > limit {
		return nil, nil, fmt.Errorf("image exceeds %d MB", maxMB)
	}
	a, err := imageAsset(data)
	return a, data, err
}

// imageAsset checks that data is a supported image and describes it.
func imageAsset(data []byte) (*store.Asset, error) {
	mime := http.DetectContentType(data)
	switch mime {
	case "image/jpeg", "image/png", "image/webp", "image/gif":
	default:
		return nil, fmt.Errorf("unsupported image type %s (use JPG, PNG, WebP or GIF)", mime)
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("could not read image: %w", err)
	}
	if orientation(data) >= 5 { // lies on its side
		cfg.Width, cfg.Height = cfg.Height, cfg.Width
	}
	sum := sha256.Sum256(data)
	return &store.Asset{Mime: mime, Size: int64(len(data)), Width: cfg.Width, Height: cfg.Height, SHA256: hex.EncodeToString(sum[:])}, nil
}

// uploadAsset stores cover/back/spine/disc/obi/slipcase artwork, a file or a
// cut of an original, replacing any previous image of the same kind (and disc
// number).
func (s *Server) uploadAsset(c *gin.Context) {
	albumID := c.Param("id")
	kind := c.PostForm("kind")
	if !store.AlbumAssetKinds[kind] {
		bad(c, "kind must be one of cover, front, back, spine, spine_right, back_inside, spine_inside, spine_right_inside, booklet_back, disc, obi, slipcase, slipcase_top, slipcase_bottom")
		return
	}
	disc := 0
	if kind == store.KindDisc {
		disc, _ = strconv.Atoi(c.PostForm("disc"))
		if disc < 1 {
			bad(c, "disc number required")
			return
		}
	}
	if kind == store.KindCover && c.PostForm("original") == "" && c.PostForm("cut") != "" {
		s.uploadCover(c, albumID)
		return
	}
	a, data, ok := s.formPicture(c, albumID)
	if !ok {
		return
	}
	if a == nil {
		bad(c, "file or original required")
		return
	}
	a.AlbumID, a.Kind, a.DiscNo = albumID, kind, disc
	if err := s.saveArtwork(a, data); err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, assetView(*a))
}

// uploadCover stores an album cover: the part "cut" of the picture "file",
// which is kept with the cover, not among the album's scans.
func (s *Server) uploadCover(c *gin.Context, albumID string) {
	cut, text, err := parseCut(c.PostForm("cut"))
	if err != nil {
		bad(c, err.Error())
		return
	}
	fh, err := c.FormFile("file")
	if err != nil {
		bad(c, "file required")
		return
	}
	o, data, ok := s.readOriginal(c, fh)
	if !ok {
		return
	}
	o.AlbumID, o.Kind = albumID, store.KindCoverOriginal
	a := &store.Asset{AlbumID: albumID, Kind: store.KindCover, Cut: text, SHA256: o.SHA256, Mime: "image/jpeg"}
	a.Width, a.Height = cut.size(o.Width, o.Height)
	err = s.assetTransaction(o, data, func(tx *assetTx) error {
		if err := tx.Create(o).Error; err != nil {
			return err
		}
		a.OriginalID = o.ID
		return tx.replaceArtwork(a)
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, assetView(*a))
}

func (s *Server) saveArtwork(a *store.Asset, data []byte) error {
	return s.assetTransaction(a, data, func(tx *assetTx) error { return tx.replaceArtwork(a) })
}

// replaceArtwork adds artwork in place of what there is of its kind.
func (tx *assetTx) replaceArtwork(a *store.Asset) error {
	var old []uint
	q := tx.Model(&store.Asset{}).Where("kind = ?", a.Kind)
	if a.ArtistID != "" {
		q = q.Where("artist_id = ?", a.ArtistID)
	} else {
		q = q.Where("album_id = ? AND disc_no = ?", a.AlbumID, a.DiscNo)
	}
	if err := q.Pluck("id", &old).Error; err != nil {
		return err
	}
	if err := tx.deleteAssets(old...); err != nil {
		return err
	}
	return tx.createPicture(a)
}

func (s *Server) deleteAsset(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		bad(c, "bad id")
		return
	}
	inUse := errors.New("a part of the album is cut from this original")
	err = s.assetTransaction(nil, nil, func(tx *assetTx) error {
		var n int64
		if err := tx.Model(&store.Asset{}).Where("original_id = ?", id).Count(&n).Error; err != nil {
			return err
		}
		if n > 0 {
			return inUse
		}
		// Detach from booklet pages that use it.
		if err := tx.Model(&store.BookletPage{}).Where("asset_id = ?", id).Update("asset_id", nil).Error; err != nil {
			return err
		}
		return tx.deleteAssets(uint(id))
	})
	if errors.Is(err, inUse) {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": err.Error(), "code": "originalInUse"})
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

// --- booklet ---------------------------------------------------------------

// pagesOf answers a change to a page: with the booklet, or with the album's
// extras when the page is one of theirs.
func (s *Server) pagesOf(albumID string, extraID uint) gin.H {
	if extraID != 0 {
		return gin.H{"extras": s.extraViews(albumID)}
	}
	return gin.H{"booklet": s.bookletViews(albumID)}
}

func (s *Server) createBookletPage(c *gin.Context) {
	s.createPage(c, c.Param("id"), 0)
}

func (s *Server) createPage(c *gin.Context, albumID string, extraID uint) {
	page := store.BookletPage{
		AlbumID: albumID,
		ExtraID: extraID,
		Title:   c.PostForm("title"),
		Text:    c.PostForm("text"),
		SongID:  strings.TrimSpace(c.PostForm("songId")),
	}
	asset, data, ok := s.formPicture(c, albumID)
	if !ok {
		return
	}
	if asset != nil {
		asset.AlbumID, asset.Kind = albumID, store.KindBooklet
	} else if strings.TrimSpace(page.Text) == "" && strings.TrimSpace(page.Title) == "" {
		bad(c, "a page needs an image or text")
		return
	}
	err := s.assetTransaction(asset, data, func(tx *assetTx) error {
		var maxPos *int
		tx.Model(&store.BookletPage{}).Where("album_id = ? AND extra_id = ?", albumID, extraID).Select("MAX(position)").Scan(&maxPos)
		page.Position = 0
		if maxPos != nil {
			page.Position = *maxPos + 1
		}
		if p, err := strconv.Atoi(c.PostForm("position")); err == nil && p >= 0 {
			// Insert at position: shift later pages.
			if err := tx.Model(&store.BookletPage{}).Where("album_id = ? AND extra_id = ? AND position >= ?", albumID, extraID, p).
				Update("position", gorm.Expr("position + 1")).Error; err != nil {
				return err
			}
			page.Position = p
		}
		if asset != nil {
			if err := tx.createPicture(asset); err != nil {
				return err
			}
			page.AssetID = &asset.ID
		}
		return tx.Create(&page).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, s.pagesOf(albumID, extraID))
}

// bookletPage finds the page the request names, or answers it. The id is parsed
// first: GORM takes a condition that is no number for SQL.
func (s *Server) bookletPage(c *gin.Context) (page store.BookletPage, ok bool) {
	id, err := strconv.ParseUint(c.Param("pageId"), 10, 64)
	if err != nil {
		bad(c, "bad id")
		return page, false
	}
	if err := s.db.First(&page, "id = ?", id).Error; err != nil {
		fail(c, err)
		return page, false
	}
	return page, true
}

func (s *Server) updateBookletPage(c *gin.Context) {
	page, ok := s.bookletPage(c)
	if !ok {
		return
	}
	if v, ok := c.GetPostForm("title"); ok {
		page.Title = v
	}
	if v, ok := c.GetPostForm("text"); ok {
		page.Text = v
	}
	if v, ok := c.GetPostForm("songId"); ok {
		page.SongID = strings.TrimSpace(v)
	}
	asset, data, ok := s.formPicture(c, page.AlbumID)
	if !ok {
		return
	}
	if asset != nil {
		asset.AlbumID, asset.Kind = page.AlbumID, store.KindBooklet
	}
	removeImage := c.PostForm("removeImage") == "true"
	err := s.assetTransaction(asset, data, func(tx *assetTx) error {
		if (asset != nil || removeImage) && page.AssetID != nil {
			if err := tx.deleteAssets(*page.AssetID); err != nil {
				return err
			}
			page.AssetID = nil
		}
		if asset != nil {
			if err := tx.createPicture(asset); err != nil {
				return err
			}
			page.AssetID = &asset.ID
		}
		return tx.Save(&page).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, s.pagesOf(page.AlbumID, page.ExtraID))
}

func (s *Server) deleteBookletPage(c *gin.Context) {
	page, ok := s.bookletPage(c)
	if !ok {
		return
	}
	err := s.assetTransaction(nil, nil, func(tx *assetTx) error {
		if page.AssetID != nil {
			if err := tx.deleteAssets(*page.AssetID); err != nil {
				return err
			}
		}
		return tx.Delete(&page).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, s.pagesOf(page.AlbumID, page.ExtraID))
}

func (s *Server) reorderBooklet(c *gin.Context) {
	albumID := c.Param("id")
	s.reorder(c, &store.BookletPage{}, albumID, func() gin.H { return s.pagesOf(albumID, 0) })
}

// reorder puts the pages or extras of an album that the request names into
// that order.
func (s *Server) reorder(c *gin.Context, model any, albumID string, answer func() gin.H) {
	var body struct {
		IDs []uint `json:"ids"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	err := s.db.Transaction(func(tx *gorm.DB) error {
		for i, id := range body.IDs {
			if err := tx.Model(model).Where("id = ? AND album_id = ?", id, albumID).Update("position", i).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, answer())
}
