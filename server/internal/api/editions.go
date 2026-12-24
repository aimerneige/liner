package api

import (
	"cmp"
	"crypto/sha256"
	"fmt"
	"log"
	"net/http"
	"path"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// Editions: two editions of an album that Navidrome took for one, told apart
// by labels that only Liner has. The splitting is in subsonic.Editions.

const maxEditionLabel = 100

func (s *Server) loadEditions() error {
	list, songs, err := store.Editions(s.db)
	if err != nil {
		return err
	}
	var es []subsonic.Edition
	for _, e := range list {
		es = append(es, subsonic.Edition{ID: e.ID, Base: e.BaseID, Label: e.Label})
	}
	var ss []subsonic.EditionSong
	for _, so := range songs {
		ss = append(ss, subsonic.EditionSong{SongID: so.SongID, EditionID: so.EditionID, Path: so.Path})
	}
	s.sub.SetEditions(subsonic.NewEditions(es, ss))
	return nil
}

// followEditions keeps the editions with their songs when the files got new
// ids or paths, and with their album when all of it became another one. Tags
// that now tell the editions apart need nothing: Navidrome's albums win.
func (s *Server) followEditions(albums []subsonic.Album, songs []subsonic.Song) error {
	if !s.sub.Editions().Any() {
		return nil
	}
	// a write-back may have noted where the files are now
	if err := s.loadEditions(); err != nil {
		return err
	}
	eds := s.sub.Editions()
	list, rows, err := store.Editions(s.db)
	if err != nil {
		return err
	}
	byID, byPath := map[string]store.SongEdition{}, map[string]store.SongEdition{}
	for _, r := range rows {
		byID[r.SongID] = r
		if r.Path != "" {
			byPath[r.Path] = r
		}
	}
	there, songThere := map[string]bool{}, map[string]bool{}
	for _, a := range albums {
		there[a.ID] = true
	}
	for _, so := range songs {
		songThere[so.ID] = true
	}
	changed := false
	in := map[string]map[string]bool{} // base -> the albums its editions' songs are in
	rest := map[string]bool{}          // albums with songs of no edition
	for _, so := range songs {
		e, ok := eds.Of(so.ID, so.Path)
		if !ok {
			rest[so.AlbumID] = true
			continue
		}
		if in[e.Base] == nil {
			in[e.Base] = map[string]bool{}
		}
		in[e.Base][so.AlbumID] = true
		p := subsonic.RealPath(so.Path)
		old, known := byID[so.ID]
		if !known {
			old = byPath[p]
			if songThere[old.SongID] {
				continue
			}
		}
		if old.SongID != so.ID || p != "" && p != old.Path {
			if err := store.MoveSongEdition(s.db, old.SongID, store.SongEdition{SongID: so.ID, Path: cmp.Or(p, old.Path)}); err != nil {
				return err
			}
			changed = true
		}
	}
	taken := map[string]bool{}
	for _, e := range list {
		taken[e.BaseID] = true
	}
	for base, now := range in {
		if there[base] || len(now) != 1 {
			continue
		}
		for to := range now {
			if rest[to] && !taken[to] {
				if err := store.MoveEditions(s.db, base, to); err != nil {
					return err
				}
				log.Printf("album editions: %s is now %s", base, to)
				changed = true
			}
		}
	}
	if !changed {
		return nil
	}
	if err := s.loadEditions(); err != nil {
		return err
	}
	s.sub.Editions().Place(songs)
	return nil
}

// editionGroup is songs that belong together: one folder's, or those of one
// format when Navidrome does not tell the folders.
type editionGroup struct {
	Album  string   `json:"album"` // the album they are shown in
	Label  string   `json:"label"`
	Folder string   `json:"folder,omitempty"`
	Format string   `json:"format"`
	Songs  []string `json:"songs"`
	Titles []string `json:"titles"`
}

type editionsView struct {
	Base   string         `json:"base"`
	Split  bool           `json:"split"`
	Groups []editionGroup `json:"groups"`
}

// songFormat is "FLAC 24bit/48kHz", or "MP3 320kbps".
func songFormat(so subsonic.Song) string {
	f := strings.ToUpper(so.Suffix)
	if so.BitDepth > 0 && so.SamplingRate > 0 {
		return strings.TrimSpace(fmt.Sprintf("%s %dbit/%gkHz", f, so.BitDepth, float64(so.SamplingRate)/1000))
	}
	if so.BitRate > 0 {
		return strings.TrimSpace(fmt.Sprintf("%s %dkbps", f, so.BitRate))
	}
	return f
}

func (s *Server) editionsOf(a *subsonic.Album) editionsView {
	eds := s.sub.Editions()
	v := editionsView{Base: a.ID, Groups: []editionGroup{}}
	at := map[string]int{}
	songs := slices.Clone(a.Song)
	slices.SortStableFunc(songs, func(x, y subsonic.Song) int {
		dx, _ := x.Disc()
		dy, _ := y.Disc()
		return cmp.Or(cmp.Compare(dx, dy), cmp.Compare(x.Track, y.Track))
	})
	for _, so := range songs {
		folder, format := "", songFormat(so)
		key := so.AlbumID + "\x00"
		if p := subsonic.RealPath(so.Path); p != "" {
			folder = path.Base(path.Dir(p))
			key += path.Dir(p)
		} else {
			key += so.Suffix + fmt.Sprint(so.BitDepth, so.SamplingRate)
		}
		i, ok := at[key]
		if !ok {
			i = len(v.Groups)
			at[key] = i
			v.Groups = append(v.Groups, editionGroup{Album: so.AlbumID, Label: eds.Label(so.AlbumID), Folder: folder, Format: format})
		}
		v.Split = v.Split || so.AlbumID != a.ID
		v.Groups[i].Songs = append(v.Groups[i].Songs, so.ID)
		v.Groups[i].Titles = append(v.Groups[i].Titles, so.Title)
	}
	slices.SortStableFunc(v.Groups, func(x, y editionGroup) int {
		return cmp.Or(cmp.Compare(b2i(x.Album != a.ID), b2i(y.Album != a.ID)), cmp.Compare(x.Folder, y.Folder))
	})
	return v
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (s *Server) getEditions(c *gin.Context) {
	a, err := s.sub.WholeAlbum(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, s.editionsOf(a))
}

// putEditions replaces the labels of an album: "main" is that of the songs
// that stay the album they are, each of "editions" becomes one of its own.
// An edition keeps its id, and so its data, when "id" names it.
func (s *Server) putEditions(c *gin.Context) {
	var body struct {
		Main     string `json:"main"`
		Editions []struct {
			ID    string   `json:"id"`
			Label string   `json:"label"`
			Songs []string `json:"songs"`
		} `json:"editions"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "main and editions are required")
		return
	}
	a, err := s.sub.WholeAlbum(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	wrong := func(why string) {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": why, "code": "badEditions"})
	}
	songs, ids := map[string]subsonic.Song{}, map[string]bool{}
	for _, so := range a.Song {
		songs[so.ID] = so
		ids[so.AlbumID] = true
	}
	total := len(songs)
	main := strings.TrimSpace(noNUL(body.Main))
	labels := map[string]bool{foldName(main): true}
	used := map[string]bool{a.ID: true}
	for _, e := range body.Editions {
		if e.ID != "" && (used[e.ID] || !ids[e.ID]) {
			wrong("no such edition")
			return
		}
		if e.ID != "" {
			used[e.ID] = true
		}
	}
	var list []store.AlbumEdition
	var rows []store.SongEdition
	if len(body.Editions) > 0 {
		list = append(list, store.AlbumEdition{ID: a.ID, BaseID: a.ID, Label: main})
	}
	for _, e := range body.Editions {
		label := strings.TrimSpace(noNUL(e.Label))
		if label == "" || labels[foldName(label)] || len(e.Songs) == 0 || utf8.RuneCountInString(label) > maxEditionLabel {
			wrong("every edition needs a label of its own and songs")
			return
		}
		labels[foldName(label)] = true
		id := e.ID
		// the same label gives the same id, so taking a split back and making
		// it again finds the edition's data
		for n := 0; id == "" || e.ID == "" && used[id]; n++ {
			sum := sha256.Sum256(fmt.Append(nil, a.ID, "\x00", foldName(label), "\x00", n))
			id = fmt.Sprintf("%s~%x", a.ID[:min(len(a.ID), 50)], sum[:5])
		}
		used[id] = true
		list = append(list, store.AlbumEdition{ID: id, BaseID: a.ID, Label: label})
		for _, song := range e.Songs {
			so, ok := songs[song]
			if !ok {
				wrong("a song is not on the album, or in two editions")
				return
			}
			delete(songs, song)
			rows = append(rows, store.SongEdition{SongID: song, EditionID: id, Path: subsonic.RealPath(so.Path)})
		}
	}
	if total > 0 && len(songs) == 0 || utf8.RuneCountInString(main) > maxEditionLabel {
		wrong("some songs have to stay the album they are")
		return
	}
	if err := store.ReplaceEditions(s.db, a.ID, list, rows); err != nil {
		fail(c, err)
		return
	}
	if err := s.loadEditions(); err != nil {
		fail(c, err)
		return
	}
	s.wakeLibrary()
	s.sub.Editions().Place(a.Song)
	// songs of an edition that is no more are back on the album
	for i := range a.Song {
		if _, ok := s.sub.Editions().Of(a.Song[i].ID, a.Song[i].Path); !ok {
			a.Song[i].AlbumID = a.ID
		}
	}
	c.JSON(200, s.editionsOf(a))
}
