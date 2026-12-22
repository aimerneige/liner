// Package store owns Liner's own database (metadata, booklets, lyrics) and the
// folder with its pictures. The driver is chosen at runtime so the same build works with
// SQLite, PostgreSQL and MySQL/MariaDB.
package store

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func Open(driver, dsn string) (*gorm.DB, error) {
	var dial gorm.Dialector
	switch driver {
	case "sqlite", "sqlite3", "":
		if !strings.HasPrefix(dsn, "file:") && !strings.HasPrefix(dsn, ":memory:") {
			if err := checkWritableDir(filepath.Dir(strings.SplitN(dsn, "?", 2)[0])); err != nil {
				return nil, err
			}
		}
		if !strings.Contains(dsn, "?") {
			// WAL + busy timeout so concurrent reads don't block uploads.
			dsn += "?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)"
		}
		dial = sqlite.Open(dsn)
	case "postgres", "postgresql", "pg", "pgsql":
		dial = postgres.Open(dsn)
	case "mysql", "mariadb":
		if !strings.Contains(dsn, "parseTime") {
			sep := "?"
			if strings.Contains(dsn, "?") {
				sep = "&"
			}
			dsn += sep + "parseTime=true&charset=utf8mb4&loc=UTC"
		}
		dial = mysql.Open(dsn)
	default:
		return nil, fmt.Errorf("unsupported LINER_DB_DRIVER %q (use sqlite, postgres or mysql)", driver)
	}

	db, err := gorm.Open(dial, &gorm.Config{
		Logger:  logger.Default.LogMode(logger.Warn),
		NowFunc: func() time.Time { return time.Now().UTC() },
	})
	if err != nil {
		return nil, err
	}
	if sqlDB, err := db.DB(); err == nil {
		if driver == "sqlite" || driver == "sqlite3" || driver == "" {
			sqlDB.SetMaxOpenConns(1)
		} else {
			sqlDB.SetMaxOpenConns(20)
			sqlDB.SetConnMaxLifetime(30 * time.Minute)
		}
	}
	if err := splitAITranslations(db); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := db.AutoMigrate(&Session{}, &User{}, &Setting{}, &AlbumMeta{}, &Asset{}, &BookletPage{}, &Extra{}, &Lyric{}, &LyricTranslation{}, &SongAccompaniment{}, &SongMark{}, &SongLanguage{}, &SongName{}, &ArtistCredit{}, &ArtistAlias{}, &RemoteSearch{}, &RemoteImage{}, &ReleaseScan{}, &AlbumRef{}, &SongRef{}, &ArtistRef{}, &Relink{}, &ShelfDivider{}, &Play{}, &CaseLook{}, &FileMove{}); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := migrateAlbumRelinks(db); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := dropNavidromeLogins(db); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := hashSessionTokens(db); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := migrateLyricTranslations(db); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	if err := migrateSongTitles(db); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return db, nil
}

// checkWritableDir creates dir if needed and verifies we can create files in
// it. SQLite needs that for the database and its -wal/-shm files, and its own
// error for this case ("unable to open database file: out of memory (14)")
// is misleading.
func checkWritableDir(dir string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("cannot create data directory %s: %w", dir, err)
	}
	f, err := os.CreateTemp(dir, ".liner-write-test-*")
	if err != nil {
		return fmt.Errorf("data directory %s is not writable by uid %d (%w); "+
			"fix its ownership or permissions (in Docker: set PUID/PGID or chown the mounted folder)",
			dir, os.Getuid(), err)
	}
	name := f.Name()
	f.Close()
	return os.Remove(name)
}
