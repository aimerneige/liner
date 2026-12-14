package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestSplitCredit(t *testing.T) {
	for credit, want := range map[string]string{
		"みきと, まじ娘":             "みきと|まじ娘",
		"陈致逸/HOYO-MiX":         "陈致逸|HOYO-MiX",
		"H△G × Mili":           "H△G|Mili",
		"GigaP x Reol":         "GigaP|Reol",
		"fripSide×angela":      "fripSide|angela",
		"A、B；C / D":            "A|B|C|D",
		"Aimer feat. LiSA":     "Aimer|LiSA",
		"Reol, reol , ":        "Reol",
		"majiko (A, B / C), D": "majiko (A, B / C)|D",
		// one artist each
		"AC/DC":               "AC/DC",
		"22/7":                "22/7",
		"Tyler, The Creator":  "Tyler, The Creator",
		"10,000 Maniacs":      "10,000 Maniacs",
		"Earth, Wind & Fire":  "Earth, Wind & Fire",
		"Simon & Garfunkel":   "Simon & Garfunkel",
		"Lil Nas X":           "Lil Nas X",
		"SawanoHiroyuki[nZk]": "SawanoHiroyuki[nZk]",
		"majiko (まじ娘)":        "majiko (まじ娘)",
		"虹ヶ咲学園スクールアイドル同好会": "虹ヶ咲学園スクールアイドル同好会",
		"Various Artists": "Various Artists",
		" / ":             "/",
		"":                "",
	} {
		if got := strings.Join(splitCredit(credit), "|"); got != want {
			t.Errorf("%q: got %q, want %q", credit, got, want)
		}
	}
}

func TestJointAlbumArtists(t *testing.T) {
	// Navidrome: one artist per credit, as its tags say
	albums := []subsonic.Album{
		{ID: "al1", Name: "Joint", Artist: "みきと, まじ娘", ArtistID: "joint", Year: 2014},
		{ID: "al2", Name: "Solo", Artist: "まじ娘", ArtistID: "maji", Year: 2016},
		{ID: "al3", Name: "Duo", Artist: "Simon & Garfunkel", ArtistID: "sg", Year: 1970},
	}
	artist := func(id string) (a subsonic.Artist) {
		for _, al := range albums {
			if al.ArtistID == id {
				a = subsonic.Artist{ID: id, Name: al.Artist, AlbumCount: 1, Album: []subsonic.Album{al}}
			}
		}
		return
	}
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reply := gin.H{"status": "ok"}
		id := r.URL.Query().Get("id")
		var all []subsonic.Artist
		for _, x := range []string{"sg", "maji", "joint"} {
			a := artist(x)
			a.Album = nil
			all = append(all, a)
		}
		switch r.URL.Path {
		case "/rest/getArtists":
			reply["artists"] = gin.H{"index": []gin.H{{"name": "#", "artist": all}}}
		case "/rest/getArtist":
			if a := artist(id); a.ID != "" {
				reply["artist"] = a
			} else {
				reply = gin.H{"status": "failed", "error": gin.H{"code": 70, "message": "not found"}}
			}
		case "/rest/getAlbum":
			for _, al := range albums {
				if al.ID == id {
					reply["album"] = al
				}
			}
		case "/rest/search3":
			// "みきと" is also a track artist
			reply["searchResult3"] = subsonic.SearchResult{Artist: []subsonic.Artist{{ID: "trackonly", Name: "みきと"}, all[2]}}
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

	type view struct {
		Artist  ArtistView
		Artists []ArtistView
		Albums  []AlbumView
	}
	get := func(path string) (v view) {
		t.Helper()
		w := reader.do("GET", path, nil)
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || w.Code != 200 {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return
	}
	names := func(as []ArtistView) string {
		var out []string
		for _, a := range as {
			out = append(out, a.Name)
		}
		slices.Sort(out)
		return strings.Join(out, "|")
	}
	albumArtists := func(id string) []ArtistRef {
		t.Helper()
		var d AlbumDetail
		w := reader.do("GET", "/api/albums/"+id, nil)
		if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil || w.Code != 200 {
			t.Fatalf("album: %d %s", w.Code, w.Body)
		}
		return d.Artists
	}

	list := get("/api/artists").Artists
	if got := names(list); got != "Simon & Garfunkel|まじ娘|みきと" {
		t.Fatalf("artists: %s", got)
	}
	refs := albumArtists("al1")
	if len(refs) != 2 || refs[0].Name != "みきと" || refs[1].Name != "まじ娘" {
		t.Fatalf("album artists: %+v", refs)
	}
	// みきと exists in Liner only; まじ娘 is Navidrome's, with both albums
	if v := get("/api/artists/" + refs[0].ID); v.Artist.Name != "みきと" || len(v.Albums) != 1 || v.Artist.AlbumCount != 1 {
		t.Fatalf("みきと: %+v", v)
	}
	for _, id := range []string{refs[1].ID, "maji"} {
		if v := get("/api/artists/" + id); v.Artist.ID != "maji" || len(v.Albums) != 2 || v.Artist.AlbumCount != 2 {
			t.Fatalf("まじ娘 by %s: %+v", id, v)
		}
	}
	if v := get("/api/artists/joint"); len(v.Albums) != 1 { // old links
		t.Fatalf("joint: %+v", v)
	}
	reader.want(404, "GET", "/api/artists/liner-nobody", nil)
	if v := get("/api/search?q=" + url.QueryEscape("みきと")); len(v.Artists) != 1 || v.Artists[0].ID != refs[0].ID {
		t.Fatalf("search: %+v", v.Artists)
	}

	// by hand: split what the rules leave alone, join what they split
	reader.want(403, "PUT", "/api/albums/al3/artists", gin.H{"names": []string{"x"}})
	admin.want(400, "PUT", "/api/albums/al3/artists", gin.H{"names": []string{"a\nb"}})
	admin.want(200, "PUT", "/api/albums/al3/artists", gin.H{"names": []string{" Simon ", "", "Garfunkel"}})
	admin.want(200, "PUT", "/api/albums/al1/artists", gin.H{"names": []string{"みきと, まじ娘"}})
	if got := names(get("/api/artists").Artists); got != "Garfunkel|Simon|まじ娘|みきと, まじ娘" {
		t.Fatalf("marked artists: %s", got)
	}
	if refs := albumArtists("al1"); len(refs) != 1 || refs[0].ID != "joint" {
		t.Fatalf("marked whole: %+v", refs)
	}
	// nothing, or what the rules say, forgets the mark
	admin.want(200, "PUT", "/api/albums/al3/artists", gin.H{"names": []string{}})
	admin.want(200, "PUT", "/api/albums/al1/artists", gin.H{"names": []string{"みきと", "まじ娘"}})
	var n int64
	if s.db.Model(&store.ArtistCredit{}).Count(&n); n != 0 {
		t.Fatalf("%d marks left", n)
	}
	// an artist typed into Liner is unknown to Navidrome: shown, not linked
	admin.want(200, "PUT", "/api/albums/al3/meta", gin.H{"artist": "Foo × Bar"})
	if refs := albumArtists("al3"); len(refs) != 2 || refs[1] != (ArtistRef{Name: "Bar"}) {
		t.Fatalf("overridden: %+v", refs)
	}
}
