package musicbrainz

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"liner/internal/pace"
)

const (
	idLevel5 = "00000000-0000-4000-8000-000000000001"
	idOther  = "00000000-0000-4000-8000-000000000002"
	idGroup  = "00000000-0000-4000-8000-0000000000aa"
)

type object = map[string]any

func rel(id, title, artist string, discs ...[]string) object {
	media := []object{}
	for i, d := range discs {
		tracks := []object{}
		for j, t := range d {
			var name string
			var secs int
			name, n, _ := strings.Cut(t, "|")
			fmt.Sscan(n, &secs)
			tracks = append(tracks, object{"position": j + 1, "title": name, "length": secs * 1000})
		}
		media = append(media, object{"position": i + 1, "format": "CD", "tracks": tracks})
	}
	return object{"id": id, "title": title, "artist-credit": []object{{"name": artist}}, "media": media, "release-group": object{"id": idGroup}}
}

func songs(disc int, list ...string) []Song {
	out := []Song{}
	for i, t := range list {
		name, n, _ := strings.Cut(t, "|")
		var secs float64
		fmt.Sscan(n, &secs)
		out = append(out, Song{ID: fmt.Sprintf("s%d-%d", disc, i+1), Disc: disc, No: i + 1, Title: name, Length: secs})
	}
	return out
}

// fake answers by path and query; asked lists the requests.
func fake(t *testing.T, answer func(r *http.Request) any) (c *Client, asked *[]string) {
	asked = &[]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*asked = append(*asked, r.URL.Path)
		switch v := answer(r).(type) {
		case nil:
			http.NotFound(w, r)
		case int:
			w.WriteHeader(v)
		case []byte:
			w.Write(v)
		default:
			json.NewEncoder(w).Encode(v)
		}
	}))
	t.Cleanup(srv.Close)
	c = New(1 << 20)
	c.API, c.Archive, c.pace = srv.URL, srv.URL, &pace.Pace{Every: time.Microsecond, Burst: 10}
	return c, asked
}

