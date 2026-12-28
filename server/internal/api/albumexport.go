package api

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"go.senan.xyz/taglib"

	"liner/internal/store"
)

// exportAlbum sends the album as a zip: copies of its files with the tags
// Liner knows (the music folder's files are not touched), lyrics beside them,
// the pictures in Scans and everything else in liner.json. The files come
// from the music folder when Liner has it, else from Navidrome.
func (s *Server) exportAlbum(c *gin.Context) {
	var locate func(string) (string, bool)
	if s.tags.ready() {
		locate = s.tags.lib.Locate
	}
	p, err := s.albumPackage(work(c), c.Param("id"), locate)
	if err != nil {
		fail(c, err)
		return
	}
	if len(p.Tracks) == 0 {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "the album has no songs", "code": "albumEmpty"})
		return
	}
	if err := s.packOriginals(p); err != nil {
		fail(c, err)
		return
	}
	root := path.Base(p.Folder)
	if p.Detail.Artist != "" {
		root = fileNamePart(p.Detail.Artist + " - " + root)
	}
	c.Header("Content-Type", "application/zip")
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="album.zip"; filename*=UTF-8''%s`, url.PathEscape(root+".zip")))
	c.Header("Cache-Control", "no-store")
	c.Status(200)

	z := zip.NewWriter(c.Writer)
	if err := s.writeExport(c, z, root, p); err != nil {
		// the status is sent: a broken zip is all that can tell
		log.Printf("export album %s: %v", p.Album.ID, err)
		return
	}
	if err := z.Close(); err != nil {
		log.Printf("export album %s: %v", p.Album.ID, err)
	}
}

func (s *Server) writeExport(c *gin.Context, z *zip.Writer, root string, p *albumPack) error {
	now := time.Now()
	add := func(name string, method uint16, data []byte) error {
		w, err := z.CreateHeader(&zip.FileHeader{Name: root + "/" + name, Method: method, Modified: now})
		if err != nil {
			return err
		}
		_, err = w.Write(data)
		return err
	}
	var cover []byte
	if p.Cover.ID != 0 {
		var err error
		if cover, err = s.pictureFile(p.Cover.SHA256, p.Cover.Cut, maxCoverPx); err != nil {
			log.Printf("export album %s: cover: %v", p.Album.ID, err)
			cover = nil
		}
	}
	names := map[string]bool{}
	for _, t := range p.Tracks {
		name := uniqueName(names, path.Join(t.Sub, t.Name))
		if err := s.exportTrack(c, z, root+"/"+name, t, cover, now); err != nil {
			return fmt.Errorf("%s: %w", t.Song.Path, err)
		}
		stem := strings.TrimSuffix(name, path.Ext(name))
		for suffix, text := range t.Lyrics {
			if err := add(stem+"."+suffix, zip.Deflate, []byte(text)); err != nil {
				return err
			}
		}
	}
	if cover != nil {
		if err := add("cover"+imageExt(p.Cover.Mime), zip.Store, cover); err != nil {
			return err
		}
	}
	for i, im := range p.Images {
		data, err := s.imageData(im)
		if err != nil {
			log.Printf("export album %s: picture %s: %v", p.Album.ID, im.Name, err)
			continue
		}
		if err := add("Scans/"+im.Name, zip.Store, data); err != nil {
			return err
		}
		p.Images[i].sum = sha(data)
	}
	doc, err := json.MarshalIndent(s.linerDocument(p), "", "  ")
	if err != nil {
		return err
	}
	return add(packDocName, zip.Deflate, append(doc, '\n'))
}

// packOriginals adds the pictures the parts of the album are cut from. Only an
// export has them, to be cut anew after an import; the write-back leaves them
// to Liner.
func (s *Server) packOriginals(p *albumPack) error {
	var rows []store.Asset
	if err := s.db.Where("album_id = ? AND kind IN ?", p.Album.ID, []string{store.KindOriginal, store.KindCoverOriginal}).Order("id").Find(&rows).Error; err != nil {
		return err
	}
	have, taken := map[uint]bool{}, map[string]bool{}
	for _, im := range p.Images {
		have[im.row.ID] = true // the Cover Art Archive's are there already
	}
	for _, a := range rows {
		if have[a.ID] {
			continue
		}
		name := strings.TrimSuffix(a.Name, path.Ext(a.Name))
		if a.Kind == store.KindCoverOriginal {
			name = "cover"
		}
		name = uniqueName(taken, fileNamePart(firstText(name, "scan"))+imageExt(a.Mime))
		p.Images = append(p.Images, packImage{Name: "Originals/" + name, SHA256: a.SHA256, Mime: a.Mime, row: a})
	}
	return nil
}

// uniqueName adds " (2)" and so on before the extension of a name taken.
func uniqueName(taken map[string]bool, name string) string {
	ext := path.Ext(name)
	base := strings.TrimSuffix(name, ext)
	for n := 2; taken[strings.ToLower(name)]; n++ {
		name = fmt.Sprintf("%s (%d)%s", base, n, ext)
	}
	taken[strings.ToLower(name)] = true
	return name
}

// exportTrack copies a song's file to a temporary one, tags it and adds it.
func (s *Server) exportTrack(c *gin.Context, z *zip.Writer, name string, t *packTrack, cover []byte, now time.Time) error {
	tmp, err := os.CreateTemp("", "liner-export-*"+path.Ext(t.Name))
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := s.copyAudio(c, tmp, t); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	cur, err := taglib.ReadTags(tmp.Name())
	if err != nil {
		return fmt.Errorf("read tags: %w", err)
	}
	if ch := tagChanges(cur, t.Tags); len(ch) > 0 {
		if err := taglib.WriteTags(tmp.Name(), ch, 0); err != nil {
			return fmt.Errorf("write tags: %w", err)
		}
	}
	if cover != nil {
		if err := taglib.WriteImage(tmp.Name(), cover); err != nil {
			return fmt.Errorf("embed cover: %w", err)
		}
	}
	f, err := os.Open(tmp.Name())
	if err != nil {
		return err
	}
	defer f.Close()
	// audio does not get smaller in a zip
	w, err := z.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store, Modified: now})
	if err != nil {
		return err
	}
	_, err = io.Copy(w, f)
	return err
}

// copyAudio writes the song's file: the music folder's, else Navidrome's
// original (not transcoded).
func (s *Server) copyAudio(c *gin.Context, w io.Writer, t *packTrack) error {
	if t.Rel != "" {
		f, err := s.tags.lib.Open(t.Rel)
		if err == nil {
			defer f.Close()
			_, err = io.Copy(w, f)
			return err
		}
		log.Printf("export: %s: %v (asking Navidrome)", t.Rel, err)
	}
	res, err := s.sub.Raw(c.Request.Context(), s.creds(), "download", url.Values{"id": {t.Song.ID}}, nil)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	ct := res.Header.Get("Content-Type")
	if res.StatusCode != http.StatusOK || strings.Contains(ct, "json") || strings.Contains(ct, "xml") {
		return fmt.Errorf("navidrome download: %s (%s)", res.Status, ct)
	}
	_, err = io.Copy(w, res.Body)
	return err
}

// --- liner.json ---

// packDocName is the file in an export that says what the others cannot. An
// import reads it again (albumimport.go): fields may be added, but not renamed.
const packDocName = "liner.json"

type exportLyrics struct {
	Format       string              `json:"format"`
	Content      string              `json:"content"`
	Romaji       string              `json:"romaji,omitempty"`
	OffsetMs     int                 `json:"offsetMs,omitempty"`
	Source       string              `json:"source,omitempty"`
	Credits      string              `json:"credits,omitempty"`
	Instrumental bool                `json:"instrumental,omitempty"`
	Translations []exportTranslation `json:"translations,omitempty"`
}

type exportTranslation struct {
	Lang    string `json:"lang"`
	AI      bool   `json:"ai,omitempty"`
	Content string `json:"content"`
}

type exportTrack struct {
	File          string            `json:"file"`
	Disc          int               `json:"disc"`
	Track         int               `json:"track"`
	Title         string            `json:"title"`
	OriginalTitle string            `json:"originalTitle,omitempty"`
	Titles        map[string]string `json:"titles,omitempty"`
	TitleLang     string            `json:"titleLang,omitempty"` // of Title, when it is one of Titles
	Artist        string            `json:"artist,omitempty"`
	Duration      int               `json:"duration"`
	MusicBrainzID string            `json:"musicBrainzId,omitempty"`
	Kind          string            `json:"kind,omitempty"`
	Language      string            `json:"language,omitempty"`
	// Accompaniment is the file of the song's off-vocal version.
	Accompaniment           string        `json:"accompaniment,omitempty"`
	AccompanimentOffsetMs   int           `json:"accompanimentOffsetMs,omitempty"`
	AccompanimentShowLyrics bool          `json:"accompanimentShowLyrics,omitempty"`
	Lyrics                  *exportLyrics `json:"lyrics,omitempty"`
}

type exportPage struct {
	Title string `json:"title,omitempty"`
	Text  string `json:"text,omitempty"`
	Image string `json:"image,omitempty"` // in Scans
	Song  string `json:"song,omitempty"`  // file of the song it is the lyrics of
}

type exportExtra struct {
	Kind        string       `json:"kind"`
	Title       string       `json:"title,omitempty"`
	Format      string       `json:"format,omitempty"`
	Opens       string       `json:"opens,omitempty"`
	SingleSided bool         `json:"singleSided,omitempty"`
	Pages       []exportPage `json:"pages"`
}

// kindScan is what exports call an original from the Cover Art Archive.
const kindScan = "musicbrainz-scan"

type exportImage struct {
	File       string `json:"file"` // in Scans
	Kind       string `json:"kind"`
	DiscNo     int    `json:"discNo,omitempty"`
	Source     string `json:"source,omitempty"`
	SourceInfo string `json:"sourceInfo,omitempty"`
	Name       string `json:"name,omitempty"` // of an original
	SHA256     string `json:"sha256,omitempty"`
	// Original is the file it is cut from, and Cut which part of that (pictureCut).
	Original string          `json:"original,omitempty"`
	Cut      json.RawMessage `json:"cut,omitempty"`
}

type linerDoc struct {
	Liner      int    `json:"liner"`
	ExportedAt string `json:"exportedAt"`
	Album      struct {
		Name        string          `json:"name"`
		Artist      string          `json:"artist"`
		Artists     []string        `json:"artists,omitempty"`
		Year        int             `json:"year,omitempty"`
		ReleaseDate string          `json:"releaseDate,omitempty"`
		Digital     bool            `json:"digital,omitempty"`
		Genre       string          `json:"genre,omitempty"`
		Language    string          `json:"language,omitempty"`
		ReleaseID   string          `json:"musicBrainzReleaseId,omitempty"`
		Notes       string          `json:"notes,omitempty"`
		ObiText     string          `json:"obiText,omitempty"`
		Color       string          `json:"color,omitempty"`
		Ink         string          `json:"ink,omitempty"`
		Packaging   json.RawMessage `json:"packaging,omitempty"`
		// Copy is the disc its owner has
		Copy *store.OwnedCopy `json:"copy,omitempty"`
	} `json:"album"`
	Discs   []exportDisc  `json:"discs,omitempty"`
	Tracks  []exportTrack `json:"tracks"`
	Images  []exportImage `json:"images,omitempty"`
	Booklet []exportPage  `json:"booklet,omitempty"`
	Extras  []exportExtra `json:"extras,omitempty"`
}

type exportDisc struct {
	No    int    `json:"no"`
	Title string `json:"title"`
}

// linerDocument is everything of the album that files cannot carry.
func (s *Server) linerDocument(p *albumPack) linerDoc {
	d := p.Detail
	var doc linerDoc
	doc.Liner, doc.ExportedAt = 1, time.Now().UTC().Format(time.RFC3339)
	a := &doc.Album
	a.Name, a.Artist, a.Year, a.ReleaseDate, a.Digital, a.Genre = d.Name, d.Artist, d.Year, d.ReleaseDate, d.Digital, d.Genre
	a.Language, a.ReleaseID, a.Notes, a.ObiText, a.Color, a.Ink, a.Packaging = d.Language, d.ReleaseID, d.Notes, d.ObiText, d.Color, d.Ink, d.Packaging
	a.Copy = p.Meta.Copy
	if len(d.Artists) > 1 {
		for _, x := range d.Artists {
			a.Artists = append(a.Artists, x.Name)
		}
	}
	for _, disc := range d.Discs {
		if disc.Title != "" {
			doc.Discs = append(doc.Discs, exportDisc{disc.No, disc.Title})
		}
	}

	files := map[string]string{} // song -> file in the zip
	names := map[string]bool{}
	for _, t := range p.Tracks {
		files[t.View.ID] = uniqueName(names, path.Join(t.Sub, t.Name))
	}
	for _, t := range p.Tracks {
		v := t.View
		et := exportTrack{File: files[v.ID], Disc: v.DiscNumber, Track: v.Track, Title: v.Title, Titles: v.Titles,
			TitleLang: v.TitleLang, Artist: v.Artist,
			Duration: v.Duration, MusicBrainzID: t.Song.MusicBrainzID, Kind: v.Kind, Language: v.Language,
			Accompaniment: files[v.AccompanimentSongID]}
		if et.Accompaniment != "" {
			et.AccompanimentOffsetMs, et.AccompanimentShowLyrics = v.AccompanimentOffsetMs, v.AccompanimentShowLyrics
		}
		if v.OriginalTitle != nil {
			et.OriginalTitle = *v.OriginalTitle
		}
		if l := t.Lyric; l != nil {
			el := &exportLyrics{Format: l.Format, Content: l.Content, Romaji: l.Romaji, OffsetMs: l.OffsetMs,
				Source: l.Source, Credits: l.Credits, Instrumental: l.Instrumental}
			for _, tr := range t.Translations {
				el.Translations = append(el.Translations, exportTranslation{tr.Lang, tr.AI, tr.Content})
			}
			et.Lyrics = el
		}
		doc.Tracks = append(doc.Tracks, et)
	}

	byAsset := map[uint]string{}
	for _, im := range p.Images {
		if im.sum != "" {
			byAsset[im.row.ID] = im.Name
		}
	}
	for _, im := range p.Images {
		if im.sum == "" {
			continue
		}
		a := im.row
		x := exportImage{File: im.Name, Kind: a.Kind, DiscNo: a.DiscNo, Source: a.Source, SourceInfo: a.SourceInfo, Name: a.Name, SHA256: im.sum}
		if a.Kind == store.KindOriginal && a.Source == store.SourceCAA {
			x.Kind = kindScan
		}
		if of := byAsset[a.OriginalID]; a.OriginalID != 0 && of != "" && json.Valid([]byte(a.Cut)) {
			x.Original, x.Cut = of, json.RawMessage(a.Cut)
		}
		doc.Images = append(doc.Images, x)
	}

	page := func(pg store.BookletPage) exportPage {
		ep := exportPage{Title: pg.Title, Text: pg.Text, Song: files[pg.SongID]}
		if pg.AssetID != nil {
			ep.Image = byAsset[*pg.AssetID]
		}
		return ep
	}
	var pages []store.BookletPage
	s.db.Where("album_id = ?", p.Album.ID).Order("extra_id, position, id").Find(&pages)
	byExtra := map[uint][]exportPage{}
	for _, pg := range pages {
		byExtra[pg.ExtraID] = append(byExtra[pg.ExtraID], page(pg))
	}
	doc.Booklet = byExtra[0]
	var extras []store.Extra
	s.db.Where("album_id = ?", p.Album.ID).Order("position, id").Find(&extras)
	for _, x := range extras {
		doc.Extras = append(doc.Extras, exportExtra{Kind: x.Kind, Title: x.Title, Format: x.Format, Opens: x.Opens,
			SingleSided: x.SingleSided, Pages: append([]exportPage{}, byExtra[x.ID]...)})
	}
	return doc
}
