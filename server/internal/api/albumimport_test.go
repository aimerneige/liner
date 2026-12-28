package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"image/png"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// exported is album a1 of wbLiner with prints, a booklet, an extra and links.
func exported(t *testing.T) []byte {
	t.Helper()
	s, root, _, _ := wbLiner(t)
	var scan bytes.Buffer
	if err := png.Encode(&scan, quarters(40, 20)); err != nil {
		t.Fatal(err)
	}
	sum := sha(scan.Bytes())
	if err := s.files.Assets.Put(sum, scan.Bytes()); err != nil {
		t.Fatal(err)
	}
	add := func(v any) {
		t.Helper()
		if err := s.db.Create(v).Error; err != nil {
			t.Fatal(err)
		}
	}
	o := store.Asset{AlbumID: "a1", Kind: store.KindOriginal, Name: "my scan.png", Mime: "image/png", SHA256: sum, Width: 40, Height: 20, Size: int64(scan.Len())}
	add(&o)
	const cut = `{"rotation":0,"x":0,"y":0,"w":0.5,"h":1}`
	add(&store.Asset{AlbumID: "a1", Kind: store.KindDisc, DiscNo: 1, OriginalID: o.ID, Cut: cut, SHA256: sum, Mime: "image/jpeg", Width: 20, Height: 20})
	page := store.Asset{AlbumID: "a1", Kind: store.KindBooklet, OriginalID: o.ID, Cut: cut, SHA256: sum, Mime: "image/jpeg", Width: 20, Height: 20}
	add(&page)
	add(&store.BookletPage{AlbumID: "a1", AssetID: &page.ID, Title: "p1", SongID: "s1"})
	x := store.Extra{AlbumID: "a1", Kind: "ticket", Title: "Lottery", Format: "card", Opens: "side"}
	add(&x)
	add(&store.BookletPage{AlbumID: "a1", ExtraID: x.ID, Text: "win"})
	add(&store.SongAccompaniment{SongID: "s1", AccompanimentSongID: "s2", OffsetMs: 120, ShowLyrics: true})
	add(&store.SongMark{SongID: "s2", Kind: store.SongKindAccompaniment, FromLink: true})
	add(&store.LyricTranslation{SongID: "s1", Lang: "zh-CN", Content: "[00:01.00]啦啦\n", AI: true})
	s.db.Model(&store.AlbumMeta{}).Where("album_id = ?", "a1").Updates(map[string]any{"packaging": `{"type":"digipak"}`, "color": "#112233", "owned_copy": `{"purchased":"2020","shop":"Tower"}`})

	w := root.do("GET", "/api/albums/a1/export", nil)
	if w.Code != 200 {
		t.Fatalf("export: %d %s", w.Code, w.Body)
	}
	return w.Body.Bytes()
}

// packTarget is an empty Liner whose Navidrome lists nothing of the export yet.
func packTarget(t *testing.T) (*Server, http.Handler, *browser, *ndLibrary) {
	t.Helper()
	l := &ndLibrary{
		albums: []subsonic.Album{{ID: "x", Name: "Other", Artist: "O", ArtistID: "o"}},
		songs:  []subsonic.Song{{ID: "x1", AlbumID: "x", Title: "O", Path: "/nd/other/01.flac"}},
	}
	s, h, root := withLibrary(t, l, config.Config{MusicDir: t.TempDir(), DataDir: t.TempDir(), MaxUploadMB: 30})
	return s, h, root, l
}

