package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/subsonic"
)

// ndLibrary is a Navidrome with a few albums. It notes what it is asked.
type ndLibrary struct {
	albums []subsonic.Album
	songs  []subsonic.Song

	mu    sync.Mutex
	asked []string // "endpoint?query" without the login
	code  int      // answer everything with this Subsonic error
}

func (l *ndLibrary) fail(code int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.code = code
}

// last is the latest request to an endpoint, "" if there was none.
func (l *ndLibrary) last(endpoint string) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	for i := len(l.asked) - 1; i >= 0; i-- {
		if len(l.asked[i]) >= len(endpoint) && l.asked[i][:len(endpoint)] == endpoint {
			return l.asked[i]
		}
	}
	return ""
}

func (l *ndLibrary) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	for _, k := range []string{"u", "t", "s", "p", "v", "c", "f"} {
		q.Del(k)
	}
	endpoint := r.URL.Path[len("/rest/"):]
	l.mu.Lock()
	l.asked = append(l.asked, endpoint+"?"+q.Encode())
	code := l.code
	l.mu.Unlock()

	reply := gin.H{"status": "ok"}
	missing := gin.H{"code": subsonic.ErrCodeNotFound, "message": "not found"}
	switch {
	case code != 0:
		reply = gin.H{"status": "failed", "error": gin.H{"code": code, "message": "no"}}
	case endpoint == "getScanStatus":
		reply["scanStatus"] = subsonic.ScanStatus{LastScan: "1"}
	case endpoint == "getAlbumList2":
		off, _ := strconv.Atoi(q.Get("offset"))
		reply["albumList2"] = gin.H{"album": l.albums[min(off, len(l.albums)):]}
	case endpoint == "search3":
		off, _ := strconv.Atoi(q.Get("songOffset"))
		reply["searchResult3"] = gin.H{"song": l.songs[min(off, len(l.songs)):]}
	case endpoint == "getArtists":
		var as []subsonic.Artist
		for _, a := range l.albums {
			as = append(as, subsonic.Artist{ID: a.ArtistID, Name: a.Artist, AlbumCount: 1})
		}
		reply["artists"] = gin.H{"index": []gin.H{{"artist": as}}}
	case endpoint == "getSong":
		reply["status"], reply["error"] = "failed", missing
		for _, so := range l.songs {
			if so.ID == q.Get("id") {
				reply = gin.H{"status": "ok", "song": so}
			}
		}
	case endpoint == "getAlbum":
		reply["status"], reply["error"] = "failed", missing
		for _, a := range l.albums {
			if a.ID == q.Get("id") {
				reply = gin.H{"status": "ok", "album": a}
			}
		}
	case endpoint == "getCoverArt":
		w.Header().Set("Content-Type", "image/webp")
		_, _ = w.Write([]byte("cover"))
		return
	case endpoint == "star", endpoint == "unstar", endpoint == "scrobble":
	default:
		reply = gin.H{"status": "failed", "error": missing}
	}
	_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
}

// withLibrary is a Liner connected to l.
func withLibrary(t *testing.T, l *ndLibrary, cfg config.Config) (*Server, http.Handler, *browser) {
	t.Helper()
	srv := httptest.NewServer(l)
	t.Cleanup(srv.Close)
	s, h, root := newLiner(t, openTestDB(t), cfg)
	s.navidrome.Store(&subsonic.Creds{Base: srv.URL, User: "nd"})
	return s, h, root
}

func TestStarScrobbleAndCover(t *testing.T) {
	nd := &ndLibrary{}
	_, _, root := withLibrary(t, nd, config.Config{})
	is := func(endpoint, want string) {
		t.Helper()
		if got := nd.last(endpoint); got != want {
			t.Errorf("Navidrome was asked %q, want %q", got, want)
		}
	}
	root.want(204, "POST", "/api/star", gin.H{"id": "al", "on": true})
	is("star", "star?id=al")
	root.want(204, "POST", "/api/star", gin.H{"id": "al", "on": false})
	is("unstar", "unstar?id=al")
	root.want(400, "POST", "/api/star", gin.H{"on": true})

	root.want(204, "POST", "/api/songs/s1/scrobble", nil)
	is("scrobble", "scrobble?id=s1&submission=true")
	root.want(204, "POST", "/api/songs/s1/scrobble?submission=false", nil)
	is("scrobble", "scrobble?id=s1&submission=false")
	// played without a connection an hour ago; a time that cannot be is left out
	at := strconv.FormatInt(time.Now().Add(-time.Hour).UnixMilli(), 10)
	root.want(204, "POST", "/api/songs/s1/scrobble?submission=true&at="+at, nil)
	is("scrobble", "scrobble?id=s1&submission=true&time="+at)
	root.want(204, "POST", "/api/songs/s1/scrobble?submission=true&at=9999999999999", nil)
	is("scrobble", "scrobble?id=s1&submission=true")

	w := root.do("GET", "/api/cover/al-1?size=9000", nil)
	if w.Code != 200 || w.Body.String() != "cover" || w.Header().Get("Content-Type") != "image/webp" || w.Header().Get("Cache-Control") == "" {
		t.Errorf("cover: %d %v", w.Code, w.Header())
	}
	is("getCoverArt", "getCoverArt?id=al-1&size=2000") // not as large as anybody asks
	root.do("GET", "/api/cover/al-1?size=x", nil)
	is("getCoverArt", "getCoverArt?id=al-1")
}

func TestNavidromeErrorsBecomeAnswers(t *testing.T) {
	nd := &ndLibrary{}
	s, _, root := withLibrary(t, nd, config.Config{})
	root.want(404, "GET", "/api/songs/nope", nil)
	// Liner's account there being refused does not log the person out here
	nd.fail(subsonic.ErrCodeWrongCreds)
	if m := root.want(502, "GET", "/api/songs/s1", nil); m["code"] != "navidromeLogin" {
		t.Errorf("%v", m)
	}
	nd.fail(0)
	s.navidrome.Store(&subsonic.Creds{})
	if m := root.want(503, "GET", "/api/songs/s1", nil); m["code"] != "notConnected" {
		t.Errorf("%v", m)
	}
}
