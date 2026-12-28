package api

import (
	"cmp"
	"context"
	"errors"
	"math/rand/v2"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// The records themselves: which albums are owned as a disc and how they came
// home, and the list of those still wanted. Everybody sees which albums are
// owned and what is wanted; what a disc cost and where it is kept is told to
// editors only. An administrator may turn all of it off, which hides what is
// there and deletes nothing.

// byPurchase lists the albums by the day their disc was bought.
const byPurchase = "byPurchase"

var (
	rePrice    = regexp.MustCompile(`^\d{1,12}(\.\d{1,4})?$`)
	reCurrency = regexp.MustCompile(`^[A-Z]{3}$`)
)

var errPurchaseDate, errPrice = errors.New("the date must be YYYY, YYYY-MM or YYYY-MM-DD"),
	errors.New("the price must be a number, with a currency of three letters")

func (s *Server) requireCollection(c *gin.Context) {
	if !s.settingOn(setCollection) {
		c.AbortWithStatusJSON(http.StatusNotImplemented, gin.H{"error": "the physical collection is turned off in the settings", "code": "collectionOff"})
	}
}

// tidyCopy checks what was typed about a disc.
func tidyCopy(in store.OwnedCopy) (store.OwnedCopy, error) {
	c := store.OwnedCopy{
		Price:    strings.Replace(strings.TrimSpace(in.Price), ",", ".", 1),
		Currency: strings.ToUpper(strings.TrimSpace(in.Currency)),
		Shop:     clip(in.Shop, 200), Condition: clip(in.Condition, 100), Location: clip(in.Location, 200), Note: clip(in.Note, 5000),
	}
	if strings.TrimSpace(in.Purchased) != "" {
		var ok bool
		if c.Purchased, ok = parseReleaseDate(in.Purchased); !ok {
			return c, errPurchaseDate
		}
	}
	if c.Price == "" {
		c.Currency = ""
	} else if !rePrice.MatchString(c.Price) || c.Currency != "" && !reCurrency.MatchString(c.Currency) {
		return c, errPrice
	}
	return c, nil
}

func badCopy(c *gin.Context, err error) {
	code := "badPrice"
	if errors.Is(err, errPurchaseDate) {
		code = "badPurchaseDate"
	}
	c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": code})
}

func saveCopy(tx *gorm.DB, album, user string, copy *store.OwnedCopy) error {
	m := store.AlbumMeta{AlbumID: album, Copy: copy, UpdatedBy: user, UpdatedAt: time.Now()}
	return tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "album_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"owned_copy", "updated_at", "updated_by"}),
	}).Create(&m).Error
}

// putCopy says that the album is owned as a disc, and what is known of it.
func (s *Server) putCopy(c *gin.Context) {
	var body store.OwnedCopy
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	copy, err := tidyCopy(body)
	if err != nil {
		badCopy(c, err)
		return
	}
	if err := saveCopy(s.db, c.Param("id"), session(c).Username, &copy); err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, copy)
}

