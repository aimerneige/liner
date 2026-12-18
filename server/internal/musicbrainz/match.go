package musicbrainz

import (
	"cmp"
	"context"
	"errors"
	"math"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// Album is the library's album a release is wanted for.
type Album struct {
	Title, Artist string
	Songs         []Song
}

type Song struct {
	ID       string
	Disc, No int
	Title    string
	Length   float64 // seconds
}

// Candidate is a release that may be the album.
type Candidate struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	Artist    string   `json:"artist"`
	Date      string   `json:"date,omitempty"`
	Country   string   `json:"country,omitempty"`
	CatalogNo []string `json:"catalogNo"`
	Formats   []string `json:"formats"`
	Tracks    int      `json:"tracks"`
	Images    int      `json:"images"`
	Match     string   `json:"match"`
	score     float64
}

// How far a candidate agrees with the album.
const (
	// MatchSure: the songs' lengths fit, and the album's or the songs' names.
	MatchSure = "sure"
	// MatchName: the names fit, not the lengths; another edition or recording.
	MatchName = "name"
	// MatchLength: only the lengths fit. Short singles do that by chance, but
	// so does the right release of an album with romanised tags.
	MatchLength = "length"
)

const (
	// lengths are rounded to seconds in the library, and masterings differ
	lengthTolerance = 3
	// as many releases of which only the lengths fit are worth showing
	maxLengthOnly  = 8
	maxCandidates  = 40
	fitting        = 0.8
	namesFitting   = 0.5
	searchedGroups = 2
)

// fold ignores case, width, spaces and punctuation.
func fold(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsSymbol(r) {
			return -1
		}
		return r
	}, strings.ToLower(norm.NFKC.String(s)))
}

var reBrackets = regexp.MustCompile(`[(\[（【].*?[)\]）】]`)

// sameTitle: equal, or one is the other with more around it (a disc of a box).
func sameTitle(a, b string) bool {
	x, y := fold(reBrackets.ReplaceAllString(a, "")), fold(reBrackets.ReplaceAllString(b, ""))
	if x == "" || y == "" {
		x, y = fold(a), fold(b)
	}
	if x == "" || y == "" {
		return x == y && strings.TrimSpace(a) == strings.TrimSpace(b)
	}
	if x == y {
		return true
	}
	if len(x) > len(y) {
		x, y = y, x
	}
	return len([]rune(x)) >= 5 && strings.Contains(y, x)
}

// sameArtist: equal, or one is part of the other ("RADWIMPS feat. 十明"). A
// compilation's artist tells nothing apart.
func sameArtist(a, b string) bool {
	x, y := fold(a), fold(b)
	switch x {
	case "", "variousartists", "various", "va", "群星", "オムニバス":
		return true
	}
	return y != "" && (strings.Contains(x, y) || strings.Contains(y, x))
}

// discs groups the songs by disc, in order. A file that is there twice (FLAC
// and MP3 of one song) counts once.
func (a Album) discs() [][]Song {
	seen := map[[2]int]bool{}
	by := map[int][]Song{}
	for _, s := range a.Songs {
		if k := [2]int{s.Disc, s.No}; s.No <= 0 || !seen[k] {
			seen[k] = true
			by[s.Disc] = append(by[s.Disc], s)
		}
	}
	nos := make([]int, 0, len(by))
	for n := range by {
		nos = append(nos, n)
	}
	slices.Sort(nos)
	out := make([][]Song, len(nos))
	for i, n := range nos {
		out[i] = by[n]
		slices.SortStableFunc(out[i], func(x, y Song) int { return cmp.Compare(x.No, y.No) })
	}
	return out
}

// place finds the medium a disc of the album is: the one most of its songs'
// lengths fit, or else the one with its number. It returns how many fit.
func (r Release) place(disc []Song) (medium, fits int) {
	medium, best := -1, -1
	for i, m := range r.Media {
		n := 0
		for _, s := range disc {
			if t := m.track(s.No); t != nil && t.Length > 0 && s.Length > 0 && math.Abs(t.Length-s.Length) <= lengthTolerance {
				n++
			}
		}
		score := 4 * n
		if len(m.Tracks) == len(disc) {
			score += 2
		}
		if m.No == disc[0].Disc {
			score++
		}
		if score > best {
			medium, best, fits = i, score, n
		}
	}
	return medium, fits
}

