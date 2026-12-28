// Package lastfm sends what was listened to to Last.fm.
// https://www.last.fm/api/scrobbling, https://www.last.fm/api/authspec
package lastfm

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	// MaxScrobbles is how many Scrobble may send at once.
	MaxScrobbles = 50
	// MinDuration in seconds: a song has to be longer to count.
	MinDuration = 30
)

type Client struct {
	HTTP *http.Client
	// Base is the address of the API, another one in tests.
	Base string
}

func New() *Client {
	return &Client{HTTP: &http.Client{Timeout: 20 * time.Second}, Base: "https://ws.audioscrobbler.com/2.0/"}
}

// Keys belong to an API account, which whoever runs Liner applies for.
type Keys struct{ Key, Secret string }

func (k Keys) Set() bool { return k.Key != "" && k.Secret != "" }

var (
	// ErrKeys: the API key or its secret is wrong, or suspended.
	ErrKeys = errors.New("Last.fm does not accept the API key")
	// ErrSession: the user withdrew the permission.
	ErrSession = errors.New("Last.fm does not accept the session")
	// ErrNotAllowed: the user has not given the permission yet.
	ErrNotAllowed = errors.New("access has not been allowed at Last.fm")
	// ErrExpired: the token is too old, or was used before.
	ErrExpired = errors.New("the request for access has expired")
	// ErrRefused: something is wrong with the request; sending it again is no use.
	ErrRefused = errors.New("Last.fm refused the request")
	// ErrLimited: asked too often.
	ErrLimited = errors.New("Last.fm asks to wait")
)

// Track is a song as the API wants it. StartedAt, in Unix seconds, is not used
// for what plays now.
type Track struct {
	Artist, Title, Album string
	Number, Duration     int
	RecordingID          string
	StartedAt            int64
}

// Token starts linking an account: the user allows access at AuthURL, then
// Session answers. It is valid for an hour.
func (c *Client) Token(ctx context.Context, k Keys) (string, error) {
	var r struct {
		Token string `json:"token"`
	}
	if err := c.call(ctx, k, "auth.getToken", url.Values{}, &r); err != nil {
		return "", err
	}
	if r.Token == "" {
		return "", errors.New("Last.fm sent no token")
	}
	return r.Token, nil
}

// AuthURL is the page where the user allows access.
func AuthURL(k Keys, token string) string {
	return "https://www.last.fm/api/auth/?" + url.Values{"api_key": {k.Key}, "token": {token}}.Encode()
}

// Session exchanges a token the user has allowed for a lasting session key.
func (c *Client) Session(ctx context.Context, k Keys, token string) (user, session string, err error) {
	var r struct {
		Session struct {
			Name string `json:"name"`
			Key  string `json:"key"`
		} `json:"session"`
	}
	err = c.call(ctx, k, "auth.getSession", url.Values{"token": {token}}, &r)
	if errors.Is(err, ErrSession) { // 4: here it is about the token
		err = ErrExpired
	}
	if err == nil && (r.Session.Name == "" || r.Session.Key == "") {
		err = errors.New("Last.fm sent no session")
	}
	return r.Session.Name, r.Session.Key, err
}

// Ignored says that Last.fm did not take one of the scrobbles.
type Ignored struct {
	Index int
	Code  int
}

// Later: the day's limit was reached, another day it may be taken.
func (i Ignored) Later() bool { return i.Code == 5 }

// Scrobble sends plays that are over, the oldest first.
func (c *Client) Scrobble(ctx context.Context, k Keys, session string, tracks []Track) ([]Ignored, error) {
	v := url.Values{"sk": {session}}
	for i, t := range tracks {
		at := "[" + strconv.Itoa(i) + "]"
		t.put(v, at)
		v.Set("timestamp"+at, strconv.FormatInt(t.StartedAt, 10))
	}
	var r struct {
		Scrobbles struct {
			// one object when a single play was sent, else a list
			Scrobble json.RawMessage `json:"scrobble"`
		} `json:"scrobbles"`
	}
	if err := c.call(ctx, k, "track.scrobble", v, &r); err != nil {
		return nil, err
	}
	type result struct {
		Ignored struct {
			Code json.Number `json:"code"`
		} `json:"ignoredMessage"`
	}
	raw := r.Scrobbles.Scrobble
	if len(raw) > 0 && raw[0] == '{' {
		raw = slices.Concat([]byte("["), raw, []byte("]"))
	}
	var results []result
	// they were taken: an answer that cannot be read must not send them again
	if json.Unmarshal(raw, &results) != nil || len(results) != len(tracks) {
		return nil, nil
	}
	var ignored []Ignored
	for i, x := range results {
		if code, err := strconv.Atoi(x.Ignored.Code.String()); err == nil && code != 0 {
			ignored = append(ignored, Ignored{i, code})
		}
	}
	return ignored, nil
}

// PlayingNow tells what has just started.
func (c *Client) PlayingNow(ctx context.Context, k Keys, session string, t Track) error {
	v := url.Values{"sk": {session}}
	t.put(v, "")
	return c.call(ctx, k, "track.updateNowPlaying", v, nil)
}

func (t Track) put(v url.Values, at string) {
	v.Set("artist"+at, t.Artist)
	v.Set("track"+at, t.Title)
	if t.Album != "" {
		v.Set("album"+at, t.Album)
	}
	if t.Number > 0 {
		v.Set("trackNumber"+at, strconv.Itoa(t.Number))
	}
	if t.Duration > 0 {
		v.Set("duration"+at, strconv.Itoa(t.Duration))
	}
	if t.RecordingID != "" {
		v.Set("mbid"+at, t.RecordingID)
	}
}

// Sign is the signature of a call: names and values in the order of the
// names' bytes, then the secret.
func Sign(v url.Values, secret string) string {
	names := make([]string, 0, len(v))
	for name := range v {
		names = append(names, name)
	}
	slices.Sort(names)
	var b strings.Builder
	for _, name := range names {
		b.WriteString(name)
		b.WriteString(v.Get(name))
	}
	b.WriteString(secret)
	sum := md5.Sum([]byte(b.String()))
	return hex.EncodeToString(sum[:])
}

func (c *Client) call(ctx context.Context, k Keys, method string, v url.Values, out any) error {
	v.Set("method", method)
	v.Set("api_key", k.Key)
	v.Set("api_sig", Sign(v, k.Secret))
	v.Set("format", "json") // not part of the signature
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Base, strings.NewReader(v.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", "Liner")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 256<<10))
	if err != nil {
		return err
	}
	// what went wrong is in the body, whatever the status
	var failed struct {
		Code    int    `json:"error"`
		Message string `json:"message"`
	}
	parsed := json.Unmarshal(data, &failed)
	message := failed.Message[:min(len(failed.Message), 300)]
	switch failed.Code {
	case 0:
	case 4, 9:
		return ErrSession
	case 10, 13, 26:
		return fmt.Errorf("%w: %s", ErrKeys, message)
	case 14:
		return ErrNotAllowed
	case 15:
		return ErrExpired
	case 29:
		return ErrLimited
	case 8, 11, 16: // for the moment
		return fmt.Errorf("Last.fm error %d: %s", failed.Code, message)
	default:
		return fmt.Errorf("%w: %d %s", ErrRefused, failed.Code, message)
	}
	if res.StatusCode == http.StatusTooManyRequests {
		return ErrLimited
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("Last.fm HTTP %d", res.StatusCode)
	}
	if parsed != nil {
		return fmt.Errorf("Last.fm: %w", parsed)
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(data, out)
}