func (s *Server) deleteCopy(c *gin.Context) {
	err := s.db.Model(&store.AlbumMeta{}).Where("album_id = ?", c.Param("id")).
		Updates(map[string]any{"owned_copy": nil, "updated_at": time.Now(), "updated_by": session(c).Username}).Error
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

// ownedCopies are the discs by their album.
func (s *Server) ownedCopies() (map[string]*store.OwnedCopy, error) {
	var rows []store.AlbumMeta
	err := s.db.Select("album_id", "owned_copy").Where("owned_copy IS NOT NULL AND owned_copy <> ''").Find(&rows).Error
	out := make(map[string]*store.OwnedCopy, len(rows))
	for _, m := range rows {
		if m.Copy != nil {
			out[m.AlbumID] = m.Copy
		}
	}
	return out, err
}

// albumsByPurchase are all albums by the day they were bought, those without
// one last.
func (s *Server) albumsByPurchase(ctx context.Context, order string) ([]subsonic.Album, error) {
	all, err := s.allAlbums(ctx, "alphabeticalByName", nil)
	if err != nil {
		return nil, err
	}
	copies, err := s.ownedCopies()
	if err != nil {
		return nil, err
	}
	bought := func(a subsonic.Album) string {
		if c := copies[a.ID]; c != nil {
			return c.Purchased
		}
		return ""
	}
	slices.SortStableFunc(all, func(a, b subsonic.Album) int { return compareReleaseDates(bought(a), bought(b), order == "desc") })
	return all, nil
}

// ownedAlbums is a page of a list with only the albums owned as a disc.
func (s *Server) ownedAlbums(ctx context.Context, typ, order string, size, offset int, extra url.Values) ([]subsonic.Album, error) {
	return s.wholeList("owned\x00"+typ+"\x00"+order+"\x00"+extra.Encode(), size, offset, func() (all []subsonic.Album, err error) {
		switch typ {
		case byPurchase:
			all, err = s.albumsByPurchase(ctx, order)
		case byReleaseDate, byYear:
			all, err = s.allByDate(ctx, typ, order)
		case "random":
			all, err = s.allAlbums(ctx, "alphabeticalByName", nil)
			rand.Shuffle(len(all), func(i, j int) { all[i], all[j] = all[j], all[i] })
		default:
			all, err = s.allAlbums(ctx, typ, extra)
			if order != listOrder(typ) {
				slices.Reverse(all)
			}
		}
		if err != nil {
			return nil, err
		}
		copies, err := s.ownedCopies()
		return slices.DeleteFunc(all, func(a subsonic.Album) bool { return copies[a.ID] == nil }), err
	})
}

// --- the records wanted ------------------------------------------------------

const maxWishes = 5000

func (s *Server) listWishes(c *gin.Context) {
	list := []store.Wish{}
	if err := s.db.Where("awaiting = ?", false).Order("id DESC").Find(&list).Error; err != nil {
		fail(c, err)
		return
	}
	if !s.canEdit(session(c)) {
		for i := range list {
			list[i].Note = ""
		}
	}
	c.JSON(200, gin.H{"wishes": list})
}

// wishReleases searches MusicBrainz by words, a catalogue number or a barcode.
func (s *Server) wishReleases(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	text := strings.TrimSpace(c.Query("q"))
	if text == "" || len(text) > 500 {
		bad(c, "q must be 1 to 500 characters")
		return
	}
	var partial []musicbrainz.Candidate
	cs, err := cachedSearch(work(c), s, "mb-wish", text, func() (_ []musicbrainz.Candidate, err error) {
		partial, err = s.releases.Find(work(c), musicbrainz.Album{}, text)
		return partial, err
	})
	if err != nil && len(partial) > 0 {
		cs, err = partial, nil // good enough to pick from
	}
	if err != nil {
		releaseFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"candidates": cs})
}

var errWished = errors.New("this release is on the list already")

func (s *Server) createWish(c *gin.Context) {
	var body store.Wish
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	var w store.Wish
	if body.ReleaseID != "" {
		var ok bool
		if w, ok = s.releaseWish(c, body.ReleaseID); !ok {
			return
		}
		w.Note = clip(body.Note, 5000)
	} else if !typedWish(c, &w, body) {
		return
	}
	w.CreatedBy = session(c).Username
	old, err := s.addWish(&w)
	if err == nil && old != nil {
		if !old.Awaiting {
			c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": errWished.Error(), "code": "wishExists"})
			return
		}
		// its files can be uploaded from the list of those wanted as well
		w, w.Awaiting = *old, false
		err = s.db.Model(&w).Update("awaiting", false).Error
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, w)
}

// releaseWish describes a MusicBrainz release, or answers.
func (s *Server) releaseWish(c *gin.Context, id string) (w store.Wish, ok bool) {
	if !musicbrainz.IsID(id) {
		bad(c, "releaseId must be a MusicBrainz release id")
		return w, false
	}
	if !s.releasesOn(c) {
		return w, false
	}
	r, err := s.release(work(c), id)
	if err != nil {
		releaseFailed(c, err)
		return w, false
	}
	var formats []string
	for _, m := range r.Media {
		if m.Format != "" && !slices.Contains(formats, m.Format) {
			formats = append(formats, m.Format)
		}
	}
	w.ReleaseID, w.Title, w.Artist = r.ID, clip(r.Title, 512), clip(r.Artist, 512)
	w.Date, w.Country, w.CatalogNo = clip(r.Date, 10), clip(r.Country, 16), clip(strings.Join(r.CatalogNo, ", "), 191)
	w.Barcode, w.Format = clip(r.Barcode, 64), clip(strings.Join(formats, " + "), 191)
	return w, true
}

