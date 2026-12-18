package store

import (
	"cmp"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"golang.org/x/text/unicode/norm"
	"gorm.io/gorm"
)

// Links are only made without asking when the tags leave no doubt. Anything
// less certain becomes a candidate for a person to pick.

// retagWindow is how long before an album disappeared a song may have left it
// and still count as part of the same change.
const retagWindow = 24 * time.Hour

// autoLink makes every link that needs no decision.
func (st *linkState) autoLink() error {
	lost, there := st.lostSongs(false), st.songsThere()
	from := st.cameFrom()
	targets := map[string]string{}
	claims := map[string]int{}
	for _, id := range st.waitingAlbums() {
		if st.wasUndone(KindAlbumLink, id, st.albums[id].GoneAt) {
			continue
		}
		to := st.renamedTo(id, from[id], len(lost[id]), there)
		if to == "" {
			to = st.sameAlbum(id, from[id], lost[id], there)
		}
		if to != "" {
			targets[id] = to
			claims[to]++
		}
	}
	groups := map[string]uint{} // songs join the link of their album
	for _, id := range slices.Sorted(maps.Keys(targets)) {
		to := targets[id]
		if claims[to] > 1 {
			continue
		}
		l, err := st.link(KindAlbumLink, id, to, linkOptions{auto: true})
		if errors.Is(err, ErrLinkOccupied) {
			continue
		} else if err != nil {
			return err
		}
		groups[to] = l.GroupID
	}
	for _, album := range slices.Sorted(maps.Keys(st.lostSongs(true))) {
		if st.albumThere(album) {
			if err := st.autoLinkSongs(album, groups[album], ""); err != nil {
				return err
			}
		}
	}

	byName := map[string][]string{}
	for id, a := range st.artists {
		if a.Name != "" {
			byName[fold(a.Name)] = append(byName[fold(a.Name)], id)
		}
	}
	for _, id := range slices.Sorted(maps.Keys(st.data.artists)) {
		a := st.artists[id]
		if a.GoneAt == nil || a.Name == "" || st.wasUndone(KindArtistLink, id, a.GoneAt) {
			continue
		}
		same := slices.DeleteFunc(slices.Clone(byName[fold(a.Name)]), func(o string) bool { return !st.artistThere(o) })
		if len(same) != 1 || before(st.artists[same[0]].Since, a.GoneAt) {
			continue
		}
		if _, err := st.link(KindArtistLink, id, same[0], linkOptions{auto: true}); err != nil && !errors.Is(err, ErrLinkOccupied) {
			return err
		}
	}
	return nil
}

// autoLinkSongs links the lost songs of an album that is there to the ones
// that replaced them.
func (st *linkState) autoLinkSongs(album string, group uint, by string) error {
	var lost, there []SongRef
	for _, so := range st.songs {
		if so.AlbumID != album {
			continue
		}
		if so.GoneAt != nil {
			lost = append(lost, so)
		} else {
			there = append(there, so)
		}
	}
	pairs := matchSongs(lost, there)
	slices.SortFunc(lost, bySongOrder)
	for _, so := range lost {
		to, ok := pairs[so.SongID]
		// a song that was there at the same time is another one
		if !ok || !st.hasSongData(so.SongID) || before(st.songs[to].Since, so.GoneAt) || st.wasUndone(KindSongLink, so.SongID, so.GoneAt) {
			continue
		}
		l, err := st.link(KindSongLink, so.SongID, to, linkOptions{auto: by == "", by: by, group: group})
		if errors.Is(err, ErrLinkOccupied) || errors.Is(err, ErrLinkSelf) {
			continue
		} else if err != nil {
			return err
		}
		group = l.GroupID
	}
	return nil
}

// waitingAlbums are gone, but their data or that of their songs is not.
func (st *linkState) waitingAlbums() []string {
	ids := map[string]bool{}
	for id := range st.data.albums {
		ids[id] = true
	}
	for album := range st.lostSongs(true) {
		ids[album] = true
	}
	maps.DeleteFunc(ids, func(id string, _ bool) bool { _, ok := st.albums[id]; return !ok || st.albumThere(id) })
	return slices.Sorted(maps.Keys(ids))
}

