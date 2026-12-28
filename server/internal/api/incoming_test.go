package api

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"go.senan.xyz/taglib"

	"liner/internal/musicbrainz"
	"liner/internal/store"
)

const incomingRelease = "11111111-2222-4333-8444-555555555555"

// incomingLiner has a MusicBrainz with one release of two discs.
func incomingLiner(t *testing.T) (*Server, http.Handler, *browser, string) {
	t.Helper()
	s, h, root, music, _, _ := importLiner(t)
	s.cfg.EnableReleaseLookup = true
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/release/"+incomingRelease) {
			w.WriteHeader(404)
			return
		}
		fmt.Fprintf(w, `{"id":%q,"title":"Night/Day","date":"2011-05-04","artist-credit":[{"name":"Band"}],
			"release-group":{"first-release-date":"2001-02-03"},
			"media":[{"position":1,"format":"CD","tracks":[{"position":1,"title":"Alpha"},{"position":2,"title":"Beta"}]},
			         {"position":2,"format":"CD","tracks":[{"position":1,"title":"Gamma"}]}]}`, incomingRelease)
	}))
	t.Cleanup(mb.Close)
	s.releases.API = mb.URL
	return s, h, root, music
}

func startIncoming(t *testing.T, root *browser, files map[string][]byte) string {
	t.Helper()
	id := root.want(201, "POST", "/api/import", nil)["id"].(string)
	for rel, data := range files {
		if w := uploadRaw(t, root, id, rel, data); w.Code != 204 {
			t.Fatalf("upload %s: %d %s", rel, w.Code, w.Body)
		}
	}
	return id
}

func musicFiles(t *testing.T, music string) (out []string) {
	t.Helper()
	filepath.Walk(music, func(p string, st os.FileInfo, err error) error {
		if err == nil && !st.IsDir() {
			rel, _ := filepath.Rel(music, p)
			out = append(out, filepath.ToSlash(rel))
		}
		return nil
	})
	slices.Sort(out)
	return out
}

