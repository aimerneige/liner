// Package config loads Liner's settings from environment variables
// (optionally pre-populated from a .env file).
package config

import (
	"bufio"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Addr string

	// Version is what people who are signed in see as Liner's version, and what
	// a backup says it was made by. Set by the commands, never by the environment.
	Version string

	// Desktop: this is the desktop client's own server, for the one person at
	// this computer. There is nobody to log in, and Navidrome is part of it.
	// Set by cmd/liner-desktop, never by the environment.
	Desktop     bool
	DesktopData string

	// Database: sqlite | postgres | mysql
	DBDriver string
	DBDSN    string

	// DataDir holds uploaded pictures and the picture cache.
	DataDir string
	// FontDir holds fonts served to signed-in users (default <DataDir>/fonts).
	FontDir string
	// FontMirror is asked before the public ones for lyric fonts that an
	// administrator downloads (webfonts.New).
	FontMirror string
	// MusicDir is the music folder, mounted writable, for the tag editor that
	// rewrites the tags inside the files. Empty turns the tag editor off.
	MusicDir string

	// Navidrome (Subsonic API) base URL, e.g. http://localhost:4533, and the
	// account Liner uses there. Defaults for the connection on the settings page.
	NavidromeURL      string
	NavidromeUser     string
	NavidromePassword string
	// Max requests in flight to Navidrome (0 = subsonic.DefaultConcurrency).
	NavidromeConcurrency int

	// First administrator, created at startup while there are no accounts.
	// Without it the web client asks the first visitor to create one.
	AdminUser     string
	AdminPassword string

	SessionTTL    time.Duration
	CookieSecure  bool
	MaxUploadMB   int64
	WebDir        string
	EnableNetEase bool
	// EnableAutoLyrics lets Now Playing look for the lyrics of a song without any.
	EnableAutoLyrics bool
	// Look artist pictures up in Deezer's public catalogue (sends artist names to Deezer).
	EnableArtistLookup bool
	// Look album covers up at Deezer and iTunes (sends album and artist names there).
	EnableCoverLookup bool
	// EnableReleaseLookup allows MusicBrainz and the Cover Art Archive.
	EnableReleaseLookup bool
	// EnableScanArchive offers to keep Cover Art Archive scans on the server.
	EnableScanArchive bool
	// EnableCollection keeps track of the discs owned and wanted.
	EnableCollection              bool
	FanartProject, FanartPersonal string
	// EnableVGMdb allows asking VGMdb for song titles (sends track lengths there).
	EnableVGMdb bool
	// TrustedProxies are the addresses whose X-Forwarded-For is believed.
	TrustedProxies []string
	// The LLM that translates lyrics (OpenAI Chat Completions compatible, or Gemini);
	// administrators can replace it in the settings.
	LLMEndpoint string
	LLMModel    string
	LLMKey      string
	// LLMConcurrency is how many calls to it run at once.
	LLMConcurrency int
}

func Load() Config {
	loadDotEnv(".env")
	driver, dsn := strings.ToLower(env("LINER_DB_DRIVER", "sqlite")), env("LINER_DB_DSN", "data/liner.db")
	dataDir := env("LINER_DATA_DIR", defaultDataDir(driver, dsn))
	return Config{
		Addr:                 env("LINER_ADDR", ":8080"),
		DBDriver:             driver,
		DBDSN:                dsn,
		DataDir:              dataDir,
		FontDir:              env("LINER_FONT_DIR", filepath.Join(dataDir, "fonts")),
		FontMirror:           env("LINER_FONT_MIRROR", ""),
		MusicDir:             env("LINER_MUSIC_DIR", ""),
		NavidromeURL:         strings.TrimRight(env("LINER_NAVIDROME_URL", "http://localhost:4533"), "/"),
		NavidromeConcurrency: envInt("LINER_NAVIDROME_CONCURRENCY", 0),
		NavidromeUser:        env("LINER_NAVIDROME_USER", ""),
		NavidromePassword:    env("LINER_NAVIDROME_PASSWORD", ""),
		AdminUser:            env("LINER_ADMIN_USER", ""),
		AdminPassword:        env("LINER_ADMIN_PASSWORD", ""),
		SessionTTL:           time.Duration(envInt("LINER_SESSION_DAYS", 30)) * 24 * time.Hour,
		CookieSecure:         envBool("LINER_COOKIE_SECURE", false),
		MaxUploadMB:          int64(envInt("LINER_MAX_UPLOAD_MB", 64)),
		WebDir:               env("LINER_WEB_DIR", "../web/dist"),
		EnableNetEase:        envBool("LINER_NETEASE", true),
		EnableAutoLyrics:     envBool("LINER_AUTO_LYRICS", true),
		EnableArtistLookup:   envBool("LINER_ARTIST_IMAGES", true),
		EnableCoverLookup:    envBool("LINER_ALBUM_COVERS", true),
		FanartProject:        env("LINER_FANART_API_KEY", ""),
		FanartPersonal:       env("LINER_FANART_CLIENT_KEY", ""),
		EnableReleaseLookup:  envBool("LINER_MUSICBRAINZ", true),
		EnableScanArchive:    envBool("LINER_SCAN_ARCHIVE", false),
		EnableCollection:     envBool("LINER_COLLECTION", true),
		EnableVGMdb:          envBool("LINER_VGMDB", false),
		TrustedProxies:       trustedProxies(env("LINER_TRUST_PROXY", "")),
		LLMEndpoint:          env("LINER_LLM_URL", ""),
		LLMModel:             env("LINER_LLM_MODEL", ""),
		LLMKey:               env("LINER_LLM_KEY", ""),
		LLMConcurrency:       envInt("LINER_LLM_CONCURRENCY", 0),
	}
}

// defaultDataDir is the folder of the SQLite file, or else ./data.
func defaultDataDir(driver, dsn string) string {
	if driver == "sqlite" || driver == "sqlite3" {
		path, _, _ := strings.Cut(strings.TrimPrefix(dsn, "file:"), "?")
		if path != "" && !strings.HasPrefix(path, ":memory:") {
			return filepath.Dir(path)
		}
	}
	return "data"
}

func env(k, def string) string {
	if v, ok := os.LookupEnv(k); ok && strings.TrimSpace(v) != "" {
		return strings.TrimSpace(v)
	}
	return def
}

func envInt(k string, def int) int {
	if n, err := strconv.Atoi(env(k, "")); err == nil {
		return n
	}
	return def
}

func envBool(k string, def bool) bool {
	switch strings.ToLower(env(k, "")) {
	case "1", "true", "yes", "on":
		return true
	case "0", "false", "no", "off":
		return false
	}
	return def
}

// trustedProxies reads LINER_TRUST_PROXY: true for proxies on this machine or
// a private network, or a list of addresses and networks. Trusting everyone
// would let clients make up their address and so evade the login limit.
func trustedProxies(v string) []string {
	switch strings.ToLower(v) {
	case "", "0", "false", "no", "off":
		return nil
	case "1", "true", "yes", "on":
		return []string{"127.0.0.0/8", "::1", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"}
	}
	return strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' })
}

// loadDotEnv sets variables from a KEY=VALUE file without overriding the
// real environment. Missing file is not an error.
func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(strings.TrimPrefix(k, "export "))
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if _, exists := os.LookupEnv(k); !exists {
			os.Setenv(k, v)
		}
	}
}