// cameFrom are the songs that are there, by the album they were in before.
func (st *linkState) cameFrom() map[string][]SongRef {
	m := map[string][]SongRef{}
	for _, so := range st.songs {
		if so.PrevAlbumID != "" && so.GoneAt == nil {
			m[so.PrevAlbumID] = append(m[so.PrevAlbumID], so)
		}
	}
	return m
}

// wasUndone: somebody took back a link of this id since it disappeared.
func (st *linkState) wasUndone(kind, id string, gone *time.Time) bool {
	at, ok := st.undone[kind+id]
	return ok && gone != nil && !at.Before(*gone)
}

// renamedTo is the album that old became in the same Navidrome, where songs
// keep their ids; or "". It must hold most of old's songs, consist mostly of
// them, and contain no song that was already somewhere else: splits and merges
// are for a person to decide.
func (st *linkState) renamedTo(old string, came []SongRef, lost int, there map[string][]SongRef) string {
	since := st.albums[old].GoneAt.Add(-retagWindow)
	to, moved := "", map[string]bool{}
	for _, so := range came {
		if so.MovedAt == nil || so.MovedAt.Before(since) {
			continue
		}
		if to != "" && so.AlbumID != to {
			return ""
		}
		to = so.AlbumID
		moved[so.SongID] = true
	}
	if to == "" || len(moved) <= lost || 2*len(moved) <= len(there[to]) {
		return ""
	}
	for _, so := range there[to] {
		if _, known := st.oldSongs[so.SongID]; known && !moved[so.SongID] {
			return ""
		}
	}
	return to
}

// sameAlbum is the one album that turned up since old disappeared and has the
// same name, artist and edition (or MusicBrainz id) and most of its songs, both
// those that kept their id (came) and those that did not (lost).
func (st *linkState) sameAlbum(old string, came, lost []SongRef, there map[string][]SongRef) string {
	o := st.albums[old]
	found := ""
	for id, a := range st.albums {
		if a.GoneAt != nil || before(a.Since, o.GoneAt) || !sameAlbumTags(o, a) {
			continue
		}
		if slices.ContainsFunc(came, func(so SongRef) bool { return so.AlbumID != id }) {
			continue
		}
		n := len(came) + len(matchSongs(lost, there[id]))
		if 2*n <= len(came)+len(lost) || 2*n <= len(there[id]) {
			continue
		}
		if found != "" {
			return ""
		}
		found = id
	}
	return found
}

func sameAlbumTags(a, b AlbumRef) bool {
	if a.MusicBrainzID != "" && a.MusicBrainzID == b.MusicBrainzID {
		return true
	}
	return a.Name != "" && fold(a.Name) == fold(b.Name) && fold(a.Artist) == fold(b.Artist) && fold(a.Version) == fold(b.Version)
}

// matchSongs pairs songs of one album with those of another by their tags:
// the recording, else title and position, else the title alone. What counts is
// unique on both sides and about as long.
func matchSongs(from, to []SongRef) map[string]string {
	pairs := map[string]string{}
	taken := map[string]bool{}
	type key struct {
		s           string
		disc, track int
	}
	for _, keyOf := range []func(SongRef) key{
		func(s SongRef) key { return key{s: s.MusicBrainzID} },
		func(s SongRef) key { return key{fold(s.Title), s.DiscNo, s.Track} },
		func(s SongRef) key { return key{s: fold(s.Title)} },
	} {
		index := func(songs []SongRef) map[key][]SongRef {
			m := map[key][]SongRef{}
			for _, so := range songs {
				if k := keyOf(so); k.s != "" {
					m[k] = append(m[k], so)
				}
			}
			return m
		}
		there := index(to)
		for k, a := range index(from) {
			b := there[k]
			if len(a) != 1 || len(b) != 1 || !sameLength(a[0], b[0]) || pairs[a[0].SongID] != "" || taken[b[0].SongID] {
				continue
			}
			pairs[a[0].SongID] = b[0].SongID
			taken[b[0].SongID] = true
		}
	}
	return pairs
}

// sameLength allows for rounding and another encoder's padding.
func sameLength(a, b SongRef) bool {
	d := a.Duration - b.Duration
	return a.Duration == 0 || b.Duration == 0 || (d >= -2 && d <= 2)
}

