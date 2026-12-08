package store

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOpenSQLiteUnwritableDir(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root can write anywhere")
	}
	dir := filepath.Join(t.TempDir(), "ro")
	if err := os.Mkdir(dir, 0o555); err != nil {
		t.Fatal(err)
	}
	_, err := Open("sqlite", filepath.Join(dir, "liner.db"))
	if err == nil || !strings.Contains(err.Error(), "not writable") {
		t.Fatalf("want a 'not writable' error, got %v", err)
	}
}

func TestOpenSQLiteCreatesDir(t *testing.T) {
	db, err := Open("sqlite", filepath.Join(t.TempDir(), "a", "b", "liner.db"))
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	sqlDB.Close()
}
