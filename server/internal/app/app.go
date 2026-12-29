// Package app puts Liner's parts together: the database, the pictures, the
// API and its HTTP server. The server and the desktop client share it.
package app

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"

	"gorm.io/gorm"

	"liner/internal/api"
	"liner/internal/config"
	"liner/internal/store"
)

// New opens the pictures and prepares the API for db.
func New(cfg config.Config, db *gorm.DB) (*api.Server, error) {
	files, err := store.OpenFiles(cfg.DataDir)
	if err != nil {
		return nil, fmt.Errorf("pictures: %w", err)
	}
	if err := store.MoveBlobsToFiles(db, files); err != nil {
		return nil, fmt.Errorf("database: %w", err)
	}
	return api.New(cfg, db, files), nil
}

// Serve answers requests on ln, and does the work in the background, until
// ctx ends. Requests on their way then have a moment to finish.
func Serve(ctx context.Context, s *api.Server, ln net.Listener) error {
	background, stop := context.WithCancel(ctx)
	defer stop()
	go s.WatchLibrary(background)
	go s.PrepareCopies(background)
	go s.SendScrobbles(background)
	go s.CleanImports(background)
	srv := &http.Server{
		Handler:           s.Router(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	srv.RegisterOnShutdown(s.CloseConnections)
	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(ln) }()
	select {
	case err := <-failed:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
	}
	grace, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(grace)
	return nil
}