// fold ignores case, character width and spacing.
func fold(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(norm.NFKC.String(s))), " ")
}

// before: the id was already there when the other disappeared.
func before(since, gone *time.Time) bool {
	return since == nil || (gone != nil && since.Before(*gone))
}

func bySongOrder(a, b SongRef) int {
	return cmp.Or(cmp.Compare(a.DiscNo, b.DiscNo), cmp.Compare(a.Track, b.Track), cmp.Compare(a.SongID, b.SongID))
}

// Candidate is an album, song or artist that lost data may belong to.
type Candidate struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Artist   string `json:"artist,omitempty"`
	Album    string `json:"album,omitempty"` // of a song
	Year     int    `json:"year,omitempty"`
	Disc     int    `json:"disc,omitempty"`
	Track    int    `json:"track,omitempty"`
	Duration int    `json:"duration,omitempty"`
	Songs    int    `json:"songs,omitempty"`   // of an album
	Matched  int    `json:"matched,omitempty"` // how many of them fit
	// Occupied: has data of its own that a link would replace.
	Occupied bool `json:"occupied"`
}

// LostSong has data, but Navidrome does not have its id.
type LostSong struct {
	ID         string      `json:"id"`
	Name       string      `json:"name"`
	Artist     string      `json:"artist"`
	Disc       int         `json:"disc"`
	Track      int         `json:"track"`
	Duration   int         `json:"duration"`
	Data       SongData    `json:"data"`
	Candidates []Candidate `json:"candidates"`
}

// LostAlbum is an album that is gone, or one that is there but lost songs.
type LostAlbum struct {
	ID         string      `json:"id"`
	Name       string      `json:"name"`
	Artist     string      `json:"artist"`
	Year       int         `json:"year,omitempty"`
	Gone       bool        `json:"gone"`
	Data       AlbumData   `json:"data"`
	Candidates []Candidate `json:"candidates"`
	Songs      []LostSong  `json:"songs"`
}

// LostArtist has a picture, but Navidrome does not have its id.
type LostArtist struct {
	ID         string      `json:"id"`
	Name       string      `json:"name"`
	Candidates []Candidate `json:"candidates"`
}

// Lost is all data without a home, with suggestions.
type Lost struct {
	Albums  []LostAlbum  `json:"albums"`
	Artists []LostArtist `json:"artists"`
}

// FindLost lists the data whose ids Navidrome did not have at the last sync.
func FindLost(db *gorm.DB) (Lost, error) {
	st, err := loadState(db, time.Now().UTC())
	if err != nil {
		return Lost{}, err
	}
	return st.lost(), nil
}

const maxCandidates = 5

