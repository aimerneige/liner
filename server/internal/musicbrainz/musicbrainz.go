// Package musicbrainz finds an album's release in MusicBrainz, with its credits,
// and its scans in the Cover Art Archive. Neither needs a key.
package musicbrainz

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"liner/internal/langtag"
	"liner/internal/pace"
)

// Every request says it comes from a program, so MusicBrainz and the Cover
// Art Archive can tell it from people and, should it misbehave, block it.
// Work on a whole library says which it is as well, and can be blocked on its own.
const client = "music-library-client/1.0"

type bulkKey struct{}

// Bulk marks the requests made with ctx as part of such work, e.g. "scan-archive".
func Bulk(ctx context.Context, what string) context.Context {
	return context.WithValue(ctx, bulkKey{}, what)
}

type slowKey struct{}

// Slowly has every request to MusicBrainz made with ctx, repeated ones too,
// wait for p as well as for the client's own pace.
func Slowly(ctx context.Context, p *pace.Pace) context.Context {
	return context.WithValue(ctx, slowKey{}, p)
}

func agent(ctx context.Context) string {
	if what, ok := ctx.Value(bulkKey{}).(string); ok {
		return client + " (bot; " + what + ")"
	}
	return client + " (bot)"
}

// tries is how often a request is sent while MusicBrainz is busy.
const tries = 7

// ErrNotFound: there is no such release, or it was deleted.
var ErrNotFound = errors.New("release not found")

// Client talks to both services.
type Client struct {
	HTTP *http.Client
	// API and Archive are the services' addresses, without a trailing slash.
	API, Archive string
	// MaxBytes caps a downloaded scan.
	MaxBytes int64
	// Pace spaces the requests to MusicBrainz out.
	Pace *pace.Pace
}

func New(maxBytes int64) *Client {
	return &Client{
		HTTP: &http.Client{
			Timeout: 90 * time.Second, // scans are large
			CheckRedirect: func(r *http.Request, via []*http.Request) error {
				if len(via) >= 5 || r.URL.Host != via[0].URL.Host && !archiveHost(r.URL) {
					return errors.New("unexpected redirect")
				}
				return nil
			},
		},
		API:      "https://musicbrainz.org/ws/2",
		Archive:  "https://coverartarchive.org",
		MaxBytes: maxBytes,
		// MusicBrainz blocks clients that ask more than once a second
		Pace: &pace.Pace{Every: 1100 * time.Millisecond, Burst: 1},
	}
}

// archiveHost: the Cover Art Archive keeps its pictures at the Internet Archive.
func archiveHost(u *url.URL) bool {
	h := u.Hostname()
	return u.Scheme == "https" && u.Port() == "" && (h == "archive.org" || strings.HasSuffix(h, ".archive.org"))
}

var reID = regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`)

// IsID reports whether s is a MusicBrainz id.
func IsID(s string) bool { return len(s) == 36 && reID.MatchString(s) }

// releaseIn finds the id in a pasted release address, or an id by itself.
func releaseIn(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	if IsID(s) {
		return s
	}
	if _, rest, ok := strings.Cut(s, "musicbrainz.org/release/"); ok && len(rest) >= 36 && IsID(rest[:36]) {
		return rest[:36]
	}
	return ""
}

// --- what is answered ----------------------------------------------------------

var discogsRelease = regexp.MustCompile(`^https://(?:www\.)?discogs\.com/release/([1-9][0-9]*)(?:-[^/?#]+)?/?$`)

// Release is one edition of an album.
type Release struct {
	GroupID string `json:"groupId,omitempty"`
	Discogs string `json:"discogs,omitempty"`
	ID      string `json:"id"`
	Title   string `json:"title"`
	Artist  string `json:"artist"`
	Date    string `json:"date,omitempty"` // YYYY, YYYY-MM or YYYY-MM-DD
	// FirstYear is when the album first came out, in any edition; 0 = unknown.
	FirstYear int      `json:"firstYear,omitempty"`
	Country   string   `json:"country,omitempty"`
	Labels    []string `json:"labels"`
	CatalogNo []string `json:"catalogNo"`
	Barcode   string   `json:"barcode,omitempty"`
	// Lang is the language the tracklist is written in, "und" if not stated.
	Lang string `json:"lang"`
	// VGMdb is the album's page there, when MusicBrainz knows it.
	VGMdb string  `json:"vgmdb,omitempty"`
	Media []Media `json:"media"`
}

