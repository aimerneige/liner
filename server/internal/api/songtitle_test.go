package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestLocalSongTitles(t *testing.T) {
	tracks := []subsonic.Song{
		{ID: "one", Title: "First", DiscNumber: 1, Track: 1},
		{ID: "two", Title: "Second", DiscNumber: 2, Track: 1},
	}
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" {
			t.Errorf("unexpected Navidrome write: %s %s", r.Method, r.URL.Path)
		}
		reply := gin.H{"status": "ok"}
		switch r.URL.Path {
		case "/rest/getAlbum":
			reply["album"] = subsonic.Album{ID: "record", Song: tracks}
		case "/rest/getSong":
			for _, song := range tracks {
				if song.ID == r.URL.Query().Get("id") {
					reply["song"] = song
				}
			}
		case "/rest/search3":
			if r.URL.Query().Get("query") == "First" {
				reply["searchResult3"] = subsonic.SearchResult{Song: tracks[:1]}
			}
		default:
			t.Errorf("unexpected Navidrome endpoint: %s", r.URL.Path)
		}
		_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
	}))
	defer nd.Close()

	db := openTestDB(t)
	s, router, admin := newLiner(t, db, config.Config{})
	s.navidrome.Store(&subsonic.Creds{Base: nd.URL, User: "nd"})
	admin.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	reader := login(t, router, "bob", "bob-pass")
	const path = "/api/albums/record/song-titles"
	names := func(main string, titles gin.H) gin.H { return gin.H{"main": main, "titles": titles} }
	body := gin.H{"songs": gin.H{
		"one": names("en", gin.H{"en": "  First Take  ", "ja": "はじめて"}),
		"two": names("und", gin.H{"und": "现场 100%_!"}),
	}}
	reader.want(403, "PATCH", path, body)
	admin.want(200, "PATCH", path, body)

	// A rejected batch must leave even its valid edits untouched.
	for _, edits := range []gin.H{
		{}, {"one": nil}, {"one": names("", nil), "elsewhere": names("", nil)},
		{"one": names("", nil), "two": names("", gin.H{"en": strings.Repeat("曲", 513)})},
		{"one": names("", gin.H{"en": "a\nb"})}, {"one": names("", gin.H{"en": " "})},
		{"one": names("", gin.H{"not a tag": "x"})}, {"one": names("ja", gin.H{"en": "x"})},
	} {
		admin.want(400, "PATCH", path, gin.H{"songs": edits})
	}
	var album AlbumDetail
	w := reader.do("GET", "/api/albums/record", nil)
	if err := json.Unmarshal(w.Body.Bytes(), &album); err != nil || len(album.Discs) != 2 ||
		album.Discs[0].Tracks[0].Title != "First Take" || album.Discs[1].Tracks[0].Title != "现场 100%_!" {
		t.Fatalf("album: %s", w.Body)
	}
	search := func(q string, want ...string) {
		t.Helper()
		w := reader.do("GET", "/api/search?q="+url.QueryEscape(q), nil)
		var result struct{ Songs []SongView }
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || w.Code != 200 || len(result.Songs) != len(want) {
			t.Fatalf("search %q: %s", q, w.Body)
		}
		for i, title := range want {
			if result.Songs[i].Title != title {
				t.Fatalf("search %q: %s", q, w.Body)
			}
		}
	}
	search("First", "First Take") // hit from both sources
	search("TAKE", "First Take")
	search("%_!", "现场 100%_!")
	search("_", "现场 100%_!")
	search("100X")
	search("はじ", "First Take") // in a language that is not shown
	search("i", "First Take")  // two hits, one song

	admin.want(200, "PUT", "/api/songs/one/kind", gin.H{"kind": "instrumental"})
	admin.want(200, "PATCH", path, gin.H{"songs": gin.H{"one": names("en", gin.H{"en": "Revised", "ja": "はじめて"})}})
	song := reader.want(200, "GET", "/api/songs/one", nil)
	if song["title"] != "Revised" || song["originalTitle"] != "First" || song["titleLang"] != "en" || song["titles"].(map[string]any)["ja"] != "はじめて" || song["kind"] != "instrumental" {
		t.Fatalf("song: %v", song)
	}
	admin.want(200, "PUT", "/api/songs/two/accompaniment", gin.H{"accompanimentSongId": "one"})
	link := reader.want(200, "GET", "/api/songs/two/accompaniment", nil)
	if link["accompaniment"].(map[string]any)["title"] != "Revised" {
		t.Fatalf("accompaniment: %v", link)
	}
	// the file's title can be the one shown, with others kept
	admin.want(200, "PATCH", path, gin.H{"songs": gin.H{"one": names("", gin.H{"ja": "はじめて"}), "two": names("", nil)}})
	song = reader.want(200, "GET", "/api/songs/one", nil)
	if song["title"] != "First" || song["originalTitle"] != nil || song["titleLang"] != nil || song["titles"] == nil {
		t.Fatalf("file's title: %v", song)
	}
	admin.want(200, "PATCH", path, gin.H{"songs": gin.H{"one": names("", nil)}})
	song = reader.want(200, "GET", "/api/songs/one", nil)
	if song["title"] != "First" || song["originalTitle"] != nil || song["kind"] != "accompaniment" {
		t.Fatalf("restored: %v", song)
	}
	var n int64
	if err := db.Model(&store.SongName{}).Count(&n).Error; err != nil || n != 0 {
		t.Fatalf("remaining overrides: %d (%v)", n, err)
	}
	search("Revised")
}