func (st *linkState) lost() Lost {
	res := Lost{Albums: []LostAlbum{}, Artists: []LostArtist{}}
	lostData := st.lostSongs(true)
	ids := map[string]bool{}
	for id := range lostData {
		ids[id] = true
	}
	for id, d := range st.data.albums {
		if d.edited() && !st.albumThere(id) {
			ids[id] = true
		}
	}
	if len(ids) > 0 {
		lostAll, there, from := st.lostSongs(false), st.songsThere(), st.cameFrom()
		byTitle := map[string][]SongRef{}
		for _, songs := range there {
			for _, so := range songs {
				if k := fold(so.Title); k != "" {
					byTitle[k] = append(byTitle[k], so)
				}
			}
		}
		for _, id := range slices.Sorted(maps.Keys(ids)) {
			a := st.albums[id]
			la := LostAlbum{
				ID: id, Name: a.Name, Artist: a.Artist, Year: a.Year, Gone: !st.albumThere(id),
				Data: st.data.albums[id], Candidates: []Candidate{}, Songs: []LostSong{},
			}
			if la.Gone && st.isDismissed(KindAlbumLink, id, a.GoneAt) {
				continue
			}
			if la.Gone {
				la.Candidates = st.albumCandidates(a, lostAll[id], from[id], there, byTitle)
			}
			for _, so := range lostData[id] {
				if st.isDismissed(KindSongLink, so.SongID, so.GoneAt) {
					continue
				}
				la.Songs = append(la.Songs, LostSong{
					ID: so.SongID, Name: so.Title, Artist: so.Artist, Disc: so.DiscNo, Track: so.Track, Duration: so.Duration,
					Data: st.data.songs[so.SongID], Candidates: st.songCandidates(so, there[id], byTitle),
				})
			}
			if !la.Gone && len(la.Songs) == 0 {
				continue
			}
			res.Albums = append(res.Albums, la)
		}
		slices.SortStableFunc(res.Albums, func(a, b LostAlbum) int {
			return cmp.Or(cmp.Compare(fold(a.Artist), fold(b.Artist)), cmp.Compare(fold(a.Name), fold(b.Name)))
		})
	}
	for _, id := range slices.Sorted(maps.Keys(st.data.artists)) {
		a := st.artists[id]
		if st.artistThere(id) || st.isDismissed(KindArtistLink, id, a.GoneAt) {
			continue
		}
		la := LostArtist{ID: id, Name: a.Name, Candidates: []Candidate{}}
		for _, o := range st.artists {
			if o.GoneAt == nil && a.Name != "" && fold(o.Name) == fold(a.Name) {
				la.Candidates = append(la.Candidates, st.artistCandidate(o))
			}
		}
		slices.SortFunc(la.Candidates, func(a, b Candidate) int { return cmp.Compare(a.ID, b.ID) })
		res.Artists = append(res.Artists, la)
	}
	return res
}

func (st *linkState) albumCandidate(id string, songs int) Candidate {
	a := st.albums[id]
	return Candidate{ID: id, Name: a.Name, Artist: a.Artist, Year: a.Year, Songs: songs, Occupied: st.data.albums[id].edited()}
}

func (st *linkState) songCandidate(so SongRef) Candidate {
	return Candidate{
		ID: so.SongID, Name: so.Title, Artist: so.Artist, Album: st.albums[so.AlbumID].Name,
		Disc: so.DiscNo, Track: so.Track, Duration: so.Duration, Occupied: st.data.songs[so.SongID].own,
	}
}

func (st *linkState) artistCandidate(a ArtistRef) Candidate {
	return Candidate{ID: a.ArtistID, Name: a.Name, Occupied: st.data.artists[a.ArtistID]}
}

// albumCandidates: where its songs went, albums with the same tags, and albums
// with at least half of the same titles.
func (st *linkState) albumCandidates(a AlbumRef, lost, came []SongRef, there map[string][]SongRef, byTitle map[string][]SongRef) []Candidate {
	matched := map[string]int{}
	for _, so := range came {
		matched[so.AlbumID]++
	}
	titles := map[string]int{}
	for _, so := range lost {
		in := map[string]bool{}
		for _, o := range byTitle[fold(so.Title)] {
			if sameLength(so, o) && !in[o.AlbumID] {
				in[o.AlbumID] = true
				titles[o.AlbumID]++
			}
		}
	}
	for id, n := range titles {
		if _, ok := matched[id]; ok || 2*n >= len(lost) {
			matched[id] += n
		}
	}
	for id, o := range st.albums {
		if _, ok := matched[id]; !ok && o.GoneAt == nil && sameAlbumTags(a, o) {
			matched[id] = titles[id]
		}
	}
	out := []Candidate{}
	for id, n := range matched {
		c := st.albumCandidate(id, len(there[id]))
		c.Matched = n
		out = append(out, c)
	}
	slices.SortFunc(out, func(x, y Candidate) int {
		return cmp.Or(cmp.Compare(y.Matched, x.Matched), cmp.Compare(x.Songs, y.Songs), cmp.Compare(x.ID, y.ID))
	})
	return out[:min(len(out), maxCandidates)]
}

