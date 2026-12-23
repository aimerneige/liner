package api

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"go.senan.xyz/taglib"

	"liner/internal/config"
)

func taggedMP3(t *testing.T, tags map[string][]string) []byte {
	t.Helper()
	src, err := os.ReadFile("../tagfile/testdata/eg.mp3")
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(t.TempDir(), "song.mp3")
	if err := os.WriteFile(p, src, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := taglib.WriteTags(p, tags, taglib.Clear); err != nil {
		t.Fatal(err)
	}
	out, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func importLiner(t *testing.T) (*Server, http.Handler, *browser, string, string, *atomic.Int32) {
	t.Helper()
	scans := new(atomic.Int32)
	nd := fakeAccounts(t, map[string]account{"nd": {pass: "x", admin: true}})
	accounts := nd.Config.Handler
	nd.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/startScan"):
			scans.Add(1)
			w.Write([]byte(`{"subsonic-response":{"status":"ok","scanStatus":{"scanning":true}}}`))
		case strings.HasSuffix(r.URL.Path, "/getScanStatus"):
			w.Write([]byte(`{"subsonic-response":{"status":"ok","scanStatus":{"scanning":false,"lastScan":"2026-01-01T00:00:00Z"}}}`))
		case strings.HasSuffix(r.URL.Path, "/getAlbumList2"):
			if r.URL.Query().Get("offset") == "0" {
				w.Write([]byte(`{"subsonic-response":{"status":"ok","albumList2":{"album":[{"id":"a1","name":"Double","artist":"Band","year":2001,"songCount":2}]}}}`))
			} else {
				w.Write([]byte(`{"subsonic-response":{"status":"ok","albumList2":{}}}`))
			}
		default:
			accounts.ServeHTTP(w, r)
		}
	})

	music := t.TempDir()
	data := t.TempDir()
	s, h, root := newLiner(t, openTestDB(t), config.Config{
		MusicDir: music, DataDir: data,
		NavidromeURL: nd.URL, NavidromeUser: "nd", NavidromePassword: "x",
	})
	return s, h, root, music, data, scans
}

func uploadRaw(t *testing.T, b *browser, id, rel string, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest("PUT", "/api/import/"+id+"/file?path="+url.QueryEscape(rel), bytes.NewReader(data))
	if b.cookie != "" {
		req.Header.Set("Cookie", b.cookie)
	}
	w := httptest.NewRecorder()
	b.h.ServeHTTP(w, req)
	return w
}

func TestImportRequiresAdminAndTags(t *testing.T) {
	// off without LINER_MUSIC_DIR
	_, _, noTags := newLiner(t, openTestDB(t), config.Config{})
	if m := noTags.want(503, "POST", "/api/import", nil); m["code"] != "tagsOff" {
		t.Fatalf("without music dir = %v", m)
	}

	_, h, root, _, _, _ := importLiner(t)
	root.want(201, "POST", "/api/users", gin.H{"username": "bob", "password": "bob-pass", "role": "readonly"})
	bob := login(t, h, "bob", "bob-pass")
	bob.want(403, "POST", "/api/import", nil)
	(&browser{t: t, h: h}).want(401, "POST", "/api/import", nil)

	// unknown session id
	if m := root.want(404, "POST", "/api/import/nope/plan", nil); m["code"] != "importGone" {
		t.Fatalf("unknown plan = %v", m)
	}
	if m := root.want(404, "DELETE", "/api/import/nope", nil); m["code"] != "importGone" {
		t.Fatalf("unknown delete = %v", m)
	}
}

