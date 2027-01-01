package api

import (
	"cmp"
	"context"
	"encoding/json"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// The statistics page: what one person played and looked at in a time range.
// Navidrome's ids change, so plays are grouped by what an id is now: through
// the links made in the settings, then by the album's names (playKeys).

const (
	// a whole album is heard in one go: a longer pause, or a song of another
	// album, starts again
	wholeAlbumPause = 4 * time.Hour
	// singles are not albums one hears whole
	wholeAlbumMinSongs = 3
	topN               = 10
	recentN            = 30
)

// playKeys finds what a play's album and song are now.
type playKeys struct {
	albumTo, songTo map[string]string
	live            map[string]bool   // albums Navidrome has
	byName          map[string]string // nameKey -> album id
	// marks split joint credits as the artists page does
	marks creditMarks
	// aliases merge the names of one artist, like the artists page
	aliases artistAliases
	// editions: plays from before an album was split count for the right part
	editions *subsonic.Editions
}

func nameKey(album, artist string) string { return foldName(album) + "\x00" + foldName(artist) }

func (s *Server) loadPlayKeys() playKeys {
	k := playKeys{albumTo: map[string]string{}, songTo: map[string]string{}, live: map[string]bool{}, byName: map[string]string{}, editions: s.sub.Editions()}
	var links []store.Relink
	s.db.Where("undone_at IS NULL").Order("id").Find(&links)
	for _, l := range links {
		switch l.Kind {
		case store.KindAlbumLink:
			k.albumTo[l.FromID] = l.ToID
		case store.KindSongLink:
			k.songTo[l.FromID] = l.ToID
		}
	}
	var refs []store.AlbumRef
	s.db.Where("gone_at IS NULL").Find(&refs)
	for _, r := range refs {
		k.live[r.AlbumID] = true
		if _, ok := k.byName[nameKey(r.Name, r.Artist)]; !ok {
			k.byName[nameKey(r.Name, r.Artist)] = r.AlbumID
		}
	}
	k.marks, k.aliases = s.creditMarks(), s.artistAliases()
	return k
}

func follow(m map[string]string, id string) string {
	for range 8 { // links may chain; never loop for good
		to, ok := m[id]
		if !ok || to == id {
			break
		}
		id = to
	}
	return id
}

// album is the album a play is counted under: an album id Navidrome has, or
// "~" and the names it had when the album is gone.
func (k playKeys) album(p *store.Play) string {
	if id := k.editions.Album(follow(k.songTo, p.SongID), "", follow(k.albumTo, p.AlbumID)); id != "" && (k.live[id] || len(k.live) == 0) {
		return id
	}
	if id, ok := k.byName[nameKey(p.Album, p.AlbumArtist)]; ok {
		return id
	}
	return "~" + nameKey(p.Album, p.AlbumArtist)
}

// song is the song a play is counted under: its place on the album, which
// stays when Navidrome gives the file a new id.
func (k playKeys) song(p *store.Play, album string) string {
	if p.Track > 0 {
		return album + "\x00" + strconv.Itoa(p.DiscNo) + "." + strconv.Itoa(p.Track)
	}
	return album + "\x00" + foldName(p.Title)
}

func (k playKeys) lookAlbum(l *store.CaseLook) string {
	if id := follow(k.albumTo, l.AlbumID); k.live[id] || len(k.live) == 0 {
		return id
	}
	if id, ok := k.byName[nameKey(l.Album, l.Artist)]; ok {
		return id
	}
	return "~" + nameKey(l.Album, l.Artist)
}

/* ---- albums as the library shows them ---------------------------------- */

// albumShelf is Navidrome's albums with Liner's covers, read again after a
// while; the page asks for it on every range picked.
type albumShelf struct {
	mu     sync.Mutex
	key    string
	at     time.Time
	list   []AlbumView
	views  map[string]AlbumView
	issues []subsonic.Album
}

const albumShelfAge = 2 * time.Minute

func (s *Server) statsAlbums(ctx context.Context) ([]AlbumView, map[string]AlbumView, error) {
	list, views, _, err := s.libraryAlbums(ctx)
	return list, views, err
}

// libraryAlbums are the library's albums, read now and then: the real ones,
// and those whose tags lack the album or its artist (see placeholders.go).
func (s *Server) libraryAlbums(ctx context.Context) ([]AlbumView, map[string]AlbumView, []subsonic.Album, error) {
	cr := s.creds()
	key := cr.Base + "\x00" + cr.User + "\x00" + s.sub.Editions().Rev()
	// a scan, say after the tag editor wrote, makes the list old at once
	if st, err := s.scanStatus(ctx, cr); err == nil {
		key += "\x00" + st.LastScan
	}
	sh := &s.albumShelf
	sh.mu.Lock()
	defer sh.mu.Unlock()
	if sh.key == key && time.Since(sh.at) < albumShelfAge {
		return sh.list, sh.views, sh.issues, nil
	}
	albums, err := allPages(func(offset int) ([]subsonic.Album, error) {
		return s.sub.AlbumList(ctx, cr, "alphabeticalByName", libraryPage, offset, nil)
	}, func(a subsonic.Album) string { return a.ID })
	if err != nil {
		return nil, nil, nil, err
	}
	if albums, err = s.sub.Expand(ctx, cr, albums); err != nil {
		return nil, nil, nil, err
	}
	var issues []subsonic.Album
	for _, a := range albums {
		if isUnknownAlbum(a) || isUnknownArtist(a.Artist) {
			issues = append(issues, a)
		}
	}
	albums = knownAlbums(albums)
	ids := make([]string, len(albums))
	for i, a := range albums {
		ids[i] = a.ID
	}
	x := s.loadExtras(ids)
	list := make([]AlbumView, len(albums))
	views := make(map[string]AlbumView, len(albums))
	for i, a := range albums {
		list[i] = x.view(a)
		views[a.ID] = list[i]
	}
	sh.key, sh.at, sh.list, sh.views, sh.issues = key, time.Now(), list, views, issues
	return list, views, issues, nil
}

/* ---- the answer -------------------------------------------------------- */

type statsTotals struct {
	Plays   int     `json:"plays"`   // counted plays
	Skips   int     `json:"skips"`   // plays that ended before they counted
	Seconds float64 `json:"seconds"` // heard, skips included
	// how many counted plays were heard nearly to the end
	Completed   int `json:"completed"`
	Songs       int `json:"songs"`
	Albums      int `json:"albums"`
	Artists     int `json:"artists"`
	WholeAlbums int `json:"wholeAlbums"`
	ActiveDays  int `json:"activeDays"`
	// longest run of days in a row with a play
	Streak int `json:"streak"`
	// the first play ever, of all time
	FirstPlay *time.Time `json:"firstPlay"`
}

type statsBucket struct {
	Key     string  `json:"key"`
	Plays   int     `json:"plays"`
	Seconds float64 `json:"seconds"`
}

type albumStat struct {
	Album AlbumView `json:"album"`
	// Gone: Navidrome no longer has the album; it shows the names it had
	Gone    bool       `json:"gone,omitempty"`
	Plays   int        `json:"plays"`
	Seconds float64    `json:"seconds"`
	Whole   int        `json:"whole"`
	Last    *time.Time `json:"last,omitempty"`
}

type songStat struct {
	SongID   string  `json:"songId"`
	Title    string  `json:"title"`
	Artist   string  `json:"artist"`
	Album    string  `json:"album"`
	AlbumID  string  `json:"albumId,omitempty"`
	CoverURL string  `json:"coverUrl,omitempty"`
	Plays    int     `json:"plays"`
	Seconds  float64 `json:"seconds"`
	skips    int     // plays that ended before they counted
}

type artistStat struct {
	ID       string  `json:"id,omitempty"`
	Name     string  `json:"name"`
	ImageURL string  `json:"imageUrl,omitempty"`
	CoverURL string  `json:"coverUrl,omitempty"`
	Plays    int     `json:"plays"`
	Seconds  float64 `json:"seconds"`
}

type recentPlay struct {
	store.Play
	CoverURL string `json:"coverUrl,omitempty"`
}

type lookTotals struct {
	Pulls          int     `json:"pulls"`
	Opens          int     `json:"opens"`
	Booklets       int     `json:"booklets"`
	Pages          int     `json:"pages"`
	BookletSeconds float64 `json:"bookletSeconds"`
	Inspects       int     `json:"inspects"`
	InspectSeconds float64 `json:"inspectSeconds"`
	Obis           int     `json:"obis"`
	Slipcases      int     `json:"slipcases"`
	Albums         int     `json:"albums"`
}

type lookAlbum struct {
	Album    AlbumView `json:"album"`
	Gone     bool      `json:"gone,omitempty"`
	Pulls    int       `json:"pulls"`
	Opens    int       `json:"opens"`
	Booklets int       `json:"booklets"`
	Pages    int       `json:"pages"`
	Inspects int       `json:"inspects"`
	Seconds  float64   `json:"seconds"`
	score    int
}

type statsResult struct {
	From     time.Time     `json:"from"`
	To       time.Time     `json:"to"`
	Totals   statsTotals   `json:"totals"`
	Days     []statsBucket `json:"days"`     // local dates, only those with plays
	Hours    []statsBucket `json:"hours"`    // 0..23, local time
	Weekdays []statsBucket `json:"weekdays"` // 0 = Monday
	Albums   []albumStat   `json:"albums"`
	Whole    []albumStat   `json:"whole"` // the albums heard whole most often
	Songs    []songStat    `json:"songs"`
	Artists  []artistStat  `json:"artists"`
	Genres   []statsBucket `json:"genres"`
	Decades  []statsBucket `json:"decades"`
	Sources  []statsBucket `json:"sources"`
	Recent   []recentPlay  `json:"recent"`
	Looks    lookTotals    `json:"looks"`
	Handled  []lookAlbum   `json:"handled"` // the cases looked at most
	skipped  []songStat    // the songs skipped most often, for the digest
}

// parseStatsTime reads an RFC 3339 time or Unix seconds (or milliseconds).
func parseStatsTime(v string) (time.Time, bool) {
	if v == "" {
		return time.Time{}, false
	}
	if n, err := strconv.ParseInt(v, 10, 64); err == nil {
		if n > 1e11 {
			return time.UnixMilli(n).UTC(), true
		}
		return time.Unix(n, 0).UTC(), true
	}
	t, err := time.Parse(time.RFC3339, v)
	return t.UTC(), err == nil
}

func statsLocation(tz string) *time.Location {
	if tz != "" {
		if loc, err := time.LoadLocation(tz); err == nil {
			return loc
		}
	}
	return time.UTC
}

// getStats: ?from=&to= (RFC 3339 or Unix time; none = all time), &tz= (IANA,
// for days and hours).
func (s *Server) getStats(c *gin.Context) {
	user := session(c).Username
	now := time.Now().UTC()
	from, _ := parseStatsTime(c.Query("from"))
	to, ok := parseStatsTime(c.Query("to"))
	if !ok || to.After(now) {
		to = now
	}
	if !from.Before(to) {
		bad(c, "from must be before to")
		return
	}
	res, err := s.statsOf(work(c), user, from, to, statsLocation(c.Query("tz")))
	if err != nil {
		fail(c, err)
		return
	}
	s.artistPictures(work(c), res.Artists)
	c.JSON(200, res)
}

// statsOf are the user's statistics of the time from from to to.
func (s *Server) statsOf(ctx context.Context, user string, from, to time.Time, loc *time.Location) (statsResult, error) {
	var plays []store.Play
	// a little before the range too: a whole album may start before it
	q := s.db.Where("user_key = ? AND started_at < ?", user, to)
	if !from.IsZero() {
		q = q.Where("started_at >= ?", from.Add(-24*time.Hour))
	}
	if err := q.Order("started_at, id").Find(&plays).Error; err != nil {
		return statsResult{}, err
	}
	var looks []store.CaseLook
	if err := s.db.Where("user_key = ? AND at >= ? AND at < ?", user, from, to).Find(&looks).Error; err != nil {
		return statsResult{}, err
	}
	var first store.Play
	var firstPlay *time.Time
	if s.db.Where("user_key = ?", user).Order("started_at").Limit(1).Find(&first).RowsAffected > 0 {
		firstPlay = &first.StartedAt
	}
	_, views, err := s.statsAlbums(ctx)
	if err != nil {
		views = nil // Navidrome away: the names stored with the plays will do
	}
	res := summarize(plays, looks, s.loadPlayKeys(), views, from, to, loc)
	res.Totals.FirstPlay = firstPlay
	if from.IsZero() && firstPlay != nil {
		res.From = *firstPlay
	}
	return res, nil
}

// summarize works out the statistics of the plays and looks in [from, to).
// views are the albums Navidrome has, by id; nil when it cannot be asked.
func summarize(plays []store.Play, looks []store.CaseLook, keys playKeys, views map[string]AlbumView, from, to time.Time, loc *time.Location) statsResult {
	res := statsResult{From: from, To: to, Days: []statsBucket{}, Albums: []albumStat{}, Whole: []albumStat{},
		Songs: []songStat{}, Artists: []artistStat{}, Genres: []statsBucket{}, Decades: []statsBucket{},
		Sources: []statsBucket{}, Recent: []recentPlay{}, Handled: []lookAlbum{}}
	res.Hours = make([]statsBucket, 24)
	for h := range res.Hours {
		res.Hours[h].Key = strconv.Itoa(h)
	}
	res.Weekdays = make([]statsBucket, 7)
	for d := range res.Weekdays {
		res.Weekdays[d].Key = strconv.Itoa(d)
	}

	albumOf := func(key string, p *store.Play) (AlbumView, bool) {
		if v, ok := views[key]; ok {
			return v, false
		}
		v := AlbumView{Name: p.Album, Artist: p.AlbumArtist, Year: p.Year, Artists: []ArtistRef{}}
		if key != "" && key[0] != '~' {
			v.ID = key
			return v, views != nil
		}
		return v, true
	}

	albums := map[string]*albumStat{}
	songs := map[string]*songStat{}
	artists := map[string]*artistStat{}
	days := map[string]*statsBucket{}
	genres, decades, sources := map[string]*statsBucket{}, map[string]*statsBucket{}, map[string]*statsBucket{}
	playedGenres := genreNames{}
	add := func(m map[string]*statsBucket, key string, p *store.Play) {
		b := m[key]
		if b == nil {
			b = &statsBucket{Key: key}
			m[key] = b
		}
		b.Plays++
		b.Seconds += p.Listened
	}

	// a whole album: every song of it heard to the end, one after another
	var run struct {
		album string
		heard map[string]bool
		last  time.Time
	}

	inRange := func(t time.Time) bool { return !t.Before(from) && t.Before(to) }
	for i := range plays {
		p := &plays[i]
		ak := keys.album(p)
		sk := keys.song(p, ak)
		in := inRange(p.StartedAt)

		if p.Counted {
			if run.album != ak || p.StartedAt.Sub(run.last) > wholeAlbumPause {
				run.album, run.heard = ak, map[string]bool{}
			}
			run.last = p.EndedAt
			if p.Completed && p.Kind != store.SongKindAccompaniment {
				run.heard[sk] = true
			}
			if p.AlbumSongs >= wholeAlbumMinSongs && len(run.heard) >= p.AlbumSongs {
				run.heard = map[string]bool{}
				if inRange(p.EndedAt) {
					res.Totals.WholeAlbums++
					a := albums[ak]
					if a == nil {
						v, gone := albumOf(ak, p)
						a = &albumStat{Album: v, Gone: gone}
						albums[ak] = a
					}
					a.Whole++
				}
			}
		}
		if !in {
			continue
		}
		if len(res.Recent) < recentN {
			res.Recent = append(res.Recent, recentPlay{Play: *p})
		} else {
			copy(res.Recent, res.Recent[1:])
			res.Recent[recentN-1] = recentPlay{Play: *p}
		}
		res.Totals.Seconds += p.Listened
		local := p.StartedAt.In(loc)
		res.Hours[local.Hour()].Seconds += p.Listened
		res.Weekdays[(int(local.Weekday())+6)%7].Seconds += p.Listened
		day := local.Format(time.DateOnly)
		if days[day] == nil {
			days[day] = &statsBucket{Key: day}
		}
		days[day].Seconds += p.Listened

		a := albums[ak]
		if a == nil {
			v, gone := albumOf(ak, p)
			a = &albumStat{Album: v, Gone: gone}
			albums[ak] = a
		}
		a.Seconds += p.Listened
		so := songs[sk]
		if so == nil {
			so = &songStat{}
			songs[sk] = so
		}
		// the latest play names the song
		so.SongID, so.Title, so.Artist, so.Album = follow(keys.songTo, p.SongID), p.Title, p.Artist, a.Album.Name
		so.AlbumID, so.CoverURL = a.Album.ID, a.Album.CoverURL
		so.Seconds += p.Listened
		names := keys.artists(p)
		for _, n := range names {
			ar := artists[foldName(n)]
			if ar == nil {
				ar = &artistStat{Name: n}
				artists[foldName(n)] = ar
			}
			ar.Seconds += p.Listened
		}

		if !p.Counted {
			res.Totals.Skips++
			so.skips++
			continue
		}
		res.Totals.Plays++
		if p.Completed {
			res.Totals.Completed++
		}
		res.Hours[local.Hour()].Plays++
		res.Weekdays[(int(local.Weekday())+6)%7].Plays++
		days[day].Plays++
		a.Plays++
		t := p.StartedAt
		a.Last = &t
		so.Plays++
		for _, n := range names {
			artists[foldName(n)].Plays++
		}
		if g := foldGenre(p.Genre); g != "" {
			add(genres, g, p)
			playedGenres.add(p.Genre)
		}
		if p.Year > 0 {
			add(decades, strconv.Itoa(p.Year/10*10), p)
		}
		add(sources, cmp.Or(p.Source, "other"), p)
	}
	slices.Reverse(res.Recent)
	for i := range res.Recent {
		if v, ok := views[keys.album(&res.Recent[i].Play)]; ok {
			res.Recent[i].CoverURL = v.CoverURL
		}
	}

	for _, b := range days {
		if b.Plays > 0 {
			res.Days = append(res.Days, *b)
		}
	}
	slices.SortFunc(res.Days, func(a, b statsBucket) int { return cmp.Compare(a.Key, b.Key) })
	res.Totals.ActiveDays = len(res.Days)
	res.Totals.Streak = longestStreak(res.Days)

	for _, a := range albums {
		if strings.TrimSpace(a.Album.Name) == unknownAlbum {
			continue // songs without an album tag are no album
		}
		if a.Plays > 0 {
			res.Totals.Albums++
			res.Albums = append(res.Albums, *a)
		}
		if a.Whole > 0 {
			res.Whole = append(res.Whole, *a)
		}
	}
	byPlays := func(a, b albumStat) int {
		return cmp.Or(cmp.Compare(b.Plays, a.Plays), cmp.Compare(b.Seconds, a.Seconds), cmp.Compare(a.Album.Name, b.Album.Name))
	}
	slices.SortFunc(res.Albums, byPlays)
	res.Albums = top(res.Albums)
	slices.SortFunc(res.Whole, func(a, b albumStat) int { return cmp.Or(cmp.Compare(b.Whole, a.Whole), byPlays(a, b)) })
	res.Whole = top(res.Whole)

	for _, so := range songs {
		if so.Plays > 0 {
			res.Totals.Songs++
			res.Songs = append(res.Songs, *so)
		}
		if so.skips > 0 {
			res.skipped = append(res.skipped, *so)
		}
	}
	slices.SortFunc(res.Songs, func(a, b songStat) int {
		return cmp.Or(cmp.Compare(b.Plays, a.Plays), cmp.Compare(b.Seconds, a.Seconds), cmp.Compare(a.Title, b.Title))
	})
	res.Songs = top(res.Songs)
	slices.SortFunc(res.skipped, func(a, b songStat) int {
		return cmp.Or(cmp.Compare(b.skips, a.skips), cmp.Compare(a.Plays, b.Plays), cmp.Compare(a.Title, b.Title))
	})
	res.skipped = top(res.skipped)
	for _, ar := range artists {
		if ar.Plays > 0 {
			res.Totals.Artists++
			res.Artists = append(res.Artists, *ar)
		}
	}
	slices.SortFunc(res.Artists, func(a, b artistStat) int {
		return cmp.Or(cmp.Compare(b.Plays, a.Plays), cmp.Compare(b.Seconds, a.Seconds), cmp.Compare(a.Name, b.Name))
	})
	res.Artists = top(res.Artists)
	// a genre goes by the library's spelling, as in the cabinet
	libraryGenres := genreNames{}
	for _, v := range views {
		libraryGenres.add(v.Genre)
	}
	for key, b := range genres {
		b.Key = cmp.Or(libraryGenres.name(key), playedGenres.name(key))
	}
	res.Genres = top(sortedBuckets(genres))
	res.Decades = sortedBuckets(decades)
	slices.SortFunc(res.Decades, func(a, b statsBucket) int { return cmp.Compare(a.Key, b.Key) })
	res.Sources = sortedBuckets(sources)

	res.Looks, res.Handled = summarizeLooks(looks, keys, views)
	return res
}

func summarizeLooks(looks []store.CaseLook, keys playKeys, views map[string]AlbumView) (lookTotals, []lookAlbum) {
	var t lookTotals
	by := map[string]*lookAlbum{}
	for i := range looks {
		l := &looks[i]
		key := keys.lookAlbum(l)
		a := by[key]
		if a == nil {
			a = &lookAlbum{Album: AlbumView{Name: l.Album, Artist: l.Artist, Artists: []ArtistRef{}}}
			if v, ok := views[key]; ok {
				a.Album = v
			} else if key[0] != '~' {
				a.Album.ID, a.Gone = key, views != nil
			} else {
				a.Gone = true
			}
			by[key] = a
		}
		switch l.Kind {
		case store.LookPull:
			t.Pulls++
			a.Pulls++
			a.score++
		case store.LookOpen:
			t.Opens++
			a.Opens++
			a.score++
		case store.LookBooklet:
			t.Booklets++
			t.Pages += l.Pages
			t.BookletSeconds += l.Seconds
			a.Booklets++
			a.Pages += l.Pages
			a.Seconds += l.Seconds
			a.score += 2
		case store.LookInspect:
			t.Inspects++
			t.InspectSeconds += l.Seconds
			a.Inspects++
			a.Seconds += l.Seconds
			a.score += 2
		case store.LookObi:
			t.Obis++
			a.score++
		case store.LookSlipcase:
			t.Slipcases++
			a.score++
		}
	}
	out := make([]lookAlbum, 0, len(by))
	for _, a := range by {
		out = append(out, *a)
	}
	t.Albums = len(out)
	slices.SortFunc(out, func(a, b lookAlbum) int {
		return cmp.Or(cmp.Compare(b.score, a.score), cmp.Compare(b.Seconds, a.Seconds), cmp.Compare(a.Album.Name, b.Album.Name))
	})
	return t, top(out)
}

// playArtists are the people a play credits, as the file's tags name them.
func playArtists(p *store.Play) []string {
	var names []string
	if p.Artists != "" && json.Unmarshal([]byte(p.Artists), &names) == nil && len(names) > 0 {
		return names
	}
	if p.Artist == "" {
		return nil
	}
	return []string{p.Artist}
}

// artists are the people a play credits as the artists page lists them: a
// joint credit split by hand gives its artists, and Navidrome's stand-in for
// a missing artist is nobody.
func (k playKeys) artists(p *store.Play) []string {
	var out []string
	for _, n := range playArtists(p) {
		for _, x := range k.marks.split(n) {
			if !isUnknownArtist(x) {
				out = append(out, k.aliases.main(x))
			}
		}
	}
	return uniqueNames(out)
}

func longestStreak(days []statsBucket) int {
	best, cur := 0, 0
	var prev time.Time
	for _, d := range days {
		t, err := time.Parse(time.DateOnly, d.Key)
		if err != nil {
			continue
		}
		if !prev.IsZero() && t.Sub(prev) == 24*time.Hour {
			cur++
		} else {
			cur = 1
		}
		prev = t
		best = max(best, cur)
	}
	return best
}

func sortedBuckets(m map[string]*statsBucket) []statsBucket {
	out := make([]statsBucket, 0, len(m))
	for _, b := range m {
		out = append(out, *b)
	}
	slices.SortFunc(out, func(a, b statsBucket) int {
		return cmp.Or(cmp.Compare(b.Plays, a.Plays), cmp.Compare(a.Key, b.Key))
	})
	return out
}

func top[T any](xs []T) []T {
	if len(xs) > topN {
		return xs[:topN]
	}
	return xs
}

// artistPictures gives the top artists Liner's pictures and pages, as the
// artists page has them.
func (s *Server) artistPictures(ctx context.Context, as []artistStat) {
	if len(as) == 0 {
		return
	}
	groups, err := s.artistGroups(ctx)
	if err != nil {
		return
	}
	by := map[string]*artistGroup{}
	for _, g := range groups {
		if by[foldName(g.Name)] == nil {
			by[foldName(g.Name)] = g
		}
	}
	vs := make([]ArtistView, len(as))
	for i, a := range as {
		if g := by[foldName(a.Name)]; g != nil {
			vs[i] = g.view()
		} else {
			vs[i] = artistView(subsonic.Artist{ID: nameID(a.Name), Name: a.Name})
		}
	}
	s.withArtistImages(vs)
	for i := range as {
		as[i].ID, as[i].ImageURL, as[i].CoverURL = vs[i].ID, vs[i].ImageURL, vs[i].CoverURL
	}
}

/* ---- the dusty shelf --------------------------------------------------- */

type dustyAlbum struct {
	Album AlbumView `json:"album"`
	// Since is the last play, or when the album came into the library
	Since      *time.Time `json:"since,omitempty"`
	LastPlayed *time.Time `json:"lastPlayed,omitempty"`
	LastLooked *time.Time `json:"lastLooked,omitempty"`
	Plays      int        `json:"plays"`
}

// getDusty: the albums of the library longest without a play. ?limit=
func (s *Server) getDusty(c *gin.Context) {
	user := session(c).Username
	n, _ := strconv.Atoi(c.DefaultQuery("limit", "24"))
	out, played, err := s.dusty(work(c), user)
	if err != nil {
		fail(c, err)
		return
	}
	total := len(out)
	c.JSON(200, gin.H{"albums": out[:min(max(n, 1), 200, total)], "total": total, "played": played, "never": total - played,
		"coverage": math.Round(float64(played)/float64(max(total, 1))*1000) / 1000})
}

// dusty has all albums, the one longest without a play first, and how many of
// them the user has played.
func (s *Server) dusty(ctx context.Context, user string) (out []dustyAlbum, played int, err error) {
	list, _, err := s.statsAlbums(ctx)
	if err != nil {
		return nil, 0, err
	}
	var plays []store.Play
	if err := s.db.Select("album_id", "album", "album_artist", "started_at", "counted").
		Where("user_key = ? AND counted = ?", user, true).Find(&plays).Error; err != nil {
		return nil, 0, err
	}
	var looks []store.CaseLook
	if err := s.db.Select("album_id", "album", "artist", "at").Where("user_key = ?", user).Find(&looks).Error; err != nil {
		return nil, 0, err
	}
	keys := s.loadPlayKeys()
	type seen struct {
		played, looked time.Time
		plays          int
	}
	by := map[string]*seen{}
	get := func(k string) *seen {
		if by[k] == nil {
			by[k] = &seen{}
		}
		return by[k]
	}
	for i := range plays {
		x := get(keys.album(&plays[i]))
		x.plays++
		if plays[i].StartedAt.After(x.played) {
			x.played = plays[i].StartedAt
		}
	}
	for i := range looks {
		x := get(keys.lookAlbum(&looks[i]))
		if looks[i].At.After(x.looked) {
			x.looked = looks[i].At
		}
	}
	out = make([]dustyAlbum, 0, len(list))
	for _, a := range list {
		d := dustyAlbum{Album: a}
		if x := by[a.ID]; x != nil {
			d.Plays = x.plays
			if !x.played.IsZero() {
				t := x.played
				d.LastPlayed, d.Since = &t, &t
				played++
			}
			if !x.looked.IsZero() {
				t := x.looked
				d.LastLooked = &t
			}
		}
		if d.Since == nil {
			if t, err := time.Parse(time.RFC3339, a.Created); err == nil {
				d.Since = &t
			}
		}
		out = append(out, d)
	}
	// longest untouched first; an album with no date at all, first of all
	slices.SortStableFunc(out, func(a, b dustyAlbum) int {
		switch {
		case a.Since == nil && b.Since == nil:
			return 0
		case a.Since == nil:
			return -1
		case b.Since == nil:
			return 1
		}
		return a.Since.Compare(*b.Since)
	})
	return out, played, nil
}
