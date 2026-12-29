package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm/clause"

	"liner/internal/langtag"
	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// An album exported by an earlier Liner brings its liner.json along when it is imported.
// The file goes into the music folder with the songs, and once Navidrome has
// scanned them what it says is saved for their new ids. It only fills in: what
// Liner has of the album already stays as it is.

const (
	maxPackDoc = 64 << 20
	// packPatience is how long songs Navidrome does not list are waited for
	// when it lists others of the album.
	packPatience = time.Hour
	packTTL      = 30 * 24 * time.Hour
)

// packDocName is the file in an export that says what the others cannot.
// Liner no longer makes exports, but still reads those people have: the fields
// stay as they were written.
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

func isPackDoc(name string) bool { return strings.EqualFold(name, packDocName) }

// readPackDoc is nil for a file that is no export's liner.json.
func readPackDoc(r io.Reader) *linerDoc {
	data, err := io.ReadAll(io.LimitReader(r, maxPackDoc+1))
	var doc linerDoc
	if err != nil || len(data) > maxPackDoc || json.Unmarshal(data, &doc) != nil || doc.Liner < 1 || len(doc.Tracks) == 0 {
		return nil
	}
	return &doc
}

func readPackFile(name string) *linerDoc {
	f, err := os.Open(name)
	if err != nil {
		return nil
	}
	defer f.Close()
	return readPackDoc(f)
}

// applyPacks puts back what imported exports know of the albums in the library.
func (s *Server) applyPacks(ctx context.Context, songs []store.SongRef) {
	if !s.tags.ready() {
		return
	}
	var waiting []store.PendingPack
	if err := s.db.Order("id").Find(&waiting).Error; err != nil {
		log.Printf("imported albums: %v", err)
		return
	}
	for _, p := range waiting {
		if ctx.Err() != nil {
			return
		}
		done, err := s.applyPack(ctx, p, songs)
		if err != nil {
			log.Printf("import %s: %v", p.Path, err)
		}
		if !done && time.Since(p.CreatedAt) > packTTL {
			log.Printf("import %s: given up, Navidrome does not list its songs", p.Path)
			done = true
		}
		if done {
			if err := s.db.Delete(&store.PendingPack{}, p.ID).Error; err != nil {
				log.Printf("import %s: %v", p.Path, err)
			}
		}
	}
}

// applyPack returns false while there is something to wait for.
func (s *Server) applyPack(ctx context.Context, p store.PendingPack, songs []store.SongRef) (bool, error) {
	f, err := s.tags.lib.Open(p.Path)
	if err != nil {
		return errors.Is(err, fs.ErrNotExist), err
	}
	doc := readPackDoc(f)
	f.Close()
	if doc == nil {
		return true, errors.New("not a liner.json")
	}

	dir := path.Dir(p.Path)
	tracks := map[string]int{} // path in the music folder -> index
	names := map[string]bool{}
	for i, t := range doc.Tracks {
		file, ok := cleanUploadPath(t.File)
		if rel := path.Join(dir, file); ok && s.tags.lib.Exists(rel) {
			tracks[rel] = i
			names[path.Base(rel)] = true
		}
	}
	ids := make([]string, len(doc.Tracks)) // the song each track is now
	inAlbum := map[string]int{}
	found := 0
	for _, so := range songs {
		// only a file of the same name is worth looking for
		if !names[path.Base(strings.ReplaceAll(so.Path, "\\", "/"))] {
			continue
		}
		rel, ok := s.tags.lib.Locate(so.Path)
		if !ok {
			continue
		}
		if i, ok := tracks[rel]; ok && ids[i] == "" {
			ids[i] = so.SongID
			inAlbum[so.AlbumID]++
			found++
		}
	}
	if found == 0 || found < len(tracks) && time.Since(p.CreatedAt) < packPatience {
		return len(tracks) == 0, nil
	}
	album, most := "", 0
	for id, n := range inAlbum {
		if n > most || n == most && id < album {
			album, most = id, n
		}
	}
	a, err := s.sub.Album(ctx, s.creds(), album)
	if err != nil {
		return false, err
	}
	in := &packImport{s: s, doc: doc, album: a, now: s.albumDetail(album, a), user: p.CreatedBy,
		songs: map[string]string{}, pics: map[string]*packPicture{}}
	for i, t := range doc.Tracks {
		if ids[i] != "" {
			in.songs[t.File] = ids[i]
		}
	}
	in.readPictures(path.Join(dir, "Scans"))
	var files []newPicture
	for _, pic := range in.pics {
		files = append(files, newPicture{pic.asset.SHA256, pic.read})
	}
	err = s.picturesTransaction(files, true, func(tx *assetTx) error {
		if err := in.save(tx); err != nil {
			return err
		}
		return tx.Delete(&store.PendingPack{}, p.ID).Error
	})
	if err != nil {
		return false, err
	}
	// a file nothing uses, e.g. of a part the album had already
	s.assetsMu.Lock()
	for _, f := range files {
		s.removeUnusedPicture(f.SHA256, "")
	}
	s.assetsMu.Unlock()
	log.Printf("import %s: Liner's data of %q taken over for %d songs", p.Path, a.Name, found)
	return true, nil
}

