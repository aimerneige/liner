package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/lyrics"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestSearchAndAutoAlbumAnnotations(t *testing.T) {
	s, r := testServer(t)
	s.lyrics.SetNetEase(true)
	r.GET("/search", s.searchLyrics)
	r.POST("/albums/:id/auto", s.autoAlbumLyrics)
	r.POST("/songs/:id/auto", s.autoLyrics)
	r.DELETE("/songs/:id/lyrics", s.deleteLyrics)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch id := r.URL.Query().Get("id"); {
		case r.URL.Path != "/rest/getSong":
		case id == "s":
			io.WriteString(w, `{"subsonic-response":{"status":"ok","song":{"id":"s","title":"Song","artist":"Artist","duration":180}}}`)
			return
		default:
			io.WriteString(w, `{"subsonic-response":{"status":"ok","song":{"id":"`+id+`","title":"Quite different","artist":"Nobody","duration":60}}}`)
			return
		}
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
	// another source can go first for one search, whatever the setting
	for _, c := range []struct{ setting, query, want string }{
		{"", "&first=netease", "netease"},
		{"netease", "", "netease"},
		{"netease", "&first=lrclib", "lrclib"},
		{"netease", "&first=score", "lrclib"},
		{"", "", "lrclib"},
	} {
		s.lyrics.Prefer(c.setting)
		w := do(r, "GET", "/search?title=Song&artist=Artist&duration=180"+c.query, "")
		var out lyrics.SearchResult
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || len(out.Candidates) != 2 || out.Candidates[0].Provider != c.want {
			t.Errorf("setting %q, search %q: %d %s", c.setting, c.query, w.Code, w.Body)
		}
	}
	if w := do(r, "GET", "/search?title=Song&first=elsewhere", ""); w.Code != 400 {
		t.Errorf("unknown source: %d", w.Code)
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

	// one song: kept as it is, unless asked to be replaced
	auto := func(path, status string) (saved *LyricsView) {
		t.Helper()
		var out struct {
			Result autoResult
			Lyrics *LyricsView
		}
		w := do(r, "POST", path, "")
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || out.Result.Status != status {
			t.Fatalf("%s: %d %s, want %s", path, w.Code, w.Body, status)
		}
		return out.Lyrics
	}
	auto("/songs/s/auto", "exists")
	if v := auto("/songs/s/auto?overwrite=true", "saved"); v == nil || v.Content != c.Synced {
		t.Errorf("replaced with %+v", v)
	}
	if w := do(r, "DELETE", "/songs/s/lyrics", ""); w.Code != 204 {
		t.Fatalf("delete: %d %s", w.Code, w.Body)
	}
	if _, err := s.storedLyrics("s"); err == nil {
		t.Error("still stored")
	}
	var left int64
	if s.db.Model(&store.LyricTranslation{}).Where("song_id = ?", "s").Count(&left); left != 0 {
		t.Errorf("%d translations left", left)
	}
	auto("/songs/s/auto", "saved")
	// a doubtful match is not saved, and an instrumental is not asked about
	if auto("/songs/other/auto", "nomatch"); s.db.Where("song_id = ?", "other").Find(&store.Lyric{}).RowsAffected != 0 {
		t.Error("saved a doubtful match")
	}
	s.db.Create(&store.SongMark{SongID: "karaoke", Kind: store.SongKindAccompaniment})
	auto("/songs/karaoke/auto?overwrite=true", "skipped")
}

