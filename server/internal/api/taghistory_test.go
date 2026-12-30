package api

import (
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/store"
)

// stopped is what Liner left on the disk while it worked: a copy of the music
// and the data folder, as after a power cut.
type stopped struct{ music, data string }

func snapshot(t *testing.T, s *Server) stopped {
	t.Helper()
	c := stopped{t.TempDir(), t.TempDir()}
	for to, from := range map[string]string{c.music: s.cfg.MusicDir, filepath.Join(c.data, "tag-history"): filepath.Join(s.cfg.DataDir, "tag-history")} {
		if err := os.CopyFS(to, os.DirFS(from)); err != nil {
			t.Fatal(err)
		}
	}
	return c
}

// A write-back that Liner is stopped in at any moment can be undone after the
// next start, down to the last file.
func TestWritebackInterrupted(t *testing.T) {
	s, root, music, _ := wbLiner(t)
	// a song has a picture that must come back
	if _, err := s.tags.lib.SetImage("Old Folder/01.flac", []byte("\x89PNG\r\n\x1a\nold picture")); err != nil {
		t.Fatal(err)
	}
	before := listFiles(t, music)
	oldTags := tagsOf(t, root, url.QueryEscape("Old Folder"), "01.flac")
	oldImage, err := s.tags.lib.Image("Old Folder/01.flac")
	if err != nil || len(oldImage) == 0 {
		t.Fatalf("no picture to begin with: %v", err)
	}

	var stops []stopped
	s.tags.hist.OnStep = func() { stops = append(stops, snapshot(t, s)) }
	root.want(200, "POST", "/api/tags/album/a1/writeback", nil)
	s.tags.hist.OnStep = nil
	if len(stops) < 16 { // before and after each: folder, 2 songs, 2 tags, 2 covers, lyrics, scan
		t.Fatalf("only %d moments", len(stops))
	}

	for i, at := range stops {
		db := openTestDB(t)
		db.Create(&store.SongRef{SongID: "s1", AlbumID: "a1", Path: `/navidrome/music/Old Folder/01.flac`})
		s, _, root := newLiner(t, db, config.Config{MusicDir: at.music, DataDir: at.data})
		list := root.want(200, "GET", "/api/tags/history", nil)["entries"].([]any)
		changed := !slices.Equal(listFiles(t, at.music), before)
		if len(list) == 0 {
			if changed {
				t.Fatalf("moment %d: files changed, but there is nothing to undo", i)
			}
			continue
		}
		var moves []store.FileMove
		db.Find(&moves)
		if len(moves) != 1 || !s.tags.lib.Exists(moves[0].Path[len("/navidrome/music/"):]) {
			t.Fatalf("moment %d: the song's new path: %+v", i, moves)
		}
		id := list[0].(map[string]any)["id"].(string)
		if m := root.want(200, "POST", "/api/tags/history/"+id+"/undo", nil); len(m["errors"].([]any)) != 0 {
			t.Fatalf("moment %d: undo: %v", i, m["errors"])
		}
		if got := listFiles(t, at.music); !slices.Equal(got, before) {
			t.Fatalf("moment %d: after undo:\n%v\nwant:\n%v", i, got, before)
		}
		if got := tagsOf(t, root, url.QueryEscape("Old Folder"), "01.flac"); !equalTags(got, oldTags) {
			t.Fatalf("moment %d: tags after undo: %v, want %v", i, got, oldTags)
		}
		if got, err := s.tags.lib.Image("Old Folder/01.flac"); err != nil || !slices.Equal(got, oldImage) {
			t.Fatalf("moment %d: the old picture did not come back: %v", i, err)
		}
		if lrc, _ := os.ReadFile(filepath.Join(at.music, "Old Folder/01.lrc")); string(lrc) != "[00:00.00]old\n" {
			t.Fatalf("moment %d: old lyric file: %q", i, lrc)
		}
	}
}

func TestTagSaveInterrupted(t *testing.T) {
	_, _, music, _ := tagLiner(t)
	src, err := os.ReadFile(filepath.Join(music, "Album/01.flac"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(music, "Album/02.flac"), src, 0o644); err != nil {
		t.Fatal(err)
	}
	s, _, root := newLiner(t, openTestDB(t), config.Config{MusicDir: music, DataDir: t.TempDir()})
	orig := tagsOf(t, root, "Album", "01.flac")
	var stops []stopped
	s.tags.hist.OnStep = func() { stops = append(stops, snapshot(t, s)) }
	change := func(p string) gin.H { return gin.H{"path": p, "tags": gin.H{"TITLE": []string{"new"}}} }
	root.want(200, "POST", "/api/tags/save", gin.H{"folder": "Album", "changes": []gin.H{change("Album/01.flac"), change("Album/02.flac")}})
	if len(stops) != 4 {
		t.Fatalf("%d moments", len(stops))
	}
	for i, at := range stops {
		_, _, root := newLiner(t, openTestDB(t), config.Config{MusicDir: at.music, DataDir: at.data})
		list := root.want(200, "GET", "/api/tags/history", nil)["entries"].([]any)
		// before and after the first file, before and after the second
		if want := []int{0, 1, 1, 2}[i]; want == 0 && len(list) != 0 || want > 0 && (len(list) != 1 || int(list[0].(map[string]any)["count"].(float64)) != want) {
			t.Fatalf("moment %d: %v, want %d files", i, list, want)
		}
		if len(list) == 0 {
			continue
		}
		root.want(200, "POST", "/api/tags/history/"+list[0].(map[string]any)["id"].(string)+"/undo", nil)
		for _, name := range []string{"01.flac", "02.flac"} {
			if got := tagsOf(t, root, "Album", name); !equalTags(got, orig) {
				t.Fatalf("moment %d: %s after undo: %v", i, name, got)
			}
		}
	}
}

// What could not be undone is not done.
func TestNoHistoryNoChange(t *testing.T) {
	s, root, music, _ := wbLiner(t)
	before := listFiles(t, music)
	dir := filepath.Join(s.cfg.DataDir, "tag-history")
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dir, nil, 0o644); err != nil { // a file where the folder should be
		t.Fatal(err)
	}
	if m := root.want(500, "POST", "/api/tags/album/a1/writeback", nil); m["code"] != "tagHistoryFailed" {
		t.Fatalf("%v", m)
	}
	if m := root.want(500, "POST", "/api/tags/save", gin.H{"changes": []gin.H{{"path": "Old Folder/01.flac", "tags": gin.H{"TITLE": []string{"x"}}}}}); m["code"] != "tagHistoryFailed" {
		t.Fatalf("%v", m)
	}
	if got := listFiles(t, music); !slices.Equal(got, before) {
		t.Fatalf("files changed: %v", got)
	}
}
