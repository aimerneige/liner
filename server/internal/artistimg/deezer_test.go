package artistimg

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSearchPrefersExactNameWithPhoto(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/search/artist":
			if q := r.URL.Query().Get("q"); q != "YOASOBI" && q != "nobody" {
				t.Errorf("query %q", r.URL.RawQuery)
			}
			w.Write([]byte(`{"data":[
				{"name":"Yoasobi Tribute","picture_xl":"` + srv.URL + `/p/1.jpg","nb_fan":900},
				{"name":"YOASOBI","picture_xl":"https://e-cdns-images.dzcdn.net/images/artist//1000x1000.jpg","nb_fan":5},
				{"name":"Ｙｏａｓｏｂｉ","picture_xl":"` + srv.URL + `/p/2.jpg","nb_fan":100},
				{"name":"YOASOBI","picture_xl":"` + srv.URL + `/p/3.jpg","nb_fan":5000}
			]}`))
		case "/p/3.jpg":
			w.Write([]byte("jpeg-3"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	d := &Deezer{HTTP: srv.Client(), Base: srv.URL, MaxBytes: 1 << 20, allowAny: true}

	cs, err := d.Search(context.Background(), "YOASOBI")
	if err != nil {
		t.Fatal(err)
	}
	// placeholder dropped; exact matches (by fans) before the rest
	if len(cs) != 3 || cs[0].Picture != srv.URL+"/p/3.jpg" || !cs[1].Exact || cs[2].Exact {
		t.Fatalf("candidates %+v", cs)
	}
	data, err := d.Find(context.Background(), "YOASOBI")
	if err != nil || string(data) != "jpeg-3" {
		t.Fatalf("find %q %v", data, err)
	}
	if _, err := d.Find(context.Background(), "nobody"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want not found, got %v", err)
	}
}

func TestDownloadOnlyFromDeezerCDN(t *testing.T) {
	d := NewDeezer()
	for _, u := range []string{"http://127.0.0.1/x.jpg", "https://evil.example/x.jpg", "https://dzcdn.net.evil.example/x.jpg", "http://e-cdns-images.dzcdn.net/x.jpg"} {
		if _, err := d.Download(context.Background(), u); err == nil || err.Error() != "not a Deezer picture" {
			t.Errorf("%s: %v", u, err)
		}
	}
}

func TestFindAcceptsRomanisedTopHitForCJKName(t *testing.T) {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/search/artist":
			w.Write([]byte(`{"data":[
				{"name":"Kenshi Yonezu","picture_xl":"` + srv.URL + `/p/k.jpg","nb_fan":70000},
				{"name":"米津玄師","picture_xl":"https://cdn-images.dzcdn.net/images/artist//1000x1000.jpg","nb_fan":250},
				{"name":"Kenshi Yonezu + Someone","picture_xl":"` + srv.URL + `/p/x.jpg","nb_fan":8}
			]}`))
		case "/p/k.jpg":
			w.Write([]byte("k"))
		}
	}))
	defer srv.Close()
	d := &Deezer{HTTP: srv.Client(), Base: srv.URL, MaxBytes: 1 << 20, allowAny: true}
	data, err := d.Find(context.Background(), "米津玄師")
	if err != nil || string(data) != "k" {
		t.Fatalf("find %q %v", data, err)
	}
	// a Latin name never takes a different top hit
	if _, err := d.Find(context.Background(), "Kenshi"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want not found, got %v", err)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestDeezerRedirectPolicy(t *testing.T) {
	newClient := func(rt roundTripFunc) *Deezer {
		d := NewDeezer()
		d.HTTP.Transport = rt
		return d
	}
	redirect := func(to string) *http.Response {
		return &http.Response{StatusCode: http.StatusFound, Header: http.Header{"Location": {to}}, Body: io.NopCloser(strings.NewReader(""))}
	}
	ok := func(body string) *http.Response {
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}
	}

	// Foreign host, downgraded scheme, and explicit port must be rejected.
	for _, dest := range []string{
		"https://evil.example/x.jpg",
		"http://e-cdns-images.dzcdn.net/x.jpg",
		"https://e-cdns-images.dzcdn.net:8443/x.jpg",
	} {
		var reached bool
		d := newClient(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path == "/start.jpg" {
				return redirect(dest), nil
			}
			reached = true
			return ok("bad"), nil
		})
		if _, err := d.Download(context.Background(), "https://e-cdns-images.dzcdn.net/start.jpg"); err == nil {
			t.Errorf("redirect to %s should have failed", dest)
		}
		if reached {
			t.Errorf("redirect to %s was followed", dest)
		}
	}

	// Same CDN suffix over HTTPS without port is allowed.
	d := newClient(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host == "e-cdns-images.dzcdn.net" {
			return redirect("https://cdn-images.dzcdn.net/final.jpg"), nil
		}
		return ok("pic"), nil
	})
	if data, err := d.Download(context.Background(), "https://e-cdns-images.dzcdn.net/start.jpg"); err != nil || string(data) != "pic" {
		t.Fatalf("allowed CDN redirect: %q %v", data, err)
	}

	// More than 4 hops (5 requests) is rejected.
	hops := 0
	d = newClient(func(r *http.Request) (*http.Response, error) {
		hops++
		return redirect("https://cdn-images.dzcdn.net/loop"), nil
	})
	if _, err := d.Download(context.Background(), "https://e-cdns-images.dzcdn.net/start.jpg"); err == nil {
		t.Fatal("redirect loop should have failed")
	}
	if hops != 5 {
		t.Fatalf("got %d requests before stopping, want 5", hops)
	}
}