// packImport is an exported album on its way back into the database.
type packImport struct {
	s     *Server
	doc   *linerDoc
	album *subsonic.Album
	now   AlbumDetail // what Liner shows of it so far
	user  string
	songs map[string]string // file in the export -> song
	pics  map[string]*packPicture
}

type packPicture struct {
	exportImage
	asset store.Asset
	read  func() ([]byte, error)
	id    uint // of an original, once it is saved
}

// readPictures checks the pictures of the export. One that is missing, not a
// picture or not the exported one is left out.
func (in *packImport) readPictures(dir string) {
	lib, limit := in.s.tags.lib, in.s.cfg.MaxUploadMB<<20
	for _, im := range in.doc.Images {
		file, ok := cleanUploadPath(im.File)
		if !ok || in.pics[im.File] != nil {
			continue
		}
		rel := path.Join(dir, file)
		read := func() ([]byte, error) {
			f, err := lib.Open(rel)
			if err != nil {
				return nil, err
			}
			defer f.Close()
			data, err := io.ReadAll(io.LimitReader(f, limit+1))
			if err == nil && int64(len(data)) > limit {
				err = errTooLarge
			}
			return data, err
		}
		data, err := read()
		var a *store.Asset
		if err == nil {
			a, err = scanAsset(data)
		}
		if err == nil && im.SHA256 != "" && im.SHA256 != a.SHA256 {
			err = errors.New("another picture has its name")
		}
		if err != nil {
			log.Printf("import picture %s: %v", rel, err)
			continue
		}
		sum := a.SHA256
		in.pics[im.File] = &packPicture{exportImage: im, asset: *a, read: func() ([]byte, error) {
			data, err := read()
			if err == nil && sha(data) != sum {
				err = fmt.Errorf("%s changed while it was read", rel)
			}
			return data, err
		}}
	}
}

// clip makes text of a file fit its column.
func clip(s string, n int) string {
	s = strings.TrimSpace(noNUL(strings.ToValidUTF8(s, "")))
	if utf8.RuneCountInString(s) > n {
		s = string([]rune(s)[:n])
	}
	return s
}

func (in *packImport) save(tx *assetTx) error {
	for _, step := range []func(*assetTx) error{in.saveMeta, in.savePictures, in.savePages, in.saveSongs} {
		if err := step(tx); err != nil {
			return err
		}
	}
	return nil
}

// saveMeta keeps what the files' tags do not say already. Title and artist are
// left out: the exported files have Liner's.
func (in *packImport) saveMeta(tx *assetTx) error {
	m := store.AlbumMeta{AlbumID: in.album.ID}
	if err := tx.Where("album_id = ?", m.AlbumID).Limit(1).Find(&m).Error; err != nil {
		return err
	}
	a, now := in.doc.Album, in.now
	var cols []string
	set := func(col string, to *string, now, v string) {
		if *to == "" && v != "" && v != now {
			*to = v
			cols = append(cols, col)
		}
	}
	if m.Year == 0 && a.Year >= 1000 && a.Year <= 9999 && a.Year != now.Year {
		m.Year = a.Year
		cols = append(cols, "year")
	}
	if a.Digital && !m.Digital {
		m.Digital = true
		cols = append(cols, "digital")
	}
	if date, ok := parseReleaseDate(a.ReleaseDate); ok {
		set("release_date", &m.ReleaseDate, now.ReleaseDate, date)
	}
	set("genre", &m.Genre, now.Genre, clip(a.Genre, 191))
	set("notes", &m.Notes, "", noNUL(a.Notes))
	set("obi_text", &m.ObiText, "", clip(a.ObiText, 512))
	if store.SongLanguages[a.Language] {
		set("language", &m.Language, "", a.Language)
	}
	if hexColor.MatchString(a.Color) {
		set("color", &m.Color, "", a.Color)
	}
	if hexColor.MatchString(a.Ink) {
		set("ink", &m.Ink, "", a.Ink)
	}
	if musicbrainz.IsID(a.ReleaseID) {
		set("release_id", &m.ReleaseID, "", a.ReleaseID)
	}
	if text, err := normalizePackaging(a.Packaging); err == nil {
		set("packaging", &m.Packaging, "", text)
	}
	if a.Copy != nil && m.Copy == nil {
		if copy, err := tidyCopy(*a.Copy); err == nil {
			m.Copy = &copy
			cols = append(cols, "owned_copy")
		}
	}
	if len(cols) == 0 {
		return nil
	}
	m.UpdatedAt, m.UpdatedBy = time.Now(), in.user
	return tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "album_id"}},
		DoUpdates: clause.AssignmentColumns(append(cols, "updated_at", "updated_by")),
	}).Create(&m).Error
}

