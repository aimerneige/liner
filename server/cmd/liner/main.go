package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/app"
	"liner/internal/backup"
	"liner/internal/config"
	"liner/internal/store"
)

const usage = "usage: liner [reset-admin <username> | backup [file]]"

func main() {
	cfg := config.Load()
	if os.Getenv("GIN_MODE") == "" {
		gin.SetMode(gin.ReleaseMode)
	}
	// before the database is opened: a newer version would change it
	if len(os.Args) > 1 && os.Args[1] == "backup" {
		if len(os.Args) > 3 {
			log.Fatal(usage)
		}
		file, err := backUp(cfg, append(os.Args, "")[2])
		if err != nil {
			log.Fatalf("backup: %v", err)
		}
		fmt.Println(file)
		return
	}
	db, err := store.Open(cfg.DBDriver, cfg.DBDSN)
	if err != nil {
		log.Fatalf("database: %v", err)
	}
	if len(os.Args) > 1 {
		if len(os.Args) != 3 || os.Args[1] != "reset-admin" {
			log.Fatal(usage)
		}
		resetAdmin(db, os.Args[2])
		return
	}
	srv, err := app.New(cfg, db)
	if err != nil {
		log.Fatal(err)
	}
	ln, err := net.Listen("tcp", cfg.Addr)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("liner listening on %s (db: %s)", cfg.Addr, cfg.DBDriver)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := app.Serve(ctx, srv, ln); err != nil {
		log.Fatal(err)
	}
}

// backUp copies the database while Liner is running, by default into the data
// folder, and returns the file. The pictures are plain files that never
// change: they are copied without Liner (docs/technical-reference.md).
func backUp(cfg config.Config, file string) (string, error) {
	if cfg.DBDriver != "sqlite" && cfg.DBDriver != "sqlite3" {
		return "", fmt.Errorf("this copies SQLite databases only; use %s's own tool (pg_dump, mysqldump), and copy the pictures in %s", cfg.DBDriver, cfg.DataDir)
	}
	src := store.SQLitePath(cfg.DBDSN)
	if src == "" {
		return "", errors.New("the database is not a file")
	}
	if file == "" {
		file = filepath.Join(cfg.DataDir, "backups", "liner-"+time.Now().Format("20060102-150405")+".db")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	return file, backup.Database(ctx, src, file)
}

// resetAdmin is the way back in when no administrator remembers a password:
// it gives the account (created if needed) a new one and the admin role, and
// ends its sessions and API tokens.
func resetAdmin(db *gorm.DB, name string) {
	password := rand.Text()
	u, err := store.PutUser(db, name, password, store.RoleAdmin)
	if err != nil {
		log.Fatal(err)
	}
	err = db.Delete(&store.APIToken{}, "username = ?", u.Key).Error
	if err == nil {
		err = db.Delete(&store.Session{}, "username = ?", u.Key).Error
	}
	if err != nil {
		log.Fatalf("the password was replaced, but the account is still logged in where it was; run this again: %v", err)
	}
	fmt.Printf("administrator: %s\nnew password:  %s\n", u.Name, password)
}
