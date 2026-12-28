// Package listenbrainz sends what was listened to to ListenBrainz.
// https://listenbrainz.readthedocs.io/en/latest/users/api/core.html
package listenbrainz

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// MaxListens is how many Submit sends at once; ListenBrainz takes up to 1000.
const MaxListens = 50

type Client struct {
	HTTP *http.Client
	// Base is the address of the API, another one in tests.
	Base string
}

func New() *Client {
	return &Client{HTTP: &http.Client{Timeout: 20 * time.Second}, Base: "https://api.listenbrainz.org"}
}

var (
	// ErrToken: ListenBrainz does not know the token (any more).
	ErrToken = errors.New("ListenBrainz does not accept the token")
	// ErrRefused: something is wrong with the listens; sending them again is no use.
	ErrRefused = errors.New("ListenBrainz refused the listens")
)

// Limited: asked too often, or ListenBrainz is overloaded.
type Limited struct{ Wait time.Duration }

func (e *Limited) Error() string { return "ListenBrainz asks to wait " + e.Wait.String() }

// Listen is one listen as the API wants it. ListenedAt is when it started, in
// Unix seconds; not set for what plays now.
type Listen struct {
	ListenedAt int64 `json:"listened_at,omitempty"`
	Track      Track `json:"track_metadata"`
}

type Track struct {
	Artist  string `json:"artist_name"`
	Title   string `json:"track_name"`
	Release string `json:"release_name,omitempty"`
	Info    Info   `json:"additional_info"`
}

type Info struct {
	Player      string   `json:"media_player"`
	Client      string   `json:"submission_client"`
	Duration    int      `json:"duration,omitempty"`
	TrackNumber int      `json:"tracknumber,omitempty"`
	RecordingID string   `json:"recording_mbid,omitempty"`
	ArtistNames []string `json:"artist_names,omitempty"`
}

// Validate asks whose token it is.
func (c *Client) Validate(ctx context.Context, token string) (user string, err error) {
	var r struct {
		Valid bool   `json:"valid"`
		User  string `json:"user_name"`
	}
	if err := c.do(ctx, http.MethodGet, "/1/validate-token", token, nil, &r); err != nil {
		return "", err
	}
	if !r.Valid || r.User == "" {
		return "", ErrToken
	}
	return r.User, nil
}

// Submit sends listens that are over.
func (c *Client) Submit(ctx context.Context, token string, listens []Listen) error {
	kind := "import"
	if len(listens) == 1 {
		kind = "single"
	}
	return c.submit(ctx, token, kind, listens)
}

// PlayingNow tells what has just started.
func (c *Client) PlayingNow(ctx context.Context, token string, t Track) error {
	return c.submit(ctx, token, "playing_now", []Listen{{Track: t}})
}

func (c *Client) submit(ctx context.Context, token, kind string, listens []Listen) error {
	body, err := json.Marshal(map[string]any{"listen_type": kind, "payload": listens})
	if err != nil {
		return err
	}
	return c.do(ctx, http.MethodPost, "/1/submit-listens", token, body, nil)
}

func (c *Client) do(ctx context.Context, method, path, token string, body []byte, out any) error {
	req, err := http.NewRequestWithContext(ctx, method, c.Base+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Token "+token)
	req.Header.Set("User-Agent", "Liner")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	switch {
	case res.StatusCode == http.StatusOK:
		if err != nil || out == nil {
			return err
		}
		return json.Unmarshal(data, out)
	case res.StatusCode == http.StatusUnauthorized:
		return ErrToken
	case res.StatusCode == http.StatusBadRequest || res.StatusCode == http.StatusRequestEntityTooLarge:
		return fmt.Errorf("%w: %s", ErrRefused, strings.TrimSpace(string(data[:min(len(data), 300)])))
	case res.StatusCode == http.StatusTooManyRequests:
		seconds, err := strconv.Atoi(res.Header.Get("X-RateLimit-Reset-In"))
		if err != nil || seconds < 1 {
			seconds = 60
		}
		return &Limited{Wait: time.Duration(min(seconds, 3600)) * time.Second}
	}
	return fmt.Errorf("ListenBrainz HTTP %d", res.StatusCode)
}