// row is a picture as an asset: cut from its original again when that came
// along, else the picture as it was exported.
func (in *packImport) row(pic *packPicture, kind string) store.Asset {
	a := pic.asset
	if o := in.pics[pic.Original]; o != nil && o.id != 0 {
		if cut, text, err := parseCut(string(pic.Cut)); err == nil {
			w, h := cut.size(o.asset.Width, o.asset.Height)
			a = store.Asset{OriginalID: o.id, Cut: text, SHA256: o.asset.SHA256, Mime: "image/jpeg", Width: w, Height: h}
		}
	}
	a.AlbumID, a.Kind = in.album.ID, kind
	a.Source, a.SourceInfo = clip(pic.Source, 32), noNUL(pic.SourceInfo)
	return a
}

func (in *packImport) savePictures(tx *assetTx) error {
	id := in.album.ID
	var have []store.Asset
	if err := tx.Where("album_id = ?", id).Order("id").Find(&have).Error; err != nil {
		return err
	}
	find := func(match func(a store.Asset) bool) *store.Asset {
		if i := slices.IndexFunc(have, match); i >= 0 {
			return &have[i]
		}
		return nil
	}
	hasCover := find(func(a store.Asset) bool { return a.Kind == store.KindCover }) != nil

	// originals first: the parts are cut from them
	for _, im := range in.doc.Images {
		pic := in.pics[im.File]
		if pic == nil || pic.id != 0 {
			continue
		}
		a := pic.asset
		a.AlbumID, a.Kind, a.Name = id, store.KindOriginal, originalName(clip(im.Name, 200))
		switch im.Kind {
		case store.KindOriginal:
		case store.KindCoverOriginal:
			// it goes with the cover, so it is nothing without one
			if hasCover || !slices.ContainsFunc(in.doc.Images, func(x exportImage) bool {
				return x.Kind == store.KindCover && x.Original == im.File && in.pics[x.File] != nil
			}) {
				continue
			}
			a.Kind = store.KindCoverOriginal
		case kindScan:
			var info store.ScanInfo
			if json.Unmarshal([]byte(im.SourceInfo), &info) == nil && musicbrainz.IsID(info.Release) && info.File != "" {
				a.Source, a.SourceInfo = store.SourceCAA, info.Text()
			}
		default:
			continue
		}
		if a.Name == "" && a.Kind == store.KindOriginal {
			a.Name = path.Base(im.File)
		}
		if same := find(func(x store.Asset) bool {
			return x.Kind == store.KindOriginal && a.Kind == x.Kind && x.SHA256 == a.SHA256
		}); same != nil {
			pic.id = same.ID
			continue
		}
		if err := tx.Create(&a).Error; err != nil {
			return err
		}
		pic.id = a.ID
		have = append(have, a)
	}

	for _, im := range in.doc.Images {
		pic := in.pics[im.File]
		if pic == nil || im.Kind != store.KindPhoto && !store.AlbumAssetKinds[im.Kind] {
			continue
		}
		a := in.row(pic, im.Kind)
		if im.Kind == store.KindDisc {
			a.DiscNo = max(im.DiscNo, 1)
		}
		if find(func(x store.Asset) bool {
			if a.Kind == store.KindPhoto {
				return x.Kind == a.Kind && x.SHA256 == a.SHA256 && x.Cut == a.Cut
			}
			return x.Kind == a.Kind && x.DiscNo == a.DiscNo
		}) != nil {
			continue
		}
		if err := tx.createPicture(&a); err != nil {
			return err
		}
		have = append(have, a)
	}
	return nil
}

// savePages adds the booklet and the extras, each only when the album has none.
func (in *packImport) savePages(tx *assetTx) error {
	id := in.album.ID
	var pages, extras int64
	if err := tx.Model(&store.BookletPage{}).Where("album_id = ? AND extra_id = 0", id).Count(&pages).Error; err != nil {
		return err
	}
	if err := tx.Model(&store.Extra{}).Where("album_id = ?", id).Count(&extras).Error; err != nil {
		return err
	}
	if pages == 0 {
		if err := in.addPages(tx, 0, in.doc.Booklet); err != nil {
			return err
		}
	}
	if extras > 0 {
		return nil
	}
	oneOf := func(v string, allowed []string, other string) string {
		if slices.Contains(allowed, v) {
			return v
		}
		return other
	}
	for i, x := range in.doc.Extras {
		row := store.Extra{AlbumID: id, Position: i, Title: clip(x.Title, 200), SingleSided: x.SingleSided,
			Kind: oneOf(x.Kind, store.ExtraKinds, "other"), Format: oneOf(x.Format, store.ExtraFormats, "card"),
			Opens: oneOf(x.Opens, []string{"side", "top"}, "side")}
		if err := tx.Create(&row).Error; err != nil {
			return err
		}
		if err := in.addPages(tx, row.ID, x.Pages); err != nil {
			return err
		}
	}
	return nil
}

