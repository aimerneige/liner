package store

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
)

var day0 = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

// lib builds a library from "album: song song ..." lines.
func lib(lines ...string) Library {
	var l Library
	for _, line := range lines {
		album, songs, _ := strings.Cut(line, ":")
		l.Albums = append(l.Albums, AlbumRef{AlbumID: album, Name: "Name " + album})
		for i, so := range strings.Fields(songs) {
			l.Songs = append(l.Songs, SongRef{SongID: so, AlbumID: album, Title: "Title " + so, Track: i + 1})
		}
	}
	return l
}

// refsDB is an empty SQLite database, or the one in LINER_TEST_DRIVER and
// LINER_TEST_DSN, which is emptied first (MySQL needs sql_mode=PIPES_AS_CONCAT).
func refsDB(t *testing.T) *gorm.DB {
	t.Helper()
	driver, dsn := "sqlite", filepath.Join(t.TempDir(), "t.db")
	if d := os.Getenv("LINER_TEST_DRIVER"); d != "" {
		driver, dsn = d, os.Getenv("LINER_TEST_DSN")
	}
	db, err := Open(driver, dsn)
	if err == nil && driver != "sqlite" {
		tables, _ := db.Migrator().GetTables()
		for _, table := range tables {
			if err := db.Migrator().DropTable(table); err != nil {
				t.Fatal(err)
			}
		}
		d, _ := db.DB()
		d.Close()
		db, err = Open(driver, dsn)
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d, _ := db.DB(); d.Close() })
	return db
}

func sync(t *testing.T, db *gorm.DB, at time.Time, l Library) LibrarySync {
	t.Helper()
	res, err := SyncLibrary(db, l, at)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

// notesOf says which album has the notes "mine".
func notesOf(t *testing.T, db *gorm.DB) string {
	t.Helper()
	var ids []string
	db.Model(&AlbumMeta{}).Where("notes = 'mine'").Pluck("album_id", &ids)
	if len(ids) != 1 {
		t.Fatalf("notes are on %v", ids)
	}
	return ids[0]
}

func TestSyncLibraryFollowsRetaggedAlbums(t *testing.T) {
	before := lib("A: 1 2 3 4", "B: 5 6")
	for _, tc := range []struct {
		name  string
		steps []Library
		want  string
	}{
		{"renamed", []Library{lib("A2: 1 2 3 4", "B: 5 6")}, "A2"},
		{"renamed, one song deleted and one added", []Library{lib("A2: 1 2 3 new", "B: 5 6")}, "A2"},
		{"renamed file by file", []Library{lib("A: 3 4", "A2: 1 2", "B: 5 6"), lib("A2: 1 2 3 4", "B: 5 6")}, "A2"},
		{"renamed twice", []Library{lib("A2: 1 2 3 4"), lib("A3: 1 2 3 4")}, "A3"},
		{"renamed and back", []Library{lib("A2: 1 2 3 4"), lib("A: 1 2 3 4")}, "A"},
		{"split, then put right", []Library{lib("X: 1 2", "Y: 3 4"), lib("Z: 1 2 3 4")}, "Z"},
		{"away for a while", []Library{lib("B: 5 6"), lib("A: 1 2 3 4", "B: 5 6")}, "A"},
		{"album still there", []Library{lib("A: 4", "A2: 1 2 3", "B: 5 6")}, "A"},
		{"split", []Library{lib("X: 1 2 3", "Y: 4", "B: 5 6")}, "A"},
		{"merged into another", []Library{lib("B: 1 2 3 4 5 6")}, "A"},
		{"merged into a new one", []Library{lib("C: 1 2 3 4 5 6")}, "A"},
		{"only few songs left", []Library{lib("Best: 1", "B: 5 6")}, "A"},
		{"a few songs of a bigger album", []Library{lib("Box: 1 2 3 4 a b c d", "B: 5 6")}, "A"},
		{"gone", []Library{lib("B: 5 6")}, "A"},
		{"other server, other ids", []Library{lib("P: p1 p2 p3 p4", "Q: q1 q2")}, "A"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := refsDB(t)
			db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine"})
			sync(t, db, day0, before)
			for i, l := range tc.steps {
				sync(t, db, day0.Add(time.Duration(i+1)*time.Minute), l)
			}
			if got := notesOf(t, db); got != tc.want {
				t.Fatalf("data is on %s, want %s", got, tc.want)
			}
		})
	}
}

func TestSyncLibraryMovesEverythingAndRecordsIt(t *testing.T) {
	db := refsDB(t)
	one, seven := 1, 7
	db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine", Packaging: `{"x":1}`, ShelfOrder: &one})
	db.Create(&Asset{AlbumID: "A", Kind: KindCover})
	db.Create(&BookletPage{AlbumID: "A", SongID: "1"})
	db.Create(&Asset{AlbumID: "B", Kind: KindCover})
	sync(t, db, day0, lib("A: 1 2", "B: 5"))

	// the cabinet was arranged before the sync: no reason to hold back
	db.Create(&AlbumMeta{AlbumID: "A2", ShelfOrder: &seven})
	res := sync(t, db, day0.Add(time.Hour), lib("A2: 1 2", "B: 5"))
	if len(res.Links) != 1 || res.Albums != (Tally{Same: 1, Linked: 1}) || res.Songs != (Tally{Same: 1}) {
		t.Fatalf("%+v", res)
	}
	var m AlbumMeta
	db.First(&m, "album_id = ?", "A2")
	if m.Notes != "mine" || m.Packaging == "" || m.ShelfOrder == nil || *m.ShelfOrder != 7 {
		t.Fatalf("%+v", m)
	}
	for _, model := range []any{&Asset{}, &BookletPage{}} {
		var ids []string
		db.Model(model).Order("album_id").Distinct().Pluck("album_id", &ids)
		if ids[0] != "A2" {
			t.Fatalf("%T on %v", model, ids)
		}
	}
	var link Relink
	db.First(&link)
	if link.FromID != "A" || link.ToID != "A2" || link.FromName != "Name A" || link.ToName != "Name A2" {
		t.Fatalf("%+v", link)
	}
}

