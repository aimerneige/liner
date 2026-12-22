package api

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestPlayThresholds(t *testing.T) {
	for _, c := range []struct {
		listened  float64
		duration  int
		counts    bool
		completed bool
	}{
		{29, 240, false, false},
		{30, 240, true, false},
		{216, 240, true, true},
		{20, 40, true, false}, // short songs: half of it
		{19, 40, false, false},
		{36, 40, true, true},
		{30, 0, true, false}, // length unknown
	} {
		if got := store.PlayCounts(c.listened, c.duration); got != c.counts {
			t.Errorf("PlayCounts(%v, %d) = %v", c.listened, c.duration, got)
		}
		if got := store.PlayCompleted(c.listened, c.duration); got != c.completed {
			t.Errorf("PlayCompleted(%v, %d) = %v", c.listened, c.duration, got)
		}
	}
}

func TestPostStatsEventsStoresOnceAndKeepsTheLongest(t *testing.T) {
	s, r := testServer(t)
	r.POST("/stats/events", s.postStatsEvents)
	end := time.Now().UTC().Add(-time.Minute).Truncate(time.Second)
	start := end.Add(-4 * time.Minute)
	play := func(id string, listened float64) string {
		return fmt.Sprintf(`{"id":%q,"songId":"s1","startedAt":%q,"endedAt":%q,"listened":%v,"endReason":"skipped",
			"source":"cabinet","title":"T","artist":"A","album":"Al","albumId":"al1","discNo":1,"track":2,"duration":200}`,
			id, start.Format(time.RFC3339), end.Format(time.RFC3339), listened)
	}
	post := func(body string) {
		t.Helper()
		if w := do(r, "POST", "/stats/events", body); w.Code != 204 {
			t.Fatalf("post: %d %s", w.Code, w.Body)
		}
	}
	post(`{"plays":[` + play("play-0001", 40) + `],"looks":[{"id":"look-0001","albumId":"al1","kind":"booklet","from":"cabinet","at":"` +
		end.Format(time.RFC3339) + `","seconds":12.5,"pages":4,"album":"Al","artist":"A"},{"id":"look-0002","albumId":"al1","kind":"nope","at":"` +
		end.Format(time.RFC3339) + `"}]}`)
	// sent again from the page closing, with more heard; then a stale copy
	post(`{"plays":[` + play("play-0001", 190) + `],"looks":[{"id":"look-0001","albumId":"al1","kind":"booklet","at":"` + end.Format(time.RFC3339) + `"}]}`)
	post(`{"plays":[` + play("play-0001", 10) + `]}`)
	// too short to keep, and listened longer than it played
	post(`{"plays":[` + play("play-0002", 0.5) + `,` + play("play-0003", 5000) + `]}`)

	var ps []store.Play
	s.db.Order("id").Find(&ps)
	if len(ps) != 2 {
		t.Fatalf("plays: %+v", ps)
	}
	p := ps[0]
	if p.Listened != 190 || !p.Counted || !p.Completed || p.Source != "cabinet" || p.UserKey != "admin" || p.Title != "T" || p.Track != 2 {
		t.Fatalf("play: %+v", p)
	}
	if ps[1].Listened > 4*60+5 {
		t.Fatalf("listened more than it played: %v", ps[1].Listened)
	}
	var looks []store.CaseLook
	s.db.Find(&looks)
	if len(looks) != 1 || looks[0].Pages != 4 || looks[0].Seconds != 12.5 {
		t.Fatalf("looks: %+v", looks)
	}

	// another person's play of the same id leaves it alone
	p2 := store.Play{ID: "play-0001", UserKey: "bob", Listened: 999, EndReason: "finished"}
	if err := store.SavePlay(s.db, &p2); err != nil {
		t.Fatal(err)
	}
	s.db.First(&p, "id = ?", "play-0001")
	if p.UserKey != "admin" || p.Listened != 190 {
		t.Fatalf("overwritten by another user: %+v", p)
	}
}

