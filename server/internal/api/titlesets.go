package api

import (
	"cmp"
	"context"
	"errors"
	"log"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/langtag"
	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
	"liner/internal/vgmdb"
)

// Titles of an album's songs in other languages, from VGMdb and MusicBrainz.
// They are only looked up when an editor asks, one album at a time, and nothing
// is saved here: the editor fills them in and saves what is right.

// titleSet is the album's titles in one language.
type titleSet struct {
	Lang string `json:"lang"` // the likeliest one, for a person to check
	// Source tells sets of the same catalogue apart, e.g. the edition.
	Source string            `json:"source,omitempty"`
	Titles map[string]string `json:"titles"` // by song id
}

type vgmdbDisc struct {
	vgmdb.Match
	// Named: its name is the album's as well
	Named bool `json:"named"`
}

func (s *Server) vgmdbFailed(c *gin.Context, err error) {
	if errors.Is(err, context.Canceled) {
		c.Abort() // the editor went away while waiting for its turn
		return
	}
	log.Printf("album %s: %v", c.Param("id"), err)
	c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "code": "vgmdbFailed"})
}

// titleDisc is the album with the songs of the disc asked for, in order.
func (s *Server) titleDisc(c *gin.Context) (*subsonic.Album, []musicbrainz.Song, bool) {
	if !s.settingOn(setVGMdb) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "VGMdb is turned off in the settings", "code": "vgmdbOff"})
		return nil, nil, false
	}
	no, err := strconv.Atoi(c.DefaultQuery("no", "1"))
	if err != nil {
		bad(c, "no must be a disc number")
		return nil, nil, false
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return nil, nil, false
	}
	for _, d := range s.releaseAlbum(a).Discs() {
		if d[0].Disc == no {
			return a, d, true
		}
	}
	bad(c, "no such disc")
	return nil, nil, false
}

// vgmdbDiscs lists the discs at VGMdb that may be one of the album's.
func (s *Server) vgmdbDiscs(c *gin.Context) {
	a, songs, ok := s.titleDisc(c)
	if !ok {
		return
	}
	lengths, key := make([]float64, len(songs)), ""
	for i, so := range songs {
		if so.No != i+1 || so.Length <= 0 || len(songs) > 99 {
			c.JSON(http.StatusConflict, gin.H{"error": "VGMdb can only be searched with every track of the disc", "code": "discIncomplete"})
			return
		}
		lengths[i] = so.Length
		key += strconv.Itoa(int(so.Length)) + " "
	}
	found, err := cachedSearch(work(c), s, "vgmdb-find", key, func() ([]vgmdb.Match, error) { return s.vgmdb.Find(work(c), lengths) })
	if err != nil {
		s.vgmdbFailed(c, err)
		return
	}
	name := s.releaseAlbum(a).Title
	out := make([]vgmdbDisc, len(found))
	for i, m := range found {
		title := m.Title // "album / artist"
		if at := strings.LastIndex(title, " / "); at > 0 {
			title = title[:at]
		}
		out[i] = vgmdbDisc{m, musicbrainz.SameTitle(name, title)}
	}
	// other albums of the same lengths often come first
	slices.SortStableFunc(out, func(x, y vgmdbDisc) int {
		rank := map[bool]int{true: 0, false: 1}
		return cmp.Compare(rank[x.Named], rank[y.Named])
	})
	c.JSON(200, gin.H{"discs": out})
}

// vgmdbTitles are the titles of a disc at VGMdb, in each language it has.
func (s *Server) vgmdbTitles(c *gin.Context) {
	_, songs, ok := s.titleDisc(c)
	if !ok {
		return
	}
	album, disc := c.Param("album"), c.Param("disc")
	got := map[string][]string{}
	for _, lang := range vgmdb.Langs {
		titles, err := cachedSearch(work(c), s, "vgmdb-titles", album+" "+disc+" "+lang, func() ([]string, error) { return s.vgmdb.Titles(work(c), album, disc, lang) })
		if errors.Is(err, vgmdb.ErrNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error(), "code": "notFound"})
			return
		}
		if err != nil {
			s.vgmdbFailed(c, err)
			return
		}
		got[lang] = titles
	}
	sets := []titleSet{}
	for _, t := range tellApart(got) {
		set := titleSet{Lang: t.lang, Titles: map[string]string{}}
		for _, so := range songs {
			if so.No <= len(t.titles) && t.titles[so.No-1] != "" {
				set.Titles[so.ID] = t.titles[so.No-1]
			}
		}
		if len(set.Titles) > 0 {
			sets = append(sets, set)
		}
	}
	c.JSON(200, gin.H{"sets": sets})
}

