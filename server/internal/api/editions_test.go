package api

import (
	"context"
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

// editionsNavidrome has a CD and a hi-res download under one album, and another album.
type editionsNavidrome struct {
	songs []subsonic.Song
	scan  int
	asked []string
}

func (n *editionsNavidrome) albums() []subsonic.Album {
	var out []subsonic.Album
	at := map[string]int{}
	for _, so := range n.songs {
		i, ok := at[so.AlbumID]
		if !ok {
			i = len(out)
			at[so.AlbumID] = i
			out = append(out, subsonic.Album{ID: so.AlbumID, Name: so.Album, Artist: "Band", ArtistID: "ar", CoverArt: "al-" + so.AlbumID})
		}
		out[i].SongCount++
		out[i].Duration += so.Duration
	}
	return out
}

func (n *editionsNavidrome) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	n.asked = append(n.asked, r.URL.Path+" "+q.Get("id"))
	reply := gin.H{"status": "ok"}
	missing := gin.H{"status": "failed", "error": gin.H{"code": subsonic.ErrCodeNotFound}}
	page := func(total int, sizeKey, offKey string) (int, int) {
		off, _ := strconv.Atoi(q.Get(offKey))
		size, _ := strconv.Atoi(q.Get(sizeKey))
		return min(off, total), min(off+size, total)
	}
	switch strings.TrimPrefix(r.URL.Path, "/rest/") {
	case "getScanStatus":
		reply["scanStatus"] = subsonic.ScanStatus{LastScan: strconv.Itoa(n.scan)}
	case "getAlbumList2":
		all := n.albums()
		a, b := page(len(all), "size", "offset")
		reply["albumList2"] = gin.H{"album": all[a:b]}
	case "search3":
		a, b := page(len(n.songs), "songCount", "songOffset")
		reply["searchResult3"] = gin.H{"song": n.songs[a:b], "album": n.albums()}
	case "getArtists":
		reply["artists"] = gin.H{}
	case "getArtist":
		reply["artist"] = subsonic.Artist{ID: "ar", Name: "Band", Album: n.albums()}
	case "getAlbum":
		reply = missing
		for _, a := range n.albums() {
			if a.ID == q.Get("id") {
				for _, so := range n.songs {
					if so.AlbumID == a.ID {
						a.Song = append(a.Song, so)
					}
				}
				reply = gin.H{"status": "ok", "album": a}
			}
		}
	case "getSong":
		reply = missing
		for _, so := range n.songs {
			if so.ID == q.Get("id") {
				reply = gin.H{"status": "ok", "song": so}
			}
		}
	}
	_ = json.NewEncoder(w).Encode(gin.H{"subsonic-response": reply})
}

func newEditionsNavidrome(root string) *editionsNavidrome {
	n := &editionsNavidrome{}
	for i, f := range []struct {
		folder string
		bits   int
	}{{"cd", 16}, {"hires", 24}} {
		for track := 1; track <= 2; track++ {
			id := f.folder + strconv.Itoa(track)
			n.songs = append(n.songs, subsonic.Song{ID: id, AlbumID: "al", Album: "Band", Title: "Song " + strconv.Itoa(track), Track: track, DiscNumber: 1,
				Duration: 100 + i, Path: root + f.folder + "/" + strconv.Itoa(track) + ".flac", Suffix: "flac", BitDepth: f.bits, SamplingRate: 48000, CoverArt: "mf-" + id})
		}
	}
	n.songs = append(n.songs, subsonic.Song{ID: "x", AlbumID: "zz", Album: "Other", Title: "X", Track: 1, Path: root + "other/1.flac"})
	return n
}

func editionsLiner(t *testing.T, n *editionsNavidrome) (*Server, *browser) {
	t.Helper()
	srv := httptest.NewServer(n)
	t.Cleanup(srv.Close)
	s, _, root := newLiner(t, openTestDB(t), config.Config{})
	s.navidrome.Store(&subsonic.Creds{Base: srv.URL, User: "nd"})
	return s, root
}

// split labels the hi-res songs and returns the new album's id.
func split(t *testing.T, b *browser) string {
	t.Helper()
	m := b.want(200, "PUT", "/api/albums/al/editions", gin.H{"main": "CD", "editions": []gin.H{{"label": "24bit", "songs": []string{"hires1", "hires2"}}}})
	for _, g := range m["groups"].([]any) {
		if g := g.(map[string]any); g["label"] == "24bit" {
			return g["album"].(string)
		}
	}
	t.Fatalf("no new edition: %v", m)
	return ""
}

