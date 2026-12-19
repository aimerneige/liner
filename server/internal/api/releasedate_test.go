package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestParseReleaseDate(t *testing.T) {
	for in, want := range map[string]string{
		"2019": "2019", "2019-06": "2019-06", "2019-06-19": "2019-06-19",
		" 2019.6.9 ": "2019-06-09", "2019/12/1": "2019-12-01", "2020-02-29": "2020-02-29", "2019/6": "2019-06",
		"": "", "19": "", "0999": "", "2019-13": "", "2019-00": "", "2019-02-29": "", "2019-06-00": "", "2019-06-": "", "June 2019": "", "2019-06-19T00:00": "",
	} {
		if got, ok := parseReleaseDate(in); got != want || ok != (want != "") {
			t.Errorf("%q: %q %v, want %q", in, got, ok, want)
		}
	}
}

func TestDatesOf(t *testing.T) {
	tagged := func(y, m, d int) *subsonic.ItemDate { return &subsonic.ItemDate{Year: y, Month: m, Day: d} }
	for _, c := range []struct {
		album subsonic.Album
		meta  store.AlbumMeta
		want  albumDates
	}{
		{subsonic.Album{}, store.AlbumMeta{}, albumDates{}},
		// Navidrome without the tag: a year is not a release date
		{subsonic.Album{Year: 2017, ReleaseDate: tagged(0, 0, 0)}, store.AlbumMeta{}, albumDates{2017, ""}},
		{subsonic.Album{Year: 2017, ReleaseDate: tagged(2017, 1, 27)}, store.AlbumMeta{}, albumDates{2017, "2017-01-27"}},
		{subsonic.Album{Year: 2017, ReleaseDate: tagged(2017, 2, 31)}, store.AlbumMeta{}, albumDates{2017, ""}},
		// a reissue keeps the year the album first came out
		{subsonic.Album{Year: 1973, ReleaseDate: tagged(2011, 9, 0)}, store.AlbumMeta{}, albumDates{1973, "2011-09"}},
		{subsonic.Album{Year: 1973}, store.AlbumMeta{ReleaseDate: "2011-09-26"}, albumDates{1973, "2011-09-26"}},
		{subsonic.Album{Year: 2011}, store.AlbumMeta{Year: 1973}, albumDates{1973, ""}},
		{subsonic.Album{Year: 2011, ReleaseDate: tagged(2011, 9, 0)}, store.AlbumMeta{Year: 1973, ReleaseDate: "2016"}, albumDates{1973, "2016"}},
		// only the edition is known
		{subsonic.Album{}, store.AlbumMeta{ReleaseDate: "2025-01-18"}, albumDates{2025, "2025-01-18"}},
	} {
		if got := datesOf(&c.album, c.meta); got != c.want {
			t.Errorf("%+v %+v: %+v, want %+v", c.album, c.meta, got, c.want)
		}
	}
}

// datesNavidrome has albums by name: a day, a year only, no date, and a day of
// the same year as the second.
func datesNavidrome(t *testing.T) *httptest.Server {
	t.Helper()
	albums := []subsonic.Album{
		{ID: "day", Name: "A", Artist: "X", ArtistID: "x", Year: 2019, ReleaseDate: &subsonic.ItemDate{Year: 2019, Month: 6, Day: 19}},
		{ID: "year", Name: "B", Artist: "X", ArtistID: "x", Year: 2019, ReleaseDate: &subsonic.ItemDate{}},
		{ID: "none", Name: "C", Artist: "X", ArtistID: "x"},
		{ID: "late", Name: "D", Artist: "X", ArtistID: "x", Year: 2021},
	}
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		reply := gin.H{"status": "ok"}
		switch r.URL.Path {
		case "/rest/getAlbumList2":
			off, _ := strconv.Atoi(q.Get("offset"))
			size, _ := strconv.Atoi(q.Get("size"))
			off = min(off, len(albums))
			reply["albumList2"] = gin.H{"album": albums[off:min(len(albums), off+size)]}
		case "/rest/getArtists":
			reply["artists"] = gin.H{"index": []gin.H{{"name": "X", "artist": []subsonic.Artist{{ID: "x", Name: "X", AlbumCount: 4}}}}}
		case "/rest/getArtist":
			reply["artist"] = subsonic.Artist{ID: "x", Name: "X", AlbumCount: 4, Album: albums}
		case "/rest/getAlbum":
			for _, a := range albums {
				if a.ID == q.Get("id") {
					reply["album"] = a
				}
			}
		}
		_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
	}))
	t.Cleanup(nd.Close)
	return nd
}

