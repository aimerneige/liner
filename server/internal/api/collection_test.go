package api

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestOwnedCopies(t *testing.T) {
	s, h, admin := newLiner(t, openTestDB(t), config.Config{EnableCollection: true})
	s.navidrome.Store(&subsonic.Creds{Base: datesNavidrome(t).URL, User: "nd"})
	list := func(query string) string {
		t.Helper()
		var v struct{ Albums []AlbumView }
		if err := json.Unmarshal(admin.do("GET", "/api/albums?"+query, nil).Body.Bytes(), &v); err != nil {
			t.Fatal(err)
		}
		var ids []string
		for _, a := range v.Albums {
			ids = append(ids, a.ID)
		}
		return strings.Join(ids, " ")
	}
	admin.want(200, "PUT", "/api/albums/day/copy", gin.H{"purchased": "2020.5.1", "price": "3300,50", "currency": "jpy", "shop": " Disk Union "})
	admin.want(200, "PUT", "/api/albums/late/copy", gin.H{"purchased": "2018"})
	admin.want(200, "PUT", "/api/albums/none/copy", gin.H{}) // owned, nothing more known
	for query, want := range map[string]string{
		"type=byPurchase":                               "day late year none",
		"type=byPurchase&order=asc":                     "late day year none",
		"type=byPurchase&owned=true":                    "day late none",
		"owned=true":                                    "day none late",
		"owned=true&size=2&offset=2":                    "late",
		"type=alphabeticalByName&order=desc&owned=true": "late none day",
		"type=byYear&owned=true&order=asc":              "day late none",
	} {
		if got := list(query); got != want {
			t.Errorf("%s: %q, want %q", query, got, want)
		}
	}
	if got := list("type=random&owned=true"); len(strings.Fields(got)) != 3 {
		t.Errorf("random: %s", got)
	}
	for body, code := range map[string]string{
		`{"purchased":"2020-13"}`: "badPurchaseDate", `{"price":"much"}`: "badPrice", `{"price":"1","currency":"yen!"}`: "badPrice",
	} {
		if w := admin.do("PUT", "/api/albums/day/copy", json.RawMessage(body)); w.Code != 400 || !strings.Contains(w.Body.String(), code) {
			t.Errorf("%s: %d %s", body, w.Code, w.Body)
		}
	}

	// other edits keep it; readers learn that the disc is there, no more
	admin.want(200, "PUT", "/api/albums/day/meta", gin.H{"notes": "n"})
	body := admin.do("GET", "/api/albums/day", nil).Body.String()
	if !strings.Contains(body, `"copy":{"purchased":"2020-05-01","price":"3300.50","currency":"JPY","shop":"Disk Union"}`) {
		t.Error(body)
	}
	admin.want(201, "POST", "/api/users", gin.H{"username": "reader", "password": "password-1", "role": "readonly"})
	reader := login(t, h, "reader", "password-1")
	body = reader.do("GET", "/api/albums/day", nil).Body.String()
	if !strings.Contains(body, `"owned":true`) || strings.Contains(body, "3300") || strings.Contains(body, "Disk Union") {
		t.Error(body)
	}
	reader.want(403, "PUT", "/api/albums/day/copy", gin.H{})

	admin.want(204, "DELETE", "/api/albums/day/copy", nil)
	if got := list("owned=true"); got != "none late" {
		t.Error(got)
	}
}