func TestFind(t *testing.T) {
	album := Album{Title: "LEVEL5 -judgelight-", Artist: "fripSide", Songs: songs(1, "LEVEL5 -judgelight-|265", "memory of snow|302")}
	right := rel(idLevel5, "LEVEL5-judgelight-", "fripSide", []string{"LEVEL5-judgelight-|264", "memory of snow|302"})
	// another single that happens to be as long
	chance := rel(idOther, "残酷な夢と眠れ", "Minami", []string{"残酷な夢と眠れ|264", "深い蒼の森|300"})
	c, asked := fake(t, func(r *http.Request) any {
		switch {
		case r.URL.Path == "/discid/-":
			if got := r.URL.Query().Get("toc"); got != "1 2 42675 150 20025" {
				t.Errorf("toc %q", got)
			}
			return object{"releases": []object{chance}}
		case r.URL.Query().Get("query") != "":
			return object{"releases": []object{{"id": idLevel5, "title": "LEVEL5-judgelight-", "release-group": object{"id": idGroup}}}}
		case r.URL.Query().Get("release-group") == idGroup:
			return object{"releases": []object{right}}
		}
		return nil
	})
	cs, err := c.Find(context.Background(), album, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(cs) != 2 || cs[0].ID != idLevel5 || cs[0].Match != MatchSure || cs[1].Match != MatchLength {
		t.Errorf("candidates %+v", cs)
	}
	if len(*asked) != 3 {
		t.Errorf("asked %v", *asked)
	}
}

func TestFindByAddress(t *testing.T) {
	c, _ := fake(t, func(r *http.Request) any {
		if r.URL.Path == "/release/"+idLevel5 {
			return rel(idLevel5, "X", "Y", []string{"a|1"})
		}
		return nil
	})
	for text, want := range map[string]int{
		"https://musicbrainz.org/release/" + idLevel5 + "/cover-art": 1,
		idLevel5: 1,
		idOther:  0,
	} {
		if cs, err := c.Find(context.Background(), Album{}, text); err != nil || len(cs) != want {
			t.Errorf("%s: %v %v", text, cs, err)
		}
	}
}

func TestFindByNumber(t *testing.T) {
	var queries []string
	c, _ := fake(t, func(r *http.Request) any {
		if q := r.URL.Query().Get("query"); q != "" {
			queries = append(queries, q)
			if strings.HasPrefix(q, "catno:") && strings.Contains(q, "GNCA") {
				return object{"releases": []object{{"id": idLevel5, "release-group": object{"id": idGroup}}}}
			}
			return object{"releases": []object{}}
		}
		return object{"releases": []object{rel(idLevel5, "X", "Y", []string{"a|1"})}}
	})
	if cs, err := c.Find(context.Background(), Album{}, "GNCA-0155"); err != nil || len(cs) != 1 {
		t.Errorf("%v %v", cs, err)
	}
	if _, err := c.Find(context.Background(), Album{}, `LEVEL5 "x" OR`); err != nil {
		t.Error(err)
	}
	want := []string{`catno:"GNCA-0155" OR barcode:"GNCA-0155"`, `catno:"LEVEL5 x OR" OR barcode:"LEVEL5 x OR"`, `release:("LEVEL5" "x" "OR") OR artist:("LEVEL5" "x" "OR")`}
	if !reflect.DeepEqual(queries, want) {
		t.Errorf("asked %q", queries)
	}
}

func TestFindFails(t *testing.T) {
	c, asked := fake(t, func(*http.Request) any { return 503 })
	if _, err := c.Find(context.Background(), Album{}, "nexus"); err == nil {
		t.Error("no error")
	}
	if len(*asked) != tries {
		t.Errorf("asked %d times", len(*asked))
	}
}

func TestRate(t *testing.T) {
	decode := func(o object) Release {
		raw, _ := json.Marshal(o)
		var m mbRelease
		if err := json.Unmarshal(raw, &m); err != nil {
			t.Fatal(err)
		}
		return m.release()
	}
	box := decode(rel(idLevel5, "μ's Memorial CD-BOX", "μ's", []string{"A|100", "B|200"}, []string{"C|300", "D|250", "E|90"}))
	for _, tc := range []struct {
		name string
		al   Album
		want string
	}{
		{"one disc of a box", Album{Title: "μ's Memorial CD-BOX [Disk 02]", Songs: songs(1, "C|300", "D|251", "E|90")}, MatchSure},
		{"romanised tags", Album{Title: "Diamond Princess no Yuuutsu", Songs: songs(1, "X|300", "Y|251", "Z|90")}, MatchLength},
		{"another artist's", Album{Title: "μ's Memorial CD-BOX", Artist: "Aimer", Songs: songs(1, "X|10", "Y|20", "Z|30")}, ""},
		{"another recording", Album{Title: "μ's Memorial CD-BOX", Songs: songs(1, "C|200", "D|150", "E|40")}, MatchName},
		{"part of a disc, unnamed", Album{Title: "Best", Songs: songs(1, "X|300", "Y|251")}, ""},
		{"nothing fits", Album{Title: "Best", Songs: songs(1, "X|10", "Y|20", "Z|30")}, ""},
		{"no songs", Album{Title: "Best"}, ""},
	} {
		if got, _ := tc.al.rate(box); got != tc.want {
			t.Errorf("%s: %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestTracks(t *testing.T) {
	r := Release{Media: []Media{
		{No: 1, Tracks: []Track{{No: 1, Title: "A", Length: 100}, {No: 2, Title: "B", Length: 200}}},
		{No: 2, Tracks: []Track{{No: 1, Title: "C", Length: 300}, {No: 2, Title: "D", Length: 250}}},
	}}
	// the second disc of a box as an album of its own, one song there twice
	al := Album{Songs: append(songs(1, "c|300", "d|250", "bonus|60"), Song{ID: "flac", Disc: 1, No: 1, Title: "c", Length: 300})}
	got := map[string]string{}
	for id, tr := range r.Tracks(al) {
		got[id] = tr.Title
	}
	if want := map[string]string{"s1-1": "C", "flac": "C", "s1-2": "D"}; !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestToc(t *testing.T) {
	if got := (Album{Songs: songs(1, "only|200")}).toc(); got != "" {
		t.Errorf("a single song says nothing: %q", got)
	}
	gap := songs(1, "a|10", "b|20", "c|30")
	if got := (Album{Songs: append(gap[:1:1], gap[2])}).toc(); got != "" {
		t.Errorf("a song is missing: %q", got)
	}
}

func TestSameTitle(t *testing.T) {
	for _, tc := range []struct {
		a, b string
		want bool
	}{
		{"AUBE", "ＡＵＢＥ", true},
		{"光の中へ-instrumental-", "光の中へ -instrumental-", true},
		{"すずめ (feat. 十明)", "すずめ", true},
		{"Cry", "Don't Cry", false}, // too short to be a part
		{"!!!", "???", false},
		{"(What's the Story)", "(What's the Story)", true},
	} {
		if got := SameTitle(tc.a, tc.b); got != tc.want {
			t.Errorf("%q / %q: %v", tc.a, tc.b, got)
		}
	}
}

func TestReleaseCredits(t *testing.T) {
	person := func(kind, name string) object { return object{"type": kind, "artist": object{"name": name}} }
	c, _ := fake(t, func(*http.Request) any {
		o := rel(idLevel5, "X", "Y", []string{"a|1"})
		o["date"] = "2020-06-19"
		o["release-group"] = object{"id": idGroup, "first-release-date": "1990-05"}
		o["relations"] = []object{{"type": "vgmdb", "url": object{"resource": "https://vgmdb.net/album/79"}}}
		o["label-info"] = []object{{"catalog-number": "A-1", "label": object{"name": "L"}}, {"catalog-number": "A-2", "label": object{"name": "L"}}, {"catalog-number": "[none]"}}
		track := o["media"].([]object)[0]["tracks"].([]object)[0]
		track["recording"] = object{"relations": []object{
			person("arranger", "Arr"), person("mix", "Engineer"),
			{"type": "performance", "work": object{"relations": []object{person("writer", "W"), person("composer", "W"), person("lyricist", "Lyr")}}},
		}}
		return o
	})
	r, err := c.Release(context.Background(), idLevel5)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string][]string{"arranger": {"Arr"}, "composer": {"W"}, "lyricist": {"W", "Lyr"}}
	if got := r.Media[0].Tracks[0].Credits; !reflect.DeepEqual(got, want) {
		t.Errorf("credits %v", got)
	}
	if r.Date != "2020-06-19" || r.FirstYear != 1990 {
		t.Errorf("dates %q %d", r.Date, r.FirstYear)
	}
	if r.VGMdb != "https://vgmdb.net/album/79" || !reflect.DeepEqual(r.CatalogNo, []string{"A-1", "A-2"}) || !reflect.DeepEqual(r.Labels, []string{"L"}) {
		t.Errorf("release %+v", r)
	}
}

func TestScans(t *testing.T) {
	var host string
	c, _ := fake(t, func(r *http.Request) any {
		switch r.URL.Path {
		case "/release/" + idLevel5:
			return object{"images": []object{
				{"image": host + "/release/x/12.jpg", "types": []string{"Front"}},
				{"image": host + "/release/x/13.pdf"},
				{"image": host + "/release/x/evil"},
			}}
		case "/release/" + idLevel5 + "/12.jpg":
			return []byte("\x89PNG\r\n\x1a\n")
		case "/release/" + idLevel5 + "/13.jpg":
			return []byte("<html><script>")
		}
		return nil
	})
	ctx := context.Background()
	got, err := c.Images(ctx, idLevel5)
	want := []Image{{File: "12.jpg", Thumb: "12-250.jpg", Types: []string{"Front"}}, {File: "13-1200.jpg", Thumb: "13-250.jpg", Types: []string{}}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("images %+v %v", got, err)
	}
	if got, err := c.Images(ctx, idOther); err != nil || len(got) != 0 {
		t.Errorf("a release without scans: %v %v", got, err)
	}
	u, ok := c.ScanURL(idLevel5, "12.jpg")
	if _, err := c.Download(ctx, u); !ok || err != nil {
		t.Errorf("download: %v", err)
	}
	u, _ = c.ScanURL(idLevel5, "13.jpg")
	if _, err := c.Download(ctx, u); err == nil {
		t.Error("a page was passed on as a picture")
	}
	for _, bad := range [][2]string{{"x", "12.jpg"}, {idLevel5, "../12.jpg"}, {idLevel5, "12.svg"}, {idLevel5, "12-300.jpg"}} {
		if _, ok := c.ScanURL(bad[0], bad[1]); ok {
			t.Errorf("%v accepted", bad)
		}
	}
}

func TestDiscogsReleaseOnly(t *testing.T) {
	for _, u := range []string{"https://www.discogs.com/release/249504", "https://discogs.com/release/249504/", "https://www.discogs.com/release/249504-Rick-Astley-Never"} {
		if m := discogsRelease.FindStringSubmatch(u); m == nil || m[1] != "249504" {
			t.Errorf("%s: %v", u, m)
		}
	}
	for _, u := range []string{"https://www.discogs.com/master/2", "https://www.discogs.com.evil.test/release/2", "http://discogs.com/release/2", "https://discogs.com/release/2/other"} {
		if discogsRelease.MatchString(u) {
			t.Errorf("unexpected release URL %s", u)
		}
	}
}
