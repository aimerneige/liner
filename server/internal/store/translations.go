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

// splitAITranslations makes "ai" part of the primary key of a
// lyric_translations table from when a language had one translation, written by
// people or by AI. AutoMigrate never changes a primary key.
func splitAITranslations(db *gorm.DB) error {
	const table = "lyric_translations"
	m := db.Migrator()
	if !m.HasTable(table) {
		return nil
	}
	cols, err := m.ColumnTypes(table)
	if err != nil {
		return err
	}
	for _, c := range cols {
		if pk, ok := c.PrimaryKey(); c.Name() == "ai" && ok && pk {
			return nil
		}
	}
	switch db.Name() {
	case "mysql":
		return db.Exec("ALTER TABLE " + table + " DROP PRIMARY KEY, ADD PRIMARY KEY (song_id, lang, ai)").Error
	case "postgres":
		return db.Exec("ALTER TABLE " + table + " DROP CONSTRAINT " + table + "_pkey, ADD PRIMARY KEY (song_id, lang, ai)").Error
	}
	// SQLite cannot change a primary key: copy the rows into a new table
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("ALTER TABLE " + table + " RENAME TO " + table + "_old").Error; err != nil {
			return err
		}
		if err := tx.Migrator().CreateTable(&LyricTranslation{}); err != nil {
			return err
		}
		const cols = "song_id, lang, content, ai, updated_at, updated_by"
		if err := tx.Exec("INSERT INTO " + table + " (" + cols + ") SELECT " + cols + " FROM " + table + "_old").Error; err != nil {
			return err
		}
		return tx.Exec("DROP TABLE " + table + "_old").Error
	})
}
