// Package fanart lists music artwork by MusicBrainz artist or release group.
package fanart

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"liner/internal/musicbrainz"
)

type Client struct {
	HTTP     *http.Client
	maxBytes int64
	mu       sync.Mutex
	retry    time.Time
}

func New(limit int64) *Client {
	return &Client{maxBytes: limit, HTTP: &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

type Keys struct{ Project, Personal string }
type Image struct {
	ID        json.Number `json:"id"`
	URL       string      `json:"url"`
	Kind      string      `json:"kind"`
	Disc      json.Number `json:"disc,omitempty"`
	Copyright string      `json:"copyright,omitempty"`
	Link      string      `json:"copyright_link,omitempty"`
}

type album struct {
	ID     string  `json:"release_group_id"`
	Discs  []Image `json:"cdart"`
	Covers []Image `json:"albumcover"`
}

type result struct {
	Albums      []album `json:"albums"`
	Photos      []Image `json:"artistthumb"`
	Backgrounds []Image `json:"artistbackground"`
	Logos       []Image `json:"hdmusiclogo"`
	Legacy      []Image `json:"musiclogo"`
}

// Image paths come both as /fanart/<name> and, in older answers, /fanart/music/<name>.
func allowed(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Host == "assets.fanart.tv" && u.User == nil && strings.HasPrefix(u.Path, "/fanart/") && !strings.Contains(u.Path, "..") && u.RawQuery == "" && u.Fragment == ""
}

var ErrLimited = errors.New("Fanart.tv rate limit reached")
var ErrKey = errors.New("Fanart.tv rejected the API key")

func (c *Client) List(ctx context.Context, keys Keys, scope, id string) ([]Image, error) {
	if !musicbrainz.IsID(id) || (scope != "artist" && scope != "album") {
		return nil, errors.New("invalid Fanart.tv lookup")
	}
	path := "/music/"
	if scope == "album" {
		path += "albums/"
	}
	c.mu.Lock()
	limited := time.Now().Before(c.retry)
	c.mu.Unlock()
	if limited {
		return nil, ErrLimited
	}
	req, err := http.NewRequestWithContext(ctx, "GET", "https://webservice.fanart.tv/v3.2"+path+id, nil)
	if err != nil {
		return nil, err
	}
	if keys.Project != "" {
		req.Header.Set("api-key", keys.Project)
	}
	if keys.Personal != "" {
		req.Header.Set("client-key", keys.Personal)
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 404:
		return []Image{}, nil
	case 401, 403:
		return nil, ErrKey
	case 429:
		wait := res.Header.Get("Retry-After")
		until, err := http.ParseTime(wait)
		if err != nil {
			seconds, err := strconv.ParseInt(wait, 10, 32)
			if err != nil || seconds < 1 {
				seconds = 60
			}
			until = time.Now().Add(time.Duration(seconds) * time.Second)
		}
		c.mu.Lock()
		if until.After(c.retry) {
			c.retry = until
		}
		c.mu.Unlock()
		return nil, ErrLimited
	case 200:
	default:
		return nil, fmt.Errorf("Fanart.tv HTTP %d", res.StatusCode)
	}
	var r result
	if err := json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(&r); err != nil {
		return nil, err
	}
	out, skipped := []Image{}, 0
	add := func(kind string, images []Image) {
		for _, im := range images {
			if n, err := im.ID.Int64(); err != nil || n < 1 || !allowed(im.URL) {
				skipped++
				continue
			}
			im.Kind = kind
			out = append(out, im)
		}
	}
	if scope == "artist" {
		add("artist", r.Photos)
		add("logo", r.Logos)
		add("logo", r.Legacy)
		add("background", r.Backgrounds)
	} else {
		for _, a := range r.Albums {
			if a.ID == id {
				add("disc", a.Discs)
				add("cover", a.Covers)
			}
		}
	}
	if len(out) == 0 && skipped > 0 {
		log.Printf("Fanart.tv %s %s: none of the %d images had a usable address", scope, id, skipped)
	}
	return out, nil
}

func (i Image) Preview() string {
	return strings.Replace(i.URL, "/fanart/", "/bigpreview/", 1)
}

func (c *Client) Download(ctx context.Context, raw string) ([]byte, error) {
	if !allowed(strings.Replace(raw, "/bigpreview/", "/fanart/", 1)) {
		return nil, errors.New("invalid Fanart.tv image")
	}
	req, err := http.NewRequestWithContext(ctx, "GET", raw, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("Fanart.tv image HTTP %d", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, c.maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > c.maxBytes {
		return nil, errors.New("image too large")
	}
	switch http.DetectContentType(data) {
	case "image/png", "image/jpeg", "image/webp":
		return data, nil
	}
	return nil, errors.New("invalid image type")
}
