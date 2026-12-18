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

func TestUnknownAlbumAndArtistAreIssues(t *testing.T) {
	// Navidrome puts every untagged file in one album, whatever its folder
	unknown := subsonic.Album{ID: "unk", Name: "[Unknown Album]", Artist: "[Unknown Artist]", ArtistID: "ua", SongCount: 3,
		Song: []subsonic.Song{
			{ID: "u1", Title: "01. インタリオ", Album: "[Unknown Album]", Path: "/music/Intaglio/01. インタリオ.wav"},
			{ID: "u2", Title: "02. 灰色", Album: "[Unknown Album]", Path: "/music/Intaglio/02. 灰色.wav"},
			{ID: "u3", Title: "LACA-39393", Album: "[Unknown Album]", Path: "/music/Best Live/Disc 1/LACA-39393.flac"},
		}}
	noArtist := subsonic.Album{ID: "na", Name: "Named", Artist: "[Unknown Artist]", ArtistID: "ua", SongCount: 1,
		Song: []subsonic.Song{{ID: "n1", Title: "Song", Album: "Named", Path: "/music/Named/1.flac"}}}
	real := subsonic.Album{ID: "ok", Name: "Real", Artist: "Aimer", ArtistID: "aimer", SongCount: 1,
		Song: []subsonic.Song{{ID: "o1", Title: "Song", Album: "Real", Path: "/music/Real/1.flac"}}}
	albums := []subsonic.Album{unknown, noArtist, real}
	list := func() []subsonic.Album {
		out := make([]subsonic.Album, len(albums))
		for i, a := range albums {
			a.Song = nil
			out[i] = a
		}
		return out
	}
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reply := gin.H{"status": "ok"}
		q := r.URL.Query()
		switch r.URL.Path {
		case "/rest/getAlbumList2":
			size, _ := strconv.Atoi(q.Get("size"))
			offset, _ := strconv.Atoi(q.Get("offset"))
			all := list()
			page := all[min(offset, len(all)):min(offset+size, len(all))]
			reply["albumList2"] = gin.H{"album": page}
		case "/rest/getAlbum":
			for _, a := range albums {
				if a.ID == q.Get("id") {
					reply["album"] = a
				}
			}
		case "/rest/getArtists":
			reply["artists"] = gin.H{"index": []gin.H{{"name": "#", "artist": []subsonic.Artist{
				{ID: "ua", Name: "[Unknown Artist]", AlbumCount: 2}, {ID: "aimer", Name: "Aimer", AlbumCount: 1},
			}}}}
		case "/rest/search3":
			reply["searchResult3"] = subsonic.SearchResult{
				Artist: []subsonic.Artist{{ID: "ua", Name: "[Unknown Artist]"}},
				Album:  list(),
				Song:   append(append([]subsonic.Song{}, unknown.Song...), real.Song...),
			}
		case "/rest/getScanStatus":
			reply["scanStatus"] = subsonic.ScanStatus{LastScan: "2026-12-18T00:00:00Z"}
		default:
			t.Errorf("unexpected Navidrome endpoint: %s", r.URL.Path)
		}
		_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
	}))
	defer nd.Close()

	s, router, admin := newLiner(t, openTestDB(t), config.Config{})
	s.navidrome.Store(&subsonic.Creds{Base: nd.URL, User: "nd"})
	admin.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	reader := login(t, router, "bob", "bob-pass")

	get := func(b *browser, path string, v any) {
		t.Helper()
		w := b.do("GET", path, nil)
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), v) != nil {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
	}

	// the library has no such album; a full page still says there is more
	var page struct {
		Albums  []AlbumView
		HasMore bool
	}
	get(reader, "/api/albums?type=newest&size=2&offset=0", &page)
	if len(page.Albums) != 1 || page.Albums[0].ID != "na" || !page.HasMore {
		t.Fatalf("albums page: %+v", page)
	}
	var artists struct{ Artists []ArtistView }
	get(reader, "/api/artists", &artists)
	if len(artists.Artists) != 1 || artists.Artists[0].Name != "Aimer" {
		t.Fatalf("artists: %+v", artists.Artists)
	}
	var found struct {
		Artists []ArtistView
		Albums  []AlbumView
		Songs   []SongView
	}
	get(reader, "/api/search?q=song", &found)
	if len(found.Artists) != 0 || len(found.Albums) != 2 || len(found.Songs) != 1 || found.Songs[0].ID != "o1" {
		t.Fatalf("search: %+v", found)
	}

	// what is left out is listed for administrators, by folder
	reader.want(403, "GET", "/api/library/issues", nil)
	var res struct {
		Issues []libraryIssue
		CanFix bool
	}
	get(admin, "/api/library/issues", &res)
	if len(res.Issues) != 3 || res.CanFix {
		t.Fatalf("issues: %+v", res)
	}
	byFolder := map[string]libraryIssue{}
	for _, is := range res.Issues {
		byFolder[is.Folder] = is
	}
	if is := byFolder["/music/Intaglio"]; is.Kind != "album" || is.Songs != 2 || is.Titles[0] != "01. インタリオ" || is.TagFolder != nil {
		t.Fatalf("intaglio: %+v", is)
	}
	if is := byFolder["/music/Best Live/Disc 1"]; is.Kind != "album" || is.Songs != 1 {
		t.Fatalf("disc: %+v", is)
	}
	if is := byFolder["/music/Named"]; is.Kind != "artist" || is.Album != "Named" {
		t.Fatalf("no artist: %+v", is)
	}
}

func TestStatsArtistsFollowTheArtistsPage(t *testing.T) {
	keys := playKeys{marks: creditMarks{store.ArtistCreditKey("陈致逸/HOYO-MiX"): {"陈致逸", "HOYO-MiX"}}}
	for _, tc := range []struct {
		play store.Play
		want []string
	}{
		{store.Play{Artist: "陈致逸/HOYO-MiX", Artists: `["陈致逸/HOYO-MiX"]`}, []string{"陈致逸", "HOYO-MiX"}},
		{store.Play{Artist: "Mili", Artists: `["Mili"]`}, []string{"Mili"}},
		{store.Play{Artist: "A, B", Artists: `["A","B"]`}, []string{"A", "B"}},
		{store.Play{Artist: "[Unknown Artist]"}, nil},
	} {
		got := keys.artists(&tc.play)
		if len(got) != len(tc.want) {
			t.Fatalf("%s: %v", tc.play.Artist, got)
		}
		for i := range got {
			if got[i] != tc.want[i] {
				t.Fatalf("%s: %v", tc.play.Artist, got)
			}
		}
	}
}
