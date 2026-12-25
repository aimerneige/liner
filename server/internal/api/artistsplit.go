package api

import (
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
// artist, and so does Liner until an editor splits that artist by hand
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

// checkNames tells what is wrong with names typed in, if anything.
func checkNames(names []string) string {
	if len(names) > maxCreditNames {
		return "too many artists"
	}
	for _, n := range names {
		if utf8.RuneCountInString(n) > maxCreditNameLen || strings.ContainsAny(n, "\x00\r\n") {
			return "artist names must be a single line of up to 191 characters"
		}
	}
	return ""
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

// putArtistSplit says by hand which artists a joint credit, one artist to
// Navidrome, names; no names put it back together. It applies wherever the
// credit appears. The answer has the artists there are now instead.
func (s *Server) putArtistSplit(c *gin.Context) {
	var body struct {
		Names []string `json:"names"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	names := uniqueNames(body.Names)
	if msg := checkNames(names); msg != "" {
		bad(c, msg)
		return
	}
	refuse := func(status int, code, msg string) {
		c.AbortWithStatusJSON(status, gin.H{"error": msg, "code": code})
	}
	all, err := s.libraryArtists(work(c))
	if err != nil {
		fail(c, err)
		return
	}
	id := c.Param("id")
	i := slices.IndexFunc(all, func(a libraryArtist) bool { return a.ID == id })
	if i < 0 {
		g, err := s.findArtist(work(c), id)
		if err != nil {
			fail(c, err)
			return
		}
		if len(g.aliases) > 0 {
			refuse(http.StatusConflict, "splitMerged", "this artist has merged names; undo the merge first")
			return
		}
		refuse(http.StatusConflict, "splitPart", "this artist comes from a split credit; restore that one first")
		return
	}
	credit := all[i].Name
	key := store.ArtistCreditKey(credit)
	if len(names) == 0 {
		err = s.db.Delete(&store.ArtistCredit{}, "credit_key = ?", key).Error
	} else {
		if _, merged := s.artistAliases().mains[foldName(credit)]; merged {
			refuse(http.StatusConflict, "splitMerged", "this artist has merged names; undo the merge first")
			return
		}
		// with the credit itself among the names, all its albums would become
		// the others' too
		if len(names) < 2 || slices.ContainsFunc(names, func(n string) bool { return foldName(n) == foldName(credit) }) {
			refuse(http.StatusBadRequest, "splitNames", "name at least two artists, none by the whole credit")
			return
		}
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
	groups := groupArtists(all, s.creditMarks(), s.artistAliases())
	out := []ArtistView{}
	for _, g := range groups {
		if slices.Contains(g.ids, id) || slices.ContainsFunc(g.joint, func(j ArtistRef) bool { return j.ID == id }) {
			out = append(out, g.view())
		}
	}
	s.withArtistImages(out)
	c.JSON(http.StatusOK, gin.H{"artists": out})
}
