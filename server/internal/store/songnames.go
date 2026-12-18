package store

import (
	"log"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/langtag"
)

// name is the title as a SongName. Its language is only taken from a script
// that belongs to one; Han characters may be Chinese as well as Japanese.
func (t SongTitle) name() SongName {
	lang := langtag.Guess(t.Title)
	if lang != "ja" && lang != "ko" {
		lang = langtag.Unknown
	}
	return SongName{SongID: t.SongID, Lang: lang, Title: t.Title, Main: true, UpdatedAt: t.UpdatedAt, UpdatedBy: t.UpdatedBy}
}

// migrateSongTitles moves the titles of song_titles, one per song, to SongName.
func migrateSongTitles(db *gorm.DB) error {
	if !db.Migrator().HasTable(&SongTitle{}) {
		return nil
	}
	var rows []SongTitle
	if err := db.Find(&rows).Error; err != nil {
		return err
	}
	names := make([]SongName, len(rows))
	for i, r := range rows {
		names[i] = r.name()
	}
	if len(names) > 0 {
		// they may be there already, if dropping the table failed the last time
		if err := db.Clauses(clause.OnConflict{DoNothing: true}).CreateInBatches(names, 200).Error; err != nil {
			return err
		}
		log.Printf("moved %d song titles to song_names", len(names))
	}
	return db.Migrator().DropTable(&SongTitle{})
}
