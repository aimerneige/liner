package store

import (
	"slices"

	"gorm.io/gorm"
)

// AlbumEdition labels one edition of a Navidrome album that holds several, see
// subsonic.Editions. The main one has the album's own id.
type AlbumEdition struct {
	ID     string `gorm:"primaryKey;size:64"`
	BaseID string `gorm:"size:64;index"`
	Label  string `gorm:"type:text"`
}

// SongEdition puts a song into an edition other than the main one.
type SongEdition struct {
	SongID    string `gorm:"primaryKey;size:64"`
	EditionID string `gorm:"size:64;index"`
	Path      string `gorm:"type:text"` // the file, when Navidrome tells
}

// Editions lists every edition and the songs in them.
func Editions(db *gorm.DB) (list []AlbumEdition, songs []SongEdition, err error) {
	if err = db.Order("id").Find(&list).Error; err != nil {
		return nil, nil, err
	}
	err = db.Order("song_id").Find(&songs).Error
	return list, songs, err
}

// ReplaceEditions sets the editions of one Navidrome album; none makes it one
// album again. What Liner stored for an edition that is gone stays, see
// SyncLibrary.
func ReplaceEditions(db *gorm.DB, base string, list []AlbumEdition, songs []SongEdition) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var old []string
		if err := tx.Model(&AlbumEdition{}).Where("base_id = ?", base).Pluck("id", &old).Error; err != nil {
			return err
		}
		if len(old) > 0 {
			if err := tx.Where("edition_id IN ?", old).Delete(&SongEdition{}).Error; err != nil {
				return err
			}
			if err := tx.Where("base_id = ?", base).Delete(&AlbumEdition{}).Error; err != nil {
				return err
			}
		}
		if len(list) == 0 {
			return nil
		}
		if err := upsert(tx, &list); err != nil {
			return err
		}
		for part := range slices.Chunk(songs, 200) {
			if err := upsert(tx, &part); err != nil {
				return err
			}
		}
		return nil
	})
}

// MoveEditions follows an album that Navidrome gave another id. The editions
// keep theirs, but the main one always has the album's.
func MoveEditions(db *gorm.DB, from, to string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&AlbumEdition{}).Where("base_id = ?", from).Update("base_id", to).Error; err != nil {
			return err
		}
		return tx.Model(&AlbumEdition{}).Where("id = ?", from).Update("id", to).Error
	})
}

// MoveSongEdition follows a song's file or id.
func MoveSongEdition(db *gorm.DB, from string, to SongEdition) error {
	return db.Model(&SongEdition{}).Where("song_id = ?", from).Updates(map[string]any{"song_id": to.SongID, "path": to.Path}).Error
}