func TestIncoming(t *testing.T) {
	s, h, root, music := incomingLiner(t)
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	login(t, h, "bob", "bob-pass").want(403, "GET", "/api/incoming", nil)

	album := root.want(201, "POST", "/api/incoming", gin.H{"releaseId": incomingRelease})
	if again := root.want(200, "POST", "/api/incoming", gin.H{"releaseId": incomingRelease}); again["id"] != album["id"] {
		t.Fatalf("made twice: %v", again)
	}
	root.want(400, "POST", "/api/incoming", gin.H{"releaseId": "x"})
	if got := root.want(200, "GET", "/api/incoming/1", nil); got["release"].(map[string]any)["title"] != "Night/Day" {
		t.Fatal(got)
	}

	id := startIncoming(t, root, map[string][]byte{
		"rip/CD1/01 whatever.mp3": taggedMP3(t, map[string][]string{"TITLE": {"Alpha"}, "ALBUM": {"Mine"}, "ARTIST": {"Band feat. X"}, "ARTISTS": {"Band", "X"}, "ORIGINALYEAR": {"2001"}, "DATE": {"2011"}}),
		"rip/CD1/01 whatever.lrc": []byte("[00:01.00]a"),
		"rip/CD1/track.mp3":       taggedMP3(t, map[string][]string{"TITLE": {"beta"}, "ALBUM": {"Mine"}}),
		"rip/CD2/01.mp3":          taggedMP3(t, nil),
		"rip/CD2/01.zh-CN.lrc":    []byte("[00:01.00]c"),
		"rip/bonus.mp3":           taggedMP3(t, map[string][]string{"TITLE": {"Something else"}}),
		"rip/bonus.lrc":           []byte("[00:01.00]x"),
		"rip/Scans/front.jpg":     []byte("jpg"),
	})
	m := root.want(200, "POST", "/api/import/"+id+"/match", gin.H{"album": 1})
	got := map[string]string{}
	for _, f := range m["files"].([]any) {
		f := f.(map[string]any)
		got[f["path"].(string)] = f["track"].(string)
	}
	if want := map[string]string{"rip/CD1/01 whatever.mp3": "1-1", "rip/CD1/track.mp3": "1-2", "rip/CD2/01.mp3": "2-1", "rip/bonus.mp3": ""}; !reflect.DeepEqual(got, want) {
		t.Fatalf("matched %v", got)
	}
	if have := m["files"].([]any)[0].(map[string]any)["tags"].(map[string]any); have["ORIGINALDATE"] != "2001" || have["ALBUM"] != "Mine" {
		t.Fatalf("tags %v", have)
	}

	a, b, c := "rip/CD1/01 whatever.mp3", "rip/CD1/track.mp3", "rip/CD2/01.mp3"
	root.want(400, "POST", "/api/import/"+id+"/fill", gin.H{"album": 1, "tracks": gin.H{a: "1-1", b: "1-1"}})
	root.want(400, "POST", "/api/import/"+id+"/fill", gin.H{"album": 1, "tracks": gin.H{a: "9-1"}})
	r := root.want(200, "POST", "/api/import/"+id+"/fill", gin.H{
		"album": 1, "tracks": gin.H{a: "1-1", b: "1-2", c: "2-1"},
		"replace": gin.H{a: []string{"ALBUM", "ARTIST"}, b: []string{"ALBUM"}},
	})
	if r["files"] != 3.0 || len(r["errors"].([]any)) != 0 {
		t.Fatal(r)
	}
	files := musicFiles(t, music)
	if len(files) != 6 {
		t.Fatalf("files %q", files)
	}
	dir := path0(files[0])
	want := []string{"1-01 Alpha.lrc", "1-01 Alpha.mp3", "1-02 beta.mp3", "2-01 Gamma.mp3", "2-01 Gamma.zh-CN.lrc", "Scans/front.jpg"}
	for i, f := range files {
		if strings.TrimPrefix(f, dir+"/") != want[i] {
			t.Errorf("%q, want %q", f, want[i])
		}
	}
	if !strings.HasPrefix(dir, "Band/Night") || !strings.HasSuffix(dir, "(2001)") {
		t.Errorf("folder %q", dir)
	}
	tags, err := taglib.ReadTags(filepath.Join(music, dir, "1-01 Alpha.mp3"))
	if err != nil {
		t.Fatal(err)
	}
	for k, v := range map[string]string{"ALBUM": "Night/Day", "ARTIST": "Band", "ALBUMARTIST": "Band", "DATE": "2011-05-04", "RELEASEDATE": "2011-05-04", "TRACKNUMBER": "1", "DISCNUMBER": "1", "MUSICBRAINZ_ALBUMID": incomingRelease, "ARTISTS": ""} {
		if got := firstTag(tags, k); got != v {
			t.Errorf("%s = %q, want %q", k, got, v)
		}
	}
	// what was not to be replaced stays
	tags, _ = taglib.ReadTags(filepath.Join(music, dir, "1-02 beta.mp3"))
	if firstTag(tags, "TITLE") != "beta" || firstTag(tags, "ARTIST") != "Band" {
		t.Errorf("%v", tags)
	}

	// it waits for the library, and is linked then
	s.settleIncoming()
	if n := len(root.want(200, "GET", "/api/incoming", nil)["albums"].([]any)); n != 1 {
		t.Fatalf("%d albums wait", n)
	}
	s.db.Create(&store.AlbumRef{AlbumID: "new", Name: "Night/Day", MusicBrainzID: strings.ToUpper(incomingRelease)})
	s.settleIncoming()
	if n := len(root.want(200, "GET", "/api/incoming", nil)["albums"].([]any)); n != 0 {
		t.Fatalf("%d albums wait", n)
	}
	var meta store.AlbumMeta
	s.db.First(&meta, "album_id = ?", "new")
	if meta.ReleaseID != incomingRelease || meta.Copy != nil {
		t.Errorf("%+v", meta)
	}
}

// path0 is the album's folder of "Artist/Album/…".
func path0(f string) string { return strings.Join(strings.SplitN(f, "/", 3)[:2], "/") }