func (in *packImport) addPages(tx *assetTx, extra uint, pages []exportPage) error {
	n := 0
	for _, p := range pages {
		row := store.BookletPage{AlbumID: in.album.ID, ExtraID: extra, Position: n, Title: clip(p.Title, 512), Text: noNUL(p.Text), SongID: in.songs[p.Song]}
		if pic := in.pics[p.Image]; pic != nil {
			a := in.row(pic, store.KindBooklet)
			if err := tx.createPicture(&a); err != nil {
				return err
			}
			row.AssetID = &a.ID
		} else if strings.TrimSpace(row.Title+row.Text) == "" {
			continue
		}
		if err := tx.Create(&row).Error; err != nil {
			return err
		}
		n++
	}
	return nil
}

func (in *packImport) saveSongs(tx *assetTx) error {
	add := func(row any) error { return tx.Clauses(clause.OnConflict{DoNothing: true}).Create(row).Error }
	for _, t := range in.doc.Tracks {
		id := in.songs[t.File]
		if id == "" {
			continue
		}
		if songKinds[t.Kind] {
			if err := add(&store.SongMark{SongID: id, Kind: t.Kind, UpdatedBy: in.user}); err != nil {
				return err
			}
		}
		// the album's own language comes with every song
		if store.SongLanguages[t.Language] && t.Language != in.doc.Album.Language {
			if err := add(&store.SongLanguage{SongID: id, Language: t.Language, UpdatedBy: in.user}); err != nil {
				return err
			}
		}
		if err := in.saveNames(tx, id, t); err != nil {
			return err
		}
		if err := in.saveLyrics(tx, id, t.Lyrics); err != nil {
			return err
		}
		if acc := in.songs[t.Accompaniment]; acc != "" && acc != id {
			row := store.SongAccompaniment{SongID: id, AccompanimentSongID: acc, ShowLyrics: t.AccompanimentShowLyrics,
				OffsetMs: min(max(t.AccompanimentOffsetMs, -30000), 30000), UpdatedBy: in.user}
			res := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&row)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected > 0 {
				if err := markLinked(tx.DB, acc, in.user); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func (in *packImport) saveNames(tx *assetTx, id string, t exportTrack) error {
	var n int64
	if err := tx.Model(&store.SongName{}).Where("song_id = ?", id).Count(&n).Error; err != nil || n > 0 {
		return err
	}
	main := t.TitleLang
	var rows []store.SongName
	langs := make([]string, 0, len(t.Titles))
	for lang := range t.Titles {
		langs = append(langs, lang)
	}
	slices.Sort(langs)
	for _, lang := range langs {
		title := strings.Join(strings.Fields(clip(t.Titles[lang], 512)), " ")
		if lang == "" || langtag.Normalize(lang) != lang || title == "" || len(rows) == maxSongNames {
			continue
		}
		// earlier exports do not say which one is shown
		if main == "" && t.OriginalTitle != "" && t.Titles[lang] == t.Title {
			main = lang
		}
		rows = append(rows, store.SongName{SongID: id, Lang: lang, Title: title, Main: lang == main, UpdatedBy: in.user})
	}
	if len(rows) == 0 {
		return nil
	}
	return tx.Create(&rows).Error
}

func (in *packImport) saveLyrics(tx *assetTx, id string, l *exportLyrics) error {
	if l == nil || strings.TrimSpace(l.Content) == "" && !l.Instrumental {
		return nil
	}
	input := lyricsInput{Format: l.Format, Content: noNUL(l.Content), Romaji: noNUL(l.Romaji), OffsetMs: l.OffsetMs,
		Source: clip(l.Source, 32), Credits: clip(l.Credits, 512), Instrumental: l.Instrumental}
	for _, t := range l.Translations {
		input.Translations = append(input.Translations, translationInput{Lang: t.Lang, AI: t.AI, Content: noNUL(t.Content)})
	}
	if err := writeLyricIn(tx.DB, id, in.user, input, false); err != nil && !errors.Is(err, errLyricExists) && !errors.Is(err, errTranslations) {
		return err
	}
	return nil
}
