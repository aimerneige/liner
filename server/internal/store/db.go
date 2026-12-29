// Package store owns Liner's own database (metadata, booklets, lyrics) and the
// folder with its pictures. The driver is chosen at runtime so the same build works with
// SQLite, PostgreSQL and MySQL/MariaDB.
package store

import (
	"fmt"
	"log"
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
			dir := filepath.Dir(strings.SplitN(dsn, "?", 2)[0])
			if err := os.MkdirAll(dir, 0o700); err != nil {
				return nil, fmt.Errorf("cannot create data directory %s: %w", dir, err)
			}
			if err := checkWritableDir(dir); err != nil {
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
	if db.Name() == "sqlite" {
		keepPrivate(dsn)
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
	if err := db.AutoMigrate(&Session{}, &APIToken{}, &User{}, &Setting{}, &AlbumMeta{}, &Asset{}, &BookletPage{}, &Extra{}, &Lyric{}, &LyricTranslation{}, &SongAccompaniment{}, &SongMark{}, &SongLanguage{}, &SongName{}, &ArtistCredit{}, &ArtistAlias{}, &RemoteSearch{}, &RemoteImage{}, &ReleaseScan{}, &AlbumRef{}, &SongRef{}, &ArtistRef{}, &Relink{}, &ShelfDivider{}, &Play{}, &CaseLook{}, &Digest{}, &FileMove{}, &PendingPack{}, &ScrobbleAccount{}, &Scrobble{}, &AlbumEdition{}, &SongEdition{}, &Wish{}); err != nil {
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

// SQLitePath is the file of a SQLite DSN, "" for a database in memory.
func SQLitePath(dsn string) string {
	path, _, _ := strings.Cut(strings.TrimPrefix(dsn, "file:"), "?")
	if strings.HasPrefix(path, ":memory:") {
		return ""
	}
	return path
}

// keepPrivate lets only the owner read the SQLite database, which holds the
// API keys and Navidrome's token. SQLite gives the files it adds later the
// permissions of the database. The folder is left alone, others may use it too.
func keepPrivate(dsn string) {
	path := SQLitePath(dsn)
	if path == "" {
		return
	}
	for _, p := range []string{path, path + "-wal", path + "-shm"} {
		st, err := os.Stat(p)
		if err != nil || st.Mode().Perm()&0o077 == 0 {
			continue
		}
		// not every file system has permissions
		if err := os.Chmod(p, 0o600); err != nil {
			log.Printf("%s can be read by other users of this computer: %v", p, err)
		}
	}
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