func albumIDs(m map[string]any) string {
	var ids []string
	for _, a := range m["albums"].([]any) {
		ids = append(ids, a.(map[string]any)["id"].(string))
	}
	return strings.Join(ids, " ")
}

func trackIDs(m map[string]any) string {
	var ids []string
	for _, d := range m["discs"].([]any) {
		for _, so := range d.(map[string]any)["tracks"].([]any) {
			ids = append(ids, so.(map[string]any)["id"].(string))
		}
	}
	return strings.Join(ids, " ")
}

func TestEditionsSplitAnAlbum(t *testing.T) {
	n := newEditionsNavidrome("/music/")
	s, root := editionsLiner(t, n)
	s.db.Create(&store.AlbumMeta{AlbumID: "al", Notes: "about the CD"})

	m := root.want(200, "GET", "/api/albums/al/editions", nil)
	if g := m["groups"].([]any); m["split"] != false || len(g) != 2 || g[1].(map[string]any)["folder"] != "hires" || g[1].(map[string]any)["format"] != "FLAC 24bit/48kHz" {
		t.Fatalf("before: %v", m)
	}
	id := split(t, root)

	cd, hires := root.want(200, "GET", "/api/albums/al", nil), root.want(200, "GET", "/api/albums/"+id, nil)
	if trackIDs(cd) != "cd1 cd2" || cd["edition"] != "CD" || cd["notes"] != "about the CD" || cd["songCount"] != 2.0 || cd["duration"] != 200.0 {
		t.Errorf("CD: %v", cd)
	}
	if trackIDs(hires) != "hires1 hires2" || hires["edition"] != "24bit" || hires["notes"] != "" || hires["duration"] != 202.0 || hires["coverUrl"] != "/api/cover/mf-hires1" {
		t.Errorf("hi-res: %v", hires)
	}
	if so := root.want(200, "GET", "/api/songs/hires1", nil); so["albumId"] != id {
		t.Errorf("song: %v", so["albumId"])
	}
	// every page of the list, whatever its size
	if got := albumIDs(root.want(200, "GET", "/api/albums?size=2", nil)) + " | " + albumIDs(root.want(200, "GET", "/api/albums?size=2&offset=2", nil)); got != "al "+id+" | zz" {
		t.Errorf("list: %s", got)
	}
	if got := albumIDs(root.want(200, "GET", "/api/albums?order=desc", nil)); got != "zz "+id+" al" {
		t.Errorf("reversed: %s", got)
	}
	if got := albumIDs(root.want(200, "GET", "/api/search?q=band", nil)); got != "al "+id+" zz" {
		t.Errorf("search: %s", got)
	}
	// Navidrome is only ever asked for ids it knows
	root.want(204, "POST", "/api/star", gin.H{"id": id, "on": true})
	root.do("GET", "/api/cover/"+id, nil)
	for _, a := range n.asked {
		if strings.Contains(a, "~") {
			t.Errorf("Navidrome was asked %s", a)
		}
	}
	// plays from before the split
	k := s.loadPlayKeys()
	if got := k.album(&store.Play{SongID: "hires1", AlbumID: "al"}); got != id {
		t.Errorf("play counted for %s", got)
	}
	// renamed, it stays the same album
	root.want(200, "PUT", "/api/albums/"+id+"/editions", gin.H{"main": "CD", "editions": []gin.H{{"id": id, "label": "Hi-res", "songs": []string{"hires1", "hires2"}}}})
	if a := root.want(200, "GET", "/api/albums/"+id, nil); a["edition"] != "Hi-res" {
		t.Errorf("renamed: %v", a["edition"])
	}
	// and taken back
	if m := root.want(200, "PUT", "/api/albums/"+id+"/editions", gin.H{"editions": []gin.H{}}); m["split"] != false || m["base"] != "al" {
		t.Errorf("merged: %v", m)
	}
	root.want(404, "GET", "/api/albums/"+id, nil)
	if a := root.want(200, "GET", "/api/albums/al", nil); a["songCount"] != 4.0 && len(strings.Fields(trackIDs(a))) != 4 || a["edition"] != nil {
		t.Errorf("merged: %v", a)
	}
	if again := split(t, root); again != id {
		t.Errorf("split again as %s, was %s", again, id)
	}
}

