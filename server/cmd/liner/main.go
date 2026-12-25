package main

import (
	"context"
	"crypto/rand"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/app"
	"liner/internal/config"
	"liner/internal/store"
)

func main() {
	cfg := config.Load()
	if os.Getenv("GIN_MODE") == "" {
		gin.SetMode(gin.ReleaseMode)
	}
	db, err := store.Open(cfg.DBDriver, cfg.DBDSN)
	if err != nil {
		log.Fatalf("database: %v", err)
	}
	if len(os.Args) > 1 {
		if len(os.Args) != 3 || os.Args[1] != "reset-admin" {
			log.Fatal("usage: liner [reset-admin <username>]")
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
