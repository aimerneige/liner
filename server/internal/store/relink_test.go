package store

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"gorm.io/gorm"
)

// rebuilt is lib as another Navidrome would list it: every song has a new id,
// and with albums also every album.
func rebuilt(l Library, albums bool) Library {
	var out Library
	for _, a := range l.Albums {
		if albums {
			a.AlbumID += "'"
		}
		out.Albums = append(out.Albums, a)
	}
	for _, so := range l.Songs {
		so.SongID += "'"
		if albums {
			so.AlbumID += "'"
		}
		out.Songs = append(out.Songs, so)
	}
	for _, a := range l.Artists {
		if albums {
			a.ArtistID += "'"
		}
		out.Artists = append(out.Artists, a)
	}
	return out
}

func pluck(db *gorm.DB, model any, column string) string {
	var out []string
	db.Model(model).Order(column).Pluck(column, &out)
	return strings.Join(out, " ")
}

// state is everything links touch, to compare.
func state(t *testing.T, db *gorm.DB) string {
	t.Helper()
	var metas []AlbumMeta
	db.Order("album_id").Find(&metas)
	var b strings.Builder
	for _, m := range metas {
		shelf := -1
		if m.ShelfOrder != nil {
			shelf = *m.ShelfOrder
		}
		fmt.Fprintf(&b, "meta %s %s %d %v\n", m.AlbumID, m.Notes, shelf, m.ShelfFlat)
	}
	for _, q := range []string{
		"SELECT id || ' ' || album_id || ' ' || artist_id FROM assets ORDER BY id",
		"SELECT id || ' ' || album_id || ' ' || song_id FROM booklet_pages ORDER BY id",
		"SELECT id || ' ' || album_id || ' ' || kind FROM extras ORDER BY id",
		"SELECT song_id || ' ' || content FROM lyrics ORDER BY 1",
		"SELECT song_id || ' ' || lang || ' ' || content FROM lyric_translations ORDER BY 1",
		"SELECT song_id || ' ' || lang || ' ' || title FROM song_names ORDER BY 1",
		"SELECT song_id || ' ' || kind FROM song_marks ORDER BY 1",
		"SELECT owned_copy FROM album_meta WHERE owned_copy IS NOT NULL ORDER BY 1",
		"SELECT name || ' ' || value FROM settings ORDER BY 1",
		"SELECT song_id || ' ' || accompaniment_song_id || ' ' || offset_ms FROM song_accompaniments ORDER BY 1",
	} {
		var rows []string
		if err := db.Raw(q).Scan(&rows).Error; err != nil {
			t.Fatal(err)
		}
		fmt.Fprintln(&b, strings.Join(rows, ", "))
	}
	return b.String()
}

func seed(db *gorm.DB) Library {
	shelf := 3
	db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine", ShelfOrder: &shelf, ShelfFlat: true, Copy: &OwnedCopy{Shop: "Tower"}})
	_ = saveShelfBoxes(db, []ShelfBox{{ID: "box", Name: "Set", Cover: "A", Albums: []string{"C", "A"}}}, "")
	db.Create(&Asset{AlbumID: "A", Kind: KindCover})
	db.Create(&Asset{ArtistID: "ar", Kind: KindArtist})
	db.Create(&BookletPage{AlbumID: "A", SongID: "2"})
	db.Create(&Extra{AlbumID: "A", Kind: "card"})
	db.Create(&Lyric{SongID: "1", Content: "la"})
	db.Create(&LyricTranslation{SongID: "1", Lang: "en", Content: "la-en"})
	db.Create(&[]SongName{{SongID: "1", Lang: "en", Title: "One", Main: true}, {SongID: "1", Lang: "ja", Title: "いち"}})
	db.Create(&SongMark{SongID: "3", Kind: SongKindAccompaniment})
	db.Create(&SongAccompaniment{SongID: "1", AccompanimentSongID: "3", OffsetMs: 40})
	db.Create(&Lyric{SongID: "5", Content: "lo"})
	l := lib("A: 1 2 3 4", "B: 5 6")
	l.Artists = []ArtistRef{{ArtistID: "ar", Name: "Artist"}}
	return l
}