// addWish saves w, unless there is one of the same release: that is returned.
func (s *Server) addWish(w *store.Wish) (old *store.Wish, err error) {
	err = s.db.Transaction(func(tx *gorm.DB) error {
		if w.ReleaseID != "" {
			var same []store.Wish
			if err := tx.Where("release_id = ?", w.ReleaseID).Limit(1).Find(&same).Error; err != nil {
				return err
			}
			if len(same) > 0 {
				old = &same[0]
				return nil
			}
		}
		var all int64
		if err := tx.Model(&store.Wish{}).Count(&all).Error; err != nil {
			return err
		}
		if all >= maxWishes {
			return errors.New("too many wishes")
		}
		return tx.Create(w).Error
	})
	return old, err
}

// typedWish takes over what a person may write of a wish, or answers.
func typedWish(c *gin.Context, w *store.Wish, body store.Wish) bool {
	w.Title, w.Artist, w.CatalogNo = clip(body.Title, 512), clip(body.Artist, 512), clip(body.CatalogNo, 191)
	w.Note = clip(body.Note, 5000)
	if w.Title == "" {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "a title is required", "code": "wishTitle"})
		return false
	}
	return true
}

// wish finds the one the request names, or answers.
func (s *Server) wish(c *gin.Context) (w store.Wish, ok bool) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil {
		bad(c, "bad id")
		return w, false
	}
	if err := s.db.First(&w, "id = ?", id).Error; err != nil {
		fail(c, err)
		return w, false
	}
	return w, true
}

func (s *Server) updateWish(c *gin.Context) {
	w, ok := s.wish(c)
	if !ok {
		return
	}
	var body store.Wish
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	if !typedWish(c, &w, body) {
		return
	}
	if err := s.db.Save(&w).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, w)
}

func (s *Server) deleteWish(c *gin.Context) {
	w, ok := s.wish(c)
	if !ok {
		return
	}
	if err := s.db.Delete(&w).Error; err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

// wishBought ends a wish: the album of the library it has become is owned from
// now on. It only fills in what is not known of the album yet.
func (s *Server) wishBought(c *gin.Context) {
	w, ok := s.wish(c)
	if !ok {
		return
	}
	var body struct {
		AlbumID string          `json:"albumId"`
		Copy    store.OwnedCopy `json:"copy"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.AlbumID == "" {
		bad(c, "albumId required")
		return
	}
	copy, err := tidyCopy(body.Copy)
	if err != nil {
		badCopy(c, err)
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), body.AlbumID)
	if err != nil {
		fail(c, err)
		return
	}
	if err := s.fulfil(&w, a.ID, session(c).Username, &copy); err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, copy)
}

// fulfil ends a wish the album has come of. It only fills in what is not known
// of the album; with a copy it is owned from now on, and copy is what is saved.
func (s *Server) fulfil(w *store.Wish, album, user string, copy *store.OwnedCopy) error {
	linked := false
	err := s.db.Transaction(func(tx *gorm.DB) error {
		m := store.AlbumMeta{}
		if err := tx.Where("album_id = ?", album).Limit(1).Find(&m).Error; err != nil {
			return err
		}
		if copy != nil {
			if old := m.Copy; old != nil {
				if old.Price != "" { // the two belong together
					copy.Price, copy.Currency = old.Price, old.Currency
				}
				copy.Purchased, copy.Shop = cmp.Or(old.Purchased, copy.Purchased), cmp.Or(old.Shop, copy.Shop)
				copy.Condition, copy.Location = cmp.Or(old.Condition, copy.Condition), cmp.Or(old.Location, copy.Location)
				copy.Note = cmp.Or(old.Note, copy.Note)
			}
			copy.Note = cmp.Or(copy.Note, w.Note)
			if err := saveCopy(tx, album, user, copy); err != nil {
				return err
			}
		}
		if linked = m.ReleaseID == "" && w.ReleaseID != ""; linked {
			row := store.AlbumMeta{AlbumID: album, ReleaseID: w.ReleaseID, UpdatedBy: user, UpdatedAt: time.Now()}
			if err := tx.Clauses(clause.OnConflict{
				Columns:   []clause.Column{{Name: "album_id"}},
				DoUpdates: clause.AssignmentColumns([]string{"release_id", "updated_at", "updated_by"}),
			}).Create(&row).Error; err != nil {
				return err
			}
		}
		if copy == nil && !w.Awaiting {
			// there is music of it, but the record is still wanted
			return tx.Model(w).Update("uploaded_at", nil).Error
		}
		return tx.Delete(w).Error
	})
	if err == nil && linked {
		s.adoptScans(w.ReleaseID)
	}
	return err
}