func (m Media) track(no int) *Track {
	for i := range m.Tracks {
		if m.Tracks[i].No == no {
			return &m.Tracks[i]
		}
	}
	return nil
}

// Tracks finds the release's track for each song, by song id. Songs the release
// does not have are left out.
func (r Release) Tracks(a Album) map[string]Track {
	out := map[string]Track{}
	for _, disc := range a.discs() {
		i, _ := r.place(disc)
		if i < 0 {
			continue
		}
		for _, s := range a.Songs {
			if s.Disc != disc[0].Disc {
				continue
			}
			t := r.Media[i].track(s.No)
			if t == nil || t.Length > 0 && s.Length > 0 && math.Abs(t.Length-s.Length) > 4*lengthTolerance && !sameTitle(t.Title, s.Title) {
				continue
			}
			out[s.ID] = *t
		}
	}
	return out
}

// rate says how far a release agrees with the album; "" if not at all.
func (a Album) rate(r Release) (match string, score float64) {
	songs, fits, names, whole := 0, 0, 0, 1.0
	for _, disc := range a.discs() {
		songs += len(disc)
		i, n := r.place(disc)
		if i < 0 {
			return "", 0
		}
		fits += n
		if len(r.Media[i].Tracks) != len(disc) {
			whole = 0
		}
		for _, s := range disc {
			if t := r.Media[i].track(s.No); t != nil && sameTitle(t.Title, s.Title) {
				names++
			}
		}
	}
	if songs == 0 {
		return "", 0
	}
	fit, named := float64(fits)/float64(songs), float64(names)/float64(songs)
	title := 0.0
	if sameTitle(a.Title, r.Title) {
		title = 1
	}
	score = 3*fit + 2*named + 2*title + whole
	artist := sameArtist(a.Artist, r.Artist)
	if artist {
		score += 0.5
	}
	switch {
	case fit >= fitting && (title == 1 || named >= namesFitting):
		return MatchSure, score + 10
	case title == 1 && artist || named >= namesFitting:
		return MatchName, score
	case fit >= fitting && whole == 1:
		return MatchLength, score - 10
	}
	return "", score
}

func (a Album) candidate(m mbRelease) Candidate {
	r := m.release()
	c := Candidate{ID: r.ID, Title: r.Title, Artist: r.Artist, Date: r.Date, Country: r.Country, CatalogNo: r.CatalogNo, Formats: []string{}, Images: m.Artwork.Count}
	for _, d := range r.Media {
		c.Tracks += len(d.Tracks)
		c.Formats = addNew(c.Formats, d.Format)
	}
	c.Match, c.score = a.rate(r)
	return c
}

const listInc = "recordings labels artist-credits"

// toc describes the first disc by its songs' lengths, as MusicBrainz wants it;
// "" when that says too little.
func (a Album) toc() string {
	ds := a.discs()
	if len(ds) == 0 || len(ds[0]) < 2 || len(ds[0]) > 99 {
		return ""
	}
	const second = 75
	at := 2 * second
	offsets := []string{}
	for i, s := range ds[0] {
		if s.Length <= 0 || s.No != i+1 {
			return "" // songs are missing: no disc is that long
		}
		offsets = append(offsets, strconv.Itoa(at))
		at += int(s.Length * second)
	}
	return "1 " + strconv.Itoa(len(offsets)) + " " + strconv.Itoa(at) + " " + strings.Join(offsets, " ")
}

// words quotes a text for MusicBrainz's search: every word counts, none is an
// operator.
func words(s string) string {
	var out []string
	for _, w := range strings.FieldsFunc(s, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsSymbol(r) }) {
		out = append(out, `"`+w+`"`)
	}
	return strings.Join(out, " ")
}

func (c *Client) search(ctx context.Context, query string) ([]mbRelease, error) {
	var res struct {
		Releases []mbRelease `json:"releases"`
	}
	err := c.api(ctx, "/release", url.Values{"query": {query}, "limit": {"10"}}, &res)
	return res.Releases, err
}

