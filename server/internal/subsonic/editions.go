package subsonic

import (
	"context"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"slices"
	"strings"
)

// Navidrome files two editions of an album under one id when their tags do not
// tell them apart. Somebody can label them in Liner, which then shows each as
// an album of its own; the music files and Navidrome know nothing of it. This
// happens here, where answers come in, so the rest of Liner only ever sees the
// separate albums.

// Edition is one labelled edition of a Navidrome album. The main one keeps the
// album's id (ID == Base), and with it what Liner had stored for the album;
// songs that belong to no other edition are in it.
type Edition struct {
	ID    string
	Base  string
	Label string
}

func (e Edition) Main() bool { return e.ID == e.Base }

// EditionSong puts a song into an edition. Path finds it again when Navidrome
// gave the file a new id; empty when Navidrome does not report real paths.
type EditionSong struct {
	SongID    string
	EditionID string
	Path      string
}

// Editions are all labelled editions. A nil one is valid and empty.
type Editions struct {
	byID   map[string]Edition
	others map[string][]Edition // base -> its editions but the main one
	songs  map[string]string    // song id -> edition id
	paths  map[string]string    // path -> edition id
	rev    string
}

func NewEditions(list []Edition, songs []EditionSong) *Editions {
	e := &Editions{byID: map[string]Edition{}, others: map[string][]Edition{}, songs: map[string]string{}, paths: map[string]string{}}
	for _, x := range list {
		e.byID[x.ID] = x
		if !x.Main() {
			e.others[x.Base] = append(e.others[x.Base], x)
		}
	}
	for _, so := range songs {
		e.songs[so.SongID] = so.EditionID
		if so.Path != "" {
			e.paths[so.Path] = so.EditionID
		}
	}
	h := fnv.New64a()
	_ = json.NewEncoder(h).Encode([]any{list, songs})
	e.rev = fmt.Sprintf("%x", h.Sum64())
	return e
}

// Rev changes with the editions.
func (e *Editions) Rev() string {
	if e == nil {
		return ""
	}
	return e.rev
}

// Any tells whether an album is split at all.
func (e *Editions) Any() bool { return e != nil && len(e.others) > 0 }

// Base is the Navidrome album an id stands for.
func (e *Editions) Base(id string) string {
	if e != nil {
		if x, ok := e.byID[id]; ok {
			return x.Base
		}
	}
	return id
}

// Of is the edition other than the main one a song was put into, wherever
// Navidrome has it now.
func (e *Editions) Of(songID, path string) (Edition, bool) {
	if e == nil {
		return Edition{}, false
	}
	id, ok := e.songs[songID]
	if !ok {
		id = e.paths[RealPath(path)]
	}
	x, ok := e.byID[id]
	return x, ok && !x.Main()
}

// Album is the album a song of Navidrome's album is shown in.
func (e *Editions) Album(songID, path, album string) string {
	if x, ok := e.Of(songID, path); ok && x.Base == album {
		return x.ID
	}
	return album
}

// Place gives songs the albums they are shown in.
func (e *Editions) Place(songs []Song) {
	if !e.Any() {
		return
	}
	for i := range songs {
		so := &songs[i]
		if id := e.Album(so.ID, so.Path, so.AlbumID); id != so.AlbumID {
			so.AlbumID = id
			if so.Parent != "" {
				so.Parent = id
			}
		}
	}
}

// parts are the editions of an album read with its songs, the main one first,
// without those that have no songs. An album nobody split is its only part.
func (e *Editions) parts(a Album) []Album {
	if e == nil {
		return []Album{a}
	}
	a.Edition = e.byID[a.ID].Label
	others := e.others[a.ID]
	if len(others) == 0 {
		return []Album{a}
	}
	by := map[string][]Song{}
	for _, so := range a.Song {
		id := e.Album(so.ID, so.Path, a.ID)
		so.AlbumID = id
		if so.Parent != "" {
			so.Parent = id
		}
		by[id] = append(by[id], so)
	}
	var out []Album
	for _, x := range append([]Edition{{ID: a.ID, Base: a.ID, Label: a.Edition}}, others...) {
		songs := by[x.ID]
		if len(songs) == 0 {
			continue
		}
		p := a
		p.ID, p.Edition, p.Song = x.ID, x.Label, songs
		p.SongCount, p.Duration, p.PlayCount = len(songs), 0, 0
		for _, so := range songs {
			p.Duration += so.Duration
			p.PlayCount += so.PlayCount
		}
		if !x.Main() {
			p.Version = x.Label
			if songs[0].CoverArt != "" {
				p.CoverArt = songs[0].CoverArt
			}
		}
		out = append(out, p)
	}
	return out
}

// SetEditions replaces the editions answers are split by.
func (c *Client) SetEditions(e *Editions) { c.editions.Store(e) }

func (c *Client) Editions() *Editions { return c.editions.Load() }

// Expand puts the editions of split albums in the place of each in a list as
// Navidrome gave it.
func (c *Client) Expand(ctx context.Context, cr Creds, list []Album) ([]Album, error) {
	e := c.Editions()
	if e == nil {
		return list, nil
	}
	out := make([]Album, 0, len(list))
	for _, a := range list {
		if len(e.others[a.ID]) > 0 {
			whole, err := c.album(ctx, cr, a.ID)
			if IsCode(err, ErrCodeNotFound) {
				continue // gone since the list was read
			} else if err != nil {
				return nil, err
			}
			a.Song = whole.Song
		}
		for _, p := range e.parts(a) {
			p.Song = nil
			out = append(out, p)
		}
	}
	return out, nil
}

// WholeAlbum is Navidrome's album with the songs of all editions, each with
// the id of the edition it is in. id may be that of any of them.
func (c *Client) WholeAlbum(ctx context.Context, cr Creds, id string) (*Album, error) {
	e := c.Editions()
	a, err := c.album(ctx, cr, e.Base(id))
	if err != nil {
		return nil, err
	}
	e.Place(a.Song)
	return a, nil
}

// Album is an album with its songs.
func (c *Client) Album(ctx context.Context, cr Creds, id string) (*Album, error) {
	e := c.Editions()
	base := e.Base(id)
	a, err := c.album(ctx, cr, base)
	if err != nil {
		return nil, err
	}
	if e == nil || len(e.others[base]) == 0 {
		a.Edition = e.Label(id)
		return a, nil
	}
	parts := e.parts(*a)
	if i := slices.IndexFunc(parts, func(p Album) bool { return p.ID == id }); i >= 0 {
		return &parts[i], nil
	}
	return nil, &Error{Code: ErrCodeNotFound, Message: "no songs in this edition"}
}

// Label is the one an album has in Liner, if any.
func (e *Editions) Label(id string) string {
	if e == nil {
		return ""
	}
	return e.byID[id].Label
}

// RealPath is a song's path if it is the file's own, with forward slashes.
// Unless told to report real paths, Navidrome makes up a relative one from the
// tags, which two editions share.
func RealPath(p string) string {
	p = strings.ReplaceAll(p, `\`, "/")
	if strings.HasPrefix(p, "/") || windowsDrive.MatchString(p) {
		return p
	}
	return ""
}
