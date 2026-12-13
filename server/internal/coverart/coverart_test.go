package coverart

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestMatches(t *testing.T) {
	for _, tc := range []struct {
		name string
		al   Album
		c    Candidate
		want bool
	}{
		{"case and punctuation", Album{Title: "nexus", Artist: "Claris"}, Candidate{Title: "nexus - EP", Artist: "ClariS"}, true},
		{"spacing and feat.", Album{Title: "LEVEL5 -judgelight-", Artist: "fripSide"}, Candidate{Title: "LEVEL5-judgelight-", Artist: "fripSide feat. Yoshino Nanjo"}, true},
		{"similar artist", Album{Title: "nexus", Artist: "Claris"}, Candidate{Title: "Nexus", Artist: "Colaris"}, false},
		{"re-recording", Album{Title: "only my railgun", Artist: "fripSide"}, Candidate{Title: "only my railgun (Version 2020) - Single", Artist: "fripSide"}, false},
		{"karaoke", Album{Title: "LEVEL5-judgelight-", Artist: "fripSide"}, Candidate{Title: "LEVEL5-judgelight-(カラオケ)[原曲歌手:fripSide]", Artist: "歌っちゃ王"}, false},
		{"single named like the album", Album{Title: "Eden", Artist: "X", Tracks: 12}, Candidate{Title: "Eden - Single", Artist: "X", Tracks: 1}, false},
		{"bonus tracks", Album{Title: "Eden", Artist: "X", Tracks: 12}, Candidate{Title: "Eden", Artist: "X", Tracks: 14}, true},
		{"compilation", Album{Title: "Best Hits", Artist: "Various Artists"}, Candidate{Title: "Best Hits", Artist: "Various Artists"}, false},
		{"title of symbols only", Album{Title: "÷", Artist: "X"}, Candidate{Title: "×", Artist: "X"}, false},
	} {
		if got := tc.al.Matches(tc.c); got != tc.want {
			t.Errorf("%s: %v", tc.name, got)
		}
	}
}

func TestBestNeedsOneClearMatch(t *testing.T) {
	blue := Candidate{Title: "Weezer", Artist: "Weezer", Year: 1994, Tracks: 10, Picture: "blue"}
	green := Candidate{Title: "Weezer", Artist: "Weezer", Year: 2001, Tracks: 10, Picture: "green"}
	cs := []Candidate{green, blue}
	if c, ok := (Album{Title: "Weezer", Artist: "Weezer", Year: 1994}).Best(cs); !ok || c.Picture != "blue" {
		t.Errorf("by year: %+v %v", c, ok)
	}
	if c, ok := (Album{Title: "Weezer", Artist: "Weezer", Tracks: 10}).Best(cs); ok {
		t.Errorf("ambiguous, got %+v", c)
	}
	if _, ok := (Album{Title: "Pinkerton", Artist: "Weezer"}).Best(cs); ok {
		t.Error("no match expected")
	}
}

func TestStorefronts(t *testing.T) {
	for q, want := range map[string][]string{
		"鈴木愛奈 果てのない旅": {"jp"}, "周杰倫 葉惠美": {"tw", "jp"}, "아이유 꽃갈피": {"kr"}, "Aimer daydream": {"us", "jp"},
	} {
		if got := Storefronts(q); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %v", q, got)
		}
	}
}

type rt func(*http.Request) (*http.Response, error)

func (f rt) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func fake(t *testing.T, h http.HandlerFunc) *Finder {
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	target, _ := url.Parse(srv.URL)
	f := New()
	f.HTTP.Transport = rt(func(r *http.Request) (*http.Response, error) {
		r = r.Clone(r.Context())
		r.Host = r.URL.Host
		r.URL.Scheme, r.URL.Host = target.Scheme, target.Host
		return http.DefaultTransport.RoundTrip(r)
	})
	return f
}

func TestSearchAnswers(t *testing.T) {
	f := fake(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.Host {
		case "api.deezer.com":
			w.Write([]byte(`{"data":[
				{"title":"none","cover_xl":"https://cdn-images.dzcdn.net/images/cover//1000x1000-000000-80-0-0.jpg","artist":{"name":"a"}},
				{"title":"daydream","cover_xl":"https://cdn-images.dzcdn.net/images/cover/ab/1000x1000.jpg","cover_big":"https://cdn-images.dzcdn.net/images/cover/ab/500x500.jpg","nb_tracks":13,"artist":{"name":"Aimer"}}]}`))
		case "itunes.apple.com":
			if r.URL.Query().Get("country") != "jp" || r.URL.Query().Get("term") != "Aimer daydream" {
				t.Errorf("query %s", r.URL.RawQuery)
			}
			w.Write([]byte(`{"results":[{"artistName":"Aimer","collectionName":"daydream","trackCount":13,"releaseDate":"2016-09-21T07:00:00Z","artworkUrl100":"https://is1-ssl.mzstatic.com/image/thumb/x.jpg/100x100bb.jpg"}]}`))
		}
	})
	ctx := context.Background()
	d, err := f.Deezer(ctx, "Aimer daydream")
	if err != nil || len(d) != 1 || d[0].Tracks != 13 || d[0].Artist != "Aimer" {
		t.Fatalf("deezer %+v %v", d, err)
	}
	i, err := f.ITunes(ctx, "jp", "Aimer daydream")
	if err != nil || len(i) != 1 || i[0].Year != 2016 || i[0].Picture != "https://is1-ssl.mzstatic.com/image/thumb/x.jpg/1200x1200bb.jpg" {
		t.Fatalf("itunes %+v %v", i, err)
	}
}

func TestDownloadOnlyFromCatalogues(t *testing.T) {
	f := fake(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/away" {
			http.Redirect(w, r, "https://evil.example/x.jpg", http.StatusFound)
			return
		}
		if strings.HasPrefix(r.UserAgent(), "Go-http-client") {
			http.Error(w, "", http.StatusForbidden) // as Apple does
			return
		}
		w.Write([]byte("pic"))
	})
	ctx := context.Background()
	for _, u := range []string{
		"http://127.0.0.1/x.jpg", "https://evil.example/x.jpg", "https://mzstatic.com.evil.example/x.jpg", "http://is1-ssl.mzstatic.com/x.jpg",
		"https://is1-ssl.mzstatic.com:8443/x.jpg", "https://cdn-images.dzcdn.net/away",
	} {
		if _, err := f.Download(ctx, u); err == nil {
			t.Errorf("%s was fetched", u)
		}
	}
	for _, u := range []string{"https://is1-ssl.mzstatic.com/x.jpg", "https://cdn-images.dzcdn.net/x.jpg"} {
		if b, err := f.Download(ctx, u); err != nil || string(b) != "pic" {
			t.Errorf("%s: %v", u, err)
		}
	}
}

func TestPace(t *testing.T) {
	p := &pace{every: 40 * time.Millisecond, burst: 2}
	start := time.Now()
	for range 4 {
		if err := p.wait(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if d := time.Since(start); d < 75*time.Millisecond {
		t.Errorf("4 requests in %v", d)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if p.wait(ctx) == nil {
		t.Error("a cancelled wait must fail")
	}
}
