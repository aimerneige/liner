// Package store owns Liner's own database (metadata, artwork, booklets,
// lyrics). The driver is chosen at runtime so the same build works with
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
		if dir := filepath.Dir(dsn); dir != "." && !strings.HasPrefix(dsn, "file:") {
			if err := os.MkdirAll(dir, 0o755); err != nil {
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
	if err := db.AutoMigrate(&Session{}, &AlbumMeta{}, &Asset{}, &AssetBlob{}, &BookletPage{}, &Lyric{}); err != nil {
		return nil, fmt.Errorf("migrate: %w", err)
	}
	return db, nil
}
