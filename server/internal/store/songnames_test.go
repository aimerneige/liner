package store

import (
	"path/filepath"
	"testing"
)

func TestMigrateSongTitles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.db")
	db, err := Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if db.Migrator().HasTable(&SongTitle{}) {
		t.Fatal("a new database has the old table")
	}
	if err := db.Migrator().CreateTable(&SongTitle{}); err != nil {
		t.Fatal(err)
	}
	old := []SongTitle{{SongID: "1", Title: "ラブノベルス (Off Vocal)", UpdatedBy: "ann"}, {SongID: "2", Title: "nexus"}, {SongID: "3", Title: "桜"}}
	if err := db.Create(&old).Error; err != nil {
		t.Fatal(err)
	}
	for range 2 { // the second start has nothing to move
		if db, err = Open("sqlite", path); err != nil {
			t.Fatal(err)
		}
		var got []SongName
		db.Order("song_id").Find(&got)
		if len(got) != 3 || got[0].Lang != "ja" || got[0].UpdatedBy != "ann" || got[1].Lang != "und" || got[2].Lang != "und" {
			t.Fatalf("%+v", got)
		}
		for i, n := range got {
			if !n.Main || n.Title != old[i].Title || !n.UpdatedAt.Equal(old[i].UpdatedAt) {
				t.Errorf("%+v, was %+v", n, old[i])
			}
		}
		if db.Migrator().HasTable(&SongTitle{}) {
			t.Error("the old table is still there")
		}
	}
}
