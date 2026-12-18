package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// Who an album's credit names comes from Navidrome when the file's tags say so
// (subsonic.Album.Artists). Otherwise Navidrome keeps "みきと, まじ娘" as one
// artist, and so does Liner until an editor splits the credit by hand
// (store.ArtistCredit); separators are never guessed at.

// ArtistRef is one artist of an album's credit. ID is empty when there is no
// page to link to.
type ArtistRef struct {
	ID   string `json:"id,omitempty"`
	Name string `json:"name"`
}

const (
	maxCreditNames   = 32
	maxCreditNameLen = 191
)

// foldName is what two spellings of one artist have in common.
func foldName(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

func uniqueNames(names []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, n := range names {
		n = strings.TrimSpace(n)
		if n != "" && !seen[foldName(n)] {
			seen[foldName(n)] = true
			out = append(out, n)
		}
	}
	return out
}

// nameID is the id of an artist known by name only. It is always valid for an
// artist that comes out of a split; findArtist also finds Navidrome's by it.
func nameID(name string) string {
	h := sha256.Sum256([]byte(foldName(name)))
	return store.NameIDPrefix + hex.EncodeToString(h[:16])
}

// creditMarks are the splits set by hand, by store.ArtistCredit key.
type creditMarks map[string][]string

func (s *Server) creditMarks() creditMarks {
	var rows []store.ArtistCredit
	s.db.Find(&rows)
	m := make(creditMarks, len(rows))
	for _, r := range rows {
		var names []string
		if json.Unmarshal([]byte(r.Names), &names) != nil || len(names) == 0 {
			log.Printf("artist credit %q: unreadable split", r.Credit)
			continue
		}
		m[r.Key] = names
	}
	return m
}

func (m creditMarks) split(credit string) []string {
	if len(m) > 0 {
		if names, ok := m[store.ArtistCreditKey(credit)]; ok {
			return names
		}
	}
	return []string{credit}
}

// whole reports whether the names are just the credit itself.
func whole(credit string, names []string) bool {
	return len(names) == 1 && foldName(names[0]) == foldName(credit)
}

// taggedArtists reports whether the file's tags name the artists of the credit
// shown, which may have been changed in Liner.
func taggedArtists(a *subsonic.Album, credit string) bool {
	return len(a.Artists) > 1 && credit == a.Artist
}

// refs are the artists of an album shown with this credit.
func (m creditMarks) refs(a *subsonic.Album, credit string) []ArtistRef {
	if taggedArtists(a, credit) {
		out := make([]ArtistRef, len(a.Artists))
		for i, x := range a.Artists {
			out[i] = ArtistRef{ID: x.ID, Name: x.Name}
		}
		return out
	}
	names := m.split(credit)
	if whole(credit, names) {
		return []ArtistRef{{ID: a.ArtistID, Name: credit}}
	}
	// artists of a credit typed into Liner may have no page
	linked := credit == a.Artist
	out := make([]ArtistRef, len(names))
	for i, n := range names {
		out[i].Name = n
		if linked {
			out[i].ID = nameID(n)
		}
	}
	return out
}

// artistGroup is an artist and the Navidrome artists whose albums are theirs.
type artistGroup struct {
	subsonic.Artist
	sources []string
}

// groupArtists replaces joint credits among Navidrome's artists by the people
// named in them.
func groupArtists(as []subsonic.Artist, marks creditMarks) []*artistGroup {
	out := make([]*artistGroup, 0, len(as))
	by := make(map[string]*artistGroup, len(as))
	type joint struct {
		subsonic.Artist
		names []string
	}
	var joints []joint
	for _, a := range as {
		if names := marks.split(a.Name); !whole(a.Name, names) {
			joints = append(joints, joint{a, names})
			continue
		}
		g := &artistGroup{Artist: a, sources: []string{a.ID}}
		out = append(out, g)
		if by[foldName(a.Name)] == nil {
			by[foldName(a.Name)] = g
		}
	}
	for _, j := range joints {
		for _, n := range j.names {
			key := foldName(n)
			g := by[key]
			if g == nil {
				// the joint credit's picture is better than none
				g = &artistGroup{Artist: subsonic.Artist{ID: nameID(n), Name: n, CoverArt: j.CoverArt, ArtistImageURL: j.ArtistImageURL}}
				by[key] = g
				// keep Navidrome's alphabetical order
				at := slices.IndexFunc(out, func(x *artistGroup) bool { return foldName(x.Name) > key })
				if at < 0 {
					at = len(out)
				}
				out = slices.Insert(out, at, g)
			}
			g.AlbumCount += j.AlbumCount
			g.sources = append(g.sources, j.ID)
		}
	}
	return out
}

func (s *Server) artistGroups(ctx context.Context) ([]*artistGroup, error) {
	as, err := s.sub.Artists(ctx, s.creds())
	if err != nil {
		return nil, err
	}
	return groupArtists(knownArtists(as), s.creditMarks()), nil
}

// findArtist finds an artist by Navidrome's id or by nameID. Navidrome's
// artists outside its album artist list are returned as a group of their own.
func (s *Server) findArtist(ctx context.Context, id string) (*artistGroup, error) {
	groups, err := s.artistGroups(ctx)
	if err != nil {
		return nil, err
	}
	for _, g := range groups {
		if g.ID == id || nameID(g.Name) == id {
			return g, nil
		}
	}
	a, err := s.sub.Artist(ctx, s.creds(), id)
	if err != nil {
		return nil, err
	}
	return &artistGroup{Artist: *a, sources: []string{id}}, nil
}

// artistAlbums collects the albums of every source of the artist.
func (s *Server) artistAlbums(ctx context.Context, g *artistGroup) ([]subsonic.Album, error) {
	if len(g.sources) == 1 && g.sources[0] == g.ID && g.Album != nil {
		return g.Album, nil
	}
	var out []subsonic.Album
	seen := map[string]bool{}
	for _, id := range g.sources {
		a, err := s.sub.Artist(ctx, s.creds(), id)
		if err != nil {
			return nil, err
		}
		for _, al := range a.Album {
			if !seen[al.ID] {
				seen[al.ID] = true
				out = append(out, al)
			}
		}
	}
	return out, nil
}

// splitArtistHits replaces joint credits among search results by those of
// their artists that match the query.
func (s *Server) splitArtistHits(ctx context.Context, q string, hits []subsonic.Artist) ([]subsonic.Artist, error) {
	marks := s.creditMarks()
	if !slices.ContainsFunc(hits, func(a subsonic.Artist) bool { return !whole(a.Name, marks.split(a.Name)) }) {
		return hits, nil
	}
	as, err := s.sub.Artists(ctx, s.creds())
	if err != nil {
		return nil, err
	}
	by := map[string]subsonic.Artist{}
	for _, g := range groupArtists(as, marks) {
		if _, ok := by[foldName(g.Name)]; !ok {
			by[foldName(g.Name)] = g.Artist
		}
	}
	var out []subsonic.Artist
	seen := map[string]bool{}
	add := func(a subsonic.Artist) {
		if !seen[a.ID] {
			seen[a.ID] = true
			out = append(out, a)
		}
	}
	for _, hit := range hits {
		names := marks.split(hit.Name)
		if whole(hit.Name, names) {
			// a track artist may also be half of a joint album credit
			if a, ok := by[foldName(hit.Name)]; ok && strings.HasPrefix(a.ID, store.NameIDPrefix) {
				hit = a
			}
			add(hit)
			continue
		}
		var parts, matching []subsonic.Artist
		for _, n := range names {
			if a, ok := by[foldName(n)]; ok {
				parts = append(parts, a)
				if strings.Contains(foldName(n), foldName(q)) {
					matching = append(matching, a)
				}
			}
		}
		if len(parts) < len(names) {
			add(hit) // a credit of tracks only: its artists may have no page
			continue
		}
		if len(matching) > 0 {
			parts = matching
		}
		for _, a := range parts {
			add(a)
		}
	}
	return out, nil
}

// putAlbumArtists marks by hand which artists the album's credit names. It
// applies to every album with the same credit; no names, or the credit itself,
// undoes it. Artists named by the file's tags cannot be changed here.
func (s *Server) putAlbumArtists(c *gin.Context) {
	var body struct {
		Names []string `json:"names"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	names := uniqueNames(body.Names)
	if len(names) > maxCreditNames {
		bad(c, "too many artists")
		return
	}
	for _, n := range names {
		if utf8.RuneCountInString(n) > maxCreditNameLen || strings.ContainsAny(n, "\x00\r\n") {
			bad(c, "artist names must be a single line of up to 191 characters")
			return
		}
	}
	a, err := s.sub.Album(c, s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	credit := s.loadExtras([]string{a.ID}).view(*a).Artist
	if strings.TrimSpace(credit) == "" {
		bad(c, "this album has no artist")
		return
	}
	if taggedArtists(a, credit) {
		c.JSON(http.StatusConflict, gin.H{"error": "the file's tags already name this album's artists", "code": "tagsAlreadySplit"})
		return
	}
	key := store.ArtistCreditKey(credit)
	if len(names) == 0 || whole(credit, names) {
		err = s.db.Delete(&store.ArtistCredit{}, "credit_key = ?", key).Error
	} else {
		var raw []byte
		if raw, err = json.Marshal(names); err == nil {
			err = s.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(&store.ArtistCredit{
				Key: key, Credit: credit, Names: string(raw), UpdatedBy: session(c).Username,
			}).Error
		}
	}
	if err != nil {
		fail(c, err)
		return
	}
	s.writeAlbum(c, a)
}