func TestRebuiltNavidrome(t *testing.T) {
	for _, albums := range []bool{false, true} {
		t.Run(fmt.Sprint("new album ids ", albums), func(t *testing.T) {
			db := refsDB(t)
			l := seed(db)
			sync(t, db, day0, l)
			before := state(t, db)

			other := rebuilt(l, albums)
			preview, err := PreviewLibrary(db, other, day0.Add(time.Hour))
			if err != nil || state(t, db) != before || pluck(db, &SongRef{}, "song_id") != "1 2 3 4 5 6" {
				t.Fatalf("preview changed something (%v)", err)
			}
			res := sync(t, db, day0.Add(time.Hour), other)
			if preview.Albums != res.Albums || preview.Songs != res.Songs || preview.Artists != res.Artists {
				t.Fatalf("preview %+v, then %+v", preview, res)
			}
			want := LibrarySync{Albums: Tally{Same: 1}, Songs: Tally{Linked: 4}, Artists: Tally{Same: 1}}
			if albums {
				want.Albums, want.Artists = Tally{Linked: 1}, Tally{Linked: 1}
			}
			if res.Links = nil; fmt.Sprint(res) != fmt.Sprint(want) {
				t.Fatalf("%+v", res)
			}
			got := state(t, db)
			if albums != strings.Contains(got, `"cover":"A'","albums":["C","A'"]`) {
				t.Fatalf("the album is not in its box:\n%s", got)
			}
			for _, part := range []string{"1' la, 5' lo", "1' en la-en", "1' en One, 1' ja いち", "3' accompaniment", "1' 3' 40", " 2'\n", " mine 3 true\n", "Tower"} {
				if !strings.Contains(got, part) {
					t.Fatalf("no %q in:\n%s", part, got)
				}
			}
			// and back to the old server: everything as it was
			sync(t, db, day0.Add(2*time.Hour), l)
			if got := state(t, db); got != before {
				t.Fatalf("not back:\n%s\nwant:\n%s", got, before)
			}
		})
	}
}

func TestLinksNeedCertainty(t *testing.T) {
	song := func(id, title string, disc, track, secs int) SongRef {
		return SongRef{SongID: id, AlbumID: "A", Title: title, DiscNo: disc, Track: track, Duration: secs}
	}
	for _, tc := range []struct {
		name     string
		old, now []SongRef
		want     string // the id that song x becomes
	}{
		{"same", []SongRef{song("x", "Intro", 1, 1, 100)}, []SongRef{song("y", "ＩＮＴＲＯ ", 1, 1, 101)}, "y"},
		{"renumbered", []SongRef{song("x", "Intro", 1, 1, 100)}, []SongRef{song("y", "Intro", 1, 2, 100)}, "y"},
		{"another recording", []SongRef{song("x", "Intro", 1, 1, 100)}, []SongRef{song("y", "Intro", 1, 1, 180)}, "x"},
		{"another title", []SongRef{song("x", "Intro", 1, 1, 100)}, []SongRef{song("y", "Outro", 1, 1, 100)}, "x"},
		{"twins told apart by place", []SongRef{song("x", "Intro", 1, 1, 100), song("z", "Intro", 2, 1, 100)},
			[]SongRef{song("y", "Intro", 1, 1, 100), song("w", "Intro", 2, 1, 100)}, "y"},
		{"twins moved", []SongRef{song("x", "Intro", 1, 1, 100), song("z", "Intro", 2, 1, 100)},
			[]SongRef{song("y", "Intro", 1, 5, 100), song("w", "Intro", 2, 5, 100)}, "x"},
		{"no title", []SongRef{song("x", "", 1, 1, 100)}, []SongRef{song("y", "", 1, 1, 100)}, "x"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := refsDB(t)
			db.Create(&Lyric{SongID: "x"})
			albums := []AlbumRef{{AlbumID: "A", Name: "A"}}
			sync(t, db, day0, Library{Albums: albums, Songs: tc.old})
			sync(t, db, day0.Add(time.Hour), Library{Albums: albums, Songs: tc.now})
			if got := pluck(db, &Lyric{}, "song_id"); got != tc.want {
				t.Fatalf("lyrics on %q, want %q", got, tc.want)
			}
		})
	}

	t.Run("a copy that was there all along", func(t *testing.T) {
		db := refsDB(t)
		db.Create(&Lyric{SongID: "x"})
		albums := []AlbumRef{{AlbumID: "A", Name: "A"}}
		both := []SongRef{song("x", "Intro", 1, 1, 100), song("y", "Intro", 1, 2, 100)}
		sync(t, db, day0, Library{Albums: albums, Songs: both})
		res := sync(t, db, day0.Add(time.Hour), Library{Albums: albums, Songs: both[1:]})
		if pluck(db, &Lyric{}, "song_id") != "x" || res.Songs != (Tally{Review: 1}) {
			t.Fatalf("%+v", res)
		}
		lost, err := FindLost(db)
		if err != nil || len(lost.Albums) != 1 || lost.Albums[0].Gone || lost.Albums[0].Songs[0].Candidates[0].ID != "y" {
			t.Fatalf("%+v (%v)", lost, err)
		}
	})
	t.Run("two editions", func(t *testing.T) {
		db := refsDB(t)
		db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine"})
		sync(t, db, day0, lib("A: 1 2"))
		l := lib("P: 1p 2p", "Q: 1q 2q")
		for i := range l.Songs {
			l.Songs[i].Title = l.Songs[i].Title[:len("Title 1")]
		}
		l.Albums[0].Name, l.Albums[1].Name = "Name A", "Name A"
		sync(t, db, day0.Add(time.Hour), l)
		lost, _ := FindLost(db)
		if notesOf(t, db) != "A" || len(lost.Albums[0].Candidates) != 2 || lost.Albums[0].Candidates[0].Matched != 2 {
			t.Fatalf("%+v", lost)
		}
	})
}