// With a CUE sheet the names it refers to stay.
func TestIncomingKeepsNamesForCue(t *testing.T) {
	_, _, root, music := incomingLiner(t)
	root.want(201, "POST", "/api/incoming", gin.H{"releaseId": incomingRelease})
	id := startIncoming(t, root, map[string][]byte{"rip/1. alpha.mp3": taggedMP3(t, nil), "rip/disc.cue": []byte("FILE")})
	root.want(200, "POST", "/api/import/"+id+"/fill", gin.H{"album": 1, "tracks": gin.H{"rip/1. alpha.mp3": "1-1"}})
	files := musicFiles(t, music)
	if len(files) != 2 || !strings.HasSuffix(files[0], "/1. alpha.mp3") || !strings.HasSuffix(files[1], "/disc.cue") {
		t.Errorf("%q", files)
	}
}

func TestIncomingOfWanted(t *testing.T) {
	s, _, root, _ := incomingLiner(t)
	s.cfg.EnableCollection = true
	now := time.Now()
	wanted := func(owned bool) {
		s.db.Where("1 = 1").Delete(&store.Wish{})
		s.db.Create(&store.Wish{ReleaseID: incomingRelease, Title: "w", Note: "first press", UploadedAt: &now, Owned: owned})
	}
	s.db.Create(&store.AlbumRef{AlbumID: "new", MusicBrainzID: incomingRelease})
	count := func() int { return len(root.want(200, "GET", "/api/wishes", nil)["wishes"].([]any)) }

	// only its music came: the record is still wanted
	wanted(false)
	s.settleIncoming()
	if count() != 1 {
		t.Error("gone from the list")
	}
	wanted(true)
	s.settleIncoming()
	var meta store.AlbumMeta
	s.db.First(&meta, "album_id = ?", "new")
	if count() != 0 || meta.Copy == nil || meta.Copy.Note != "first press" {
		t.Errorf("%+v", meta)
	}

	// an album that waits is not among those wanted, until it is put there
	root.want(201, "POST", "/api/incoming", gin.H{"releaseId": incomingRelease})
	if count() != 0 {
		t.Error("wanted")
	}
	root.want(201, "POST", "/api/wishes", gin.H{"releaseId": incomingRelease})
	if count() != 1 {
		t.Error("not wanted")
	}
	root.want(409, "POST", "/api/wishes", gin.H{"releaseId": incomingRelease})
}

func TestMatchTracks(t *testing.T) {
	r := &musicbrainz.Release{Media: []musicbrainz.Media{{No: 1, Tracks: []musicbrainz.Track{
		{No: 1, Title: "Song", Length: 200}, {No: 2, Title: "Other", Length: 250}, {No: 3, Title: "Song (Instrumental)", Length: 200}, {No: 4, Title: "Last", Length: 300},
	}}}}
	song := func(name string, length float64, title string) stageSong {
		so := stageSong{stageFile: stageFile{rel: name, name: name}, length: length}
		if title != "" {
			so.tags = map[string][]string{"TITLE": {title}}
		}
		return so
	}
	for _, c := range []struct {
		songs []stageSong
		want  []string
	}{
		{[]stageSong{song("01.flac", 200, ""), song("02.flac", 251, ""), song("03.flac", 200, ""), song("04.flac", 300, "")}, []string{"1-1", "1-2", "1-3", "1-4"}},
		// the exact title comes first
		{[]stageSong{song("b.flac", 200, "Song (Instrumental)"), song("a.flac", 200, "Song")}, []string{"1-3", "1-1"}},
		// by length alone where only one fits
		{[]stageSong{song("x.flac", 299, ""), song("y.flac", 200, "")}, []string{"1-4", ""}},
		// the number fits, the length does not at all
		{[]stageSong{song("02.flac", 90, "")}, []string{""}},
		{[]stageSong{song("1-04 Last.flac", 0, ""), song("4. zzz.flac", 0, "")}, []string{"1-4", ""}},
	} {
		if got := matchTracks(c.songs, r); !slices.Equal(got, c.want) {
			t.Errorf("%v, want %v", got, c.want)
		}
	}
}
