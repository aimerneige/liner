package config

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// clean leaves no LINER_ variable set, in a folder with this .env file.
func clean(t *testing.T, dotEnv string) {
	t.Helper()
	for _, kv := range os.Environ() {
		if k, _, _ := strings.Cut(kv, "="); strings.HasPrefix(k, "LINER_") {
			t.Setenv(k, "") // puts the old value back afterwards
			os.Unsetenv(k)
		}
	}
	dir := t.TempDir()
	t.Chdir(dir)
	if dotEnv != "" {
		if err := os.WriteFile(filepath.Join(dir, ".env"), []byte(dotEnv), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestDefaultsKeepOptionalFeaturesOff(t *testing.T) {
	clean(t, "")
	c := Load()
	if c.MusicDir != "" || c.EnableVGMdb || c.EnableScanArchive || !c.EnableCollection || c.CookieSecure || c.TrustedProxies != nil {
		t.Errorf("%+v", c)
	}
	if c.DBDriver != "sqlite" || c.DataDir != "data" || c.FontDir != filepath.Join("data", "fonts") || c.SessionTTL != 30*24*time.Hour {
		t.Errorf("%+v", c)
	}
}

func TestDotEnvDoesNotOverrideTheEnvironment(t *testing.T) {
	// what the file sets is unset again after the test
	for _, k := range []string{"LINER_NAVIDROME_URL", "LINER_NAVIDROME_USER", "LINER_NAVIDROME_PASSWORD", "LINER_SESSION_DAYS", "LINER_VGMDB", "LINER_ADDR"} {
		t.Setenv(k, "")
	}
	clean(t, `# a comment
LINER_NAVIDROME_URL = "http://nd:4533/"
export LINER_NAVIDROME_USER='ann'
LINER_NAVIDROME_PASSWORD=a=b
LINER_SESSION_DAYS=7
LINER_VGMDB=on
LINER_ADDR=:1
not a setting
`)
	t.Setenv("LINER_ADDR", ":9")
	c := Load()
	if c.NavidromeURL != "http://nd:4533" || c.NavidromeUser != "ann" || c.NavidromePassword != "a=b" {
		t.Errorf("%q %q %q", c.NavidromeURL, c.NavidromeUser, c.NavidromePassword)
	}
	if c.SessionTTL != 7*24*time.Hour || !c.EnableVGMdb {
		t.Errorf("%v %v", c.SessionTTL, c.EnableVGMdb)
	}
	if c.Addr != ":9" {
		t.Errorf("the file won over the environment: %q", c.Addr)
	}
}

func TestUnreadableValuesFallBack(t *testing.T) {
	clean(t, "")
	t.Setenv("LINER_MAX_UPLOAD_MB", "lots")
	t.Setenv("LINER_NETEASE", "maybe")
	t.Setenv("LINER_ALBUM_COVERS", "No")
	t.Setenv("LINER_WEB_DIR", "  ")
	c := Load()
	if c.MaxUploadMB != 64 || !c.EnableNetEase || !c.EnableAutoLyrics || c.EnableCoverLookup || c.WebDir == "" {
		t.Errorf("%+v", c)
	}
}

func TestDefaultDataDir(t *testing.T) {
	for _, c := range []struct{ driver, dsn, want string }{
		{"sqlite", "/srv/liner/liner.db", "/srv/liner"},
		{"sqlite3", "file:/srv/liner.db?_pragma=x", "/srv"},
		{"sqlite", ":memory:", "data"},
		{"sqlite", "file::memory:?cache=shared", "data"},
		{"postgres", "host=/var/run/x dbname=liner", "data"},
	} {
		if got := defaultDataDir(c.driver, c.dsn); got != c.want {
			t.Errorf("%s %s: %q", c.driver, c.dsn, got)
		}
	}
}

func TestTrustedProxies(t *testing.T) {
	for _, v := range []string{"", "false", "OFF"} {
		if got := trustedProxies(v); got != nil {
			t.Errorf("%q trusts %v", v, got)
		}
	}
	// "true" must not mean everyone
	if got := trustedProxies("true"); !slices.Contains(got, "127.0.0.0/8") || slices.Contains(got, "0.0.0.0/0") || slices.Contains(got, "::/0") {
		t.Errorf("true trusts %v", got)
	}
	if got := trustedProxies("10.1.2.3, 192.0.2.0/24"); !slices.Equal(got, []string{"10.1.2.3", "192.0.2.0/24"}) {
		t.Errorf("list: %v", got)
	}
}
