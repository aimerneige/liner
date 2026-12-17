package store

import (
	"log"
	"time"

	"gorm.io/gorm"

	"liner/internal/langtag"
)

// migrateLyricTranslations moves the one translation a lyric used to have into
// LyricTranslation, under the language it is written in. NetEase only has
// Chinese translations.
func migrateLyricTranslations(db *gorm.DB) error {
	m := db.Migrator()
	if !m.HasColumn(&Lyric{}, "translation") {
		return nil
	}
	hasAI := m.HasColumn(&Lyric{}, "translation_ai")
	err := db.Transaction(func(tx *gorm.DB) error {
		cols := "song_id, translation, source, updated_at, updated_by"
		if hasAI {
			cols += ", translation_ai"
		}
		var rows []struct {
			SongID, Translation, Source, UpdatedBy string
			TranslationAI                          bool
			UpdatedAt                              time.Time
		}
		if err := tx.Table("lyrics").Select(cols).Where("translation <> ''").Scan(&rows).Error; err != nil {
			return err
		}
		for _, r := range rows {
			lang := langtag.Guess(r.Translation)
			if r.Source == "netease" {
				lang = "zh-CN"
			}
			t := LyricTranslation{SongID: r.SongID, Lang: lang, Content: r.Translation, AI: r.TranslationAI, UpdatedAt: r.UpdatedAt, UpdatedBy: r.UpdatedBy}
			if err := tx.Create(&t).Error; err != nil {
				return err
			}
		}
		if len(rows) > 0 {
			log.Printf("moved %d lyric translations to lyric_translations", len(rows))
		}
		return nil
	})
	if err != nil {
		return err
	}
	// SQLite, MySQL and PostgreSQL all drop columns this way. The SQLite
	// migrator's DropColumn rebuilds the table from its parsed DDL instead,
	// which misses columns a plain ALTER TABLE added.
	if hasAI {
		if err := db.Exec("ALTER TABLE lyrics DROP COLUMN translation_ai").Error; err != nil {
			return err
		}
	}
	return db.Exec("ALTER TABLE lyrics DROP COLUMN translation").Error
}
