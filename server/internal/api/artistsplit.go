package api

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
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
	if msg := checkNames(names); msg != "" {
		bad(c, msg)
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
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
