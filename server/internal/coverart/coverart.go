// Package coverart finds album covers in public catalogues that need no key:
// Deezer and Apple's iTunes Search API.
package coverart

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"liner/internal/pace"
)

const userAgent = "cover-art-client/1.0"

const (
	SourceDeezer = "deezer"
	SourceITunes = "itunes"
)

// Album is the library's album a cover is wanted for.
type Album struct {
	Title  string
	Artist string
	Tracks int
	Year   int
}

// Candidate is a catalogue album that may be the one wanted.
type Candidate struct {
	Source  string `json:"source"`
	Title   string `json:"title"`
	Artist  string `json:"artist"`
	Year    int    `json:"year,omitempty"`
	Tracks  int    `json:"tracks,omitempty"`
	Picture string `json:"picture"`
	Thumb   string `json:"thumb"`
	// Exact: title and artist both match, see Album.Matches.
	Exact bool `json:"exact"`
}

// Finder talks to the catalogues.
type Finder struct {
	HTTP *http.Client
	// MaxBytes caps a downloaded picture.
	MaxBytes int64
	itunes   *pace.Pace
}

func New() *Finder {
	return &Finder{
		HTTP: &http.Client{
			Timeout: 20 * time.Second,
			// a picture must not lead to another host either
			CheckRedirect: func(r *http.Request, via []*http.Request) error {
				if len(via) >= 5 || sourceOf(via[0].URL) != "" && sourceOf(r.URL) == "" {
					return errors.New("unexpected redirect")
				}
				return nil
			},
		},
		MaxBytes: 20 << 20,
		// Apple allows about 20 searches a minute
		itunes: &pace.Pace{Every: 3 * time.Second, Burst: 6},
	}
}

// --- search ------------------------------------------------------------------

// Query is the text searched for an album. A compilation's "Various Artists"
// is left out: catalogues name its artist in their own way.
func (a Album) Query() string {
	if isVarious(a.Artist) {
		return strings.TrimSpace(a.Title)
	}
	return strings.TrimSpace(a.Artist + " " + a.Title)
}