func TestLinkByHandAndUndo(t *testing.T) {
	db := refsDB(t)
	l := seed(db)
	sync(t, db, day0, l)
	// another server where the album has another name and the target was edited
	other := rebuilt(l, true)
	other.Albums[0].Name = "Renamed"
	shelf := 9
	db.Create(&AlbumMeta{AlbumID: "A'", Notes: "theirs", ShelfOrder: &shelf})
	db.Create(&Asset{AlbumID: "A'", Kind: KindCover})
	db.Create(&BookletPage{AlbumID: "A'", SongID: "2'"})
	db.Create(&Extra{AlbumID: "A'", Kind: "ticket"})
	db.Create(&Lyric{SongID: "1'", Content: "other"})
	db.Create(&LyricTranslation{SongID: "1'", Lang: "ja", Content: "other-ja"})
	sync(t, db, day0.Add(time.Hour), other)
	before := state(t, db)
	lost, err := FindLost(db)
	if err != nil || len(lost.Albums) != 1 || len(lost.Albums[0].Songs) != 3 {
		t.Fatalf("%+v (%v)", lost, err)
	}
	if c := lost.Albums[0].Candidates; len(c) != 1 || c[0].ID != "A'" || c[0].Matched != 4 || !c[0].Occupied {
		t.Fatalf("%+v", c)
	}

	link := func(kind, from, to string, replace bool, want error) {
		t.Helper()
		if err := Link(db, kind, from, to, "me", replace); !errors.Is(err, want) {
			t.Fatalf("link %s to %s: %v, want %v", from, to, err, want)
		}
	}
	link(KindAlbumLink, "A", "A'", false, ErrLinkOccupied)
	link(KindAlbumLink, "A", "nope", true, ErrLinkNoTarget)
	link(KindAlbumLink, "B'", "A'", true, ErrLinkNotLost)
	link(KindSongLink, "1", "nope", true, ErrLinkNoTarget)
	link("x", "A", "A'", true, ErrLinkKind)
	if state(t, db) != before {
		t.Fatal("a refused link changed something")
	}
	link(KindAlbumLink, "A", "A'", true, nil)
	if notesOf(t, db) != "A'" || !strings.Contains(state(t, db), "1 A' card, 2 ~") {
		t.Fatalf("not linked: %s", state(t, db))
	}
	// 2 and 3 went along; 1 waits, its target has lyrics
	lost, _ = FindLost(db)
	if len(lost.Albums) != 1 || lost.Albums[0].ID != "A'" || lost.Albums[0].Gone || len(lost.Albums[0].Songs) != 1 || lost.Albums[0].Songs[0].ID != "1" {
		t.Fatalf("%+v", lost)
	}
	mid := state(t, db)
	link(KindSongLink, "1", "3'", true, ErrLinkSelf)
	link(KindSongLink, "1", "1'", false, ErrLinkOccupied)
	link(KindSongLink, "1", "1'", true, nil)
	if got := state(t, db); !strings.Contains(got, "1' la") || strings.Contains(got, "other") || !strings.Contains(got, "1' 3' 40") {
		t.Fatalf("%s", got)
	}
	if lost, _ = FindLost(db); len(lost.Albums) != 0 {
		t.Fatalf("%+v", lost)
	}

	groups, err := LinkHistory(db, 10)
	if err != nil || len(groups) != 4 || len(groups[1]) != 3 || groups[1][0].Kind != KindAlbumLink || groups[1][0].CreatedBy != "me" {
		t.Fatalf("%+v (%v)", groups, err)
	}
	undo := func(g []Relink, want error) {
		t.Helper()
		if err := Unlink(db, g[0].GroupID, "me"); !errors.Is(err, want) {
			t.Fatalf("undo: %v, want %v", err, want)
		}
	}
	undo(groups[0], nil)
	if got := state(t, db); got != mid {
		t.Fatalf("got:\n%s\nwant:\n%s", got, mid)
	}
	undo(groups[0], gorm.ErrRecordNotFound)
	undo(groups[1], nil)
	if got := state(t, db); got != before {
		t.Fatalf("got:\n%s\nwant:\n%s", got, before)
	}
	// what a person took back is not linked again, but still suggested
	sync(t, db, day0.Add(2*time.Hour), other)
	lost, _ = FindLost(db)
	if state(t, db) != before || len(lost.Albums) != 1 || len(lost.Albums[0].Candidates) != 1 || len(lost.Albums[0].Songs) != 3 {
		t.Fatalf("%+v", lost)
	}
}

