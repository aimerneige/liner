package api

import (
	"cmp"
	"context"
	"log"
	"net/http"
	"slices"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"
	"golang.org/x/text/collate"
	"golang.org/x/text/language"
	"gorm.io/gorm"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// The artists Liner shows are Navidrome's album artists and the performers of
// songs on others' albums, with joint credits taken apart (artistsplit.go) and
// the names of one artist put together (store.ArtistAlias). Names are only
// merged by hand.

// artistAliases are the names merged by hand.
type artistAliases struct {
	mains map[string]string   // foldName of an alias, or of a main name -> main name
	names map[string][]string // foldName of a main name -> its aliases
}

func newArtistAliases(rows []store.ArtistAlias) artistAliases {
	a := artistAliases{mains: map[string]string{}, names: map[string][]string{}}
	for _, r := range rows {
		a.mains[foldName(r.Name)] = r.Main
		a.mains[foldName(r.Main)] = r.Main
		a.names[foldName(r.Main)] = append(a.names[foldName(r.Main)], r.Name)
	}
	for _, names := range a.names {
		slices.Sort(names)
	}
	return a
}

func (s *Server) artistAliases() artistAliases {
	var rows []store.ArtistAlias
	s.db.Find(&rows)
	return newArtistAliases(rows)
}

// main is the name an artist goes by.
func (a artistAliases) main(name string) string {
	if m, ok := a.mains[foldName(name)]; ok {
		return m
	}
	return name
}

// libraryArtist is one of Navidrome's artists, who may be a joint credit.
type libraryArtist struct {
	subsonic.Artist
	songs int  // performed
	album bool // has albums
}

// artistGroup is an artist and Navidrome's artists they are made up of.
type artistGroup struct {
	subsonic.Artist
	aliases []string
	songs   int
	// ids are the artist's own, with ID first: what is theirs in Liner may be
	// filed under any of them
	ids []string
	// the artists, joint credits too, whose albums and whose songs are theirs
	sources, credits []string
	// joint are the credits split by hand that name the artist
	joint []ArtistRef
}

func (g *artistGroup) add(a libraryArtist) {
	if a.album {
		g.AlbumCount += a.AlbumCount
		g.sources = append(g.sources, a.ID)
	}
	if a.songs > 0 {
		g.songs += a.songs
		g.credits = append(g.credits, a.ID)
	}
}

// groupArtists replaces joint credits among Navidrome's artists by the people
// named in them, and puts the names of one artist together.
func groupArtists(as []libraryArtist, marks creditMarks, aliases artistAliases) []*artistGroup {
	out := make([]*artistGroup, 0, len(as))
	by := make(map[string]*artistGroup, len(as))
	type joint struct {
		libraryArtist
		names []string
	}
	var joints []joint
	for _, a := range as {
		if names := marks.split(a.Name); !whole(a.Name, names) {
			joints = append(joints, joint{a, names})
			continue
		}
		g := &artistGroup{Artist: a.Artist, ids: []string{a.ID}}
		g.AlbumCount = 0
		g.add(a)
		out = append(out, g)
		if by[foldName(a.Name)] == nil {
			by[foldName(a.Name)] = g
		}
	}
	for _, j := range joints {
		for _, n := range j.names {
			g := by[foldName(n)]
			if g == nil {
				// the joint credit's picture is better than none
				id := nameID(n)
				g = &artistGroup{Artist: subsonic.Artist{ID: id, Name: n, CoverArt: j.CoverArt, ArtistImageURL: j.ArtistImageURL}, ids: []string{id}}
				by[foldName(n)] = g
				out = append(out, g)
			}
			g.add(j.libraryArtist)
			g.joint = append(g.joint, ArtistRef{ID: j.ID, Name: j.Name})
		}
	}
	return mergeArtists(out, by, aliases)
}

// mergeArtists puts the names of one artist together under the main one. by
// has the groups by foldName.
func mergeArtists(groups []*artistGroup, by map[string]*artistGroup, aliases artistAliases) []*artistGroup {
	if len(aliases.mains) == 0 {
		return groups
	}
	out := make([]*artistGroup, 0, len(groups))
	merged := map[string]*artistGroup{}
	for _, g := range groups {
		main, ok := aliases.mains[foldName(g.Name)]
		if !ok {
			out = append(out, g)
			continue
		}
		key := foldName(main)
		m := merged[key]
		if m == nil {
			if m = by[key]; m == nil {
				// nobody is credited by the main name at the moment
				id := nameID(main)
				m = &artistGroup{Artist: subsonic.Artist{ID: id, CoverArt: g.CoverArt, ArtistImageURL: g.ArtistImageURL}, ids: []string{id}}
			}
			m.Name, m.aliases = main, aliases.names[key]
			merged[key] = m
			out = append(out, m)
		}
		if g == m {
			continue
		}
		m.AlbumCount += g.AlbumCount
		m.songs += g.songs
		for _, j := range g.joint {
			if !slices.Contains(m.joint, j) {
				m.joint = append(m.joint, j)
			}
		}
		for _, x := range []struct {
			to   *[]string
			from []string
		}{{&m.ids, g.ids}, {&m.sources, g.sources}, {&m.credits, g.credits}} {
			for _, id := range x.from {
				if !slices.Contains(*x.to, id) {
					*x.to = append(*x.to, id)
				}
			}
		}
	}
	return out
}

// artistGroups are all the artists, in no particular order.
func (s *Server) artistGroups(ctx context.Context) ([]*artistGroup, error) {
	all, err := s.libraryArtists(ctx)
	if err != nil {
		return nil, err
	}
	return groupArtists(all, s.creditMarks(), s.artistAliases()), nil
}

// libraryArtists are Navidrome's artists as they are: album artists and the
// performers of songs.
func (s *Server) libraryArtists(ctx context.Context) ([]libraryArtist, error) {
	as, err := s.sub.Artists(ctx, s.creds())
	if err != nil {
		return nil, err
	}
	// Navidrome lists album artists only; the others are known from the last
	// time the library was read
	var refs []store.ArtistRef
	if err := s.db.Where("songs > 0 AND gone_at IS NULL").Find(&refs).Error; err != nil {
		return nil, err
	}
	songs := make(map[string]int, len(refs))
	for _, r := range refs {
		songs[r.ArtistID] = r.Songs
	}
	all := make([]libraryArtist, 0, len(as)+len(refs))
	listed := make(map[string]bool, len(as))
	for _, a := range knownArtists(as) {
		listed[a.ID] = true
		all = append(all, libraryArtist{Artist: a, songs: songs[a.ID], album: true})
	}
	for _, r := range refs {
		if !listed[r.ArtistID] && !isUnknownArtist(r.Name) && strings.TrimSpace(r.Name) != "" {
			// "ar-" and the id is what Navidrome calls an artist's picture
			all = append(all, libraryArtist{Artist: subsonic.Artist{ID: r.ArtistID, Name: r.Name, CoverArt: "ar-" + r.ArtistID}, songs: r.Songs})
		}
	}
	return all, nil
}

// sortArtists puts them in alphabetical order, like Navidrome without regard
// to case, accents or a leading article.
func sortArtists(gs []*artistGroup) {
	col := collate.New(language.Und, collate.Loose)
	var buf collate.Buffer
	keys := make(map[*artistGroup]string, len(gs))
	for _, g := range gs {
		name := strings.TrimSpace(g.Name)
		if first, rest, ok := strings.Cut(name, " "); ok && slices.Contains(articles, strings.ToLower(first)) {
			name = rest
		}
		keys[g] = string(col.KeyFromString(&buf, name))
		buf.Reset()
	}
	slices.SortStableFunc(gs, func(a, b *artistGroup) int {
		return cmp.Or(cmp.Compare(keys[a], keys[b]), cmp.Compare(a.Name, b.Name))
	})
}

// articles are the ones Navidrome ignores by default.
var articles = strings.Fields("the el la los las le les os as o a")

// findArtist finds an artist by Navidrome's id or by nameID, of any of their
// names. Navidrome's other artists, such as composers and joint credits, are
// returned as a group of their own.
func (s *Server) findArtist(ctx context.Context, id string) (*artistGroup, error) {
	groups, err := s.artistGroups(ctx)
	if err != nil {
		return nil, err
	}
	for _, g := range groups {
		if slices.Contains(g.ids, id) {
			return g, nil
		}
	}
	if strings.HasPrefix(id, store.NameIDPrefix) {
		for _, g := range groups {
			if nameID(g.Name) == id || slices.ContainsFunc(g.aliases, func(n string) bool { return nameID(n) == id }) {
				return g, nil
			}
		}
	}
	a, err := s.sub.Artist(ctx, s.creds(), id)
	if err != nil {
		return nil, err
	}
	g := &artistGroup{Artist: *a, ids: []string{id}, sources: []string{id}}
	var ref store.ArtistRef
	if s.db.Where("artist_id = ? AND songs > 0", id).Limit(1).Find(&ref).RowsAffected > 0 {
		g.songs, g.credits = ref.Songs, []string{id}
	}
	return g, nil
}

// artistIDs tells for each id which ones the same artist has, itself included.
func (s *Server) artistIDs(ctx context.Context, ids ...string) [][]string {
	out := make([][]string, len(ids))
	for i, id := range ids {
		out[i] = []string{id}
	}
	if len(ids) == 0 || len(s.artistAliases().mains) == 0 {
		return out
	}
	groups, err := s.artistGroups(ctx)
	if err != nil {
		log.Printf("merged artists: %v", err)
		return out
	}
	for i, id := range ids {
		for _, g := range groups {
			if slices.Contains(g.ids, id) {
				out[i] = g.ids
				break
			}
		}
	}
	return out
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

// artistSongs are the songs the artist performs on albums other than these,
// newest album first.
func (s *Server) artistSongs(ctx context.Context, g *artistGroup, albumIDs []string) ([]SongView, error) {
	refs, err := store.SongsBy(s.db, g.credits)
	if err != nil {
		return nil, err
	}
	wanted := map[string]bool{}
	var from []string
	for _, r := range refs {
		if r.AlbumID == "" || slices.Contains(albumIDs, r.AlbumID) {
			continue
		}
		wanted[r.SongID] = true
		if !slices.Contains(from, r.AlbumID) {
			from = append(from, r.AlbumID)
		}
	}
	// Subsonic has no list of an artist's songs, so ask for their albums
	albums := make([]*subsonic.Album, len(from))
	errs := make([]error, len(from))
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for i, id := range from {
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			albums[i], errs[i] = s.sub.Album(ctx, s.creds(), id)
		})
	}
	wg.Wait()
	var songs []subsonic.Song
	years := map[string]int{}
	for i, a := range albums {
		if subsonic.IsCode(errs[i], subsonic.ErrCodeNotFound) {
			continue // gone since the library was read
		}
		if errs[i] != nil {
			return nil, errs[i]
		}
		years[a.ID] = a.Year
		for _, so := range a.Song {
			if wanted[so.ID] {
				songs = append(songs, so)
			}
		}
	}
	out := make([]SongView, 0, len(songs))
	for _, so := range knownSongs(songs) {
		out = append(out, songView(so))
	}
	slices.SortStableFunc(out, func(a, b SongView) int {
		return cmp.Or(cmp.Compare(years[b.AlbumID], years[a.AlbumID]), cmp.Compare(a.Album, b.Album), cmp.Compare(a.AlbumID, b.AlbumID),
			cmp.Compare(a.DiscNumber, b.DiscNumber), cmp.Compare(a.Track, b.Track))
	})
	s.decorateSongs(out)
	return out, nil
}

