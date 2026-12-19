package fanart

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type response func(*http.Request) (*http.Response, error)

func (f response) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestLimitsAndRedirects(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	c := New(12)
	status, calls := 302, 0
	c.HTTP.Transport = response(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.Host != "webservice.fanart.tv" && r.URL.Host != "assets.fanart.tv" {
			t.Fatal(r.URL)
		}
		return &http.Response{StatusCode: status, Header: http.Header{"Location": {"https://example.org/"}, "Retry-After": {"120"}}, Body: io.NopCloser(strings.NewReader("too many bytes"))}, nil
	})
	list := func() error { _, err := c.List(t.Context(), Keys{Project: "test"}, "artist", id); return err }
	if list() == nil || calls != 1 {
		t.Fatal("followed redirect")
	}
	status = 401
	if !errors.Is(list(), ErrKey) {
		t.Fatal("expected key error")
	}
	status = 429
	if !errors.Is(list(), ErrLimited) || !errors.Is(list(), ErrLimited) || calls != 3 {
		t.Fatal("ignored Retry-After")
	}
	status = 200
	if _, err := c.Download(t.Context(), "https://assets.fanart.tv/fanart/music/a.png"); err == nil || calls != 4 {
		t.Fatal("expected size error")
	}
}