func TestFillMissingLyrics(t *testing.T) {
	s, r := testServer(t)
	s.lyrics.SetNetEase(true)
	r.POST("/songs/:id/auto", s.autoLyrics)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id")
		switch {
		case r.URL.Path == "/rest/getSong":
			io.WriteString(w, `{"subsonic-response":{"status":"ok","song":{"id":"`+id+`","title":"Song","artist":"Artist","duration":180}}}`)
		case id == "embedded":
			io.WriteString(w, `{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[{"synced":true,"line":[{"start":1000,"value":"in the file"}]}]}}}`)
		case id == "unknown":
			w.WriteHeader(500)
		default:
			io.WriteString(w, `{"subsonic-response":{"status":"ok","lyricsList":{}}}`)
		}
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	transport := http.DefaultTransport
	defer func() { http.DefaultTransport = transport }()
	var during func()
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		var data string
		switch req.URL.Path {
		case "/api/search":
			data = `[{"id":12,"trackName":"Song","artistName":"Artist","duration":180,"syncedLyrics":"[00:01.00]<00:01.00>one\n[00:04.00]two"}]`
			if during != nil {
				during()
			}
		case "/api/cloudsearch/pc":
			data = `{"result":{"songs":[{"id":34,"name":"Song","dt":180000,"ar":[{"name":"Artist"}]}]}}`
		case "/api/song/lyric":
			data = `{"lrc":{"lyric":"[00:06.00]one\n[00:09.00]two"}}`
		default:
			return transport.RoundTrip(req)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	fill := func(id string, code int, want string) {
		t.Helper()
		if w := do(r, "POST", "/songs/"+id+"/auto?missing=true", ""); w.Code != code || !strings.Contains(w.Body.String(), want) {
			t.Errorf("%s: %d %s, want %s", id, w.Code, w.Body, want)
		}
	}
	// someone saves lyrics while the sources are being asked
	during = func() {
		if _, err := s.saveLyric("raced", "ann", lyricsInput{Content: "by hand"}); err != nil {
			t.Error(err)
		}
	}
	fill("raced", 200, `"status":"exists"`)
	if v, err := s.storedLyrics("raced"); err != nil || v.Content != "by hand" {
		t.Errorf("replaced by %+v, %v", v, err)
	}
	during = nil
	fill("score", 200, `"source":"lrclib"`)
	s.lyrics.Prefer("netease") // also for what was found before
	fill("first", 200, `"source":"netease"`)
	fill("first", 200, `"status":"exists"`)
	// the library's job keeps to the source it began with, whatever the setting
	song, album := lyricsScanSongGap, lyricsScanAlbumGap
	lyricsScanSongGap, lyricsScanAlbumGap = 0, 0
	defer func() { lyricsScanSongGap, lyricsScanAlbumGap = song, album }()
	r.GET("/scan", s.lyricsScanStatus)
	r.POST("/scan", s.startLyricsScan)
	for id, first := range map[string]string{"scan1": "lrclib", "scan2": "netease"} {
		s.db.Create(&store.SongRef{SongID: id, Title: "Song", Artist: "Artist", Duration: 180})
		if w := do(r, "POST", "/scan?first="+first, ""); w.Code != http.StatusAccepted {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		if j := waitLyricsScan(t, r); j.First != first || j.Saved != 1 {
			t.Errorf("%+v", j)
		}
		if v, err := s.storedLyrics(id); err != nil || v.Source != first {
			t.Errorf("%s first: %+v %v", first, v, err)
		}
	}
	if w := do(r, "POST", "/scan?first=nobody", ""); w.Code != http.StatusBadRequest {
		t.Errorf("unknown source: %d", w.Code)
	}
	fill("embedded", 200, `"status":"exists"`)
	s.db.Create(&store.SongAccompaniment{SongID: "vocal", AccompanimentSongID: "bound"})
	fill("bound", 200, `"status":"skipped"`)
	if w := do(r, "POST", "/songs/unknown/auto?missing=true", ""); w.Code < 400 {
		t.Errorf("lyrics in the file unknown: %d %s", w.Code, w.Body)
	}
	for _, id := range []string{"embedded", "bound", "unknown"} {
		if _, err := s.storedLyrics(id); err == nil {
			t.Errorf("%s: saved", id)
		}
	}
}

func TestRematchLyrics(t *testing.T) {
	s, r := testServer(t)
	s.lyrics.SetNetEase(true)
	r.POST("/songs/:id/auto", s.autoLyrics)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id") // also the title, so that no two songs share a search
		io.WriteString(w, `{"subsonic-response":{"status":"ok","song":{"id":"`+id+`","title":"`+id+`","artist":"Artist","duration":180}}}`)
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	transport := http.DefaultTransport
	defer func() { http.DefaultTransport = transport }()
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		var data string
		code := 200
		switch req.URL.Path {
		case "/api/search":
			title := req.URL.Query().Get("track_name")
			if title == "" {
				title = "x"
			}
			data = `[{"id":12,"trackName":"` + title + `","artistName":"Artist","duration":180,"syncedLyrics":"[00:01.00]one\n[00:04.00]two"}]`
		case "/api/cloudsearch/pc":
			req.ParseForm()
			title := strings.Fields(req.Form.Get("s") + " x")[0]
			switch title {
			case "down":
				code = 500
			case "lacking":
				title = "Elsewhere"
			}
			data = `{"result":{"songs":[{"id":34,"name":"` + title + `","dt":180000,"ar":[{"name":"Artist"}]}]}}`
		case "/api/song/lyric":
			data = `{"lrc":{"lyric":"[00:06.00]one\n[00:09.00]two"}}`
		default:
			return transport.RoundTrip(req)
		}
		return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	for _, c := range []struct{ id, source, sourceID, first, status, now string }{
		{"changed", "lrclib", "12", "netease", "saved", "netease"},
		{"back", "netease", "34", "lrclib", "saved", "lrclib"},
		{"manual", "manual", "", "netease", "saved", "netease"},
		{"already", "netease", "99", "netease", "exists", "netease"}, // picked by hand there
		{"lacking", "lrclib", "12", "netease", "nomatch", "lrclib"},
		{"down", "lrclib", "12", "netease", "error", "lrclib"},
		{"same", "lrclib", "12", "score", "exists", "lrclib"},
	} {
		if _, err := s.saveLyric(c.id, "ann", lyricsInput{Content: "[00:01.00]mine", Source: c.source, SourceID: c.sourceID}); err != nil {
			t.Fatal(err)
		}
		w := do(r, "POST", "/songs/"+c.id+"/auto?overwrite=true&first="+c.first, "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"`+c.status+`"`) {
			t.Errorf("%s: %d %s, want %s", c.id, w.Code, w.Body, c.status)
		}
		v, err := s.storedLyrics(c.id)
		if err != nil || v.Source != c.now || (v.Content == "[00:01.00]mine") == (c.status == "saved") {
			t.Errorf("%s: now %+v, %v", c.id, v, err)
		}
	}
	if w := do(r, "POST", "/songs/new/auto?first=netease", ""); !strings.Contains(w.Body.String(), `"source":"netease"`) {
		t.Errorf("missing: %s", w.Body)
	}
	if w := do(r, "POST", "/songs/new/auto?first=elsewhere", ""); w.Code != 400 {
		t.Errorf("unknown source: %d", w.Code)
	}
}

func TestLyricsFirstSetting(t *testing.T) {
	db := openTestDB(t)
	_, _, root := newLiner(t, db, config.Config{EnableNetEase: true})
	if m := root.want(200, "GET", "/api/settings", nil); m["lyricsFirst"] != "" {
		t.Errorf("default: %v", m["lyricsFirst"])
	}
	root.want(400, "PUT", "/api/settings/lyrics-first", gin.H{"source": "elsewhere"})
	if m := root.want(200, "PUT", "/api/settings/lyrics-first", gin.H{"source": "netease"}); m["lyricsFirst"] != "netease" {
		t.Errorf("saved: %v", m["lyricsFirst"])
	}
	if m, err := store.Settings(db); err != nil || m[setLyricsFirst] != "netease" {
		t.Errorf("stored: %v, %v", m, err)
	}
	if m := root.want(200, "PUT", "/api/settings/lyrics-first", gin.H{"source": ""}); m["lyricsFirst"] != "" {
		t.Errorf("reset: %v", m["lyricsFirst"])
	}
}

func TestAutoLyricsUsesNativeTitle(t *testing.T) {
	s, r := testServer(t)
	s.lyrics.SetNetEase(false)
	r.POST("/songs/:id/auto", s.autoLyrics)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id")
		io.WriteString(w, `{"subsonic-response":{"status":"ok","song":{"id":"`+id+`","title":"Hana no Tou","artist":"Artist","duration":180}}}`)
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	transport := http.DefaultTransport
	defer func() { http.DefaultTransport = transport }()
	listed := ""
	var asked []string
	http.DefaultTransport = roundTripFunc(func(req *http.Request) (*http.Response, error) {
		if req.URL.Path != "/api/search" {
			return transport.RoundTrip(req)
		}
		data := `[]`
		if title := req.URL.Query().Get("track_name"); title != "" {
			asked = append(asked, title)
			if title == listed {
				data = `[{"id":1,"trackName":"` + title + `","artistName":"Artist","duration":180,"syncedLyrics":"[00:01.00]one"}]`
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	for _, id := range []string{"native", "file"} {
		s.db.Create(&[]store.SongName{
			{SongID: id, Lang: "en", Title: "Tower of Flower", Main: true},
			{SongID: id, Lang: "ja", Title: "花の塔 " + id},
			{SongID: id, Lang: "zh-CN", Title: "花之塔"},
		})
	}
	for _, c := range []struct{ id, listed, asked string }{
		{"native", "花の塔 native", "花の塔 native"},
		{"file", "Hana no Tou", "花の塔 file|Hana no Tou"}, // falls back to the file's
	} {
		listed, asked = c.listed, nil
		w := do(r, "POST", "/songs/"+c.id+"/auto", "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"saved"`) || strings.Join(asked, "|") != c.asked {
			t.Errorf("%s: %d %s, asked for %q", c.id, w.Code, w.Body, asked)
		}
	}
}

func TestReadOnlyCannotSearchLyrics(t *testing.T) {
	_, h, root := newLiner(t, openTestDB(t), config.Config{})
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	if m := bob.want(403, "GET", "/api/lyrics/search?title=Song", nil); m["code"] != "readOnly" {
		t.Fatalf("readonly lyrics search: %v", m)
	}
}