// artistHits shows search results as the artists page does: joint credits as
// those of their artists that match the query, merged names as one artist.
func (s *Server) artistHits(ctx context.Context, q string, hits []subsonic.Artist) ([]ArtistView, error) {
	out := []ArtistView{}
	marks, aliases := s.creditMarks(), s.artistAliases()
	if len(marks) == 0 && len(aliases.mains) == 0 {
		for _, a := range hits {
			out = append(out, artistView(a))
		}
		return out, nil
	}
	groups, err := s.artistGroups(ctx)
	if err != nil {
		return nil, err
	}
	byID, by := map[string]*artistGroup{}, map[string]*artistGroup{}
	for _, g := range groups {
		for _, id := range g.ids {
			byID[id] = g
		}
		for _, n := range append([]string{g.Name}, g.aliases...) {
			if by[foldName(n)] == nil {
				by[foldName(n)] = g
			}
		}
	}
	seen := map[string]bool{}
	add := func(v ArtistView) {
		if !seen[v.ID] {
			seen[v.ID] = true
			out = append(out, v)
		}
	}
	for _, hit := range hits {
		names := marks.split(hit.Name)
		if whole(hit.Name, names) {
			if g := byID[hit.ID]; g != nil {
				add(g.view())
			} else if g := by[foldName(hit.Name)]; g != nil && (len(g.aliases) > 0 || strings.HasPrefix(g.ID, store.NameIDPrefix)) {
				// a track artist may also be half of a joint album credit
				add(g.view())
			} else {
				add(artistView(hit))
			}
			continue
		}
		var parts, matching []ArtistView
		for _, n := range names {
			if g := by[foldName(n)]; g != nil {
				parts = append(parts, g.view())
				if strings.Contains(foldName(n), foldName(q)) {
					matching = append(matching, g.view())
				}
			}
		}
		if len(parts) < len(names) {
			add(artistView(hit)) // a credit of tracks only: its artists may have no page
			continue
		}
		if len(matching) > 0 {
			parts = matching
		}
		for _, v := range parts {
			add(v)
		}
	}
	return out, nil
}

