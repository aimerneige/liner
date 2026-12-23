package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/tagfile"
)

// tagLiner is a Liner with a music folder holding Album/01.flac, connected to
// a Navidrome that counts scans.
func tagLiner(t *testing.T) (http.Handler, *browser, string, *atomic.Int32) {
	t.Helper()
	scans := new(atomic.Int32)
	nd := fakeAccounts(t, map[string]account{"nd": {pass: "x", admin: true}})
	accounts := nd.Config.Handler
	scanner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/startScan") {
			scans.Add(1)
			w.Write([]byte(`{"subsonic-response":{"status":"ok","scanStatus":{"scanning":true}}}`))
			return
		}
		if strings.HasSuffix(r.URL.Path, "/getAlbum") {
			// Navidrome's music folder is mounted somewhere else than Liner's
			songs := `[{"id":"s1","title":"One","path":"/navidrome/music/Album/01.flac"},{"id":"s2","title":"Two","path":"/navidrome/music/Album/02.flac"}]`
			switch r.URL.Query().Get("id") {
			case "gone":
				songs = `[{"id":"s3","title":"Three","path":"/navidrome/music/Elsewhere/03.flac"}]`
			case "madeUp": // "Report Real Path" is off
				songs = `[{"id":"s1","title":"One","path":"Artist/Album/01 - One.flac"}]`
			}
			w.Write([]byte(`{"subsonic-response":{"status":"ok","album":{"id":"a1","name":"Album","song":` + songs + `}}}`))
			return
		}
		if strings.HasSuffix(r.URL.Path, "/search3") {
			w.Write([]byte(`{"subsonic-response":{"status":"ok","searchResult3":{"song":[{"id":"s1","path":"/navidrome/music/Album/01.flac"}]}}}`))
			return
		}
		accounts.ServeHTTP(w, r)
	})
	nd.Config.Handler = scanner

	music := t.TempDir()
	os.MkdirAll(filepath.Join(music, "Album"), 0o755)
	src, err := os.ReadFile("../tagfile/testdata/eg.flac")
	if err != nil {
		t.Fatal(err)
	}
	os.WriteFile(filepath.Join(music, "Album", "01.flac"), src, 0o644)
	_, h, root := newLiner(t, openTestDB(t), config.Config{
		MusicDir: music, DataDir: t.TempDir(),
		NavidromeURL: nd.URL, NavidromeUser: "nd", NavidromePassword: "x",
	})
	return h, root, music, scans
}

func tagsOf(t *testing.T, b *browser, folder, name string) map[string]any {
	t.Helper()
	m := b.want(200, "GET", "/api/tags/dir?path="+folder, nil)
	for _, f := range m["files"].([]any) {
		f := f.(map[string]any)
		if f["name"] == name {
			return f["tags"].(map[string]any)
		}
	}
	t.Fatalf("%s not in %s", name, folder)
	return nil
}

func TestTagEditorOffWithoutMusicFolder(t *testing.T) {
	_, _, root := newLiner(t, openTestDB(t), config.Config{})
	if m := root.want(200, "GET", "/api/tags/status", nil); m["configured"] != false || m["ready"] != false {
		t.Fatalf("status = %v", m)
	}
	if m := root.want(503, "GET", "/api/tags/dir", nil); m["code"] != "tagsOff" {
		t.Fatalf("dir = %v", m)
	}

	_, _, root = newLiner(t, openTestDB(t), config.Config{MusicDir: filepath.Join(t.TempDir(), "none"), DataDir: t.TempDir()})
	if m := root.want(200, "GET", "/api/tags/status", nil); m["configured"] != true || m["ready"] != false || m["problem"] != "musicDirMissing" {
		t.Fatalf("status = %v", m)
	}
}

func TestTagEditorIsForAdministrators(t *testing.T) {
	h, root, _, _ := tagLiner(t)
	if m := root.want(200, "GET", "/api/tags/status", nil); m["ready"] != true || m["writable"] != true {
		t.Fatalf("status = %v", m)
	}
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	bob.want(403, "GET", "/api/tags/status", nil)
	bob.want(403, "GET", "/api/tags/dir?path=Album", nil)
	bob.want(403, "POST", "/api/tags/save", gin.H{"changes": []gin.H{{"path": "Album/01.flac", "tags": gin.H{"TITLE": []string{"x"}}}}})
	(&browser{t: t, h: h}).want(401, "GET", "/api/tags/dir", nil)
}