func TestEditionsAreChecked(t *testing.T) {
	_, root := editionsLiner(t, newEditionsNavidrome("/music/"))
	for _, body := range []gin.H{
		{"editions": []gin.H{{"label": " ", "songs": []string{"cd1"}}}},
		{"main": "cd", "editions": []gin.H{{"label": "CD", "songs": []string{"cd1"}}}},
		{"editions": []gin.H{{"label": "a", "songs": []string{}}}},
		{"editions": []gin.H{{"label": "a", "songs": []string{"x"}}}},
		{"editions": []gin.H{{"label": "a", "songs": []string{"cd1"}}, {"label": "b", "songs": []string{"cd1"}}}},
		{"editions": []gin.H{{"label": "a", "songs": []string{"cd1", "cd2", "hires1", "hires2"}}}},
		{"editions": []gin.H{{"id": "zz", "label": "a", "songs": []string{"cd1"}}}},
	} {
		if m := root.want(400, "PUT", "/api/albums/al/editions", body); m["code"] != "badEditions" {
			t.Errorf("%v: %v", body, m)
		}
	}
}

func TestEditionsFollowNavidrome(t *testing.T) {
	n := newEditionsNavidrome("/music/")
	s, root := editionsLiner(t, n)
	sync := func() {
		t.Helper()
		n.scan++
		if err := s.trySyncLibrary(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	sync()
	id := split(t, root)
	s.db.Create(&store.AlbumMeta{AlbumID: "al", Notes: "CD"})
	s.db.Create(&store.AlbumMeta{AlbumID: id, Notes: "hi-res"})
	sync()
	var ref store.SongRef
	if s.db.First(&ref, "song_id = ?", "hires1"); ref.AlbumID != id {
		t.Fatalf("ref: %+v", ref)
	}
	check := func(when, main string, want string) {
		t.Helper()
		a, b := root.want(200, "GET", "/api/albums/"+main, nil), root.want(200, "GET", "/api/albums/"+id, nil)
		if a["notes"] != "CD" || b["notes"] != "hi-res" || trackIDs(a) != "cd1 cd2" || trackIDs(b) != want || a["edition"] != "CD" {
			t.Errorf("%s: %v %v %v / %v %v", when, a["notes"], trackIDs(a), a["edition"], b["notes"], trackIDs(b))
		}
	}
	// retagged files get new song ids
	n.songs[2].ID = "new1"
	sync()
	check("new song id", "al", "new1 hires2")
	// moved by hand, the ids stay
	n.songs[3].Path = "/music/elsewhere/2.flac"
	sync()
	n.songs[3].ID = "new2"
	sync()
	check("moved, then retagged", "al", "new1 new2")
	// the album is called something else
	for i := range 4 {
		n.songs[i].AlbumID, n.songs[i].Album = "al2", "Band!"
	}
	sync()
	check("renamed album", "al2", "new1 new2")
	// the CD's files are deleted
	n.songs = n.songs[2:]
	sync()
	root.want(404, "GET", "/api/albums/al2", nil)
	if a := root.want(200, "GET", "/api/albums/"+id, nil); a["notes"] != "hi-res" {
		t.Errorf("alone: %v", a)
	}
}

// Without real paths both editions have the same made-up ones.
func TestEditionsWithoutRealPaths(t *testing.T) {
	n := newEditionsNavidrome("Band/")
	for i := range 4 {
		n.songs[i].Path = "Band/Band/0" + strconv.Itoa(n.songs[i].Track) + ".flac"
	}
	s, root := editionsLiner(t, n)
	if g := root.want(200, "GET", "/api/albums/al/editions", nil)["groups"].([]any); len(g) != 2 {
		t.Fatalf("groups: %v", g)
	}
	id := split(t, root)
	if a := root.want(200, "GET", "/api/albums/"+id, nil); trackIDs(a) != "hires1 hires2" {
		t.Errorf("%v", trackIDs(a))
	}
	var paths int64
	if s.db.Model(&store.SongEdition{}).Where("path <> ''").Count(&paths); paths != 0 {
		t.Errorf("%d made-up paths kept", paths)
	}
}