func TestWishes(t *testing.T) {
	s, h, admin := newLiner(t, openTestDB(t), config.Config{EnableCollection: true})
	s.navidrome.Store(&subsonic.Creds{Base: datesNavidrome(t).URL, User: "nd"})
	const release = "11111111-2222-3333-4444-555555555555"
	w := admin.do("POST", "/api/wishes", gin.H{"title": "Wanted", "artist": "Someone", "note": "first press"})
	var wish store.Wish
	if json.Unmarshal(w.Body.Bytes(), &wish); w.Code != 201 || wish.ID == 0 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := admin.do("POST", "/api/wishes", gin.H{"title": " "}); w.Code != 400 || !strings.Contains(w.Body.String(), "wishTitle") {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	admin.want(200, "PUT", "/api/wishes/1", gin.H{"title": "Wanted!", "artist": "Someone", "note": "first press"})
	s.db.Model(&wish).Update("release_id", release)

	admin.want(201, "POST", "/api/users", gin.H{"username": "reader", "password": "password-1", "role": "readonly"})
	reader := login(t, h, "reader", "password-1")
	if body := reader.do("GET", "/api/wishes", nil).Body.String(); !strings.Contains(body, "Wanted!") || strings.Contains(body, "first press") {
		t.Error(body)
	}
	reader.want(403, "POST", "/api/wishes", gin.H{"title": "x"})

	// what is known of the album's disc already stays
	admin.want(200, "PUT", "/api/albums/late/copy", gin.H{"shop": "here"})
	admin.want(404, "POST", "/api/wishes/99/bought", gin.H{"albumId": "late"})
	admin.want(200, "POST", "/api/wishes/1/bought", gin.H{"albumId": "late", "copy": gin.H{"shop": "there", "purchased": "2026-12-28"}})
	var m store.AlbumMeta
	s.db.First(&m, "album_id = ?", "late")
	if m.ReleaseID != release || m.Copy == nil || *m.Copy != (store.OwnedCopy{Shop: "here", Purchased: "2026-12-28", Note: "first press"}) {
		t.Errorf("%+v %+v", m, m.Copy)
	}
	if body := admin.do("GET", "/api/wishes", nil).Body.String(); body != `{"wishes":[]}` {
		t.Error(body)
	}
}

func TestCopyIsExported(t *testing.T) {
	s, root, _, _ := wbLiner(t)
	s.cfg.EnableCollection = true
	root.want(200, "PUT", "/api/albums/a1/copy", gin.H{"shop": "Tower", "price": "10", "currency": "EUR"})
	s.cfg.EnableCollection = false // hidden, but not left out
	p, err := s.albumPackage(context.Background(), "a1", nil)
	if err != nil {
		t.Fatal(err)
	}
	if c := s.linerDocument(p).Album.Copy; c == nil || c.Shop != "Tower" || c.Currency != "EUR" {
		t.Errorf("%+v", c)
	}
}

// Turned off, nothing is told of the discs and nothing is lost.
func TestCollectionOff(t *testing.T) {
	s, _, admin := newLiner(t, openTestDB(t), config.Config{EnableCollection: true})
	s.navidrome.Store(&subsonic.Creds{Base: datesNavidrome(t).URL, User: "nd"})
	admin.want(200, "PUT", "/api/albums/day/copy", gin.H{"shop": "Disk Union"})
	admin.want(201, "POST", "/api/wishes", gin.H{"title": "Wanted"})
	owned := func(path string) bool {
		return strings.Contains(admin.do("GET", path, nil).Body.String(), `"owned":true`)
	}

	admin.want(200, "PUT", "/api/settings/switch/collection", gin.H{"value": false})
	if body := admin.do("GET", "/api/auth/me", nil).Body.String(); !strings.Contains(body, `"collection":false`) {
		t.Error(body)
	}
	if body := admin.do("GET", "/api/albums/day", nil).Body.String(); strings.Contains(body, "Disk Union") || strings.Contains(body, `"owned"`) {
		t.Error(body)
	}
	if owned("/api/albums") {
		t.Error("the list tells of the disc")
	}
	for _, r := range [][2]string{{"GET", "/api/wishes"}, {"POST", "/api/wishes"}, {"PUT", "/api/albums/day/copy"}, {"DELETE", "/api/albums/day/copy"}} {
		if w := admin.do(r[0], r[1], gin.H{}); w.Code != 501 || !strings.Contains(w.Body.String(), "collectionOff") {
			t.Errorf("%v: %d %s", r, w.Code, w.Body)
		}
	}

	admin.want(200, "PUT", "/api/settings/switch/collection", gin.H{"value": nil})
	if body := admin.do("GET", "/api/albums/day", nil).Body.String(); !strings.Contains(body, "Disk Union") || !owned("/api/albums") {
		t.Error(body)
	}
	if body := admin.do("GET", "/api/wishes", nil).Body.String(); !strings.Contains(body, "Wanted") {
		t.Error(body)
	}
}