func TestTagSaveUndo(t *testing.T) {
	_, root, _, scans := tagLiner(t)
	orig := tagsOf(t, root, "Album", "01.flac")["TITLE"]

	m := root.want(200, "POST", "/api/tags/save", gin.H{"folder": "Album", "changes": []gin.H{
		{"path": "Album/01.flac", "tags": gin.H{"TITLE": []string{"遠い空"}, "COMPILATION": []string{"1"}}},
		{"path": "Album/missing.flac", "tags": gin.H{"TITLE": []string{"x"}}},
	}})
	errs := m["errors"].([]any)
	if len(m["files"].([]any)) != 1 || len(errs) != 1 || errs[0].(map[string]any)["code"] != "notFound" {
		t.Fatalf("save = %v", m)
	}
	id := m["history"].(string)
	if tags := tagsOf(t, root, "Album", "01.flac"); tags["TITLE"].([]any)[0] != "遠い空" {
		t.Fatalf("after save = %v", tags)
	}
	for range 100 {
		if scans.Load() > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if scans.Load() != 1 {
		t.Errorf("navidrome scans = %d", scans.Load())
	}
	h := root.want(200, "GET", "/api/tags/history?folder=Album", nil)
	if e := h["entries"].([]any); len(e) != 1 || e[0].(map[string]any)["user"] != "root" {
		t.Fatalf("history = %v", h)
	}
	entry := root.want(200, "GET", "/api/tags/history/"+id, nil)
	if len(entry["files"].([]any)) != 1 {
		t.Fatalf("entry = %v", entry)
	}

	root.want(200, "POST", "/api/tags/history/"+id+"/undo", nil)
	tags := tagsOf(t, root, "Album", "01.flac")
	if !equalTags(tags["TITLE"], orig) || tags["COMPILATION"] != nil {
		t.Fatalf("after undo = %v", tags)
	}
	if m := root.want(409, "POST", "/api/tags/history/"+id+"/undo", nil); m["code"] != "alreadyUndone" {
		t.Fatalf("second undo = %v", m)
	}
	root.want(404, "GET", "/api/tags/history/../../etc", nil)
}

func TestTagUndoConflict(t *testing.T) {
	_, root, _, _ := tagLiner(t)
	save := func(title string) string {
		m := root.want(200, "POST", "/api/tags/save", gin.H{"folder": "Album", "changes": []gin.H{
			{"path": "Album/01.flac", "tags": gin.H{"TITLE": []string{title}}}}})
		return m["history"].(string)
	}
	id := save("one")
	save("two")
	m := root.want(409, "POST", "/api/tags/history/"+id+"/undo", nil)
	if m["code"] != "undoConflict" || len(m["conflicts"].([]any)) != 1 {
		t.Fatalf("undo = %v", m)
	}
	root.want(200, "POST", "/api/tags/history/"+id+"/undo?force=1", nil)
}

func TestTagPathsStayInTheMusicFolder(t *testing.T) {
	_, root, music, _ := tagLiner(t)
	outside := t.TempDir()
	src, _ := os.ReadFile("../tagfile/testdata/eg.flac")
	os.WriteFile(filepath.Join(outside, "secret.flac"), src, 0o644)
	os.Symlink(filepath.Join(outside, "secret.flac"), filepath.Join(music, "link.flac"))
	root.want(200, "GET", "/api/tags/dir?path=../..", nil) // cleaned to the root
	m := root.want(200, "POST", "/api/tags/save", gin.H{"changes": []gin.H{
		{"path": "link.flac", "tags": gin.H{"TITLE": []string{"x"}}},
		{"path": "../secret.flac", "tags": gin.H{"TITLE": []string{"x"}}}}})
	errs := m["errors"].([]any)
	if len(errs) != 2 || errs[0].(map[string]any)["code"] != "pathOutside" || errs[1].(map[string]any)["code"] != "notFound" {
		t.Fatalf("save outside = %v", m)
	}
	root.want(400, "GET", "/api/tags/image?path=Album", nil)
}

func TestTagEncoding(t *testing.T) {
	_, root, _, _ := tagLiner(t)
	m := root.want(200, "POST", "/api/tags/encoding", gin.H{"texts": []string{"ªÎªÖªÊª¬", "ok"}})
	best := m["results"].([]any)[0].(map[string]any)
	if best["id"] != "cp949" || best["texts"].([]any)[0] != "のぶなが" {
		t.Fatalf("encoding = %v", best)
	}
	if m := root.want(200, "GET", "/api/tags/folders?q=alb", nil); len(m["folders"].([]any)) != 1 {
		t.Fatalf("folders = %v", m)
	}
}

func TestTagAlbumFolder(t *testing.T) {
	h, root, _, _ := tagLiner(t)
	if m := root.want(200, "GET", "/api/tags/album/a1", nil); m["folder"] != "Album" || m["found"] != 1.0 || m["songs"] != 2.0 {
		t.Fatalf("album folder = %v", m)
	}
	if m := root.want(404, "GET", "/api/tags/album/gone", nil); m["code"] != "albumFilesNotFound" {
		t.Fatalf("missing album = %v", m)
	}
	if m := root.want(404, "GET", "/api/tags/album/madeUp", nil); m["code"] != "navidromeMadeUpPaths" {
		t.Fatalf("made-up paths = %v", m)
	}
	if m := root.want(404, "GET", "/api/tags/album/madeUp/writeback", nil); m["code"] != "navidromeMadeUpPaths" {
		t.Fatalf("writeback with made-up paths = %v", m)
	}
	if m := root.want(200, "GET", "/api/tags/status", nil); m["paths"] != "found" {
		t.Fatalf("status = %v", m)
	}
	if m := root.want(200, "GET", "/api/albums/a1", nil); m["canEditFiles"] != true {
		t.Fatalf("album = %v", m["canEditFiles"])
	}
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	bob.want(403, "GET", "/api/tags/album/a1", nil)
	if m := bob.want(200, "GET", "/api/albums/a1", nil); m["canEditFiles"] != nil {
		t.Fatalf("reader album = %v", m["canEditFiles"])
	}
}

func equalTags(a, b any) bool {
	x, _ := a.([]any)
	y, _ := b.([]any)
	if len(x) != len(y) {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return false
		}
	}
	return true
}

func TestTagImageIsAPicture(t *testing.T) {
	_, root, music, _ := tagLiner(t)
	lib, err := tagfile.New(music)
	if err != nil {
		t.Fatal(err)
	}
	const path = "/api/tags/image?path=Album/01.flac"
	if _, err := lib.SetImage("Album/01.flac", pngBytes(8, 8)); err != nil {
		t.Fatal(err)
	}
	if w := root.do("GET", path, nil); w.Code != 200 || w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("picture: %d %v", w.Code, w.Header())
	}
	if _, err := lib.SetImage("Album/01.flac", []byte("<html><script>alert(1)</script>")); err != nil {
		t.Fatal(err)
	}
	root.want(404, "GET", path, nil)
}
