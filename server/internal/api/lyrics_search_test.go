package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"liner/internal/lyrics"
	"liner/internal/subsonic"
)

func TestSearchAndAutoAlbumAnnotations(t *testing.T) {
	s, r := testServer(t)
	s.lyrics.SetNetEase(true)
	r.GET("/search", s.searchLyrics)
	r.POST("/albums/:id/auto", s.autoAlbumLyrics)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		io.WriteString(w, `{"subsonic-response":{"status":"ok","album":{"song":[{"id":"s","title":"Song","artist":"Artist","duration":180}]}}}`)
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	transport := http.DefaultTransport
	defer func() { http.DefaultTransport = transport }()
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		var data string
		switch req.URL.Path {
		case "/api/search":
			data = `[{"id":12,"trackName":"Song","artistName":"Artist","duration":180,"syncedLyrics":"[00:01.00]<00:01.00>one\n[00:04.00]two"}]`
		case "/api/cloudsearch/pc":
			data = `{"result":{"songs":[{"id":34,"name":"Song","dt":180000,"ar":[{"name":"Artist"}]}]}}`
		case "/api/song/lyric":
			data = `{"lrc":{"lyric":"[00:06]one\n[00:09]two"},"tlyric":{"lyric":"[00:06]一\n[00:09]二"},"romalrc":{"lyric":"[00:06]ichi\n[00:09]ni"},"transUser":{"nickname":"Test"}}`
		default:
			return transport.RoundTrip(req)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	w := do(r, "GET", "/search?title=Song&artist=Artist", "")
	var out lyrics.SearchResult
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || len(out.Candidates) != 2 {
		t.Fatalf("search: %d %s", w.Code, w.Body)
	}
	c := out.Candidates[0]
	if c.Provider != "lrclib" || c.Translation != "[00:01.000]一\n[00:04.000]二" || c.Romaji != "[00:01.000]ichi\n[00:04.000]ni" || !strings.Contains(c.Credits, "Test") {
		t.Fatalf("search candidate: %+v", c)
	}
	// The album request reuses the cached query with a known duration.
	for _, status := range []string{"saved", "exists"} {
		w = do(r, "POST", "/albums/a/auto", "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"`+status+`"`) {
			t.Fatalf("auto album: %d %s", w.Code, w.Body)
		}
	}
	v, err := s.storedLyrics("s")
	if err != nil || v.Format != "elrc" || v.Source != "lrclib" || v.SourceID != "12" || v.Content != c.Synced || v.Credits != c.Credits || v.Romaji != c.Romaji || len(v.Translations) != 1 || v.Translations[0].Content != c.Translation || v.Translations[0].Lang != "zh-CN" || v.Translations[0].AI {
		t.Fatalf("stored: %+v, %v", v, err)
	}
}
