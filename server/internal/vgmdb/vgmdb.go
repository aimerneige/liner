// Package vgmdb asks VGMdb for an album's titles, through the CDDB service it
// runs for music programs. That gives titles in several languages and nothing
// else; the website itself is closed to programs and is never asked.
package vgmdb

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"liner/internal/pace"
)

const userAgent = "music-library-client/1.0"

// Langs are the languages of its titles. Where one is missing VGMdb gives
// another one without saying so.
var Langs = []string{"ja", "ja-Latn", "en"}

var paths = map[string]string{"ja": "ja.utf8", "ja-Latn": "ja-Latn", "en": "en"}

type Client struct {
	HTTP *http.Client
	// Base is the service's address, without a trailing slash.
	Base string
	pace *pace.Pace
}

func New() *Client {
	return &Client{
		HTTP: &http.Client{Timeout: 20 * time.Second},
		Base: "https://vgmdb.net/cddb",
		// its robots.txt asks for 20 seconds between requests; the burst is
		// what looking one disc up takes
		pace: &pace.Pace{Every: 20 * time.Second, Burst: 1 + len(Langs)},
	}
}

// Match is a disc VGMdb has.
type Match struct {
	Album     string `json:"album"` // number of its page, vgmdb.net/album/…
	Disc      string `json:"disc"`  // CDDB disc id
	CatalogNo string `json:"catalogNo,omitempty"`
	Title     string `json:"title"` // "album / artist"
}

// do sends a command and returns the answer's code and lines.
func (c *Client) do(ctx context.Context, lang, cmd string) (int, []string, error) {
	if err := c.pace.Wait(ctx); err != nil {
		return 0, nil, err
	}
	// "hello" is who asks: user, host, program, version
	q := url.Values{"cmd": {cmd}, "hello": {"user localhost " + strings.Replace(userAgent, "/", " ", 1)}, "proto": {"6"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.Base+"/"+paths[lang]+"?"+q.Encode(), nil)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	res, err := c.HTTP.Do(req)
	if err != nil {
		return 0, nil, fmt.Errorf("vgmdb: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 0, nil, fmt.Errorf("vgmdb: HTTP %d", res.StatusCode)
	}
	var lines []string
	sc := bufio.NewScanner(io.LimitReader(res.Body, 1<<20))
	for sc.Scan() {
		lines = append(lines, strings.ToValidUTF8(strings.TrimRight(sc.Text(), "\r"), "�"))
	}
	if err := sc.Err(); err != nil {
		return 0, nil, fmt.Errorf("vgmdb: %w", err)
	}
	if len(lines) == 0 || len(lines[0]) < 3 {
		return 0, nil, errors.New("vgmdb: empty answer")
	}
	code, err := strconv.Atoi(lines[0][:3])
	if err != nil {
		return 0, nil, errors.New("vgmdb: not a CDDB answer")
	}
	return code, lines, nil
}

// discID is the disc's CDDB id with its tracks' offsets in frames and its
// length in seconds, worked out from the tracks' lengths.
func discID(lengths []float64) (id string, offsets []string, seconds int) {
	const frames = 75
	at, sum := 2*frames, 0
	for _, l := range lengths {
		offsets = append(offsets, strconv.Itoa(at))
		for n := at / frames; n > 0; n /= 10 {
			sum += n % 10
		}
		at += int(l * frames)
	}
	seconds = at / frames
	return fmt.Sprintf("%02x%04x%02x", sum%255, seconds-2, len(lengths)), offsets, seconds
}

var reMatch = regexp.MustCompile(`^Soundtrack(\d+) ([0-9a-f]{8}) (?:\[([^\]]*)\] )?(.+)$`)

// Find lists the discs with tracks of about these lengths, in seconds. Others
// than the one looked for may be among them, even first.
func (c *Client) Find(ctx context.Context, lengths []float64) ([]Match, error) {
	id, offsets, seconds := discID(lengths)
	code, lines, err := c.do(ctx, "ja", fmt.Sprintf("cddb query %s %d %s %d", id, len(offsets), strings.Join(offsets, " "), seconds))
	if err != nil {
		return nil, err
	}
	switch code {
	case 200:
		lines = []string{lines[0][4:]}
	case 210, 211:
		lines = lines[1:]
	case 202:
		return []Match{}, nil
	default:
		return nil, fmt.Errorf("vgmdb: %s", lines[0])
	}
	out := []Match{}
	for _, l := range lines {
		if m := reMatch.FindStringSubmatch(l); m != nil {
			out = append(out, Match{Album: m[1], Disc: m[2], CatalogNo: m[3], Title: html.UnescapeString(strings.TrimSpace(m[4]))})
		}
	}
	return out, nil
}

var (
	reAlbum  = regexp.MustCompile(`^[0-9]{1,9}$`)
	reDisc   = regexp.MustCompile(`^[0-9a-f]{8}$`)
	unescape = strings.NewReplacer(`\n`, " ", `\t`, " ", `\\`, `\`)
)

// ErrNotFound: VGMdb has no such disc.
var ErrNotFound = errors.New("vgmdb: no such disc")

// Titles are the disc's, in the order of its tracks.
func (c *Client) Titles(ctx context.Context, album, disc, lang string) ([]string, error) {
	if !reAlbum.MatchString(album) || !reDisc.MatchString(disc) || paths[lang] == "" {
		return nil, ErrNotFound
	}
	code, lines, err := c.do(ctx, lang, "cddb read Soundtrack"+album+" "+disc)
	if err != nil {
		return nil, err
	}
	switch code {
	case 210:
	case 401:
		return nil, ErrNotFound
	default:
		return nil, fmt.Errorf("vgmdb: %s", lines[0])
	}
	var out []string
	for _, l := range lines[1:] {
		key, text, ok := strings.Cut(l, "=")
		no, err := strconv.Atoi(strings.TrimPrefix(key, "TTITLE"))
		if !ok || !strings.HasPrefix(key, "TTITLE") || err != nil || no < 0 || no > 98 {
			continue
		}
		for len(out) <= no {
			out = append(out, "")
		}
		out[no] += text // a long title goes on under the same key
	}
	for i, t := range out {
		out[i] = strings.TrimSpace(html.UnescapeString(unescape.Replace(t)))
	}
	return out, nil
}
