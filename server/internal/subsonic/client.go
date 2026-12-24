// Package subsonic is a small client for the Subsonic / OpenSubsonic API as
// implemented by Navidrome.
package subsonic

import (
	"context"
	"crypto/md5"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"sync/atomic"
	"time"
)

const (
	apiVersion = "1.16.1"
	clientName = "liner"
)

// Creds authenticate one user with the token scheme.
type Creds struct {
	User  string
	Token string // md5(password + salt)
	Salt  string
	// Base is the server these belong to; empty means the client's own.
	Base string
}

// NewCreds derives token credentials from a plain password.
func NewCreds(user, password string) Creds {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	salt := hex.EncodeToString(b)
	sum := md5.Sum([]byte(password + salt))
	return Creds{User: user, Token: hex.EncodeToString(sum[:]), Salt: salt}
}

type Client struct {
	Base string
	HTTP *http.Client
	// Streaming has no overall timeout; only connection/header timeouts.
	Stream *http.Client
	// gate caps requests in flight to Navidrome. Its throughput peaks at a
	// handful of concurrent requests and drops 4-5x beyond ~16 (SQLite lock
	// contention), so queueing here is much faster than passing load through.
	gate chan struct{}
	// editions splits albums, see Editions
	editions atomic.Pointer[Editions]
}

// DefaultConcurrency is the in-flight cap measured to maximise Navidrome
// throughput (see scripts/loadtest.sh).
const DefaultConcurrency = 4

// New creates a client allowing at most `concurrency` requests in flight
// (<= 0 means DefaultConcurrency).
func New(base string, concurrency int) *Client {
	if concurrency <= 0 {
		concurrency = DefaultConcurrency
	}
	tr := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		MaxIdleConnsPerHost:   32,
		IdleConnTimeout:       90 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
	}
	return &Client{
		Base:   base,
		HTTP:   &http.Client{Transport: tr, Timeout: 30 * time.Second},
		Stream: &http.Client{Transport: tr},
		gate:   make(chan struct{}, concurrency),
	}
}

func (c *Client) acquire(ctx context.Context) error {
	select {
	case c.gate <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *Client) release() { <-c.gate }

// Error is a Subsonic-level error (wrong credentials, not found, ...).
type Error struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (e *Error) Error() string { return fmt.Sprintf("subsonic error %d: %s", e.Code, e.Message) }

// Unavailable is an error of reaching Navidrome, or of an answer that makes no
// sense. It may name addresses in the server's network.
type Unavailable struct{ Err error }

func (e *Unavailable) Error() string { return e.Err.Error() }
func (e *Unavailable) Unwrap() error { return e.Err }

// Subsonic error codes that matter to callers.
const (
	ErrCodeWrongCreds = 40
	ErrCodeNotFound   = 70
)

// ErrNotConnected is returned when no Navidrome account is configured.
var ErrNotConnected = errors.New("no Navidrome account is configured")

func IsCode(err error, code int) bool {
	var e *Error
	return errors.As(err, &e) && e.Code == code
}

// URL builds an authenticated endpoint URL.
func (c *Client) URL(cr Creds, endpoint string, params url.Values) string {
	q := url.Values{}
	for k, v := range params {
		q[k] = v
	}
	q.Set("u", cr.User)
	q.Set("t", cr.Token)
	q.Set("s", cr.Salt)
	q.Set("v", apiVersion)
	q.Set("c", clientName)
	q.Set("f", "json")
	base := c.Base
	if cr.Base != "" {
		base = cr.Base
	}
	return base + "/rest/" + endpoint + "?" + q.Encode()
}

// Call performs a JSON request and decodes the "subsonic-response" payload
// into out (which receives the whole response object).
func (c *Client) Call(ctx context.Context, cr Creds, endpoint string, params url.Values, out any) error {
	if cr.User == "" {
		return ErrNotConnected
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.URL(cr, endpoint, params), nil)
	if err != nil {
		return err
	}
	if err := c.acquire(ctx); err != nil {
		return err
	}
	defer c.release()
	res, err := c.HTTP.Do(req)
	if err != nil {
		return unreachable(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return &Unavailable{fmt.Errorf("navidrome HTTP %d", res.StatusCode)}
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 32<<20))
	if err != nil {
		return &Unavailable{err}
	}
	var env struct {
		R json.RawMessage `json:"subsonic-response"`
	}
	if err := json.Unmarshal(body, &env); err != nil {
		return &Unavailable{fmt.Errorf("navidrome: bad response: %w", err)}
	}
	var head struct {
		Status string `json:"status"`
		Error  *Error `json:"error"`
	}
	if err := json.Unmarshal(env.R, &head); err != nil {
		return &Unavailable{fmt.Errorf("navidrome: bad response: %w", err)}
	}
	if head.Status != "ok" {
		if head.Error != nil {
			return head.Error
		}
		return &Unavailable{errors.New("navidrome: request failed")}
	}
	if out != nil {
		return json.Unmarshal(env.R, out)
	}
	return nil
}

// Raw opens a binary endpoint (stream, getCoverArt, download), forwarding the
// given request headers (Range, If-None-Match, ...). Caller closes the body.
func (c *Client) Raw(ctx context.Context, cr Creds, endpoint string, params url.Values, hdr http.Header) (*http.Response, error) {
	if cr.User == "" {
		return nil, ErrNotConnected
	}
	if id := params.Get("id"); c.Editions().Base(id) != id { // an album's cover, by its id
		params = maps.Clone(params)
		params.Set("id", c.Editions().Base(id))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.URL(cr, endpoint, params), nil)
	if err != nil {
		return nil, err
	}
	for k, vs := range hdr {
		for _, v := range vs {
			req.Header.Add(k, v)
		}
	}
	// Hold a slot only until the headers arrive: Navidrome's work (lookup,
	// opening the file) is done by then, and a long download must not block
	// API calls.
	if err := c.acquire(ctx); err != nil {
		return nil, err
	}
	defer c.release()
	res, err := c.Stream.Do(req)
	if err != nil {
		return nil, unreachable(err)
	}
	return res, nil
}

// unreachable drops the request URL from a transport error: it carries the
// login token, and errors are shown to people who must not see it.
func unreachable(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		err = ue.Err
	}
	return &Unavailable{fmt.Errorf("navidrome unreachable: %w", err)}
}