func (f *Finder) Deezer(ctx context.Context, query string) ([]Candidate, error) {
	var res struct {
		Data []struct {
			Title    string `json:"title"`
			CoverXL  string `json:"cover_xl"`
			CoverBig string `json:"cover_big"`
			Tracks   int    `json:"nb_tracks"`
			Artist   struct {
				Name string `json:"name"`
			} `json:"artist"`
		} `json:"data"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := f.getJSON(ctx, "https://api.deezer.com/search/album?limit=12&q="+url.QueryEscape(query), &res); err != nil {
		return nil, fmt.Errorf("deezer: %w", err)
	}
	if res.Error != nil {
		return nil, fmt.Errorf("deezer: %s", res.Error.Message)
	}
	out := []Candidate{}
	for _, d := range res.Data {
		// an album without a cover has an empty hash in the path (…/images/cover//1000x1000-…)
		if d.CoverXL == "" || strings.Contains(d.CoverXL, "/cover//") {
			continue
		}
		c := Candidate{Source: SourceDeezer, Title: d.Title, Artist: d.Artist.Name, Tracks: d.Tracks, Picture: d.CoverXL, Thumb: d.CoverBig}
		if c.Thumb == "" {
			c.Thumb = c.Picture
		}
		out = append(out, c)
	}
	return out, nil
}

// Storefronts are the iTunes stores to search, best first. Names are spelled
// differently in each: 周杰倫 is Jay Chou in Japan, Radiohead レディオヘッド,
// and many Japanese releases are missing from the American store.
func Storefronts(query string) []string {
	var han bool
	for _, r := range query {
		switch {
		case unicode.In(r, unicode.Hiragana, unicode.Katakana):
			return []string{"jp"}
		case unicode.Is(unicode.Hangul, r):
			return []string{"kr"}
		case unicode.Is(unicode.Han, r):
			han = true
		}
	}
	if han {
		return []string{"tw", "jp"}
	}
	return []string{"us", "jp"}
}

// ITunes searches one storefront. Searches are paced to Apple's limit, so it
// may wait a few seconds.
func (f *Finder) ITunes(ctx context.Context, store, query string) ([]Candidate, error) {
	if err := f.itunes.Wait(ctx); err != nil {
		return nil, err
	}
	var res struct {
		Results []struct {
			Title   string `json:"collectionName"`
			Artist  string `json:"artistName"`
			Artwork string `json:"artworkUrl100"`
			Tracks  int    `json:"trackCount"`
			Date    string `json:"releaseDate"`
		} `json:"results"`
	}
	q := url.Values{"entity": {"album"}, "limit": {"12"}, "country": {store}, "term": {query}}
	if err := f.getJSON(ctx, "https://itunes.apple.com/search?"+q.Encode(), &res); err != nil {
		return nil, fmt.Errorf("itunes: %w", err)
	}
	out := []Candidate{}
	for _, d := range res.Results {
		// the last path element is the size wanted: …/100x100bb.jpg
		base, ok := strings.CutSuffix(d.Artwork, "/100x100bb.jpg")
		if !ok {
			continue
		}
		c := Candidate{Source: SourceITunes, Title: d.Title, Artist: d.Artist, Tracks: d.Tracks, Picture: base + "/1200x1200bb.jpg", Thumb: base + "/300x300bb.jpg"}
		if len(d.Date) >= 4 {
			_, _ = fmt.Sscanf(d.Date[:4], "%d", &c.Year)
		}
		out = append(out, c)
	}
	return out, nil
}

// --- matching ----------------------------------------------------------------

var (
	reRelease = regexp.MustCompile(`(?i)\s+-\s+(ep|single)\s*$`)
	reFeat    = regexp.MustCompile(`(?i)[\s(\[]+(feat|ft|featuring)[.\s].*$`)
)

// fold ignores case, width, spaces and punctuation. Unlike lyrics.Normalize it
// keeps what is in brackets: "(Version 2020)" is another release with another cover.
func fold(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsSymbol(r) {
			return -1
		}
		return r
	}, strings.ToLower(norm.NFKC.String(s)))
}

// foldTitle also drops the " - EP" / " - Single" iTunes adds to titles.
func foldTitle(s string) string { return fold(reRelease.ReplaceAllString(norm.NFKC.String(s), "")) }

func foldArtist(s string) string { return fold(reFeat.ReplaceAllString(norm.NFKC.String(s), "")) }

func isVarious(artist string) bool {
	switch fold(artist) {
	case "", "variousartists", "various", "va", "unknown", "unknownartist", "群星", "オムニバス":
		return true
	}
	return false
}

// Matches reports whether a candidate is this album: same title, same artist,
// and not a single sharing its name with an album. Compilations never match,
// since "Various Artists" tells nothing apart.
func (a Album) Matches(c Candidate) bool {
	title := foldTitle(a.Title)
	if title == "" || isVarious(a.Artist) || title != foldTitle(c.Title) || foldArtist(a.Artist) != foldArtist(c.Artist) {
		return false
	}
	if a.Tracks > 0 && c.Tracks > 0 && 2*min(a.Tracks, c.Tracks) < max(a.Tracks, c.Tracks) {
		return false
	}
	return true
}

// Mark sets Exact on the candidates and moves the matches to the front,
// keeping the catalogue's order otherwise.
func (a Album) Mark(cs []Candidate) []Candidate {
	var exact, other []Candidate
	for _, c := range cs {
		if c.Exact = a.Matches(c); c.Exact {
			exact = append(exact, c)
		} else {
			other = append(other, c)
		}
	}
	return append(exact, other...)
}

// Best is the one candidate safe to use without asking. Of several matches
// with different covers (a self-titled second album, a reissue), the year or
// else the number of tracks must single one out.
func (a Album) Best(cs []Candidate) (Candidate, bool) {
	var m []Candidate
	for _, c := range cs {
		if a.Matches(c) {
			m = append(m, c)
		}
	}
	narrow := func(keep func(Candidate) bool) {
		var out []Candidate
		for _, c := range m {
			if keep(c) {
				out = append(out, c)
			}
		}
		if len(out) > 0 {
			m = out
		}
	}
	if a.Year > 0 {
		narrow(func(c Candidate) bool { return c.Year == a.Year })
	}
	if a.Tracks > 0 {
		narrow(func(c Candidate) bool { return c.Tracks == a.Tracks })
	}
	if len(m) == 0 {
		return Candidate{}, false
	}
	for _, c := range m[1:] {
		if c.Picture != m[0].Picture {
			return Candidate{}, false
		}
	}
	return m[0], true
}

// --- pictures ------------------------------------------------------------------

// sourceOf names the catalogue whose image CDN u points to, "" for any other
// address.
func sourceOf(u *url.URL) string {
	if u.Scheme != "https" || u.Port() != "" {
		return ""
	}
	host := u.Hostname()
	switch {
	case host == "dzcdn.net", strings.HasSuffix(host, ".dzcdn.net"):
		return SourceDeezer
	case strings.HasSuffix(host, ".mzstatic.com"):
		return SourceITunes
	}
	return ""
}

// Source names the catalogue a picture is from, "" when it is from neither.
func Source(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return sourceOf(u)
}

// Download fetches a picture from the catalogues' image CDNs; other hosts are
// refused so a client cannot make the server fetch arbitrary URLs.
func (f *Finder) Download(ctx context.Context, raw string) ([]byte, error) {
	if Source(raw) == "" {
		return nil, errors.New("not a Deezer or iTunes picture")
	}
	body, err := f.get(ctx, raw)
	if err != nil {
		return nil, fmt.Errorf("picture: %w", err)
	}
	defer body.Close()
	data, err := io.ReadAll(io.LimitReader(body, f.MaxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > f.MaxBytes {
		return nil, errors.New("picture too large")
	}
	return data, nil
}

func (f *Finder) getJSON(ctx context.Context, u string, v any) error {
	body, err := f.get(ctx, u)
	if err != nil {
		return err
	}
	defer body.Close()
	return json.NewDecoder(io.LimitReader(body, 2<<20)).Decode(v)
}

func (f *Finder) get(ctx context.Context, u string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	// Apple's image server answers Go's default agent with 403 for every
	// picture size that is not cached yet
	req.Header.Set("User-Agent", userAgent)
	resp, err := f.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return resp.Body, nil
}