type Media struct {
	No     int     `json:"no"`
	Format string  `json:"format,omitempty"` // "CD", "Blu-ray"
	Title  string  `json:"title,omitempty"`
	Tracks []Track `json:"tracks"`
}

type Track struct {
	No     int     `json:"no"`
	Title  string  `json:"title"`
	Artist string  `json:"artist,omitempty"`
	Length float64 `json:"length,omitempty"` // seconds; 0 = unknown
	// Credits are names by role, see roles.
	Credits map[string][]string `json:"credits,omitempty"`
}

// Image is one scan of a release in the Cover Art Archive.
type Image struct {
	// File and Thumb are names for Scan.
	File    string   `json:"file"`
	Thumb   string   `json:"thumb"`
	Types   []string `json:"types"` // "Front", "Booklet", "Medium" …
	Comment string   `json:"comment,omitempty"`
}

// roles are the credits kept, by MusicBrainz's relationship type.
var roles = map[string][]string{
	"composer": {"composer"},
	"lyricist": {"lyricist"},
	"writer":   {"composer", "lyricist"},
	"arranger": {"arranger"},
	"vocal":    {"vocal"},
	"producer": {"producer"},
}

// --- what MusicBrainz sends ----------------------------------------------------

type mbCredit []struct {
	Name       string `json:"name"`
	JoinPhrase string `json:"joinphrase"`
}

func (c mbCredit) String() string {
	var b strings.Builder
	for _, a := range c {
		b.WriteString(a.Name + a.JoinPhrase)
	}
	return b.String()
}

type mbRelation struct {
	Type         string `json:"type"`
	TargetCredit string `json:"target-credit"`
	Artist       *struct {
		Name string `json:"name"`
	} `json:"artist"`
	Work *struct {
		Relations []mbRelation `json:"relations"`
	} `json:"work"`
	URL *struct {
		Resource string `json:"resource"`
	} `json:"url"`
}

type mbRelease struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Date    string `json:"date"`
	Country string `json:"country"`
	Barcode string `json:"barcode"`
	Text    struct {
		Language string `json:"language"`
		Script   string `json:"script"`
	} `json:"text-representation"`
	ArtistCredit mbCredit `json:"artist-credit"`
	LabelInfo    []struct {
		CatalogNumber string `json:"catalog-number"`
		Label         *struct {
			Name string `json:"name"`
		} `json:"label"`
	} `json:"label-info"`
	ReleaseGroup struct {
		ID    string `json:"id"`
		First string `json:"first-release-date"` // as Date
	} `json:"release-group"`
	Artwork struct {
		Count int `json:"count"`
	} `json:"cover-art-archive"`
	Relations []mbRelation `json:"relations"`
	Media     []struct {
		Position int    `json:"position"`
		Format   string `json:"format"`
		Title    string `json:"title"`
		Tracks   []struct {
			Position     int      `json:"position"`
			Title        string   `json:"title"`
			Length       int      `json:"length"` // ms
			ArtistCredit mbCredit `json:"artist-credit"`
			Recording    struct {
				Relations []mbRelation `json:"relations"`
			} `json:"recording"`
		} `json:"tracks"`
	} `json:"media"`
}

func addNew(list []string, s string) []string {
	if s = strings.TrimSpace(s); s == "" || slices.Contains(list, s) {
		return list
	}
	return append(list, s)
}

