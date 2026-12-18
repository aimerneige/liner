package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
	"liner/internal/vgmdb"
)

func TestTellApart(t *testing.T) {
	ja := []string{"花の塔", "DAWN DANCE"}
	for _, c := range []struct {
		name           string
		ja, romaji, en []string
		want           string
	}{
		{"all three", ja, []string{"Hana no Tou", "DAWN DANCE"}, []string{"Tower of Flower", "DAWN DANCE"}, "ja ja-Latn en"},
		{"romaji given as English", ja, []string{"Hana no Tou", "DAWN DANCE"}, []string{"Hana no Tou", "DAWN DANCE"}, "ja ja-Latn"},
		{"English given as romaji", ja, []string{"Tower of Flower", "DAWN DANCE"}, []string{"Tower of Flower", "DAWN DANCE"}, "ja en"},
		{"only Japanese", ja, ja, ja, "ja"},
		{"only English", []string{"Yes"}, []string{"Yes"}, []string{"Yes"}, "und"},
		{"nothing", nil, nil, nil, ""},
	} {
		var got []string
		for _, s := range tellApart(map[string][]string{"ja": c.ja, "ja-Latn": c.romaji, "en": c.en}) {
			got = append(got, s.lang)
		}
		if strings.Join(got, " ") != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

func TestEditionSets(t *testing.T) {
	al := musicbrainz.Album{Songs: []musicbrainz.Song{{ID: "a", Disc: 1, No: 1, Title: "x", Length: 100}, {ID: "b", Disc: 1, No: 2, Title: "y", Length: 200}}}
	ed := func(lang, one, two string) musicbrainz.Release {
		return musicbrainz.Release{Lang: lang, Media: []musicbrainz.Media{{No: 1, Tracks: []musicbrainz.Track{{No: 1, Title: one, Length: 100}, {No: 2, Title: two, Length: 200}}}}}
	}
	other := ed("fr", "Autre", "Chose")
	other.Media[0].Tracks[0].Length, other.Media[0].Tracks[1].Length = 300, 400
	var got []string
	for _, s := range editionSets([]musicbrainz.Release{
		ed("en", "Seishun Complex", "Tokyo"), ed("ja", "青春コンプレックス", "東京"), ed("ja", "青春コンプレックス", "東京"), other, ed("en", "Youth Complex", "The Capital"),
	}, al) {
		got = append(got, s.Lang+":"+s.Titles["a"])
	}
	if strings.Join(got, " ") != "ja-Latn:Seishun Complex ja:青春コンプレックス en:Youth Complex" {
		t.Errorf("%q", got)
	}
}

func TestTitleLookups(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	const group = "00000000-0000-4000-8000-0000000000aa"
	s, r := testServer(t)
	r.GET("/albums/:id/titles/vgmdb", s.vgmdbDiscs)
	r.GET("/albums/:id/titles/vgmdb/:album/:disc", s.vgmdbTitles)
	r.GET("/albums/:id/titles/musicbrainz", s.releaseTitles)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		// disc 2 lacks its first track
		fmt.Fprint(w, `{"subsonic-response":{"status":"ok","album":{"id":"al","name":"花の塔","song":[
			{"id":"a","title":"Hana","discNumber":1,"track":1,"duration":60},{"id":"b","title":"Dawn","discNumber":1,"track":2,"duration":120},
			{"id":"c","title":"C","discNumber":2,"track":2,"duration":120}]}}}`)
	}))
	t.Cleanup(nd.Close)
	s.sub = subsonic.New(nd.URL, 0)
	asked, broken := 0, true
	vg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked++
		cmd := r.URL.Query().Get("cmd")
		switch {
		case broken:
			fmt.Fprint(w, "530 Internal server error\r\n.\r\n")
		case strings.HasPrefix(cmd, "cddb query"):
			fmt.Fprint(w, "211 Found inexact matches\r\nSoundtrack7 0a00b402 [X-1] Something else / Z\r\nSoundtrack8 0a00b402 [B-2] 花の塔 / さユり\r\n.\r\n")
		case r.URL.Path == "/ja.utf8":
			fmt.Fprint(w, "210 ok\r\nTTITLE0=花の塔\r\nTTITLE1=夜明け\r\n.\r\n")
		default:
			fmt.Fprint(w, "210 ok\r\nTTITLE0=Hana no Tou\r\nTTITLE1=Yoake\r\n.\r\n")
		}
	}))
	t.Cleanup(vg.Close)
	s.vgmdb.Base = vg.URL
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/release/") {
			fmt.Fprintf(w, `{"id":%q,"release-group":{"id":%q}}`, id, group)
			return
		}
		if r.URL.Query().Get("release-group") != group {
			t.Errorf("asked %s", r.URL)
		}
		fmt.Fprint(w, `{"releases":[{"title":"Tower","text-representation":{"language":"eng","script":"Latn"},"media":[{"position":1,"tracks":[{"position":1,"title":"Flower Tower","length":60000},{"position":2,"title":"Daybreak","length":120000}]}]}]}`)
	}))
	t.Cleanup(mb.Close)
	s.releases.API = mb.URL

	get := func(path string, want int) string {
		t.Helper()
		w := do(r, "GET", "/albums/al/titles/"+path, "")
		if w.Code != want {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	// off until somebody turns it on
	if got := get("vgmdb", 501); !strings.Contains(got, "vgmdbOff") || asked != 0 {
		t.Errorf("%s, asked %d times", got, asked)
	}
	s.cfg.EnableVGMdb = true
	if got := get("vgmdb", 502); !strings.Contains(got, "vgmdbFailed") {
		t.Error(got)
	}
	broken = false
	if got := get("vgmdb?no=2", 409); !strings.Contains(got, "discIncomplete") {
		t.Error(got)
	}
	get("vgmdb?no=3", 400)
	var found struct{ Discs []vgmdbDisc }
	for range 2 { // the second answer comes from the cache
		if err := json.Unmarshal([]byte(get("vgmdb?no=1", 200)), &found); err != nil || len(found.Discs) != 2 || found.Discs[0].Album != "8" || !found.Discs[0].Named || found.Discs[1].Named {
			t.Fatalf("%+v %v", found, err)
		}
	}
	if asked != 2 {
		t.Errorf("asked %d times", asked)
	}
	s.vgmdb = vgmdb.New() // with its whole burst again
	s.vgmdb.Base = vg.URL
	var sets struct{ Sets []titleSet }
	if err := json.Unmarshal([]byte(get("vgmdb/8/0a00b402?no=1", 200)), &sets); err != nil || len(sets.Sets) != 2 ||
		sets.Sets[0].Titles["b"] != "夜明け" || sets.Sets[1].Lang != "ja-Latn" || sets.Sets[1].Titles["a"] != "Hana no Tou" {
		t.Errorf("%+v %v", sets, err)
	}
	get("vgmdb/8x/0a00b402", 404)

	s.cfg.EnableReleaseLookup = true
	if got := get("musicbrainz", 409); !strings.Contains(got, "releaseNotLinked") {
		t.Error(got)
	}
	s.db.Create(&store.AlbumMeta{AlbumID: "al", ReleaseID: id})
	if err := json.Unmarshal([]byte(get("musicbrainz", 200)), &sets); err != nil || len(sets.Sets) != 1 || sets.Sets[0].Lang != "en" || sets.Sets[0].Titles["b"] != "Daybreak" {
		t.Errorf("%+v %v", sets, err)
	}
}
