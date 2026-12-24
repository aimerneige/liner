// Package artistimg finds pictures of artists in public catalogues.
package artistimg

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode"

	"liner/internal/lyrics"
)

// ErrNotFound means no catalogue entry matched the artist's name.
var ErrNotFound = errors.New("no picture found for this artist")

// Deezer looks artists up in Deezer's public API, which needs no key.
type Deezer struct {
	HTTP *http.Client
	Base string
	// MaxBytes caps a downloaded picture.
	MaxBytes int64
	// allowAny lifts the CDN host check (tests only).
	allowAny bool
}

func NewDeezer() *Deezer {
	d := &Deezer{Base: "https://api.deezer.com", MaxBytes: 10 << 20}
	d.HTTP = &http.Client{
		Timeout: 20 * time.Second,
		// Keep redirects on the initial host or Deezer's image CDN so a CDN
		// redirect cannot pivot to another host.
		CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if d.allowAny {
				return nil
			}
			if len(via) >= 5 || r.URL.Scheme != "https" || r.URL.Port() != "" {
				return errors.New("unexpected redirect")
			}
			host := r.URL.Hostname()
			if !strings.EqualFold(host, via[0].URL.Hostname()) && !isDeezerCDNHost(host) {
				return errors.New("unexpected redirect")
			}
			return nil
		},
	}
	return d
}

func isDeezerCDNHost(host string) bool {
	host = strings.ToLower(host)
	return host == "dzcdn.net" || strings.HasSuffix(host, ".dzcdn.net")
}

type deezerArtist struct {
	Name       string `json:"name"`
	PictureXL  string `json:"picture_xl"`
	PictureBig string `json:"picture_big"`
	NbFan      int    `json:"nb_fan"`
}

// Candidate is a catalogue artist that may be the one wanted.
type Candidate struct {
	Name    string `json:"name"`
	Picture string `json:"picture"`
	Thumb   string `json:"thumb"`
	Fans    int    `json:"fans"`
	// Exact: the name matches after normalisation (case, width, punctuation).
	Exact bool `json:"exact"`
	// Alias: Deezer's top hit for a name in CJK script is a romanised name
	// (周杰倫 → Jay Chou): Deezer matched an alias, most likely the same artist.
	Alias bool `json:"alias"`
}

// Search lists artists with a real photo, exact name matches first, then in
// Deezer's relevance order. Deezer serves a generic silhouette for artists
// without a photo; those are left out.
func (d *Deezer) Search(ctx context.Context, name string) ([]Candidate, error) {
	want := lyrics.Normalize(name)
	if want == "" {
		return nil, nil
	}
	var res struct {
		Data  []deezerArtist `json:"data"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := d.getJSON(ctx, d.Base+"/search/artist?limit=12&q="+url.QueryEscape(name), &res); err != nil {
		return nil, err
	}
	if res.Error != nil {
		return nil, fmt.Errorf("deezer: %s", res.Error.Message)
	}
	var exact, other []Candidate
	for i, a := range res.Data {
		pic := a.PictureXL
		if pic == "" {
			pic = a.PictureBig
		}
		if placeholder(pic) {
			continue
		}
		c := Candidate{Name: a.Name, Picture: pic, Thumb: a.PictureBig, Fans: a.NbFan, Exact: lyrics.Normalize(a.Name) == want}
		c.Alias = !c.Exact && i == 0 && hasCJK(name) && !hasCJK(a.Name) && !strings.ContainsAny(a.Name, "+&,/")
		if c.Thumb == "" {
			c.Thumb = pic
		}
		if c.Exact {
			exact = append(exact, c)
		} else {
			other = append(other, c)
		}
	}
	sort.SliceStable(exact, func(i, j int) bool { return exact[i].Fans > exact[j].Fans })
	return append(exact, other...), nil
}

// Best is the candidate confident enough to use without asking: the top
// exact match, or a CJK name's romanised alias.
func Best(cs []Candidate) (Candidate, error) {
	if len(cs) == 0 || !cs[0].Exact && !cs[0].Alias {
		return Candidate{}, ErrNotFound
	}
	return cs[0], nil
}

// Find downloads the picture of the best exact match.
func (d *Deezer) Find(ctx context.Context, name string) ([]byte, error) {
	cs, err := d.Search(ctx, name)
	if err != nil {
		return nil, err
	}
	c, err := Best(cs)
	if err != nil {
		return nil, err
	}
	return d.Download(ctx, c.Picture)
}

// Download fetches a picture from Deezer's image CDN; other hosts are refused
// so a client cannot make the server fetch arbitrary URLs.
func (d *Deezer) Download(ctx context.Context, raw string) ([]byte, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, errors.New("not a Deezer picture")
	}
	if !d.allowAny && (u.Scheme != "https" || u.Port() != "" || !isDeezerCDNHost(u.Hostname())) {
		return nil, errors.New("not a Deezer picture")
	}
	return d.download(ctx, u.String())
}

func hasCJK(s string) bool {
	for _, r := range s {
		if unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) {
			return true
		}
	}
	return false
}

// placeholder: Deezer's default picture has an empty hash in its path
// (…/images/artist//1000x1000-…).
func placeholder(u string) bool { return u == "" || strings.Contains(u, "/artist//") }

func (d *Deezer) getJSON(ctx context.Context, u string, v any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	resp, err := d.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("deezer: HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(v)
}

func (d *Deezer) download(ctx context.Context, u string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	resp, err := d.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("picture: HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, d.MaxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > d.MaxBytes {
		return nil, errors.New("picture too large")
	}
	return data, nil
}
