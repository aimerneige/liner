package store

import (
	"testing"
	"time"
)

// A write-back retitles the songs and renames their files: Navidrome gives
// them and their album new ids that nothing in the tags ties to the old ones.
// The moves Liner kept hand the data over all the same.
func TestFollowFileMoves(t *testing.T) {
	db := refsDB(t)
	before := lib("A: 1 2")
	before.Songs[0].Path, before.Songs[1].Path = "/music/Old/01.flac", "/music/Old/02.flac"
	db.Create(&AlbumMeta{AlbumID: "A", Notes: "mine"})
	db.Create(&Lyric{SongID: "1", Content: "la"})
	db.Create(&SongName{SongID: "2", Lang: "ja", Title: "に", Main: true})
	sync(t, db, day0, before)

	if err := PutFileMoves(db, []FileMove{
		{SongID: "1", AlbumID: "A", Path: "/music/Artist/New (2020)/01 Eins.flac", CreatedAt: day0},
		{SongID: "2", AlbumID: "A", Path: "/music/Artist/New (2020)/02 に.flac", CreatedAt: day0},
	}); err != nil {
		t.Fatal(err)
	}
	after := Library{
		Albums: []AlbumRef{{AlbumID: "B", Name: "Something else"}},
		Songs: []SongRef{
			{SongID: "x", AlbumID: "B", Title: "Eins", Track: 1, Path: "/music/Artist/New (2020)/01 Eins.flac"},
			{SongID: "y", AlbumID: "B", Title: "に", Track: 2, Path: "/music/Artist/New (2020)/02 に.flac"},
		},
	}
	sync(t, db, day0.Add(time.Hour), after)

	if got := notesOf(t, db); got != "B" {
		t.Fatalf("album data is with %s", got)
	}
	if got := pluck(db, &Lyric{}, "song_id"); got != "x" {
		t.Fatalf("lyrics of %q", got)
	}
	if got := pluck(db, &SongName{}, "song_id"); got != "y" {
		t.Fatalf("titles of %q", got)
	}
	if got := pluck(db, &FileMove{}, "song_id"); got != "" {
		t.Fatalf("moves left: %q", got)
	}
}

// A move that never shows up is forgotten after a while; one whose song kept
// its id is done at once.
func TestFileMovesExpire(t *testing.T) {
	db := refsDB(t)
	l := lib("A: 1 2")
	l.Songs[0].Path, l.Songs[1].Path = "/m/1.flac", "/m/2.flac"
	sync(t, db, day0, l)
	PutFileMoves(db, []FileMove{
		{SongID: "1", AlbumID: "A", Path: "/m/1.flac", CreatedAt: day0},
		{SongID: "2", AlbumID: "A", Path: "/m/elsewhere.flac", CreatedAt: day0},
	})
	sync(t, db, day0.Add(time.Hour), l)
	if got := pluck(db, &FileMove{}, "song_id"); got != "2" {
		t.Fatalf("moves left: %q", got)
	}
	sync(t, db, day0.Add(moveTTL+time.Hour), l)
	if got := pluck(db, &FileMove{}, "song_id"); got != "" {
		t.Fatalf("moves left: %q", got)
	}
}