func TestSyncLibraryNeverOverwrites(t *testing.T) {
	db := refsDB(t)
	db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine"})
	sync(t, db, day0, lib("A: 1 2"))
	db.Create(&Asset{AlbumID: "A2", Kind: KindCover})
	res := sync(t, db, day0.Add(time.Hour), lib("A2: 1 2"))
	if len(res.Links) != 0 || res.Albums != (Tally{Same: 1, Review: 1}) || notesOf(t, db) != "A" {
		t.Fatalf("%+v", res)
	}
	// once the other data is removed, the way is free
	db.Where("album_id = ?", "A2").Delete(&Asset{})
	sync(t, db, day0.Add(100*time.Hour), lib("A2: 1 2"))
	if got := notesOf(t, db); got != "A2" {
		t.Fatalf("data is on %s", got)
	}
}

func TestSyncLibraryRemembersWhatIsNeeded(t *testing.T) {
	db := refsDB(t)
	db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine"})
	db.Create(&Lyric{SongID: "5", Content: "la"})
	db.Create(&SongAccompaniment{SongID: "7", AccompanimentSongID: "8"})
	db.Create(&Asset{ArtistID: "ar1", Kind: KindArtist})
	db.Create(&Asset{ArtistID: NameIDPrefix + "x", Kind: KindArtist}) // Liner's own id
	l := lib("A: 1 2", "B: 5 6", "C: 7 8 9")
	l.Artists = []ArtistRef{{ArtistID: "ar1", Name: "One"}, {ArtistID: "ar2", Name: "Two"}}
	sync(t, db, day0, l)
	res := sync(t, db, day0.Add(time.Hour), lib("Z: z"))
	if res.Albums != (Tally{Missing: 1}) || res.Songs != (Tally{Missing: 3}) || res.Artists != (Tally{Missing: 1}) {
		t.Fatalf("%+v", res)
	}
	ids := func(model any, col string) string {
		var out []string
		db.Model(model).Order(col).Pluck(col, &out)
		return strings.Join(out, " ")
	}
	if got := fmt.Sprint(ids(&AlbumRef{}, "album_id"), "|", ids(&SongRef{}, "song_id"), "|", ids(&ArtistRef{}, "artist_id")); got != "A B C Z|1 2 5 6 7 8 9 z|ar1" {
		t.Fatalf("remembered: %s", got)
	}
	var a AlbumRef
	db.First(&a, "album_id = ?", "A")
	if a.Name != "Name A" || a.GoneAt == nil || !a.GoneAt.Equal(day0.Add(time.Hour)) {
		t.Fatalf("%+v", a)
	}
}

// BenchmarkSyncLibrary: a library of 100k songs where one album changed.
func BenchmarkSyncLibrary(b *testing.B) {
	db, err := Open("sqlite", filepath.Join(b.TempDir(), "t.db"))
	if err != nil {
		b.Fatal(err)
	}
	var lines []string
	for a := range 10000 {
		line := fmt.Sprintf("A%d:", a)
		for s := range 10 {
			line += fmt.Sprintf(" s%d-%d", a, s)
		}
		lines = append(lines, line)
	}
	start := time.Now()
	if _, err := SyncLibrary(db, lib(lines...), day0); err != nil {
		b.Fatal(err)
	}
	b.Logf("first sync: %v", time.Since(start))
	i := 0
	for b.Loop() {
		i++
		lines[0] = strings.Replace(lines[0], strings.SplitN(lines[0], ":", 2)[0], fmt.Sprintf("R%d", i), 1)
		if _, err := SyncLibrary(db, lib(lines...), day0); err != nil {
			b.Fatal(err)
		}
	}
}

// Each of these alone is worth keeping when its album leaves Navidrome.
func TestMetaEdited(t *testing.T) {
	if metaEdited(AlbumMeta{AlbumID: "A"}) {
		t.Error("nothing was edited")
	}
	// every column but the key, the place in the cabinet and who saved it
	// counts, so that a new one cannot be forgotten
	other := []string{"AlbumID", "ShelfOrder", "ShelfFlat", "UpdatedAt", "UpdatedBy"}
	typ := reflect.TypeFor[AlbumMeta]()
	for i := range typ.NumField() {
		m := AlbumMeta{AlbumID: "A"}
		switch f := reflect.ValueOf(&m).Elem().Field(i); f.Kind() {
		case reflect.String:
			f.SetString("x")
		case reflect.Int:
			f.SetInt(1)
		case reflect.Bool:
			f.SetBool(true)
		case reflect.Pointer:
			f.Set(reflect.New(f.Type().Elem()))
		case reflect.Struct:
			f.Set(reflect.ValueOf(day0))
		default:
			t.Fatalf("%s: set a value of this kind", typ.Field(i).Name)
		}
		if name := typ.Field(i).Name; metaEdited(m) == slices.Contains(other, name) {
			t.Errorf("%s: edited = %v", name, metaEdited(m))
		}
	}
}