// songCandidates: songs with the same title, and what is now in its place.
func (st *linkState) songCandidates(so SongRef, album []SongRef, byTitle map[string][]SongRef) []Candidate {
	score := map[string]int{}
	for _, o := range byTitle[fold(so.Title)] {
		n := 0
		if sameLength(so, o) {
			n += 2
		}
		if fold(o.Artist) == fold(so.Artist) {
			n++
		}
		if n > 0 {
			score[o.SongID] = n + 1
		}
	}
	for _, o := range album {
		if o.DiscNo == so.DiscNo && o.Track == so.Track && sameLength(so, o) {
			score[o.SongID] += 2
		}
		if score[o.SongID] > 0 {
			score[o.SongID] += 4
		}
	}
	ids := slices.SortedFunc(maps.Keys(score), func(a, b string) int {
		return cmp.Or(cmp.Compare(score[b], score[a]), cmp.Compare(a, b))
	})
	out := []Candidate{}
	for _, id := range ids[:min(len(ids), maxCandidates)] {
		out = append(out, st.songCandidate(st.songs[id]))
	}
	return out
}

func (st *linkState) tally() LibrarySync {
	res := LibrarySync{Links: st.links}
	res.Albums.Linked, res.Songs.Linked, res.Artists.Linked = st.linked[KindAlbumLink], st.linked[KindSongLink], st.linked[KindArtistLink]
	count := func(t *Tally, candidates int) {
		if candidates > 0 {
			t.Review++
		} else {
			t.Missing++
		}
	}
	lost := st.lost()
	for _, a := range lost.Albums {
		if a.Gone && a.Data.edited() {
			count(&res.Albums, len(a.Candidates))
		}
		for _, so := range a.Songs {
			count(&res.Songs, len(so.Candidates))
		}
	}
	for _, a := range lost.Artists {
		count(&res.Artists, len(a.Candidates))
	}
	for id, d := range st.data.albums {
		if d.edited() && st.albumThere(id) {
			res.Albums.Same++
		}
	}
	for id := range st.data.songs {
		if st.songThere(id) {
			res.Songs.Same++
		}
	}
	for id := range st.data.artists {
		if st.artistThere(id) {
			res.Artists.Same++
		}
	}
	for _, t := range []*Tally{&res.Albums, &res.Songs, &res.Artists} {
		t.Same = max(0, t.Same-t.Linked)
	}
	return res
}

// SearchTargets finds what a person may link lost data to, by name.
func SearchTargets(db *gorm.DB, kind, q string, limit int) ([]Candidate, error) {
	data, err := loadDataIDs(db)
	if err != nil {
		return nil, err
	}
	like := "%" + strings.NewReplacer("!", "!!", "%", "!%", "_", "!_").Replace(strings.TrimSpace(q)) + "%"
	const match = " LIKE LOWER(?) ESCAPE '!'"
	st := &linkState{data: data, albums: map[string]AlbumRef{}}
	out := []Candidate{}
	there := db.Where("gone_at IS NULL").Limit(limit)
	switch kind {
	case KindAlbumLink:
		var rows []AlbumRef
		if err := there.Where("LOWER(name)"+match+" OR LOWER(artist)"+match, like, like).Order("album_id").Find(&rows).Error; err != nil {
			return nil, err
		}
		for _, a := range rows {
			st.albums[a.AlbumID] = a
			var n int64
			if err := db.Model(&SongRef{}).Where("album_id = ? AND gone_at IS NULL", a.AlbumID).Count(&n).Error; err != nil {
				return nil, err
			}
			out = append(out, st.albumCandidate(a.AlbumID, int(n)))
		}
	case KindSongLink:
		var rows []SongRef
		if err := there.Where("LOWER(title)"+match, like).Order("song_id").Find(&rows).Error; err != nil {
			return nil, err
		}
		ids := make([]string, len(rows))
		for i, so := range rows {
			ids[i] = so.AlbumID
		}
		var albums []AlbumRef
		if err := db.Where("album_id IN ?", ids).Find(&albums).Error; err != nil {
			return nil, err
		}
		st.albums = byID(albums, func(a AlbumRef) string { return a.AlbumID })
		for _, so := range rows {
			out = append(out, st.songCandidate(so))
		}
	case KindArtistLink:
		var rows []ArtistRef
		if err := there.Where("LOWER(name)"+match, like).Order("artist_id").Find(&rows).Error; err != nil {
			return nil, err
		}
		for _, a := range rows {
			out = append(out, st.artistCandidate(a))
		}
	default:
		return nil, ErrLinkKind
	}
	return out, nil
}
