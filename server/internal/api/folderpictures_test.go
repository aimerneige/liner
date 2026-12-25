package api

import (
	"bytes"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"testing"

	"liner/internal/store"
)

func TestFolderPictures(t *testing.T) {
	s, root, music, _ := wbLiner(t)
	s.cfg.MaxUploadMB = 64
	var pic bytes.Buffer
	if err := png.Encode(&pic, quarters(1000, 500)); err != nil {
		t.Fatal(err)
	}
	// Scans/01.jpg of the fixture is no picture
	os.WriteFile(filepath.Join(music, "Old Folder", "Scans", "02.png"), pic.Bytes(), 0o644)
	os.MkdirAll(filepath.Join(music, "Other"), 0o755)
	os.WriteFile(filepath.Join(music, "Other", "private.png"), pic.Bytes(), 0o644)
	before := listFiles(t, music)

	const at = "/api/albums/a1/folder-pictures"
	list := func() []any {
		t.Helper()
		res := root.want(200, "GET", at, nil)
		if res["folder"] != "Old Folder/Scans" || len(res["pictures"].([]any)) != 2 {
			t.Fatalf("list: %v", res)
		}
		return res["pictures"].([]any)
	}
	two := list()[1].(map[string]any)
	if two["name"] != "02.png" || two["added"] != false {
		t.Fatalf("%v", two)
	}
	for range 2 { // made, then from the cache
		w := root.do("GET", two["url"].(string), nil)
		if w.Code != 200 || w.Header().Get("Content-Type") != "image/webp" {
			t.Fatalf("thumbnail: %d %v", w.Code, w.Header())
		}
	}

	var id any
	for range 2 { // the second time it is there already
		o := root.want(201, "POST", at, map[string]any{"path": two["path"]})
		if o["name"] != "02.png" || o["width"] != 1000.0 || id != nil && o["id"] != id {
			t.Fatalf("%v", o)
		}
		id = o["id"]
	}
	if l := list(); l[0].(map[string]any)["added"] != false || l[1].(map[string]any)["added"] != true {
		t.Errorf("added: %v", l)
	}
	var kept store.Asset
	if err := s.db.First(&kept, "kind = ?", store.KindOriginal).Error; err != nil {
		t.Fatal(err)
	}
	if data, err := s.files.Assets.Read(kept.SHA256); err != nil || !bytes.Equal(data, pic.Bytes()) {
		t.Errorf("not the file itself: %v", err)
	}

	// what is no picture, and what is not the album's
	if r := root.want(422, "POST", at, map[string]any{"path": "Old Folder/Scans/01.jpg"}); r["code"] != "pictureUnreadable" {
		t.Errorf("%v", r)
	}
	for _, p := range []string{"Other/private.png", "Old Folder/01.flac", "Old Folder/Scans/../../Other/private.png", ""} {
		root.want(404, "POST", at, map[string]any{"path": p})
		root.want(404, "GET", at+"/thumb?path="+url.QueryEscape(p), nil)
	}
	if after := listFiles(t, music); len(after) != len(before) {
		t.Errorf("the music folder changed: %v", after)
	}

	s.tags = nil
	if r := root.want(503, "GET", at, nil); r["code"] != "tagsOff" {
		t.Errorf("%v", r)
	}
}
