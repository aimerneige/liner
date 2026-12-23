package store

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestOpenSQLiteUnwritableDir(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root can write anywhere")
	}
	dir := filepath.Join(t.TempDir(), "ro")
	if err := os.Mkdir(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	_, err := Open("sqlite", filepath.Join(dir, "liner.db"))
	if err == nil || !strings.Contains(err.Error(), "not writable") {
		t.Fatalf("want a 'not writable' error, got %v", err)
	}
}

func TestOpenSQLiteCreatesDir(t *testing.T) {
	db, err := Open("sqlite", filepath.Join(t.TempDir(), "a", "b", "liner.db"))
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	sqlDB.Close()
}

func TestSplitAITranslations(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	db, err := Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	// one translation per language, as before
	for _, q := range []string{
		"DROP TABLE lyric_translations",
		"CREATE TABLE `lyric_translations` (`song_id` text,`lang` text,`content` text,`ai` numeric NOT NULL DEFAULT false,`updated_at` datetime,`updated_by` text,PRIMARY KEY (`song_id`,`lang`))",
		"INSERT INTO lyric_translations VALUES ('a', 'zh-CN', 'x', false, '2026-01-02 03:04:05', 'u'), ('a', 'en', 'y', true, '2026-01-02 03:04:05', 'u')",
	} {
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	for range 2 { // migrates once, then opens as it is
		if sqlDB, err := db.DB(); err == nil {
			sqlDB.Close()
		}
		if db, err = Open("sqlite", path); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Create(&LyricTranslation{SongID: "a", Lang: "zh-CN", Content: "z", AI: true}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&LyricTranslation{SongID: "a", Lang: "en", Content: "again", AI: true}).Error; err == nil {
		t.Fatal("two AI translations in one language")
	}
	var got []LyricTranslation
	db.Order("lang, ai").Find(&got)
	if len(got) != 3 || got[0].Content != "y" || !got[0].AI || got[0].UpdatedAt.Year() != 2026 || got[1].Content != "x" || got[2].Content != "z" {
		t.Fatalf("migrated: %+v", got)
	}
	if db.Migrator().HasTable("lyric_translations_old") {
		t.Fatal("old table left")
	}
}

func TestMigrateLyricTranslations(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	db, err := Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	// the single translation column of older versions
	for _, q := range []string{
		"ALTER TABLE lyrics ADD COLUMN translation text",
		"ALTER TABLE lyrics ADD COLUMN translation_ai numeric NOT NULL DEFAULT false",
		"INSERT INTO lyrics (song_id, content, source, translation, translation_ai, updated_by) VALUES ('a', 'la', 'netease', '[00:01.00]la la', false, 'x'), ('b', 'lo', 'manual', '[00:01.00]夢', true, 'y'), ('c', 'li', 'lrclib', '', false, '')",
	} {
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	if d, _ := db.DB(); d != nil {
		d.Close()
	}
	if db, err = Open("sqlite", path); err != nil {
		t.Fatal(err)
	}
	var got []LyricTranslation
	db.Order("song_id").Find(&got)
	if len(got) != 2 || got[0].Lang != "zh-CN" || got[0].AI || got[1].Lang != "zh-CN" || !got[1].AI || got[1].UpdatedBy != "y" {
		t.Fatalf("migrated: %+v", got)
	}
	if db.Migrator().HasColumn(&Lyric{}, "translation") || db.Migrator().HasColumn(&Lyric{}, "translation_ai") {
		t.Fatal("old columns left")
	}
}

func TestSQLiteIsPrivate(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no such permissions")
	}
	dir := filepath.Join(t.TempDir(), "data")
	path := filepath.Join(dir, "liner.db")
	for _, older := range []bool{false, true} {
		if older { // as earlier versions left it
			if err := os.Chmod(path, 0o644); err != nil {
				t.Fatal(err)
			}
		}
		db, err := Open("sqlite", path)
		if err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&Setting{Name: fmt.Sprint(older), Value: "x"}).Error; err != nil {
			t.Fatal(err)
		}
		files, _ := filepath.Glob(path + "*")
		if len(files) < 2 {
			t.Errorf("no -wal: %v", files)
		}
		for _, f := range append(files, dir) {
			if st, err := os.Stat(f); err != nil || st.Mode().Perm()&0o077 != 0 {
				t.Errorf("%s: %v %v", f, st.Mode(), err)
			}
		}
		if sqlDB, err := db.DB(); err == nil {
			sqlDB.Close()
		}
	}
}