func TestUndoRename(t *testing.T) {
	db := refsDB(t)
	db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine"})
	sync(t, db, day0, lib("A: 1 2"))
	// the links are made with the present time, so use it for the syncs too
	now := time.Now().UTC().Truncate(time.Millisecond)
	sync(t, db, now.Add(-2*time.Hour), lib("A2: 1 2"))
	sync(t, db, now.Add(-time.Hour), lib("A3: 1 2"))
	groups, _ := LinkHistory(db, 10)
	if err := Unlink(db, groups[1][0].GroupID, "me"); !errors.Is(err, ErrLinkLater) {
		t.Fatalf("%v", err)
	}
	if err := Unlink(db, groups[0][0].GroupID, "me"); err != nil {
		t.Fatal(err)
	}
	sync(t, db, now.Add(time.Hour), lib("A3: 1 2"))
	lost, _ := FindLost(db)
	if notesOf(t, db) != "A2" || len(lost.Albums) != 1 || len(lost.Albums[0].Candidates) != 1 || lost.Albums[0].Candidates[0].ID != "A3" {
		t.Fatalf("%+v", lost)
	}
}

func TestDataFromBeforeTheRefs(t *testing.T) {
	db := refsDB(t)
	db.Create(&AlbumMeta{AlbumID: "old", Title: "Own title"})
	db.Create(&Lyric{SongID: "gone"})
	sync(t, db, day0, lib("A: 1 2"))
	lost, err := FindLost(db)
	if err != nil || len(lost.Albums) != 2 || lost.Albums[1].Name != "Own title" || lost.Albums[0].Songs[0].ID != "gone" {
		t.Fatalf("%+v (%v)", lost, err)
	}
	if err := Link(db, KindSongLink, "gone", "1", "me", false); err != nil {
		t.Fatal(err)
	}
	if err := Link(db, KindAlbumLink, "old", "A", "me", false); err != nil {
		t.Fatal(err)
	}
}