// Find lists releases that may be the album, the likeliest first. text replaces
// the album's title and artist in the search: words, a catalogue number, a
// barcode, or a release's address. It fails only when nothing was found and
// something could not be asked.
func (c *Client) Find(ctx context.Context, a Album, text string) ([]Candidate, error) {
	if id := releaseIn(text); id != "" {
		var m mbRelease
		if err := c.api(ctx, "/release/"+id, url.Values{"inc": {listInc}}, &m); errors.Is(err, ErrNotFound) {
			return []Candidate{}, nil
		} else if err != nil {
			return nil, err
		}
		return []Candidate{a.candidate(m)}, nil
	}

	var errs []error
	found := map[string]mbRelease{}
	text = strings.TrimSpace(text)

	var hits []mbRelease
	ask := func(query string) {
		rs, err := c.search(ctx, query)
		hits, errs = append(hits, rs...), append(errs, err)
	}
	if text != "" {
		// a number is looked up as such first: "GNCA-0151" is also a search for
		// albums called "0151"
		if strings.ContainsAny(text, "0123456789") {
			exact := `"` + strings.NewReplacer(`\`, ``, `"`, ``).Replace(text) + `"`
			ask("catno:" + exact + " OR barcode:" + exact)
		}
		if w := words(text); w != "" && len(hits) == 0 {
			ask("release:(" + w + ") OR artist:(" + w + ")")
		}
	} else {
		if toc := a.toc(); toc != "" {
			var res struct {
				Releases []mbRelease `json:"releases"`
			}
			err := c.api(ctx, "/discid/-", url.Values{"toc": {toc}, "cdstubs": {"no"}, "media-format": {"all"}, "inc": {listInc}}, &res)
			if !errors.Is(err, ErrNotFound) {
				errs = append(errs, err)
			}
			for _, m := range res.Releases {
				found[m.ID] = m
			}
		}
		title, artist := words(reBrackets.ReplaceAllString(a.Title, " ")), words(a.Artist)
		if title == "" {
			title = words(a.Title)
		}
		if title != "" && artist != "" {
			ask("release:(" + title + ") AND artist:(" + artist + ")")
		}
		// another spelling of the artist, or a compilation
		if title != "" && !slices.ContainsFunc(hits, func(m mbRelease) bool { return sameTitle(a.Title, m.Title) }) {
			ask("release:(" + title + ")")
		}
		slices.SortStableFunc(hits, func(x, y mbRelease) int {
			rank := map[bool]int{true: 0, false: 1}
			return rank[sameTitle(a.Title, x.Title)] - rank[sameTitle(a.Title, y.Title)]
		})
	}

	// search results have neither tracks nor the other editions: ask for those
	var groups []string
	for _, m := range hits {
		if g := m.ReleaseGroup.ID; IsID(g) && !slices.Contains(groups, g) && len(groups) < searchedGroups {
			groups = append(groups, g)
		}
	}
	for _, g := range groups {
		var res struct {
			Releases []mbRelease `json:"releases"`
		}
		errs = append(errs, c.api(ctx, "/release", url.Values{"release-group": {g}, "inc": {listInc}, "limit": {"50"}}, &res))
		for _, m := range res.Releases {
			found[m.ID] = m
		}
	}

	out := []Candidate{}
	for _, m := range found {
		// what was searched for by hand is shown whatever it looks like
		if cand := a.candidate(m); cand.Match != "" || text != "" {
			out = append(out, cand)
		}
	}
	slices.SortFunc(out, func(x, y Candidate) int {
		return cmp.Or(cmp.Compare(y.score, x.score), cmp.Compare(y.Images, x.Images), cmp.Compare(x.Date, y.Date), cmp.Compare(x.ID, y.ID))
	})
	lengthOnly := 0
	out = slices.DeleteFunc(out, func(c Candidate) bool {
		if c.Match == MatchLength {
			lengthOnly++
		}
		return c.Match == MatchLength && lengthOnly > maxLengthOnly
	})
	out = out[:min(len(out), maxCandidates)]
	if err := errors.Join(errs...); err != nil && len(out) == 0 {
		return nil, err
	}
	return out, nil
}