// putArtistNames says by hand which names are the artist's, and which of them
// is the main one; names left out become artists of their own again. A name
// that stands for a merged artist brings its other names along.
func (s *Server) putArtistNames(c *gin.Context) {
	var body struct {
		Main  string   `json:"main"`
		Names []string `json:"names"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	if strings.TrimSpace(body.Main) == "" {
		bad(c, "main name required")
		return
	}
	names := uniqueNames(append([]string{body.Main}, body.Names...))
	if msg := checkNames(names); msg != "" {
		bad(c, msg)
		return
	}
	g, err := s.findArtist(work(c), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	main := names[0]
	err = s.db.Transaction(func(tx *gorm.DB) error {
		var rows []store.ArtistAlias
		if err := tx.Find(&rows).Error; err != nil {
			return err
		}
		old := newArtistAliases(rows)
		own := foldName(old.main(g.Name))
		touched := map[string]bool{own: true}
		for _, n := range slices.Clone(names) {
			m, ok := old.mains[foldName(n)]
			if key := foldName(m); ok && !touched[key] {
				touched[key] = true
				names = append(append(names, m), old.names[key]...)
			}
		}
		for _, r := range rows {
			if touched[foldName(r.Main)] {
				if err := tx.Delete(&store.ArtistAlias{}, "alias_key = ?", r.Key).Error; err != nil {
					return err
				}
			}
		}
		for _, n := range uniqueNames(names)[1:] {
			if err := tx.Create(&store.ArtistAlias{Key: store.ArtistCreditKey(n), Name: n, Main: main, UpdatedBy: session(c).Username}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		fail(c, err)
		return
	}
	if g, err = s.findArtist(work(c), nameID(main)); err != nil {
		fail(c, err)
		return
	}
	v := []ArtistView{g.view()}
	s.withArtistImages(v)
	c.JSON(http.StatusOK, gin.H{"artist": v[0]})
}