func TestSearchTargets(t *testing.T) {
	db := refsDB(t)
	db.Create(&Lyric{SongID: "1"})
	db.Create(&AlbumMeta{AlbumID: "Z", Notes: "x"})
	sync(t, db, day0, lib("A: 1 2", "B%: 3", "Z: 9"))
	sync(t, db, day0.Add(time.Hour), lib("A: 1 2", "B%: 3"))
	for _, tc := range []struct{ kind, q, want string }{
		{KindAlbumLink, "name", "A B%"}, {KindAlbumLink, "%", "B%"}, {KindSongLink, "TITLE 1", "1"}, {KindArtistLink, "x", ""},
	} {
		got, err := SearchTargets(db, tc.kind, tc.q, 10)
		var ids []string
		for _, c := range got {
			ids = append(ids, c.ID)
		}
		if err != nil || strings.Join(ids, " ") != tc.want {
			t.Fatalf("%s %q: %v (%v)", tc.kind, tc.q, ids, err)
		}
	}
	got, _ := SearchTargets(db, KindSongLink, "title 1", 10)
	if !got[0].Occupied || got[0].Album != "Name A" {
		t.Fatalf("%+v", got)
	}
}

func TestMigrateAlbumRelinks(t *testing.T) {
	db := refsDB(t)
	db.Exec("CREATE TABLE album_relinks (id integer primary key, from_id text, from_name text, from_artist text, to_id text, to_name text, to_artist text, created_at timestamp)")
	db.Exec("INSERT INTO album_relinks VALUES (1, 'A', 'Old', 'X', 'B', 'New', 'Y', ?)", day0)
	if err := migrateAlbumRelinks(db); err != nil {
		t.Fatal(err)
	}
	db.Create(&AlbumMeta{AlbumID: "B", Notes: "mine"})
	groups, err := LinkHistory(db, 10)
	if err != nil || len(groups) != 1 || groups[0][0].ToName != "New" || !groups[0][0].CreatedAt.Equal(day0) {
		t.Fatalf("%+v (%v)", groups, err)
	}
	if err := Unlink(db, groups[0][0].GroupID, "me"); err != nil || notesOf(t, db) != "A" {
		t.Fatal(err)
	}
	if db.Migrator().HasTable("album_relinks") {
		t.Fatal("still there")
	}
}

func TestDismissDeleted(t *testing.T) {
	db := refsDB(t)
	l := seed(db)
	sync(t, db, day0, l)
	// album A is deleted from Navidrome; another album has a song of the same name
	other := lib("B: 5 6", "C: 7")
	other.Songs[2].Title = l.Songs[0].Title
	other.Artists = l.Artists
	sync(t, db, day0.Add(time.Hour), other)
	before := state(t, db)
	lost, err := FindLost(db)
	if err != nil || len(lost.Albums) != 1 || lost.Albums[0].ID != "A" || !lost.Albums[0].Gone {
		t.Fatalf("%+v (%v)", lost, err)
	}
	if err := Dismiss(db, KindAlbumLink, "B", "me"); !errors.Is(err, ErrLinkNotLost) {
		t.Fatalf("dismissed what is there: %v", err)
	}
	if err := Dismiss(db, "x", "A", "me"); !errors.Is(err, ErrLinkKind) {
		t.Fatal(err)
	}
	if err := Dismiss(db, KindAlbumLink, "A", "me"); err != nil {
		t.Fatal(err)
	}
	if lost, _ = FindLost(db); len(lost.Albums) != 0 {
		t.Fatalf("still listed: %+v", lost)
	}
	if state(t, db) != before {
		t.Fatal("dismissing changed data")
	}
	if res := sync(t, db, day0.Add(2*time.Hour), other); res.Albums.Review+res.Albums.Missing+res.Songs.Review+res.Songs.Missing != 0 {
		t.Fatalf("still counted: %+v", res)
	}
	groups, _ := LinkHistory(db, 10)
	if len(groups) != 1 || groups[0][0].ToID != "" || groups[0][0].FromName != "Name A" || len(groups[0]) != 4 {
		t.Fatalf("%+v", groups)
	}
	// undone, it waits again
	if err := Unlink(db, groups[0][0].GroupID, "me"); err != nil {
		t.Fatal(err)
	}
	if lost, _ = FindLost(db); len(lost.Albums) != 1 {
		t.Fatalf("%+v", lost)
	}
	// dismissed again, then back in Navidrome and gone once more: asked again
	if err := Dismiss(db, KindAlbumLink, "A", "me"); err != nil {
		t.Fatal(err)
	}
	later := time.Now().UTC().Add(time.Hour) // dismissals are dated by the clock
	sync(t, db, later, l)
	sync(t, db, later.Add(time.Hour), other)
	if lost, _ = FindLost(db); len(lost.Albums) != 1 {
		t.Fatalf("%+v", lost)
	}
}
