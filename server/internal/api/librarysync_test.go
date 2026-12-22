package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestLibrarySync(t *testing.T) {
	var (
		albums   []subsonic.Album
		songs    []subsonic.Song
		scan     = subsonic.ScanStatus{LastScan: "1"}
		reads    int
		scanning bool // a scan finishes while the library is read
	)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reply := gin.H{"status": "ok"}
		q := r.URL.Query()
		switch r.URL.Path {
		case "/rest/ping":
		case "/rest/getScanStatus":
			reply["scanStatus"] = scan
		case "/rest/getAlbumList2":
			off, _ := strconv.Atoi(q.Get("offset"))
			reply["albumList2"] = gin.H{"album": albums[min(off, len(albums)):]}
		case "/rest/search3":
			reads++
			off, _ := strconv.Atoi(q.Get("songOffset"))
			end := min(off+2, len(songs)) // smaller pages than asked for
			reply["searchResult3"] = gin.H{"song": songs[min(off, end):end]}
			if scanning {
				scan.LastScan += "+"
			}
		case "/rest/getArtists":
			reply["artists"] = gin.H{}
		default:
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
	}))
	defer nd.Close()
	set := func(album string) {
		albums = []subsonic.Album{{ID: album, Name: album}}
		songs = nil
		for _, id := range []string{"1", "2", "3"} {
			songs = append(songs, subsonic.Song{ID: id, AlbumID: album, Title: "t\x00" + id, ArtistID: "solo", Artist: "Guest",
				Artists: []subsonic.ArtistID3{{ID: "duo", Name: "Duo"}}})
		}
	}

	db := openTestDB(t)
	s, router, admin := newLiner(t, db, config.Config{})
	s.syncLibrary(t.Context()) // not connected: nothing to do
	s.navidrome.Store(&subsonic.Creds{Base: nd.URL, User: "nd"})
	admin.want(200, "PUT", "/api/albums/old/packaging", gin.H{"obiEnabled": true})
	on := func(want string) {
		t.Helper()
		var m store.AlbumMeta
		if err := db.First(&m).Error; err != nil || m.AlbumID != want {
			t.Fatalf("packaging is on %q, want %q (%v)", m.AlbumID, want, err)
		}
	}

	set("old")
	s.syncLibrary(t.Context())
	var refs []store.SongRef
	if db.Order("song_id").Find(&refs); len(refs) != 3 || refs[0].Title != "t1" {
		t.Fatalf("%+v", refs)
	}
	// artists without an album of their own are known from the songs
	var artists []string
	if db.Model(&store.ArtistRef{}).Order("artist_id").Pluck("name", &artists); len(artists) != 2 || artists[0] != "Duo" || artists[1] != "Guest" {
		t.Fatalf("%v", artists)
	}
	n := reads
	s.syncLibrary(t.Context())
	if reads != n {
		t.Fatal("read again without a new scan")
	}

	set("new")
	scan = subsonic.ScanStatus{LastScan: "2", Scanning: true}
	s.syncLibrary(t.Context())
	on("old")
	scan.Scanning, scanning = false, true
	s.syncLibrary(t.Context())
	on("old")
	scanning = false
	songs = append(songs, songs[0]) // pages overlap
	s.syncLibrary(t.Context())
	on("old")
	songs = nil // the music folder is not mounted
	s.syncLibrary(t.Context())
	on("old")
	set("new")
	s.syncLibrary(t.Context())
	on("new")

	// a last look before the connection is replaced
	set("newer")
	scan.LastScan = "3"
	other := gin.H{"url": nd.URL, "username": "other", "password": "x"}
	admin.want(200, "PUT", "/api/settings/navidrome", other)
	on("newer")

	// what a change would mean is told without changing anything
	songs = nil
	for _, id := range []string{"7", "8", "9"} {
		songs = append(songs, subsonic.Song{ID: id, AlbumID: "elsewhere", Title: "other " + id})
	}
	albums = []subsonic.Album{{ID: "elsewhere", Name: "Elsewhere"}}
	if r := admin.want(200, "POST", "/api/settings/navidrome/preview", other); r["albums"].(map[string]any)["missing"] != 1.0 {
		t.Fatalf("%v", r)
	}
	on("newer")
	scan.Scanning = true
	if r := admin.want(409, "POST", "/api/settings/navidrome/preview", other); r["code"] != "scanning" {
		t.Fatalf("%v", r)
	}
	scan.Scanning = false
	// and for going back to the environment's connection
	admin.want(400, "POST", "/api/settings/navidrome/default/preview", nil)
	s.cfg.NavidromeURL, s.envCreds = nd.URL, subsonic.NewCreds("env", "pw")
	if r := admin.want(200, "POST", "/api/settings/navidrome/default/preview", nil); r["albums"].(map[string]any)["missing"] != 1.0 {
		t.Fatalf("%v", r)
	}
	s.cfg.NavidromeURL, s.envCreds = "", subsonic.Creds{}
	on("newer")

	// links by hand
	r := admin.want(200, "POST", "/api/settings/library/check", nil)
	lost := r["lost"].(map[string]any)["albums"].([]any)
	if len(lost) != 1 || lost[0].(map[string]any)["id"] != "newer" || r["status"].(map[string]any)["syncedAt"] == nil {
		t.Fatalf("%v", r)
	}
	if r := admin.want(200, "GET", "/api/settings/library/targets?kind=album&q=else", nil); len(r["targets"].([]any)) != 1 {
		t.Fatalf("%v", r)
	}
	admin.want(400, "GET", "/api/settings/library/targets?kind=x&q=", nil)
	if r := admin.want(409, "POST", "/api/settings/library/links", gin.H{"kind": "album", "from": "newer", "to": "nope"}); r["code"] != "noTarget" {
		t.Fatalf("%v", r)
	}
	r = admin.want(200, "POST", "/api/settings/library/links", gin.H{"kind": "album", "from": "newer", "to": "elsewhere"})
	on("elsewhere")
	last := r["history"].([]any)[0].(map[string]any)
	admin.want(200, "DELETE", "/api/settings/library/links/"+strconv.Itoa(int(last["id"].(float64))), nil)
	on("newer")
	admin.want(404, "DELETE", "/api/settings/library/links/999", nil)

	// said to be deleted, it is no longer asked about, and its data stays
	admin.want(400, "POST", "/api/settings/library/dismissed", gin.H{"kind": "album"})
	if r := admin.want(409, "POST", "/api/settings/library/dismissed", gin.H{"kind": "album", "id": "elsewhere"}); r["code"] == nil {
		t.Fatalf("%v", r)
	}
	admin.want(200, "POST", "/api/settings/library/dismissed", gin.H{"kind": "album", "id": "newer"})
	r = admin.want(200, "GET", "/api/settings/library", nil)
	if lost := r["lost"].(map[string]any)["albums"].([]any); len(lost) != 0 {
		t.Fatalf("%v", lost)
	}
	on("newer")

	admin.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	login(t, router, "bob", "bob-pass").want(403, "GET", "/api/settings/library", nil)
}
