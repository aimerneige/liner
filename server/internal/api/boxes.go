package api

import (
	"errors"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// BoxView is a box set as the cabinet shows it.
type BoxView struct {
	store.ShelfBox
	// Image is the box's own print, and Original the scan it is cut from.
	Image    string `json:"image,omitempty"`
	Original string `json:"original,omitempty"`
}

func (s *Server) boxViews(boxes []store.ShelfBox) ([]BoxView, error) {
	var ids []uint
	for _, b := range boxes {
		if b.Picture != 0 {
			ids = append(ids, b.Picture)
		}
	}
	originals := map[uint]uint{}
	if len(ids) > 0 {
		var rows []store.Asset
		if err := s.db.Select("id", "original_id").Where("id IN ? AND kind = ?", ids, store.KindBox).Find(&rows).Error; err != nil {
			return nil, err
		}
		for _, a := range rows {
			originals[a.ID] = a.OriginalID
		}
	}
	out := make([]BoxView, len(boxes))
	for i, b := range boxes {
		out[i] = BoxView{ShelfBox: b}
		if original, ok := originals[b.Picture]; ok {
			out[i].Image, out[i].Original = assetURL(b.Picture), assetURL(original)
		}
	}
	return out, nil
}

// deleteBoxPictures deletes prints of boxes with the scans they were cut from.
func (tx *assetTx) deleteBoxPictures(ids ...uint) error {
	if len(ids) == 0 {
		return nil
	}
	var rows []store.Asset
	if err := tx.Select("id", "original_id").Where("id IN ? AND kind = ?", ids, store.KindBox).Find(&rows).Error; err != nil {
		return err
	}
	var gone []uint
	for _, a := range rows {
		gone = append(gone, a.ID, a.OriginalID)
	}
	return tx.deleteAssets(gone...)
}

var errNoBoxPicture = errors.New("file required: the box has no picture to cut again")

// putBoxPicture prints a picture of its own on a box set: a part ("cut") of the
// scan in "file", or, without a file, of the one that is there already.
func (s *Server) putBoxPicture(c *gin.Context) {
	cut, text, err := parseCut(c.PostForm("cut"))
	if err != nil {
		bad(c, err.Error())
		return
	}
	pic := &store.Asset{Kind: store.KindBox, Cut: text, Mime: "image/jpeg"}
	added := pic // what the transaction adds first
	var original *store.Asset
	var data []byte
	if fh, err := c.FormFile("file"); err == nil {
		var ok bool
		if original, data, ok = s.readOriginal(c, fh); !ok {
			return
		}
		added = original
	}
	id, user := c.Param("id"), session(c).Username
	err = s.assetTransaction(added, data, func(tx *assetTx) error {
		old, err := store.SetBoxPicture(tx.DB, id, 0, user)
		if err != nil {
			return err
		}
		if original != nil {
			if err := tx.Create(original).Error; err != nil {
				return err
			}
			if err := tx.deleteBoxPictures(old); err != nil {
				return err
			}
		} else {
			var had store.Asset
			if q := tx.Where("id = ? AND kind = ?", old, store.KindBox).Limit(1).Find(&had); q.Error != nil {
				return q.Error
			} else if q.RowsAffected == 0 {
				return errNoBoxPicture
			}
			original = &store.Asset{}
			if err := tx.First(original, "id = ?", had.OriginalID).Error; err != nil {
				return err
			}
			if err := tx.deleteAssets(old); err != nil {
				return err
			}
		}
		pic.OriginalID, pic.SHA256 = original.ID, original.SHA256
		pic.Width, pic.Height = cut.size(original.Width, original.Height)
		if err := tx.createPicture(pic); err != nil {
			return err
		}
		_, err = store.SetBoxPicture(tx.DB, id, pic.ID, user)
		return err
	})
	if errors.Is(err, errNoBoxPicture) {
		bad(c, err.Error())
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"image": assetURL(pic.ID), "original": assetURL(original.ID)})
}

// deleteBoxPicture leaves the box with a cover on it again.
func (s *Server) deleteBoxPicture(c *gin.Context) {
	err := s.assetTransaction(nil, nil, func(tx *assetTx) error {
		old, err := store.SetBoxPicture(tx.DB, c.Param("id"), 0, session(c).Username)
		if err != nil {
			return err
		}
		return tx.deleteBoxPictures(old)
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}