func TestSummarizeWholeAlbumsAndIDChanges(t *testing.T) {
	base := time.Date(2026, 12, 1, 22, 0, 0, 0, time.UTC)
	n := 0
	mk := func(album, song string, track int, at time.Duration, listened float64) store.Play {
		n++
		start := base.Add(at)
		return store.Play{
			ID: fmt.Sprint("p", n), StartedAt: start, EndedAt: start.Add(time.Duration(listened) * time.Second),
			SongID: song, AlbumID: album, Album: "Album " + album, AlbumArtist: "Band", Artist: "Band", Title: song,
			DiscNo: 1, Track: track, Duration: 200, Listened: listened, AlbumSongs: 3, Year: 1997, Genre: "Rock", Source: "cabinet",
			Counted: store.PlayCounts(listened, 200), Completed: store.PlayCompleted(listened, 200),
		}
	}
	plays := []store.Play{
		mk("a", "a1", 1, 0, 200),
		mk("x", "x1", 1, 4*time.Minute, 5), // a skip of another album does not break the run
		mk("a", "a2", 2, 5*time.Minute, 190),
		mk("a-old", "a3-old", 3, 9*time.Minute, 200), // the same album under its old id
		// a song of another album breaks the next run
		mk("a", "a1", 1, 20*time.Minute, 200),
		mk("b", "b1", 1, 24*time.Minute, 200),
		mk("a", "a2", 2, 28*time.Minute, 200),
		mk("a", "a3", 3, 32*time.Minute, 200),
		// an album that is gone is kept under its names
		mk("gone", "g1", 1, 40*time.Minute, 100),
	}
	keys := playKeys{
		albumTo: map[string]string{"a-old": "a"},
		songTo:  map[string]string{"a3-old": "a3"},
		live:    map[string]bool{"a": true, "b": true, "x": true},
		byName:  map[string]string{},
	}
	views := map[string]AlbumView{"a": {ID: "a", Name: "Album a", CoverURL: "/api/cover/a"}}
	looks := []store.CaseLook{
		{AlbumID: "a-old", Kind: store.LookPull, At: base}, {AlbumID: "a", Kind: store.LookBooklet, Pages: 6, Seconds: 30, At: base},
		{AlbumID: "b", Kind: store.LookOpen, At: base},
	}
	loc, _ := time.LoadLocation("Asia/Shanghai")
	res := summarize(plays, looks, keys, views, base.Add(-time.Hour), base.Add(time.Hour), loc)

	if res.Totals.WholeAlbums != 1 || len(res.Whole) != 1 || res.Whole[0].Album.ID != "a" || res.Whole[0].Whole != 1 {
		t.Fatalf("whole albums: %d %+v", res.Totals.WholeAlbums, res.Whole)
	}
	if res.Totals.Plays != 8 || res.Totals.Skips != 1 || res.Totals.Completed != 7 {
		t.Fatalf("totals: %+v", res.Totals)
	}
	if res.Albums[0].Album.ID != "a" || res.Albums[0].Plays != 6 || res.Albums[0].Album.CoverURL != "/api/cover/a" {
		t.Fatalf("top album: %+v", res.Albums[0])
	}
	var gone *albumStat
	for i := range res.Albums {
		if res.Albums[i].Album.Name == "Album gone" {
			gone = &res.Albums[i]
		}
	}
	if gone == nil || !gone.Gone || gone.Album.ID != "" {
		t.Fatalf("gone album: %+v", res.Albums)
	}
	// a3 under both ids is one song
	for _, so := range res.Songs {
		if so.Title == "a3" || so.Title == "a3-old" {
			if so.Plays != 2 || so.SongID != "a3" {
				t.Fatalf("song across ids: %+v", so)
			}
		}
	}
	if res.Totals.Songs != 5 || res.Totals.Artists != 1 || res.Artists[0].Plays != 8 {
		t.Fatalf("songs/artists: %+v %+v", res.Totals, res.Artists)
	}
	// 22:00 UTC is 06:00 the next day in Shanghai
	if len(res.Days) != 1 || res.Days[0].Key != "2026-12-02" || res.Hours[6].Plays != 8 || res.Weekdays[2].Plays != 8 {
		t.Fatalf("buckets: %+v %+v", res.Days, res.Hours[6])
	}
	if len(res.Decades) != 1 || res.Decades[0].Key != "1990" || res.Sources[0].Key != "cabinet" {
		t.Fatalf("decades/sources: %+v %+v", res.Decades, res.Sources)
	}
	if res.Looks.Pulls != 1 || res.Looks.Booklets != 1 || res.Looks.Pages != 6 || res.Looks.Opens != 1 || res.Looks.Albums != 2 ||
		res.Handled[0].Album.ID != "a" || res.Handled[0].Pulls != 1 {
		t.Fatalf("looks: %+v %+v", res.Looks, res.Handled)
	}
	if len(res.Recent) != 9 || res.Recent[0].Title != "g1" || res.Recent[len(res.Recent)-1].CoverURL != "/api/cover/a" {
		t.Fatalf("recent: %+v", res.Recent[0])
	}
	if _, err := json.Marshal(res); err != nil {
		t.Fatal(err)
	}
}

func TestLongestStreak(t *testing.T) {
	days := []statsBucket{{Key: "2026-01-01"}, {Key: "2026-01-02"}, {Key: "2026-01-04"}, {Key: "2026-01-05"}, {Key: "2026-01-06"}}
	if got := longestStreak(days); got != 3 {
		t.Fatalf("streak = %d", got)
	}
}

