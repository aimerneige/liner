package lastfm

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"testing"
)

func TestSign(t *testing.T) {
	// md5("api_keyxxxxxxxxxxmethodauth.getSessiontokenyyyyyyilovecher"), the example of the docs
	v := url.Values{"token": {"yyyyyy"}, "method": {"auth.getSession"}, "api_key": {"xxxxxxxxxx"}}
	if got := Sign(v, "ilovecher"); got != "b87d61da3cda91a8b6746c4aef55d6f8" {
		t.Error(got)
	}
	// md5("artist[10]aartist[1]bs"): 10 comes before 1
	if got := Sign(url.Values{"artist[1]": {"b"}, "artist[10]": {"a"}}, "s"); got != "f79e82c227b084c076310b68c3628bf6" {
		t.Error(got)
	}
}

func TestAnswers(t *testing.T) {
	var status int
	var body string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	defer srv.Close()
	c := New()
	c.Base = srv.URL
	send := func(n, code int, answer string) ([]Ignored, error) {
		status, body = code, answer
		return c.Scrobble(context.Background(), Keys{"k", "s"}, "sk", make([]Track, n))
	}
	for _, x := range []struct {
		n    int
		body string
		want []Ignored
	}{
		{1, `{"scrobbles":{"scrobble":{"ignoredMessage":{"code":"0","#text":""}},"@attr":{"ignored":0,"accepted":1}}}`, nil},
		{1, `{"scrobbles":{"scrobble":{"ignoredMessage":{"code":"3","#text":"old"}}}}`, []Ignored{{0, 3}}},
		{2, `{"scrobbles":{"scrobble":[{"ignoredMessage":{"code":"0"}},{"ignoredMessage":{"code":5}}]}}`, []Ignored{{1, 5}}},
		{1, `{"scrobbles":{}}`, nil},
	} {
		if got, err := send(x.n, 200, x.body); err != nil || !reflect.DeepEqual(got, x.want) {
			t.Errorf("%s: %v %v", x.body, got, err)
		}
	}
	for _, x := range []struct {
		status int
		body   string
		want   error
	}{
		{403, `{"error":9,"message":"Invalid session key"}`, ErrSession},
		{403, `{"error":10,"message":"Invalid API key"}`, ErrKeys},
		{200, `{"error":13,"message":"Invalid method signature"}`, ErrKeys},
		{400, `{"error":6,"message":"Missing"}`, ErrRefused},
		{429, `{"error":29,"message":"Rate"}`, ErrLimited},
	} {
		if _, err := send(1, x.status, x.body); !errors.Is(err, x.want) {
			t.Errorf("%s: %v", x.body, err)
		}
	}
	for _, x := range []string{`{"error":16,"message":"later"}`, `<html>`} { // to be tried again
		if _, err := send(1, 503, x); err == nil || errors.Is(err, ErrRefused) || errors.Is(err, ErrSession) {
			t.Errorf("%s: %v", x, err)
		}
	}
}