func credits(rels []mbRelation) map[string][]string {
	out := map[string][]string{}
	add := func(r mbRelation) {
		if r.Artist == nil {
			return
		}
		name := r.TargetCredit
		if name == "" {
			name = r.Artist.Name
		}
		for _, role := range roles[r.Type] {
			out[role] = addNew(out[role], name)
		}
	}
	for _, r := range rels {
		add(r)
		if r.Work != nil {
			for _, w := range r.Work.Relations {
				add(w)
			}
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func (m *mbRelease) release() Release {
	r := Release{
		GroupID: m.ReleaseGroup.ID, ID: m.ID, Title: m.Title, Artist: m.ArtistCredit.String(), Date: m.Date, Country: m.Country, Barcode: m.Barcode,
		Labels: []string{}, CatalogNo: []string{}, Media: []Media{}, Lang: langtag.OfRelease(m.Text.Language, m.Text.Script),
	}
	if first := m.ReleaseGroup.First; len(first) >= 4 {
		r.FirstYear, _ = strconv.Atoi(first[:4])
	}
	for _, l := range m.LabelInfo {
		if l.CatalogNumber != "[none]" {
			r.CatalogNo = addNew(r.CatalogNo, l.CatalogNumber)
		}
		if l.Label != nil {
			r.Labels = addNew(r.Labels, l.Label.Name)
		}
	}
	for _, rel := range m.Relations {
		if rel.Type == "discogs" && rel.URL != nil && r.Discogs == "" {
			if parts := discogsRelease.FindStringSubmatch(rel.URL.Resource); parts != nil {
				r.Discogs = "https://www.discogs.com/release/" + parts[1]
			}
		}
		// shown as a link, so nothing but an address there
		if rel.Type == "vgmdb" && rel.URL != nil && strings.HasPrefix(rel.URL.Resource, "https://vgmdb.net/") && r.VGMdb == "" {
			r.VGMdb = rel.URL.Resource
		}
	}
	for _, d := range m.Media {
		media := Media{No: d.Position, Format: d.Format, Title: d.Title, Tracks: []Track{}}
		for _, t := range d.Tracks {
			media.Tracks = append(media.Tracks, Track{
				No: t.Position, Title: t.Title, Artist: t.ArtistCredit.String(), Length: float64(t.Length) / 1000,
				Credits: credits(t.Recording.Relations),
			})
		}
		r.Media = append(r.Media, media)
	}
	return r
}

// --- requests --------------------------------------------------------------------

// statusError is an answer that is neither what was asked for nor a plain "not
// found". URL is who gave it: the archive redirects to other servers.
type statusError struct {
	Code int
	URL  string
}

func (e *statusError) Error() string {
	return strings.TrimSpace(fmt.Sprintf("HTTP %d %s", e.Code, http.StatusText(e.Code))) + " from " + e.URL
}

func busy(err error) bool {
	var e *statusError
	return errors.As(err, &e) && e.Code == http.StatusServiceUnavailable
}

func (c *Client) get(ctx context.Context, u string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", agent(ctx))
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	switch res.StatusCode {
	case http.StatusOK:
		return res, nil
	case http.StatusNotFound:
		err = ErrNotFound
	default:
		err = &statusError{res.StatusCode, res.Request.URL.String()}
	}
	res.Body.Close()
	return nil, err
}

func (c *Client) api(ctx context.Context, path string, q url.Values, v any) error {
	q.Set("fmt", "json")
	u := c.API + path + "?" + q.Encode()
	var err error
	// When busy it answers many requests with 503, whoever asks, and the next
	// one may well succeed.
	for range tries {
		// first, so that others go ahead meanwhile
		if p, ok := ctx.Value(slowKey{}).(*pace.Pace); ok {
			if err = p.Wait(ctx); err != nil {
				return err
			}
		}
		if err = c.Pace.Wait(ctx); err != nil {
			return err
		}
		var res *http.Response
		if res, err = c.get(ctx, u); err == nil {
			err = json.NewDecoder(io.LimitReader(res.Body, 32<<20)).Decode(v)
			res.Body.Close()
		}
		if !busy(err) {
			break
		}
	}
	if err != nil && !errors.Is(err, ErrNotFound) {
		return fmt.Errorf("musicbrainz: %w", err)
	}
	return err
}

// Release is a release with every track's credits.
func (c *Client) Release(ctx context.Context, id string) (*Release, error) {
	if !IsID(id) {
		return nil, ErrNotFound
	}
	var m mbRelease
	inc := "recordings artist-credits labels recording-level-rels work-rels work-level-rels artist-rels url-rels release-groups"
	if err := c.api(ctx, "/release/"+id, url.Values{"inc": {inc}}, &m); err != nil {
		return nil, err
	}
	r := m.release()
	return &r, nil
}

// Editions are the releases of the same album, the given one among them, with
// their tracks but without credits. Some have their titles in other languages:
// foreign editions, and "pseudo-releases" made only to hold a translation.
func (c *Client) Editions(ctx context.Context, id string) ([]Release, error) {
	if !IsID(id) {
		return nil, ErrNotFound
	}
	var m mbRelease
	if err := c.api(ctx, "/release/"+id, url.Values{"inc": {"release-groups"}}, &m); err != nil {
		return nil, err
	}
	var res struct {
		Releases []mbRelease `json:"releases"`
	}
	q := url.Values{"release-group": {m.ReleaseGroup.ID}, "inc": {listInc}, "limit": {"100"}}
	if err := c.api(ctx, "/release", q, &res); err != nil {
		return nil, err
	}
	out := make([]Release, len(res.Releases))
	for i := range res.Releases {
		out[i] = res.Releases[i].release()
	}
	return out, nil
}

var reScan = regexp.MustCompile(`^(\d+|front)(-(250|500|1200))?\.(jpg|jpeg|png|gif)$`)

// Images lists a release's scans, in the order of the archive.
func (c *Client) Images(ctx context.Context, id string) ([]Image, error) {
	if !IsID(id) {
		return nil, ErrNotFound
	}
	res, err := c.get(ctx, c.Archive+"/release/"+id)
	if errors.Is(err, ErrNotFound) {
		return []Image{}, nil // it has none
	}
	if err != nil {
		return nil, fmt.Errorf("cover art archive: %w", err)
	}
	defer res.Body.Close()
	var body struct {
		Images []struct {
			Image   string   `json:"image"`
			Types   []string `json:"types"`
			Comment string   `json:"comment"`
		} `json:"images"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(&body); err != nil {
		return nil, fmt.Errorf("cover art archive: %w", err)
	}
	out := []Image{}
	for _, im := range body.Images {
		file := im.Image[strings.LastIndexByte(im.Image, '/')+1:]
		no, _, _ := strings.Cut(file, ".")
		if _, err := strconv.ParseUint(no, 10, 64); err != nil {
			continue
		}
		if !reScan.MatchString(file) {
			file = no + "-1200.jpg" // a PDF: the archive has pictures of it
		}
		if im.Types == nil {
			im.Types = []string{}
		}
		out = append(out, Image{File: file, Thumb: no + "-250.jpg", Types: im.Types, Comment: im.Comment})
	}
	return out, nil
}

// ScanURL is the address of a release's scan; ok is false for anything that
// does not name one.
func (c *Client) ScanURL(release, file string) (u string, ok bool) {
	if !IsID(release) || !reScan.MatchString(file) {
		return "", false
	}
	return c.Archive + "/release/" + release + "/" + file, true
}

// Download fetches a scan ScanURL named.
func (c *Client) Download(ctx context.Context, u string) ([]byte, error) {
	res, err := c.get(ctx, u)
	if err != nil {
		return nil, fmt.Errorf("cover art archive: %w", err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, c.MaxBytes+1))
	if err != nil {
		return nil, fmt.Errorf("cover art archive: reading %s: %w", res.Request.URL, err)
	}
	if int64(len(data)) > c.MaxBytes {
		return nil, errors.New("picture too large")
	}
	if !strings.HasPrefix(http.DetectContentType(data), "image/") {
		return nil, errors.New("cover art archive: not a picture")
	}
	return data, nil
}

// ArtistMatch lets editors disambiguate names before requesting artist artwork.
type ArtistMatch struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Country string `json:"country,omitempty"`
	Note    string `json:"disambiguation,omitempty"`
}

func (c *Client) Artists(ctx context.Context, name string) ([]ArtistMatch, error) {
	var r struct {
		Artists []ArtistMatch `json:"artists"`
	}
	w := words(name)
	if w == "" {
		return nil, nil
	}
	err := c.api(ctx, "/artist", url.Values{"query": {"artist:(" + w + ")"}, "limit": {"12"}}, &r)
	return r.Artists, err
}