type langTitles struct {
	lang   string
	titles []string
}

// tellApart drops the languages VGMdb has no titles in and answered with
// another one's.
func tellApart(got map[string][]string) []langTitles {
	ja, romaji, en := got["ja"], got[langtag.Romaji], got["en"]
	out := []langTitles{}
	if len(ja) > 0 {
		lang := "ja"
		if len(differing(ja, romaji)) == 0 && langtag.Guess(join(ja)) == langtag.Unknown {
			lang = langtag.Unknown // not a Japanese album, or one with English titles only
		}
		out = append(out, langTitles{lang, ja})
	}
	own := func(t []string) bool { return len(t) > 0 && !slices.Equal(t, ja) }
	switch {
	case own(romaji) && own(en) && !slices.Equal(romaji, en):
		out = append(out, langTitles{langtag.Romaji, romaji}, langTitles{"en", en})
	case own(romaji) || own(en):
		t := romaji
		if !own(romaji) {
			t = en
		}
		lang := "en"
		if langtag.IsRomaji(differing(t, ja)) {
			lang = langtag.Romaji
		}
		out = append(out, langTitles{lang, t})
	}
	return out
}

func join(titles []string) string {
	s := ""
	for _, t := range titles {
		s += t + "\n"
	}
	return s
}

// differing are the titles that are others in the other list.
func differing(titles, other []string) []string {
	var out []string
	for i, t := range titles {
		if i >= len(other) || other[i] != t {
			out = append(out, t)
		}
	}
	return out
}

// releaseTitles are the titles on the other editions of the MusicBrainz release
// the album is.
func (s *Server) releaseTitles(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	var m store.AlbumMeta
	if err := s.db.Select("release_id").Where("album_id = ?", c.Param("id")).Limit(1).Find(&m).Error; err != nil {
		fail(c, err)
		return
	}
	if m.ReleaseID == "" {
		c.JSON(http.StatusConflict, gin.H{"error": "the album has no MusicBrainz release", "code": "releaseNotLinked"})
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	editions, err := cachedSearch(work(c), s, "mb-editions", m.ReleaseID, func() ([]musicbrainz.Release, error) { return s.releases.Editions(work(c), m.ReleaseID) })
	if err != nil {
		releaseFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"sets": editionSets(editions, s.releaseAlbum(a))})
}

// editionSets are the editions' titles for the album's songs, each once.
func editionSets(editions []musicbrainz.Release, al musicbrainz.Album) []titleSet {
	var all []titleSet
	var ja map[string]string
	for _, r := range editions {
		set := titleSet{Lang: r.Lang, Source: r.Title, Titles: map[string]string{}}
		for id, t := range r.Tracks(al) {
			if t.Title != "" {
				set.Titles[id] = t.Title
			}
		}
		if 2*len(set.Titles) < len(al.Songs) || len(set.Titles) == 0 {
			continue // another selection of songs
		}
		if set.Lang == "ja" && ja == nil {
			ja = set.Titles
		}
		all = append(all, set)
	}
	out := []titleSet{}
	for _, set := range all {
		// romanised titles are often entered as English
		if set.Lang == "en" && ja != nil {
			var other []string
			for id, t := range set.Titles {
				if ja[id] != t {
					other = append(other, t)
				}
			}
			if langtag.IsRomaji(other) {
				set.Lang = langtag.Romaji
			}
		}
		if !slices.ContainsFunc(out, func(o titleSet) bool { return o.Lang == set.Lang && maps.Equal(o.Titles, set.Titles) }) {
			out = append(out, set)
		}
	}
	return out
}
