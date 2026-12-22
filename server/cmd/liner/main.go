package main

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/api"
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
	files, err := store.OpenFiles(cfg.DataDir)
	if err != nil {
		log.Fatalf("pictures: %v", err)
	}
	if err := store.MoveBlobsToFiles(db, files); err != nil {
		log.Fatalf("database: %v", err)
	}
	app := api.New(cfg, db, files)
	background, stopBackground := context.WithCancel(context.Background())
	defer stopBackground()
	go app.WatchLibrary(background)
	go app.PrepareCopies(background)
	srv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           app.Router(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	go func() {
		log.Printf("liner listening on %s (db: %s)", cfg.Addr, cfg.DBDriver)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}

// resetAdmin is the way back in when no administrator remembers a password:
// it gives the account (created if needed) a new one and the admin role, and
// ends its sessions.
func resetAdmin(db *gorm.DB, name string) {
	password := rand.Text()
	u, err := store.PutUser(db, name, password, store.RoleAdmin)
	if err != nil {
		log.Fatal(err)
	}
	if err := db.Delete(&store.Session{}, "username = ?", u.Key).Error; err != nil {
		log.Fatalf("the password was replaced, but the account is still logged in where it was; run this again: %v", err)
	}
	fmt.Printf("administrator: %s\nnew password:  %s\n", u.Name, password)
}