func importPack(t *testing.T, root *browser, pack []byte) {
	t.Helper()
	var start struct{ ID string }
	json.Unmarshal(root.do("POST", "/api/import", nil).Body.Bytes(), &start)
	if w := uploadRaw(t, root, start.ID, "album.zip", pack); w.Code != 204 {
		t.Fatalf("upload: %d %s", w.Code, w.Body)
	}
	var plan importPlanResponse
	json.Unmarshal(root.do("POST", "/api/import/"+start.ID+"/plan", nil).Body.Bytes(), &plan)
	if len(plan.Albums) != 1 || !plan.Albums[0].Liner || plan.Ignored != 0 {
		t.Fatalf("plan: %+v", plan)
	}
	w := root.do("POST", "/api/import/"+start.ID+"/apply", map[string]any{"tidy": true, "albums": []string{plan.Albums[0].Key}})
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"errors":[]`) {
		t.Fatalf("apply: %d %s", w.Code, w.Body)
	}
}

// scanned has the target's Navidrome list the imported songs by new ids.
func (l *ndLibrary) scanned(s *Server, n int) {
	files, _ := s.tags.lib.Files("")
	al := subsonic.Album{ID: "b1", Name: "Album!", Artist: "Artist", ArtistID: "ar", Year: 2009}
	l.songs = l.songs[:1]
	for _, f := range files {
		if strings.HasSuffix(f, ".flac") && len(l.songs) <= n {
			id := "n1"
			if strings.Contains(f, "02 Two") {
				id = "n2"
			}
			l.songs = append(l.songs, subsonic.Song{ID: id, AlbumID: "b1", Title: id, Album: "Album!", Path: "/nd/" + f, DiscNumber: 1})
		}
	}
	al.Song = l.songs[1:]
	l.albums = []subsonic.Album{l.albums[0], al}
}

func pending(s *Server) (n int64) {
	s.db.Model(&store.PendingPack{}).Count(&n)
	return n
}

func TestImportTakesOverLinerData(t *testing.T) {
	pack := exported(t)
	s, _, root, l := packTarget(t)
	importPack(t, root, pack)
	ctx := context.Background()
	s.syncLibraryNow(ctx, true)
	if pending(s) != 1 {
		t.Fatal("not waiting for Navidrome")
	}
	l.scanned(s, 1) // only one of two songs so far
	s.syncLibraryNow(ctx, true)
	if pending(s) != 1 {
		t.Fatal("did not wait for the second song")
	}
	l.scanned(s, 2)
	s.syncLibraryNow(ctx, true)
	if pending(s) != 0 {
		t.Fatal("not taken over")
	}

	var m store.AlbumMeta
	s.db.First(&m, "album_id = ?", "b1")
	if m.Copy == nil || m.Copy.Purchased != "2020" || m.Copy.Shop != "Tower" {
		t.Fatalf("copy: %+v", m.Copy)
	}
	if m.Notes != "liner notes" || m.Color != "#112233" || m.Packaging != `{"type":"digipak"}` || m.ReleaseDate != "2016-03-02" || m.Title != "" || m.UpdatedBy == "" {
		t.Fatalf("meta: %+v", m)
	}
	var o, disc, cover store.Asset
	s.db.First(&o, "album_id = ? AND kind = ?", "b1", store.KindOriginal)
	s.db.First(&disc, "album_id = ? AND kind = ?", "b1", store.KindDisc)
	s.db.First(&cover, "album_id = ? AND kind = ?", "b1", store.KindCover)
	if o.ID == 0 || o.Name != "my scan.png" || disc.OriginalID != o.ID || disc.Cut == "" || disc.Size != 0 || disc.DiscNo != 1 || cover.ID == 0 {
		t.Fatalf("pictures: %+v\n%+v\n%+v", o, disc, cover)
	}
	if !s.files.Assets.Has(o.SHA256) || !s.files.Assets.Has(cover.SHA256) {
		t.Fatal("picture files are missing")
	}
	n := 0
	eachAssetFile(t, s, func() { n++ })
	if n != 2 { // not the exported copies of the parts
		t.Fatalf("%d picture files", n)
	}
	var pages []store.BookletPage
	s.db.Order("extra_id").Find(&pages, "album_id = ?", "b1")
	if len(pages) != 2 || pages[0].SongID != "n1" || pages[0].AssetID == nil || pages[1].ExtraID == 0 || pages[1].Text != "win" {
		t.Fatalf("pages: %+v", pages)
	}
	var name store.SongName
	s.db.First(&name, "song_id = ?", "n1")
	if name.Title != "いち" || name.Lang != "ja" || !name.Main {
		t.Fatalf("name: %+v", name)
	}
	var lyric store.Lyric
	var tr []store.LyricTranslation
	s.db.First(&lyric, "song_id = ?", "n1")
	s.db.Order("ai").Find(&tr, "song_id = ?", "n1")
	if lyric.Format != "elrc" || !strings.Contains(lyric.Content, "<00:01.50>") || len(tr) != 2 || !tr[1].AI {
		t.Fatalf("lyrics: %+v %+v", lyric, tr)
	}
	var acc store.SongAccompaniment
	s.db.First(&acc, "song_id = ?", "n1")
	if acc.AccompanimentSongID != "n2" || acc.OffsetMs != 120 || !acc.ShowLyrics || s.songKind("n2") != store.SongKindAccompaniment {
		t.Fatalf("accompaniment: %+v", acc)
	}
}

func eachAssetFile(t *testing.T, s *Server, each func()) {
	t.Helper()
	if err := s.files.Assets.RemoveFunc(func(string) bool { each(); return false }); err != nil {
		t.Fatal(err)
	}
}

func TestImportKeepsWhatIsThere(t *testing.T) {
	pack := exported(t)
	s, _, root, l := packTarget(t)
	s.db.Create(&store.AlbumMeta{AlbumID: "b1", Notes: "mine"})
	s.db.Create(&store.Lyric{SongID: "n1", Format: "text", Content: "mine"})
	s.db.Create(&store.SongName{SongID: "n1", Lang: "en", Title: "Mine", Main: true})
	s.db.Create(&store.BookletPage{AlbumID: "b1", Text: "mine"})
	s.db.Create(&store.Asset{AlbumID: "b1", Kind: store.KindDisc, DiscNo: 1, SHA256: "abc"})
	importPack(t, root, pack)
	l.scanned(s, 2)
	s.syncLibraryNow(context.Background(), true)
	if pending(s) != 0 {
		t.Fatal("not taken over")
	}
	var m store.AlbumMeta
	var lyric store.Lyric
	var names []store.SongName
	var discs []store.Asset
	var pages int64
	s.db.First(&m, "album_id = ?", "b1")
	s.db.First(&lyric, "song_id = ?", "n1")
	s.db.Find(&names, "song_id = ?", "n1")
	s.db.Find(&discs, "album_id = ? AND kind = ?", "b1", store.KindDisc)
	s.db.Model(&store.BookletPage{}).Where("album_id = ? AND extra_id = 0", "b1").Count(&pages)
	if m.Notes != "mine" || m.Color != "#112233" || lyric.Content != "mine" || len(names) != 1 || names[0].Title != "Mine" || len(discs) != 1 || discs[0].SHA256 != "abc" || pages != 1 {
		t.Fatalf("%+v %+v %+v %+v %d", m, lyric, names, discs, pages)
	}
}

// An export made before originals and cuts were in liner.json still imports,
// with the cut pictures; paths leading out of the folder are ignored.
func TestImportEarlierExport(t *testing.T) {
	pack := exported(t)
	z, err := zip.NewReader(bytes.NewReader(pack), int64(len(pack)))
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	w := zip.NewWriter(&out)
	for _, f := range z.File {
		if strings.Contains(f.Name, "/Originals/") {
			continue
		}
		r, _ := f.Open()
		data, _ := io.ReadAll(r)
		if strings.HasSuffix(f.Name, "liner.json") {
			var doc linerDoc
			json.Unmarshal(data, &doc)
			images := []exportImage{{File: "../../../secret.png", Kind: store.KindBack}}
			for _, im := range doc.Images {
				if im.Kind != store.KindOriginal {
					images = append(images, exportImage{File: im.File, Kind: im.Kind, DiscNo: im.DiscNo})
				}
			}
			doc.Images = images
			for i := range doc.Tracks {
				doc.Tracks[i].TitleLang = ""
			}
			data, _ = json.Marshal(doc)
		}
		e, _ := w.Create(f.Name)
		e.Write(data)
	}
	w.Close()

	s, _, root, l := packTarget(t)
	importPack(t, root, out.Bytes())
	l.scanned(s, 1)
	// the other song never turns up
	s.db.Model(&store.PendingPack{}).Where("1 = 1").Update("created_at", time.Now().Add(-2*packPatience))
	s.syncLibraryNow(context.Background(), true)
	var disc store.Asset
	s.db.First(&disc, "album_id = ? AND kind = ?", "b1", store.KindDisc)
	if pending(s) != 0 || disc.ID == 0 || disc.Cut != "" || disc.Size == 0 || disc.Mime != "image/jpeg" {
		t.Fatalf("disc: %+v", disc)
	}
	var name store.SongName
	s.db.First(&name, "song_id = ?", "n1")
	if !name.Main {
		t.Fatalf("name: %+v", name)
	}
}
