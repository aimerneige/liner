package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync/atomic"
	"testing"

	"liner/internal/config"
	"liner/internal/store"
)

// wbLiner is a Liner whose music folder has "Old Folder" with two songs of
// album a1, an old lyric file and a scan; Liner knows more of the album than
// the files do.
func wbLiner(t *testing.T) (*Server, *browser, string, *atomic.Int32) {
	t.Helper()
	scans := new(atomic.Int32)
	nd := fakeAccounts(t, map[string]account{"nd": {pass: "x", admin: true}})
	accounts := nd.Config.Handler
	nd.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/startScan"):
			scans.Add(1)
			w.Write([]byte(`{"subsonic-response":{"status":"ok","scanStatus":{"scanning":true}}}`))
		case strings.HasSuffix(r.URL.Path, "/getAlbum"):
			w.Write([]byte(`{"subsonic-response":{"status":"ok","album":{"id":"a1","name":"Album","artist":"Artist","year":2016,"songCount":2,"song":[
				{"id":"s1","title":"One","artist":"A × B","track":1,"discNumber":1,"suffix":"flac","duration":1,"path":"/navidrome/music/Old Folder/01.flac"},
				{"id":"s2","title":"Two","artist":"Artist","track":2,"discNumber":1,"suffix":"flac","duration":1,"path":"/navidrome/music/Old Folder/02.flac"}]}}}`))
		default:
			accounts.ServeHTTP(w, r)
		}
	})

	music := t.TempDir()
	src, err := os.ReadFile("../tagfile/testdata/eg.flac")
	if err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(music, "Old Folder")
	os.MkdirAll(filepath.Join(old, "Scans"), 0o755)
	os.WriteFile(filepath.Join(old, "01.flac"), src, 0o644)
	os.WriteFile(filepath.Join(old, "02.flac"), src, 0o644)
	os.WriteFile(filepath.Join(old, "01.lrc"), []byte("[00:00.00]old\n"), 0o644)
	os.WriteFile(filepath.Join(old, "Scans", "01.jpg"), []byte("a scan"), 0o644)

	s, _, root := newLiner(t, openTestDB(t), config.Config{
		MusicDir: music, DataDir: t.TempDir(),
		NavidromeURL: nd.URL, NavidromeUser: "nd", NavidromePassword: "x",
	})
	db := s.db
	db.Create(&store.AlbumMeta{AlbumID: "a1", Title: "Album!", Year: 2009, ReleaseDate: "2016-03-02", Notes: "liner notes"})
	db.Create(&store.SongName{SongID: "s1", Lang: "ja", Title: "いち", Main: true})
	db.Create(&store.Lyric{SongID: "s1", Format: "elrc", Content: "[00:01.00]<00:01.00>la <00:01.50>la\n"})
	db.Create(&store.LyricTranslation{SongID: "s1", Lang: "zh-CN", Content: "[00:01.00]啦\n"})
	db.Create(&store.Lyric{SongID: "s2", Format: "text", Content: "words", Instrumental: true})
	db.Create(&store.ArtistCredit{Key: store.ArtistCreditKey("A × B"), Credit: "A × B", Names: `["A","B"]`})
	var pic bytes.Buffer
	png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 4, 4)))
	sum := sha(pic.Bytes())
	if err := s.files.Assets.Put(sum, pic.Bytes()); err != nil {
		t.Fatal(err)
	}
	db.Create(&store.Asset{AlbumID: "a1", Kind: store.KindCover, Mime: "image/png", SHA256: sum, Size: int64(pic.Len())})
	return s, root, music, scans
}

func listFiles(t *testing.T, root string) []string {
	t.Helper()
	var out []string
	filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			r, _ := filepath.Rel(root, p)
			out = append(out, filepath.ToSlash(r))
		}
		return nil
	})
	sort.Strings(out)
	return out
}

