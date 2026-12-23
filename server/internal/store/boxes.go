package store

import (
	"encoding/json"
	"errors"
	"slices"

	"gorm.io/gorm"
)

// boxesSetting is the setting that holds the cabinet's box sets, as JSON.
const boxesSetting = "cabinetBoxes"

// ShelfBox is a box set in the cabinet: one box on the shelf with the cases of
// several albums in it. The albums stay albums of their own. The box stands
// where the first of them does (AlbumMeta.ShelfOrder).
type ShelfBox struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Cover is the album in it whose cover is printed on the box; empty = the first.
	Cover  string   `json:"cover,omitempty"`
	Albums []string `json:"albums"`
}

// ShelfBoxes returns the box sets, in no particular order.
func ShelfBoxes(db *gorm.DB) ([]ShelfBox, error) {
	boxes := []ShelfBox{}
	var row Setting
	if err := db.Where("name = ?", boxesSetting).Limit(1).Find(&row).Error; err != nil || row.Value == "" {
		return boxes, err
	}
	return boxes, json.Unmarshal([]byte(row.Value), &boxes)
}

func saveShelfBoxes(db *gorm.DB, boxes []ShelfBox, by string) error {
	if len(boxes) == 0 {
		return db.Delete(&Setting{}, "name = ?", boxesSetting).Error
	}
	raw, err := json.Marshal(boxes)
	if err != nil {
		return err
	}
	return upsert(db, &Setting{Name: boxesSetting, Value: string(raw), UpdatedBy: by})
}

// ErrBoxes: the box sets to save are not valid.
var ErrBoxes = errors.New("a box needs an id of its own and albums on the shelf that are in no other box")

// ReplaceShelfBoxes saves the box sets of a cabinet that holds the albums in
// placed. Navidrome may have lost some albums for now, so whoever arranges the
// cabinet does not see them: those stay in their box.
func ReplaceShelfBoxes(tx *gorm.DB, boxes []ShelfBox, placed map[string]bool, by string) error {
	next := make([]ShelfBox, 0, len(boxes))
	at, boxed := map[string]int{}, map[string]bool{}
	for _, b := range boxes {
		if _, twice := at[b.ID]; twice || b.ID == "" || len(b.ID) > 64 || len(b.Albums) == 0 {
			return ErrBoxes
		}
		for _, id := range b.Albums {
			if !placed[id] || boxed[id] {
				return ErrBoxes
			}
			boxed[id] = true
		}
		at[b.ID] = len(next)
		b.Albums = slices.Clone(b.Albums)
		next = append(next, b)
	}
	old, err := ShelfBoxes(tx)
	if err != nil {
		return err
	}
	for _, b := range old {
		var lost []string
		for _, id := range b.Albums {
			if !placed[id] {
				lost = append(lost, id)
			}
		}
		if i, ok := at[b.ID]; ok {
			next[i].Albums = append(next[i].Albums, lost...)
		} else if len(lost) > 0 && len(lost) == len(b.Albums) {
			next = append(next, b) // none of it was to be seen, so nobody took it apart
		}
	}
	for i, b := range next {
		if !slices.Contains(b.Albums, b.Cover) {
			next[i].Cover = ""
		}
	}
	return saveShelfBoxes(tx, next, by)
}

// renameInBoxes puts an album that has a new id back into its box and says
// whether it was in one. An id that is in a box already stays where it is.
func renameInBoxes(tx *gorm.DB, from, to string) (bool, error) {
	boxes, err := ShelfBoxes(tx)
	if err != nil {
		return false, err
	}
	box, pos := -1, -1
	for i, b := range boxes {
		if slices.Contains(b.Albums, to) {
			return false, nil
		}
		if j := slices.Index(b.Albums, from); j >= 0 {
			box, pos = i, j
		}
	}
	if box < 0 {
		return false, nil
	}
	b := &boxes[box]
	b.Albums[pos] = to
	if b.Cover == from {
		b.Cover = to
	}
	return true, saveShelfBoxes(tx, boxes, "")
}
