// liner-desktop is the server inside the desktop client: Liner for the one
// person at this computer, with a Navidrome of its own.
//
// The client starts it and reads lines of JSON from its output: one with the
// address to open and the session to open it with, and questions about the
// system's proxy, which it answers on the input. It runs until its input is
// closed, which also happens when the client crashes.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/logger"

	"liner/internal/api"
	"liner/internal/app"
	"liner/internal/backup"
	"liner/internal/config"
	"liner/internal/desktop"
	"liner/internal/store"
)

func main() {
	data := flag.String("data", "", "folder for everything Liner keeps")
	music := flag.String("music", "", "music folder; without one there is no library yet")
	web := flag.String("web", "", "folder of the web client")
	navidrome := flag.String("navidrome", "", "Navidrome program")
	ffmpeg := flag.String("ffmpeg", "", "ffmpeg program")
	port := flag.Int("port", 0, "port on 127.0.0.1; 0 picks a free one")
	version := flag.String("version", "dev", "version of the desktop client")
	restore := flag.String("restore", "", "backup zip to restore into -data")
	flag.Parse()
	if *restore != "" {
		if *data == "" {
			log.Fatal("-data is required")
		}
		client := takeStdout()
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		os.Exit(runRestore(ctx, client, os.Stderr, *restore, *data))
	}
	if *data == "" || *web == "" || *navidrome == "" || *ffmpeg == "" {
		log.Fatal("-data, -web, -navidrome and -ffmpeg are required")
	}
	client := desktop.NewClient(takeStdout())
	http.DefaultTransport.(*http.Transport).Proxy = client.Proxy
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		client.Listen(os.Stdin)
		stop()
	}()
	if err := run(ctx, client, *data, *music, *web, *navidrome, *ffmpeg, *version, *port); err != nil {
		log.Fatal(err)
	}
}

func runRestore(ctx context.Context, client, errOut io.Writer, file, data string) int {
	err := backup.Restore(ctx, file, data)
	if err == nil {
		return 0
	}
	code := "failed"
	switch {
	case errors.Is(err, backup.ErrNotBackup):
		code = "notBackup"
	case errors.Is(err, backup.ErrNewer):
		code = "newer"
	}
	fmt.Fprintln(errOut, err)
	_ = json.NewEncoder(client).Encode(map[string]string{"error": code})
	return 1
}

// takeStdout returns the output that the client reads, and keeps everything
// else out of it. The libraries write there by default: on a slow disk the
// database's warnings came first, and the client took them for the session.
func takeStdout() *os.File {
	client := os.Stdout
	os.Stdout = os.Stderr
	// both kept the old one when the program started
	logger.Default = logger.New(log.New(os.Stderr, "", log.LstdFlags), logger.Config{
		SlowThreshold: time.Second,
		LogLevel:      logger.Warn,
	})
	gin.DefaultWriter = io.Discard // a line for every request
	return client
}

func run(ctx context.Context, client *desktop.Client, data, music, web, navidrome, ffmpeg, version string, port int) error {
	// first of all: the client may want another port when this one is taken
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return err
	}
	defer ln.Close()
	if os.Getenv("GIN_MODE") == "" {
		gin.SetMode(gin.ReleaseMode)
	}
	liner := filepath.Join(data, "liner")
	if err := os.MkdirAll(liner, 0o700); err != nil {
		return err
	}
	cfg := config.Load()
	cfg.Desktop = true
	cfg.DesktopData, cfg.DesktopVersion = data, version
	cfg.DBDriver, cfg.DBDSN = "sqlite", filepath.Join(liner, "liner.db")
	cfg.DataDir, cfg.FontDir = liner, filepath.Join(liner, "fonts")
	cfg.WebDir, cfg.MusicDir = web, music
	cfg.NavidromeURL, cfg.NavidromeUser, cfg.NavidromePassword = "", "", ""
	cfg.TrustedProxies = nil
	cfg.SessionTTL = 10 * 365 * 24 * time.Hour // there is no way to log in again

	if music != "" {
		nd := &desktop.Navidrome{Bin: navidrome, FFmpeg: ffmpeg, Data: filepath.Join(data, "navidrome"), Music: music, Log: os.Stderr}
		if err := nd.Start(ctx); err != nil {
			return err
		}
		defer nd.Stop()
		cfg.NavidromeURL, cfg.NavidromeUser, cfg.NavidromePassword = nd.URL, desktop.User, nd.Password
	}

	db, err := store.Open(cfg.DBDriver, cfg.DBDSN)
	if err != nil {
		return fmt.Errorf("database: %w", err)
	}
	srv, err := app.New(cfg, db)
	if err != nil {
		return err
	}
	token, err := srv.LocalSession()
	if err != nil {
		return fmt.Errorf("session: %w", err)
	}
	err = client.Send(map[string]string{
		"url": "http://" + ln.Addr().String(), "cookie": api.DesktopCookie, "token": token,
	})
	if err != nil {
		return err
	}
	return app.Serve(ctx, srv, ln)
}