func TestWritebackAndUndo(t *testing.T) {
	s, root, music, scans := wbLiner(t)
	before := listFiles(t, music)
	oldTags := tagsOf(t, root, url.QueryEscape("Old Folder"), "01.flac")
	oldImage := root.do("GET", "/api/tags/image?path="+url.QueryEscape("Old Folder/01.flac"), nil)

	pl := root.want(200, "GET", "/api/tags/album/a1/writeback", nil)
	folder := pl["folder"].(map[string]any)
	if folder["from"] != "Old Folder" || folder["to"] != "Artist/Album! (2009)" {
		t.Fatalf("folder: %v", folder)
	}
	files := pl["files"].([]any)
	one := files[0].(map[string]any)
	if one["to"] != "Artist/Album! (2009)/01 いち.flac" || one["cover"] != true {
		t.Fatalf("first file: %v", one)
	}
	tags := one["tags"].(map[string]any)
	for _, k := range []string{"TITLE", "ALBUM", "ORIGINALDATE", "RELEASEDATE", "DATE", "ARTISTS", "LYRICS"} {
		if tags[k] == nil {
			t.Fatalf("no %s in %v", k, tags)
		}
	}
	if tags["ALBUMARTIST"] != nil || tags["GENRE"] != nil {
		t.Fatalf("tags Liner does not set: %v", tags)
	}
	if two := files[1].(map[string]any); two["tags"].(map[string]any)["LYRICS"] != nil || two["lyrics"] != nil {
		t.Fatalf("an instrumental got lyrics: %v", two)
	}
	if len(pl["conflicts"].([]any)) != 0 {
		t.Fatalf("conflicts: %v", pl["conflicts"])
	}

	res := root.want(200, "POST", "/api/tags/album/a1/writeback", nil)
	if len(res["errors"].([]any)) != 0 || res["history"] == nil {
		t.Fatalf("write-back: %v", res)
	}
	want := []string{
		"Artist/Album! (2009)/01 いち.flac",
		"Artist/Album! (2009)/01 いち.lrc",
		"Artist/Album! (2009)/01 いち.zh-CN.lrc",
		"Artist/Album! (2009)/02 Two.flac",
		"Artist/Album! (2009)/Scans/01.jpg",
		"Artist/Album! (2009)/Scans/cover.png",
	}
	if got := listFiles(t, music); !slices.Equal(got, want) {
		t.Fatalf("files:\n%v\nwant:\n%v", got, want)
	}
	lrc, _ := os.ReadFile(filepath.Join(music, "Artist/Album! (2009)/01 いち.lrc"))
	if string(lrc) != "[00:01.00]la la\n" {
		t.Fatalf("lrc: %q", lrc)
	}
	got := tagsOf(t, root, url.QueryEscape("Artist/Album! (2009)"), "01 いち.flac")
	for k, v := range map[string]string{"TITLE": "いち", "ALBUM": "Album!", "ORIGINALDATE": "2009", "RELEASEDATE": "2016-03-02", "DATE": "2016-03-02"} {
		if vals, _ := got[k].([]any); len(vals) != 1 || vals[0] != v {
			t.Fatalf("%s = %v, want %s", k, got[k], v)
		}
	}
	if a, _ := got["ARTISTS"].([]any); len(a) != 2 || a[0] != "A" || a[1] != "B" {
		t.Fatalf("ARTISTS = %v", got["ARTISTS"])
	}
	img := root.do("GET", "/api/tags/image?path="+url.QueryEscape("Artist/Album! (2009)/01 いち.flac"), nil)
	if img.Code != 200 || !bytes.HasPrefix(img.Body.Bytes(), []byte("\x89PNG")) {
		t.Fatalf("embedded cover: %d", img.Code)
	}
	var moves []store.FileMove
	s.db.Order("song_id").Find(&moves)
	if len(moves) != 2 || moves[0].Path != "/navidrome/music/Artist/Album! (2009)/01 いち.flac" || moves[1].SongID != "s2" {
		t.Fatalf("moves: %+v", moves)
	}
	if scans.Load() == 0 {
		t.Fatal("Navidrome was not asked to scan")
	}

	root.want(200, "POST", "/api/tags/history/"+res["history"].(string)+"/undo", nil)
	if got := listFiles(t, music); !slices.Equal(got, before) {
		t.Fatalf("after undo:\n%v\nwant:\n%v", got, before)
	}
	if old, _ := os.ReadFile(filepath.Join(music, "Old Folder/01.lrc")); string(old) != "[00:00.00]old\n" {
		t.Fatalf("old lyric file: %q", old)
	}
	if got := tagsOf(t, root, url.QueryEscape("Old Folder"), "01.flac"); !equalTags(got, oldTags) {
		t.Fatalf("tags after undo: %v, want %v", got, oldTags)
	}
	if img := root.do("GET", "/api/tags/image?path="+url.QueryEscape("Old Folder/01.flac"), nil); img.Code != oldImage.Code || !bytes.Equal(img.Body.Bytes(), oldImage.Body.Bytes()) {
		t.Fatalf("picture after undo: %d, was %d", img.Code, oldImage.Code)
	}
}