func TestImportFlowTwoDiscLooseUntaggedCompanionsAndSkipped(t *testing.T) {
	_, _, root, music, _, scans := importLiner(t)

	// pre-populate one target file to exercise "there" and "skipped"
	existingPath := filepath.Join(music, "Band", "Double (2001)", "CD1", "01.mp3")
	os.MkdirAll(filepath.Dir(existingPath), 0o755)
	os.WriteFile(existingPath, []byte("original-keep"), 0o644)

	id := root.want(201, "POST", "/api/import", nil)["id"].(string)

	// bad upload paths
	for _, bad := range []string{"", "../evil.mp3", "/abs.mp3", "C:/win.mp3", "a/../b.mp3", "a/"} {
		w := uploadRaw(t, root, id, bad, []byte("x"))
		if w.Code != 400 || !strings.Contains(w.Body.String(), `"badRequest"`) {
			t.Fatalf("bad path %q: %d %s", bad, w.Code, w.Body)
		}
	}

	// two-disc album in CD1/CD2 + companions + scans
	disc1 := taggedMP3(t, map[string][]string{"ALBUM": {"Double"}, "ALBUMARTIST": {"Band"}, "ARTIST": {"Band"}, "ORIGINALDATE": {"2001-05-01"}, "DATE": {"2020"}})
	disc2 := taggedMP3(t, map[string][]string{"ALBUM": {"Double"}, "ALBUMARTIST": {"Band"}, "ARTIST": {"Band"}, "ORIGINALDATE": {"2001-05-01"}, "DATE": {"2020"}})
	for rel, data := range map[string][]byte{
		"MyRip/CD1/01.mp3":        disc1,
		"MyRip/CD1/01.lrc":        []byte("[00:01.00]one\n"),
		"MyRip/CD2/02.mp3":        disc2,
		"MyRip/Scans/cover.jpg":   []byte("jpg"),
		"MyRip/notes.bin":         []byte("ignored"),
		"EmptyDir/outside.m3u":    []byte("#EXTM3U\n"),
		"old.rar":                 []byte("rar"),
		"Untagged/01.mp3":         taggedMP3(t, map[string][]string{}),
		"Untagged/cover.png":      []byte("png"),
		"01 Loose A.mp3":          taggedMP3(t, map[string][]string{"ALBUM": {"Alpha"}, "ARTIST": {"Solo"}, "DATE": {"2019"}}),
		"02 Loose B.mp3":          taggedMP3(t, map[string][]string{"ALBUM": {"Beta"}, "ARTIST": {"Solo"}, "DATE": {"2020"}}),
		"02 Loose B.zh-CN.lrc":    []byte("[00:00.00]beta\n"),
		"shared-loose-cover.webp": []byte("webp"),
	} {
		if w := uploadRaw(t, root, id, rel, data); w.Code != 204 {
			t.Fatalf("upload %s: %d %s", rel, w.Code, w.Body)
		}
	}

	plan1 := root.want(200, "POST", "/api/import/"+id+"/plan", nil)
	plan2 := root.want(200, "POST", "/api/import/"+id+"/plan", nil)

	if plan1["ignored"] != 2.0 { // notes.bin + outside.m3u
		t.Fatalf("ignored = %v, want 2", plan1["ignored"])
	}
	probs := plan1["problems"].([]any)
	if len(probs) != 1 || probs[0].(map[string]any)["name"] != "old.rar" || probs[0].(map[string]any)["code"] != "archive" {
		t.Fatalf("problems = %v", probs)
	}

	albums := plan1["albums"].([]any)
	if len(albums) != 4 {
		t.Fatalf("albums (%d) = %v", len(albums), albums)
	}

	// check keys are stable between calls
	albums2 := plan2["albums"].([]any)
	for i := range albums {
		if albums[i].(map[string]any)["key"] != albums2[i].(map[string]any)["key"] {
			t.Fatalf("key changed between plan calls: %v vs %v", albums[i], albums2[i])
		}
	}

	// expected sort order: artist, year, title
	// 0: Band, 2001, Double (known=true, 2 songs, 4 files, there.tidy=1)
	// 1: Solo, 2019, Alpha (loose, 1 song, 2 files incl shared-loose-cover.webp)
	// 2: Solo, 2020, Beta (loose, 1 song, 2 files incl 02 Loose B.zh-CN.lrc)
	// 3: Various Artists, 0, Untagged (untagged=true, 1 song, 2 files)
	a0 := albums[0].(map[string]any)
	if a0["title"] != "Double" || a0["artist"] != "Band" || a0["year"] != 2001.0 || a0["songs"] != 2.0 || a0["files"] != 4.0 || a0["known"] != true || a0["untagged"] != false {
		t.Fatalf("a0 = %v", a0)
	}
	if f := a0["folder"].(map[string]any); f["tidy"] != "Band/Double (2001)" || f["plain"] != "MyRip" {
		t.Fatalf("a0 folder = %v", f)
	}
	if th := a0["there"].(map[string]any); th["tidy"] != 1.0 || th["plain"] != 0.0 {
		t.Fatalf("a0 there = %v", th)
	}

	a1 := albums[1].(map[string]any)
	if a1["title"] != "Alpha" || a1["files"] != 2.0 || a1["folder"].(map[string]any)["plain"] != "Alpha" || a1["folder"].(map[string]any)["tidy"] != "Solo/Alpha (2019)" {
		t.Fatalf("a1 = %v", a1)
	}
	a2 := albums[2].(map[string]any)
	if a2["title"] != "Beta" || a2["files"] != 2.0 || a2["folder"].(map[string]any)["plain"] != "Beta" {
		t.Fatalf("a2 = %v", a2)
	}
	a3 := albums[3].(map[string]any)
	if a3["title"] != "Untagged" || a3["artist"] != "Various Artists" || a3["untagged"] != true || a3["files"] != 2.0 {
		t.Fatalf("a3 = %v", a3)
	}

	// apply albums 0, 2, 3 with tidy=true
	res := root.want(200, "POST", "/api/import/"+id+"/apply", gin.H{
		"tidy":   true,
		"albums": []string{a0["key"].(string), a2["key"].(string), a3["key"].(string)},
	})
	if res["albums"] != 3.0 || res["files"] != 7.0 || res["skipped"] != 1.0 || len(res["errors"].([]any)) != 0 {
		t.Fatalf("apply = %v", res)
	}

	// existing file was NOT overwritten
	if b, _ := os.ReadFile(existingPath); string(b) != "original-keep" {
		t.Fatalf("existing file overwritten: %q", b)
	}

	wantFiles := []string{
		"Band/Double (2001)/CD1/01.lrc",
		"Band/Double (2001)/CD1/01.mp3",
		"Band/Double (2001)/CD2/02.mp3",
		"Band/Double (2001)/Scans/cover.jpg",
		"Solo/Beta (2020)/02 Loose B.mp3",
		"Solo/Beta (2020)/02 Loose B.zh-CN.lrc",
		"Various Artists/Untagged/01.mp3",
		"Various Artists/Untagged/cover.png",
	}
	if got := listFiles(t, music); !slices.Equal(got, wantFiles) {
		t.Fatalf("music files:\n%v\nwant:\n%v", got, wantFiles)
	}

	// rescanNavidrome was triggered
	for range 100 {
		if scans.Load() > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if scans.Load() != 1 {
		t.Errorf("scans = %d, want 1", scans.Load())
	}

	// second apply is importGone
	if m := root.want(404, "POST", "/api/import/"+id+"/apply", gin.H{"tidy": true, "albums": []string{"0"}}); m["code"] != "importGone" {
		t.Fatalf("second apply = %v", m)
	}
}

func TestImportTidyFalseZipAndDuplicates(t *testing.T) {
	_, _, root, music, _, _ := importLiner(t)
	id := root.want(201, "POST", "/api/import", nil)["id"].(string)

	// build a zip with an untagged song and a nested zip
	var zbuf bytes.Buffer
	zw := zip.NewWriter(&zbuf)
	w1, _ := zw.Create("01.mp3")
	w1.Write(taggedMP3(t, map[string][]string{}))
	w2, _ := zw.Create("inner.zip")
	w2.Write([]byte("nested"))
	zw.Close()

	// build an encrypted zip to test "encrypted" problem
	var encBuf bytes.Buffer
	ew := zip.NewWriter(&encBuf)
	ewf, _ := ew.Create("a.mp3")
	ewf.Write([]byte("secret"))
	ew.Close()
	encBytes := encBuf.Bytes()
	encBytes[6] |= 0x01
	if idx := bytes.Index(encBytes, []byte("PK\x01\x02")); idx >= 0 {
		encBytes[idx+8] |= 0x01
	}

	// two separate dropped folders with identical tags stay two albums
	same := taggedMP3(t, map[string][]string{"ALBUM": {"Same"}, "ARTIST": {"Dup"}, "DATE": {"2022"}})
	for rel, data := range map[string][]byte{
		"ZipAlbum.zip":      zbuf.Bytes(),
		"CopyA/01.mp3":      same,
		"CopyB/01.mp3":      same,
		"broken.zip":        []byte("not-a-zip"),
		"locked.zip":        encBytes,
		"Unreadable/01.mp3": []byte("not real audio"),
		"LooseUntagged.mp3": taggedMP3(t, map[string][]string{"ALBUM": {"LoosePlain"}, "ARTIST": {"LP"}}),
	} {
		if w := uploadRaw(t, root, id, rel, data); w.Code != 204 {
			t.Fatalf("upload %s: %d %s", rel, w.Code, w.Body)
		}
	}

	pl := root.want(200, "POST", "/api/import/"+id+"/plan", nil)
	probs := pl["problems"].([]any)
	if len(probs) != 3 {
		t.Fatalf("problems = %v", probs)
	}
	// sorted by name: ZipAlbum/inner.zip (archive), broken.zip (broken), locked.zip (encrypted)
	if probs[0].(map[string]any)["code"] != "archive" || probs[1].(map[string]any)["code"] != "broken" || probs[2].(map[string]any)["code"] != "encrypted" {
		t.Fatalf("problems = %v", probs)
	}

	albums := pl["albums"].([]any)
	if len(albums) != 5 {
		t.Fatalf("albums = %v", albums)
	}
	// Dup/Same (2022) and Dup/Same (2022) (2)
	f0 := albums[0].(map[string]any)["folder"].(map[string]any)
	f1 := albums[1].(map[string]any)["folder"].(map[string]any)
	if f0["tidy"] != "Dup/Same (2022)" || f1["tidy"] != "Dup/Same (2022) (2)" {
		t.Fatalf("dup tidy folders = %v, %v", f0, f1)
	}
	// Unreadable audio still counts as a song of its folder
	if uAlb := albums[3].(map[string]any); uAlb["title"] != "Unreadable" || uAlb["songs"] != 1.0 || uAlb["untagged"] != true {
		t.Fatalf("unreadable album = %v", uAlb)
	}
	// ZipAlbum (untagged, title from zip name)
	zAlb := albums[4].(map[string]any)
	if zAlb["title"] != "ZipAlbum" || zAlb["untagged"] != true {
		t.Fatalf("zip album = %v", zAlb)
	}

	// apply all with tidy=false
	keys := make([]string, len(albums))
	for i, a := range albums {
		keys[i] = a.(map[string]any)["key"].(string)
	}
	res := root.want(200, "POST", "/api/import/"+id+"/apply", gin.H{"tidy": false, "albums": keys})
	if res["albums"] != 5.0 || res["files"] != 5.0 || res["skipped"] != 0.0 {
		t.Fatalf("apply tidy=false = %v", res)
	}
	want := []string{
		"CopyA/01.mp3",
		"CopyB/01.mp3",
		"LoosePlain/LooseUntagged.mp3",
		"Unreadable/01.mp3",
		"ZipAlbum/01.mp3",
	}
	if got := listFiles(t, music); !slices.Equal(got, want) {
		t.Fatalf("music files:\n%v\nwant:\n%v", got, want)
	}
}

type failingReader struct{}

func (failingReader) Read([]byte) (int, error) { return 0, errors.New("connection reset") }

func TestImportCutoffDeleteAndStartupClean(t *testing.T) {
	s, h, root, _, data, _ := importLiner(t)
	id := root.want(201, "POST", "/api/import", nil)["id"].(string)
	sessDir := filepath.Join(data, "import", id)

	// cut-off upload leaves nothing behind
	req := httptest.NewRequest("PUT", "/api/import/"+id+"/file?path=Cut/01.mp3", io.NopCloser(failingReader{}))
	req.Header.Set("Cookie", root.cookie)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	if w.Code == 204 {
		t.Fatal("cut-off upload succeeded")
	}
	if ents, _ := os.ReadDir(sessDir); len(ents) != 0 {
		t.Fatalf("cut-off upload left files: %v", ents)
	}

	// DELETE removes everything
	if w := root.do("DELETE", "/api/import/"+id, nil); w.Code != 204 {
		t.Fatalf("delete = %d %s", w.Code, w.Body)
	}
	if _, err := os.Stat(sessDir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("session dir still exists after delete: %v", err)
	}

	// startup removes old import folder
	stale := filepath.Join(data, "import", "leftover")
	os.MkdirAll(stale, 0o755)
	os.WriteFile(filepath.Join(stale, "x"), []byte("x"), 0o644)
	_ = newImportStore(data)
	if _, err := os.Stat(filepath.Join(data, "import")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("startup did not remove import dir: %v", err)
	}

	// 24h expiry removes old session on next create
	oldID := root.want(201, "POST", "/api/import", nil)["id"].(string)
	sess, ok := s.imports.get(oldID)
	if !ok {
		t.Fatal("session missing")
	}
	sess.used.Store(time.Now().Add(-25 * time.Hour).UnixNano())
	_ = root.want(201, "POST", "/api/import", nil)["id"].(string)
	if m := root.want(404, "POST", "/api/import/"+oldID+"/plan", nil); m["code"] != "importGone" {
		t.Fatalf("expired session = %v", m)
	}
}

func TestImportCopiesAndDiscs(t *testing.T) {
	song := func(rel, disc, track string) stageSong {
		return stageSong{
			stageFile: stageFile{rel: rel, dir: filepath.ToSlash(filepath.Dir(rel)), name: filepath.Base(rel)},
			tags:      map[string][]string{"ALBUM": {"Same"}, "ALBUMARTIST": {"Band"}, "DISCNUMBER": {disc}, "TRACKNUMBER": {track}},
		}
	}
	for name, c := range map[string]struct {
		songs []stageSong
		want  int
	}{
		"FLAC and MP3 in one folder":     {[]stageSong{song("Band/Same [FLAC]/01.flac", "1", "1"), song("Band/Same [MP3]/01.mp3", "1", "01/10")}, 2},
		"discs dropped one by one":       {[]stageSong{song("Same 1/01.flac", "1", "1"), song("Same 2/01.flac", "2", "1")}, 1},
		"discs only the folders tell":    {[]stageSong{song("Same/CD1/01.flac", "", "1"), song("Same/CD2/01.flac", "", "1")}, 1},
		"a bonus folder inside":          {[]stageSong{song("Same/01.flac", "1", "1"), song("Same/Bonus/01.flac", "1", "1")}, 1},
		"the rest of a cut-off download": {[]stageSong{song("Same/01.flac", "1", "1"), song("Same (2)/02.flac", "1", "2")}, 1},
	} {
		if got := groupSongs(c.songs); len(got) != c.want {
			t.Errorf("%s: %d albums, want %d", name, len(got), c.want)
		}
	}
}

// A client asks again until the work is done, and gets the result even though
// the import itself is over by then.
func TestImportAnswersWhileItWorks(t *testing.T) {
	s, _, root, music, _, _ := importLiner(t)
	id := root.want(201, "POST", "/api/import", nil)["id"].(string)
	var zbuf bytes.Buffer
	zw := zip.NewWriter(&zbuf)
	w, _ := zw.Create("Inside/01.mp3")
	w.Write(taggedMP3(t, map[string][]string{"ALBUM": {"Slow"}, "ARTIST": {"Solo"}}))
	zw.Close()
	if w := uploadRaw(t, root, id, "download-123.zip", zbuf.Bytes()); w.Code != 204 {
		t.Fatal(w.Code, w.Body)
	}
	importPatience = time.Millisecond
	defer func() { importPatience = time.Second }()
	finish := func(m map[string]any) map[string]any {
		for range 2000 {
			if m["running"] != true {
				return m
			}
			m = root.want(200, "GET", "/api/import/"+id, nil)
		}
		t.Fatal("never done")
		return nil
	}
	sess, _ := s.imports.get(id)
	sess.mu.Lock() // as if the disk were slow
	first := root.want(200, "POST", "/api/import/"+id+"/plan", nil)
	sess.mu.Unlock()
	if first["running"] != true {
		t.Fatalf("answered before it was done: %v", first)
	}
	album := finish(first)["albums"].([]any)[0].(map[string]any)
	if f := album["folder"].(map[string]any); f["plain"] != "Inside" {
		t.Errorf("a zip with one folder goes to %v", f["plain"])
	}
	r := finish(root.want(200, "POST", "/api/import/"+id+"/apply", gin.H{"tidy": false, "albums": []any{album["key"]}}))
	if r["files"] != 1.0 || r["albums"] != 1.0 {
		t.Errorf("%v", r)
	}
	if got := listFiles(t, music); !slices.Equal(got, []string{"Inside/01.mp3"}) {
		t.Errorf("%v", got)
	}
	root.want(404, "POST", "/api/import/"+id+"/plan", nil)
}

func TestImportScale20000(t *testing.T) {
	// 10000 songs across 10000 folders with identical tags + 10000 companions
	songs := make([]stageSong, 10000)
	comps := make([]stageFile, 10000)
	tags := map[string][]string{"ALBUM": {"Same"}, "ARTIST": {"Artist"}}
	for i := range 10000 {
		dir := fmt.Sprintf("f%d", i)
		songs[i] = stageSong{
			stageFile: stageFile{rel: dir + "/01.flac", dir: dir, name: "01.flac", size: 100},
			tags:      tags,
		}
		comps[i] = stageFile{rel: dir + "/01.lrc", dir: dir, name: "01.lrc", size: 10}
	}
	start := time.Now()
	groups := groupSongs(songs)
	for _, g := range groups {
		fillGroupMeta(g)
	}
	ignored := attachCompanions(groups, comps)
	if len(groups) != 10000 || ignored != 0 {
		t.Fatalf("groups=%d ignored=%d", len(groups), ignored)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("20000 files took %v (looks quadratic)", d)
	}
}