func TestStatsOverTheAPI(t *testing.T) {
	nd := &ndLibrary{
		albums: []subsonic.Album{
			{ID: "al1", Name: "Heard", Artist: "Band", ArtistID: "ar1", CoverArt: "c1", Created: "2020-01-01T00:00:00Z"},
			{ID: "al2", Name: "New", Artist: "Other", ArtistID: "ar2", Created: "2022-01-01T00:00:00Z"},
			{ID: "al3", Name: "Old", Artist: "Other", ArtistID: "ar2", Created: "2021-01-01T00:00:00Z"},
			{ID: "x", Name: "[Unknown Album]", Artist: "[Unknown Artist]", ArtistID: "ar3"},
		},
		songs: []subsonic.Song{{ID: "s1", AlbumID: "al1", Album: "Heard", Title: "One", Artist: "Band", Track: 1, Duration: 200, Year: 1997, Genre: "Rock"}},
	}
	_, h, root := withLibrary(t, nd, config.Config{})
	end := time.Now().UTC().Add(-time.Minute)
	root.want(204, "POST", "/api/stats/events", map[string]any{
		"plays": []map[string]any{{"id": "play-0001", "songId": "s1", "startedAt": end.Add(-200 * time.Second), "endedAt": end, "listened": 200,
			"endReason": "finished", "source": "cabinet", "title": "what the browser called it"}},
		"looks": []map[string]any{{"id": "look-0001", "albumId": "al3", "kind": "open", "at": end}},
	})

	get := func(b *browser, query string) (res statsResult) {
		t.Helper()
		w := b.do("GET", "/api/stats"+query, nil)
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &res) != nil {
			t.Fatalf("stats: %d %s", w.Code, w.Body)
		}
		return res
	}
	res := get(root, "?tz=Asia/Shanghai")
	if res.Totals.Plays != 1 || res.Totals.FirstPlay == nil || !res.From.Equal(*res.Totals.FirstPlay) || res.Looks.Opens != 1 {
		t.Fatalf("%+v %+v", res.Totals, res.Looks)
	}
	// the library's names win over the browser's
	if so := res.Songs[0]; so.Title != "One" || so.AlbumID != "al1" || so.CoverURL == "" || res.Decades[0].Key != "1990" {
		t.Errorf("song %+v", so)
	}
	if ar := res.Artists[0]; ar.ID != "ar1" || ar.Name != "Band" {
		t.Errorf("artist %+v", ar)
	}
	loc, _ := time.LoadLocation("Asia/Shanghai")
	if day := end.Add(-200 * time.Second).In(loc).Format(time.DateOnly); res.Days[0].Key != day {
		t.Errorf("day %s, want %s", res.Days[0].Key, day)
	}
	// ranges, in either form
	if res := get(root, fmt.Sprintf("?to=%d", end.Add(-time.Hour).Unix())); res.Totals.Plays != 0 || res.Totals.FirstPlay == nil {
		t.Errorf("before: %+v", res.Totals)
	}
	if res := get(root, "?from="+end.Add(-time.Hour).Format(time.RFC3339)); res.Totals.Plays != 1 {
		t.Errorf("since: %+v", res.Totals)
	}
	root.want(400, "GET", "/api/stats?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z", nil)

	// longest untouched first; Navidrome's stand-in for a missing album is none
	var dusty struct {
		Albums        []dustyAlbum
		Total, Played int
		Coverage      float64
	}
	w := root.do("GET", "/api/stats/dusty", nil)
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &dusty) != nil || len(dusty.Albums) != 3 {
		t.Fatalf("dusty: %d %s", w.Code, w.Body)
	}
	if a := dusty.Albums; a[0].Album.ID != "al3" || a[0].LastLooked == nil || a[1].Album.ID != "al2" || a[2].Album.ID != "al1" || a[2].Plays != 1 {
		t.Errorf("dusty: %s", w.Body)
	}
	if dusty.Total != 3 || dusty.Played != 1 || dusty.Coverage != 0.333 {
		t.Errorf("dusty: %+v", dusty)
	}
	if m := root.want(200, "GET", "/api/stats/dusty?limit=1", nil); len(m["albums"].([]any)) != 1 || m["total"] != 3.0 {
		t.Errorf("limited: %v", m)
	}

	// the history is each person's own
	root.want(201, "POST", "/api/users", map[string]string{"username": "bob", "password": "bob-pass", "role": "readonly"})
	if res := get(login(t, h, "bob", "bob-pass"), ""); res.Totals.Plays != 0 || res.Totals.FirstPlay != nil || res.Looks.Opens != 0 {
		t.Errorf("bob sees %+v", res.Totals)
	}
	// and does not need Navidrome
	nd.fail(subsonic.ErrCodeWrongCreds)
	if res := get(root, ""); res.Totals.Plays != 1 || res.Albums[0].Album.Name != "Heard" {
		t.Errorf("Navidrome away: %+v", res.Totals)
	}
}

func TestParseStatsTime(t *testing.T) {
	want := time.Date(2026, 5, 1, 12, 0, 0, 0, time.UTC)
	for _, v := range []string{"2026-05-01T12:00:00Z", "2026-05-01T20:00:00+08:00", fmt.Sprint(want.Unix()), fmt.Sprint(want.UnixMilli())} {
		if got, ok := parseStatsTime(v); !ok || !got.Equal(want) {
			t.Errorf("%s: %v %v", v, got, ok)
		}
	}
	for _, v := range []string{"", "yesterday", "2026-05-01"} {
		if got, ok := parseStatsTime(v); ok {
			t.Errorf("%q: %v", v, got)
		}
	}
	if statsLocation("") != time.UTC || statsLocation("Nowhere/Land") != time.UTC {
		t.Error("an unknown time zone is UTC")
	}
}