func TestReleaseDates(t *testing.T) {
	s, _, admin := newLiner(t, openTestDB(t), config.Config{})
	s.navidrome.Store(&subsonic.Creds{Base: datesNavidrome(t).URL, User: "nd"})
	ids := func(path string) string {
		t.Helper()
		var v struct{ Albums []AlbumView }
		w := admin.do("GET", path, nil)
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil || w.Code != 200 {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		out := []string{}
		for _, a := range v.Albums {
			out = append(out, a.ID)
		}
		return strings.Join(out, " ")
	}
	const list = "/api/albums?type=byReleaseDate&order=asc"
	check := func(path, want string) {
		t.Helper()
		if got := ids(path); got != want {
			t.Errorf("%s: %s, want %s", path, got, want)
		}
	}
	// the undated album is last both ways; a bare year comes before its days
	check(list, "year day late none")
	check("/api/albums?type=byReleaseDate", "late day year none")
	check(list+"&size=2", "year day")
	check(list+"&size=2&offset=2", "late none")
	check(list+"&size=2&offset=9", "")
	check("/api/artists/x", "late day year none")

	// by year: the same albums here, a day after its bare year
	check("/api/albums?type=byYear&order=asc", "year day late none")
	check("/api/albums?type=byYear&order=desc&size=2&offset=1", "day year")

	// Liner's own dates count, also for albums the file says nothing of
	admin.want(200, "PUT", "/api/albums/none/meta", gin.H{"releaseDate": "2019.6.1"})
	admin.want(200, "PUT", "/api/albums/late/meta", gin.H{"year": 2018})
	check(list, "late year none day")
	check("/api/artists/x", "day none year late")
	// a reissue is old by its year and new by its date
	admin.want(200, "PUT", "/api/albums/day/meta", gin.H{"year": 1990})
	check("/api/albums?type=byYear&order=asc", "day late year none")
	check("/api/albums?type=byYear&order=desc", "none year late day")
	check(list, "late year none day")
	check("/api/artists/x", "none year late day")

	get := func(id string) (d AlbumDetail) {
		t.Helper()
		if err := json.Unmarshal(admin.do("GET", "/api/albums/"+id, nil).Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	if d := get("none"); d.ReleaseDate != "2019-06-01" || d.Year != 2019 || d.Original.ReleaseDate != "" {
		t.Errorf("%+v", d)
	}
	if d := get("late"); d.ReleaseDate != "" || d.Year != 2018 || d.Original.Year != 2021 {
		t.Errorf("%+v", d)
	}
	if d := get("day"); d.ReleaseDate != "2019-06-19" || d.Year != 1990 || d.Original.Year != 2019 {
		t.Errorf("%+v", d)
	}
	// the year shown without one of Liner's may come from Liner's date
	if d := get("none"); d.Original.Year != 2019 {
		t.Errorf("%+v", d)
	}
	// nonsense is refused and changes nothing; an empty date is the file's
	w := admin.do("PUT", "/api/albums/none/meta", gin.H{"releaseDate": "2019-02-30"})
	if w.Code != 400 || !strings.Contains(w.Body.String(), "badReleaseDate") {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if d := get("none"); d.ReleaseDate != "2019-06-01" {
		t.Errorf("%+v", d)
	}
	for _, year := range []int{19, -1, 20199} {
		if w := admin.do("PUT", "/api/albums/none/meta", gin.H{"year": year}); w.Code != 400 || !strings.Contains(w.Body.String(), "badYear") {
			t.Errorf("%d: %d %s", year, w.Code, w.Body)
		}
	}
	// each is saved by itself; a save that does not name the date keeps it
	admin.want(200, "PUT", "/api/albums/none/meta", gin.H{"year": 1999})
	if d := get("none"); d.ReleaseDate != "2019-06-01" || d.Year != 1999 {
		t.Errorf("%+v", d)
	}
	admin.want(200, "PUT", "/api/albums/none/meta", gin.H{"releaseDate": "", "year": 1999})
	if d := get("none"); d.ReleaseDate != "" || d.Year != 1999 {
		t.Errorf("%+v", d)
	}
	admin.want(200, "PUT", "/api/albums/none/meta", gin.H{"releaseDate": ""})
	if d := get("none"); d.ReleaseDate != "" || d.Year != 0 {
		t.Errorf("%+v", d)
	}
}

func TestDigitalMark(t *testing.T) {
	s, r := testServer(t)
	view := func() AlbumView { return s.loadExtras([]string{"a"}).view(subsonic.Album{ID: "a"}) }
	for _, c := range []struct {
		body string
		want bool
	}{
		{`{"title":"T"}`, false},
		{`{"title":"T","digital":true}`, true},
		{`{"title":"U"}`, true}, // absent keeps it
		{`{"title":"U","digital":false}`, false},
	} {
		if w := do(r, "PUT", "/albums/a/meta", c.body); w.Code != 200 {
			t.Fatalf("%s: %d %s", c.body, w.Code, w.Body)
		}
		if got := view().Digital; got != c.want {
			t.Errorf("%s: %v", c.body, got)
		}
	}
	// the cabinet's and the case's own saves leave the mark and the date alone
	do(r, "PUT", "/albums/a/meta", `{"digital":true,"releaseDate":"2025-01-18"}`)
	do(r, "PUT", "/albums/a/packaging", `{"obiEnabled":true}`)
	do(r, "PUT", "/shelf/order", `{"ids":["a"]}`)
	if v := view(); !v.Digital || v.ReleaseDate != "2025-01-18" || v.ShelfOrder == nil {
		t.Errorf("%+v", v)
	}
	var m store.AlbumMeta
	s.db.First(&m, "album_id = ?", "a")
	if m.Year != 0 { // the date says nothing of the first year
		t.Errorf("year %d", m.Year)
	}
}
