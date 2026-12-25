package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// groupsNavidrome has majiko under three names, one of them only on a
// compilation, and an artist who only sings there.
func groupsNavidrome(t *testing.T) string {
	by := func(id, name string) []subsonic.ArtistID3 { return []subsonic.ArtistID3{{ID: id, Name: name}} }
	albums := []subsonic.Album{
		{ID: "a1", Name: "Alpha", Artist: "majiko", ArtistID: "m1", Year: 2019, Song: []subsonic.Song{
			{ID: "s1", AlbumID: "a1", Album: "Alpha", Title: "One", Track: 1, Artist: "majiko", ArtistID: "m1", Artists: by("m1", "majiko")}}},
		{ID: "a2", Name: "Beta", Artist: "まじ娘", ArtistID: "m2", Year: 2015, Song: []subsonic.Song{
			{ID: "s2", AlbumID: "a2", Album: "Beta", Title: "Two", Track: 1, Artist: "まじ娘", ArtistID: "m2"}}},
		{ID: "a3", Name: "Hits", Artist: "The Band", ArtistID: "tb", Year: 2020, Song: []subsonic.Song{
			{ID: "s3", AlbumID: "a3", Album: "Hits", Title: "Three", Track: 2, Artist: "majiko (まじ娘)", ArtistID: "m3", Artists: by("m3", "majiko (まじ娘)")},
			{ID: "s4", AlbumID: "a3", Album: "Hits", Title: "Four", Track: 1, Artist: "Guest", ArtistID: "g", Artists: by("g", "Guest")},
			{ID: "s5", AlbumID: "a3", Album: "Hits", Title: "Five", Track: 3, Artist: "majiko", ArtistID: "m1", Artists: by("m1", "majiko")}}},
	}
	artist := func(al subsonic.Album, full bool) subsonic.Artist {
		a := subsonic.Artist{ID: al.ArtistID, Name: al.Artist, AlbumCount: 1, CoverArt: "ar-" + al.ArtistID}
		if full {
			al.Song = nil
			a.Album = []subsonic.Album{al}
		}
		return a
	}
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		reply := gin.H{"status": "ok"}
		missing := gin.H{"status": "failed", "error": gin.H{"code": 70, "message": "not found"}}
		page := func(key string, n int) (int, int) {
			off, _ := strconv.Atoi(q.Get(key))
			return min(off, n), n
		}
		switch r.URL.Path {
		case "/rest/getScanStatus":
			reply["scanStatus"] = subsonic.ScanStatus{LastScan: "1"}
		case "/rest/getAlbumList2":
			from, to := page("offset", len(albums))
			size, _ := strconv.Atoi(q.Get("size"))
			reply["albumList2"] = gin.H{"album": albums[from:min(to, from+size)]}
			if q.Get("type") == "byYear" && q.Get("fromYear") != "3000" {
				reply["albumList2"] = gin.H{}
			}
		case "/rest/getArtists":
			var all []subsonic.Artist
			for _, al := range albums {
				all = append(all, artist(al, false))
			}
			reply["artists"] = gin.H{"index": []gin.H{{"name": "#", "artist": all}}}
		case "/rest/getArtist":
			reply = missing
			for _, al := range albums {
				if al.ArtistID == q.Get("id") {
					reply = gin.H{"status": "ok", "artist": artist(al, true)}
				}
			}
		case "/rest/getAlbum":
			for _, al := range albums {
				if al.ID == q.Get("id") {
					reply["album"] = al
				}
			}
		case "/rest/search3":
			if q.Get("query") != "" {
				reply["searchResult3"] = subsonic.SearchResult{Artist: []subsonic.Artist{artist(albums[0], false), artist(albums[1], false), {ID: "m3", Name: "majiko (まじ娘)"}, {ID: "g", Name: "Guest"}}}
				break
			}
			var songs []subsonic.Song
			for _, al := range albums {
				songs = append(songs, al.Song...)
			}
			from, to := page("songOffset", len(songs))
			reply["searchResult3"] = gin.H{"song": songs[from:to]}
		default:
			w.WriteHeader(404)
			return
		}
		_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
	}))
	t.Cleanup(nd.Close)
	return nd.URL
}