// Another album's file at a new name stops the write-back before anything
// is done.
func TestWritebackConflict(t *testing.T) {
	_, root, music, _ := wbLiner(t)
	os.MkdirAll(filepath.Join(music, "Artist", "Album! (2009)"), 0o755)
	os.WriteFile(filepath.Join(music, "Artist", "Album! (2009)", "x.flac"), []byte("x"), 0o644)
	before := listFiles(t, music)
	pl := root.want(200, "GET", "/api/tags/album/a1/writeback", nil)
	if c := pl["conflicts"].([]any); len(c) != 1 || c[0].(map[string]any)["code"] != "folderExists" {
		t.Fatalf("conflicts: %v", c)
	}
	root.want(409, "POST", "/api/tags/album/a1/writeback", nil)
	if got := listFiles(t, music); !slices.Equal(got, before) {
		t.Fatalf("files changed: %v", got)
	}
}

func TestExportAlbum(t *testing.T) {
	_, root, music, _ := wbLiner(t)
	before := listFiles(t, music)
	w := root.do("GET", "/api/albums/a1/export", nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("export: %d %s", w.Code, w.Body)
	}
	z, err := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	var doc linerDoc
	for _, f := range z.File {
		names = append(names, f.Name)
		if strings.HasSuffix(f.Name, "liner.json") {
			r, _ := f.Open()
			b, _ := io.ReadAll(r)
			if err := json.Unmarshal(b, &doc); err != nil {
				t.Fatal(err)
			}
		}
	}
	sort.Strings(names)
	want := []string{
		"Artist - Album! (2009)/01 いち.flac",
		"Artist - Album! (2009)/01 いち.lrc",
		"Artist - Album! (2009)/01 いち.zh-CN.lrc",
		"Artist - Album! (2009)/02 Two.flac",
		"Artist - Album! (2009)/Scans/cover.png",
		"Artist - Album! (2009)/cover.png",
		"Artist - Album! (2009)/liner.json",
	}
	if !slices.Equal(names, want) {
		t.Fatalf("zip:\n%v\nwant:\n%v", names, want)
	}
	if doc.Album.Name != "Album!" || doc.Album.Year != 2009 || doc.Album.ReleaseDate != "2016-03-02" || doc.Album.Notes != "liner notes" {
		t.Fatalf("album: %+v", doc.Album)
	}
	if tr := doc.Tracks[0]; tr.Title != "いち" || tr.OriginalTitle != "One" || tr.Lyrics == nil || len(tr.Lyrics.Translations) != 1 {
		t.Fatalf("track: %+v", tr)
	}
	if got := listFiles(t, music); !slices.Equal(got, before) {
		t.Fatalf("the music folder changed: %v", got)
	}
}

func TestFileNamePart(t *testing.T) {
	for in, want := range map[string]string{
		"AC/DC":          "AC／DC",
		"What? Why: me*": "What？ Why： me＊",
		".hack":          "．hack",
		"end.  ":         "end",
		"  ":             "_",
		"a\tb\nc":        "a b c",
	} {
		if got := fileNamePart(in); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
	long := strings.Repeat("あ", 100) // 300 bytes
	if got := fileNamePart(long); len(got) > maxNameBytes || !strings.HasPrefix(long, got) {
		t.Errorf("long name cut badly: %d bytes", len(got))
	}
}
