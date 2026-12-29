package main

import (
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"gorm.io/gorm"

	"liner/internal/config"
	"liner/internal/store"
)

func TestBackUp(t *testing.T) {
	data := t.TempDir()
	// a name and folder of its own: the database need not be <data>/liner.db
	cfg := config.Config{DBDriver: "sqlite", DBDSN: filepath.Join(t.TempDir(), "my.db"), DataDir: data}
	if _, err := backUp(cfg, ""); err == nil {
		t.Error("backed up a database that is not there")
	}
	db, err := store.Open(cfg.DBDriver, cfg.DBDSN)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&store.AlbumMeta{AlbumID: "a", Notes: "kept"}).Error; err != nil {
		t.Fatal(err)
	}
	file, err := backUp(cfg, "") // with the database still open
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Dir(file) != filepath.Join(data, "backups") {
		t.Errorf("written to %s", file)
	}
	if st, err := os.Stat(file); err != nil || runtime.GOOS != "windows" && st.Mode().Perm() != 0o600 {
		t.Errorf("%v %v", st, err)
	}
	if names, _ := os.ReadDir(filepath.Dir(file)); len(names) != 1 {
		t.Errorf("left behind: %v", names)
	}
	if _, err := backUp(cfg, file); err == nil || !strings.Contains(err.Error(), fs.ErrExist.Error()) {
		t.Errorf("overwrote a backup: %v", err)
	}
	copied, err := store.Open("sqlite", file)
	if err != nil {
		t.Fatal(err)
	}
	var m store.AlbumMeta
	if copied.First(&m, "album_id = ?", "a"); m.Notes != "kept" {
		t.Errorf("%+v", m)
	}
	for _, d := range []*gorm.DB{db, copied} { // Windows cannot delete open files
		if c, err := d.DB(); err == nil {
			c.Close()
		}
	}

	cfg.DBDriver = "postgres"
	if _, err := backUp(cfg, ""); err == nil || !strings.Contains(err.Error(), "pg_dump") {
		t.Errorf("postgres: %v", err)
	}
}