func TestSongArtistsAndMergedNames(t *testing.T) {
	s, router, admin := newLiner(t, openTestDB(t), config.Config{})
	s.navidrome.Store(&subsonic.Creds{Base: groupsNavidrome(t), User: "nd"})
	s.syncLibrary(t.Context())
	admin.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	reader := login(t, router, "bob", "bob-pass")

	type view struct {
		Artist  ArtistView
		Artists []ArtistView
		Albums  []AlbumView
		Songs   []SongView
		Photos  []PhotoView
	}
	get := func(path string) (v view) {
		t.Helper()
		w := reader.do("GET", path, nil)
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || w.Code != 200 {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return
	}
	list := func(path string) string {
		t.Helper()
		var out []string
		for _, a := range get(path).Artists {
			x := a.Name + ":" + strconv.Itoa(a.AlbumCount) + "/" + strconv.Itoa(a.SongCount)
			if !a.AlbumArtist {
				x += " songs only"
			}
			out = append(out, x)
		}
		return strings.Join(out, "|")
	}
	songs := func(v view) string {
		out := ""
		for _, so := range v.Songs {
			out += so.ID + " "
		}
		return out
	}

	// performers without an album are artists too, in alphabetical order
	if got := list("/api/artists"); got != "The Band:1/0|Guest:0/1 songs only|majiko:1/2|majiko (まじ娘):0/1 songs only|まじ娘:1/1" {
		t.Fatal(got)
	}
	if v := get("/api/artists/g"); v.Artist.Name != "Guest" || len(v.Albums) != 0 || songs(v) != "s4 " || v.Artist.CoverURL != "/api/cover/ar-g" {
		t.Fatalf("%+v", v)
	}
	// songs on their own albums are not repeated
	if v := get("/api/artists/m1"); len(v.Albums) != 1 || songs(v) != "s5 " {
		t.Fatalf("%+v", v)
	}

	// a credit found on songs only can be split too
	admin.want(200, "PUT", "/api/artists/g/split", gin.H{"names": []string{"Gu", "majiko"}})
	if got := list("/api/artists"); got != "The Band:1/0|Gu:0/1 songs only|majiko:1/3|majiko (まじ娘):0/1 songs only|まじ娘:1/1" {
		t.Fatal(got)
	}
	if v := get("/api/artists/m1"); songs(v) != "s4 s5 " {
		t.Fatalf("%+v", v)
	}
	admin.want(200, "PUT", "/api/artists/g/split", gin.H{"names": []string{}})

	// what was filed under a name stays with the artist
	s.db.Create(&store.Asset{Kind: store.KindArtist, ArtistID: "m2"})
	s.db.Create(&store.Asset{Kind: store.KindPhoto, ArtistID: "m2"})
	reader.want(403, "PUT", "/api/artists/m1/names", gin.H{"main": "majiko"})
	admin.want(400, "PUT", "/api/artists/m1/names", gin.H{"names": []string{"x"}})
	admin.want(404, "PUT", "/api/artists/nobody/names", gin.H{"main": "x"})
	admin.want(200, "PUT", "/api/artists/m1/names", gin.H{"main": "majiko", "names": []string{"majiko", "majiko (まじ娘)"}})
	// まじ娘 is added by somebody who picked her and the main name
	admin.want(200, "PUT", "/api/artists/m2/names", gin.H{"main": "まじ娘", "names": []string{"majiko"}})
	if got := list("/api/artists"); got != "The Band:1/0|Guest:0/1 songs only|まじ娘:2/4" {
		t.Fatal(got)
	}
	for _, id := range []string{"m1", "m2", "m3", nameID("majiko")} {
		v := get("/api/artists/" + id)
		if v.Artist.ID != "m2" || strings.Join(v.Artist.Aliases, "|") != "majiko|majiko (まじ娘)" || len(v.Albums) != 2 || songs(v) != "s3 s5 " ||
			v.Artist.ImageSource != "upload" || len(v.Photos) != 1 {
			t.Fatalf("%s: %+v", id, v)
		}
	}
	if got := list("/api/search?q=" + url.QueryEscape("majiko")); got != "まじ娘:2/4|Guest:0/1 songs only" {
		t.Fatal(got)
	}
	// the player asks with the id the song has
	if v := get("/api/photos?artist=m1&artist=m2"); len(v.Photos) != 1 || v.Photos[0].ArtistID != "m1" {
		t.Fatalf("%+v", v.Photos)
	}
	// the statistics count one artist
	if got := s.loadPlayKeys().artists(&store.Play{Artists: `["majiko","まじ娘"]`}); len(got) != 1 || got[0] != "まじ娘" {
		t.Fatal(got)
	}
	// removing the picture leaves none of another name's
	admin.want(204, "DELETE", "/api/artists/m2/image", nil)
	if v := get("/api/artists/m2"); v.Artist.ImageSource != "" {
		t.Fatalf("%+v", v.Artist)
	}

	// another main name, with one name split off
	admin.want(200, "PUT", "/api/artists/m2/names", gin.H{"main": "majiko", "names": []string{"majiko (まじ娘)"}})
	if got := list("/api/artists"); got != "The Band:1/0|Guest:0/1 songs only|majiko:1/3|まじ娘:1/1" {
		t.Fatal(got)
	}
	admin.want(200, "PUT", "/api/artists/m1/names", gin.H{"main": "majiko"})
	var n int64
	if s.db.Model(&store.ArtistAlias{}).Count(&n); n != 0 {
		t.Fatalf("%d aliases left", n)
	}
}

func TestAlbumOrder(t *testing.T) {
	s, _, admin := newLiner(t, openTestDB(t), config.Config{})
	s.navidrome.Store(&subsonic.Creds{Base: groupsNavidrome(t), User: "nd"})
	get := func(q string) string {
		t.Helper()
		var v struct {
			Albums  []AlbumView
			HasMore bool
		}
		w := admin.do("GET", "/api/albums?"+q, nil)
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || w.Code != 200 {
			t.Fatalf("%s: %d %s", q, w.Code, w.Body)
		}
		out := ""
		for _, a := range v.Albums {
			out += a.ID + " "
		}
		return out + strconv.FormatBool(v.HasMore)
	}
	for q, want := range map[string]string{
		"type=newest&size=2":                    "a1 a2 true",
		"type=newest&order=desc&size=2":         "a1 a2 true",
		"type=newest&order=asc&size=2":          "a3 a2 true",
		"type=newest&order=asc&size=2&offset=2": "a1 false",
		"type=newest&order=asc&size=2&offset=9": "false",
		"type=alphabeticalByName&order=desc":    "a3 a2 a1 false",
		// Navidrome sorts a range of years, the later one first to turn it around
		"type=byYear&fromYear=1990&toYear=3000&order=desc&size=1": "a1 true",
	} {
		if got := get(q); got != want {
			t.Errorf("%s: %s, want %s", q, got, want)
		}
	}
	admin.want(400, "GET", "/api/albums?order=up", nil)
	for k, l := range s.wholeLists.lists {
		l.at = time.Now().Add(-time.Hour)
		s.wholeLists.lists[k] = l
	}
	if got := get("type=newest&order=asc&size=2&offset=2"); got != "a1 false" {
		t.Error(got)
	}
}
