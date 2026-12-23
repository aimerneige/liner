package api

import (
	"context"
	"fmt"
	"maps"
	"path"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"liner/internal/lyrics"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// An album package is what Liner knows of an album, put the way music files
// carry it: the tags each file should have, a tidy name for every file and
// for the album's folder, the lyrics beside the songs and the pictures in a
// Scans folder. The export puts it in a zip with copies of the files; the
// write-back applies it to the music folder itself.
//
// Tags carry only what Liner sets or knows better than the file: nothing the
// file has is emptied. The year is the first release's (ORIGINALDATE) and the
// release date this edition's (RELEASEDATE and DATE), kept apart as
// everywhere in Liner.

type packTrack struct {
	Song subsonic.Song
	View SongView
	// Rel is the file in the music folder ("" when it is not there, or there
	// is no music folder); Sub is its folder within the album's.
	Rel string
	Sub string
	// Name is the tidy file name, extension included.
	Name string

	Lyric        *store.Lyric
	Translations []store.LyricTranslation
	// Tags are those Liner sets on the file.
	Tags map[string][]string
	// Lyrics: suffix ("lrc", "zh-CN.lrc") -> content, beside the file.
	Lyrics map[string]string
}

// Stem is Name without its extension.
func (t *packTrack) Stem() string { return strings.TrimSuffix(t.Name, path.Ext(t.Name)) }

type packImage struct {
	Name   string // in the Scans folder
	SHA256 string
	Cut    string // of the picture with that hash, see store.Asset
	Mime   string
	// one of
	asset uint
	scan  string // file of the release's kept scan
}

type albumPack struct {
	Album  *subsonic.Album
	Detail AlbumDetail
	Meta   store.AlbumMeta
	Tracks []*packTrack
	// Folder is the tidy album folder: "Artist/Album (Year)". Source is the
	// folder the album's files share now ("" for the music folder itself, or
	// when none of them is there).
	Folder string
	Source string
	// Cover is the asset embedded in every file; 0 = leave the files' own.
	Cover     store.Asset
	Images    []packImage
	MultiDisc bool
}

var unsafeName = strings.NewReplacer(
	"/", "／", "\\", "＼", ":", "：", "*", "＊", "?", "？", `"`, "＂", "<", "＜", ">", "＞", "|", "｜",
)

// maxNameBytes leaves room for an extension and a " (2)" in the 255 bytes most
// file systems allow.
const maxNameBytes = 200

// fileNamePart makes s safe as one file or folder name everywhere: characters
// Windows refuses become their full-width forms, control characters go, and
// it may not start with a dot (a hidden file) or end with a dot or a space.
func fileNamePart(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(unsafeName.Replace(s)), " ")
	if strings.HasPrefix(s, ".") {
		s = "．" + s[1:]
	}
	if len(s) > maxNameBytes {
		cut := maxNameBytes
		for cut > 0 && !utf8.RuneStart(s[cut]) {
			cut--
		}
		s = s[:cut]
	}
	s = strings.TrimRight(s, ". ")
	if s == "" {
		return "_"
	}
	return s
}

// albumFolderName is "Album (Year)", or the album alone without a year.
func albumFolderName(name string, year int) string {
	if year > 0 {
		return fileNamePart(fmt.Sprintf("%s (%d)", name, year))
	}
	return fileNamePart(name)
}

// trackFileName is "07 Title.flac", "2-07 Title.flac" when the album has more
// than one disc, the title alone without a track number.
func trackFileName(t *packTrack, multiDisc bool, digits int) string {
	ext := strings.ToLower(path.Ext(t.Rel))
	if ext == "" && t.Song.Suffix != "" {
		ext = "." + strings.ToLower(t.Song.Suffix)
	}
	title := fileNamePart(firstText(t.View.Title, t.Song.Title, "Track"))
	num := ""
	if t.Song.Track > 0 {
		num = fmt.Sprintf("%0*d ", digits, t.Song.Track)
		if multiDisc {
			num = fmt.Sprintf("%d-%s", max(t.Song.DiscNumber, 1), num)
		}
	}
	return num + title + ext
}

func firstText(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func imageExt(mime string) string {
	switch mime {
	case "image/png":
		return ".png"
	case "image/webp":
		return ".webp"
	case "image/gif":
		return ".gif"
	}
	return ".jpg"
}

// albumPackage gathers an album for export or write-back. locate finds a
// song's file in the music folder (nil when there is none).
func (s *Server) albumPackage(ctx context.Context, id string, locate func(navPath string) (string, bool)) (*albumPack, error) {
	a, err := s.sub.Album(ctx, s.creds(), id)
	if err != nil {
		return nil, err
	}
	p := &albumPack{Album: a, Detail: s.albumDetail(id, a)}
	s.db.Where("album_id = ?", id).Limit(1).Find(&p.Meta)

	songs := map[string]subsonic.Song{}
	for _, so := range a.Song {
		songs[so.ID] = so
	}
	discs := map[int]bool{}
	maxTrack := 0
	var ids []string
	for _, d := range p.Detail.Discs {
		for _, v := range d.Tracks {
			t := &packTrack{Song: songs[v.ID], View: v, Lyrics: map[string]string{}}
			if locate != nil {
				t.Rel, _ = locate(t.Song.Path)
			}
			p.Tracks = append(p.Tracks, t)
			discs[max(v.DiscNumber, 1)] = true
			maxTrack = max(maxTrack, v.Track)
			ids = append(ids, v.ID)
		}
	}
	p.MultiDisc = len(discs) > 1
	p.Source = sourceFolder(p.Tracks)

	var lyricRows []store.Lyric
	var translations []store.LyricTranslation
	if len(ids) > 0 {
		s.db.Where("song_id IN ?", ids).Find(&lyricRows)
		s.db.Where("song_id IN ?", ids).Order("lang, ai").Find(&translations)
	}
	byID := map[string]*packTrack{}
	for _, t := range p.Tracks {
		byID[t.View.ID] = t
	}
	for i := range lyricRows {
		if t := byID[lyricRows[i].SongID]; t != nil {
			t.Lyric = &lyricRows[i]
		}
	}
	for _, tr := range translations {
		if t := byID[tr.SongID]; t != nil {
			t.Translations = append(t.Translations, tr)
		}
	}

	if err := s.packImages(p); err != nil {
		return nil, err
	}
	marks := s.creditMarks()
	digits := max(2, len(strconv.Itoa(maxTrack)))
	for _, t := range p.Tracks {
		t.Name = trackFileName(t, p.MultiDisc, digits)
		p.trackLyrics(t)
		t.Tags = p.trackTags(t, marks)
	}
	p.Folder = albumFolderName(p.Detail.Name, p.Detail.Year)
	if artist := strings.TrimSpace(p.Detail.Artist); artist != "" {
		p.Folder = fileNamePart(artist) + "/" + p.Folder
	}
	return p, nil
}

// silent: a song marked as having no vocals, or whose lyric says so.
func (t *packTrack) silent() bool {
	return t.View.Kind != "" || t.Lyric != nil && t.Lyric.Instrumental
}

// trackLyrics are the main lyric as line-synced LRC (or plain text when it is
// not synced), its romaji and its translations.
func (p *albumPack) trackLyrics(t *packTrack) {
	if t.Lyric == nil || t.silent() {
		return
	}
	l := t.Lyric
	switch l.Format {
	case "lrc", "elrc", "yrc":
		if lrc := lyrics.LineLRC(l.Content, l.OffsetMs); lrc != "" {
			t.Lyrics["lrc"] = lrc
		}
	case "text":
		if text := strings.TrimSpace(l.Content); text != "" {
			t.Lyrics["txt"] = text + "\n"
		}
	}
	if l.Romaji != "" {
		if lrc := lyrics.LineLRC(l.Romaji, l.OffsetMs); lrc != "" {
			t.Lyrics["ja-Latn.lrc"] = lrc
		}
	}
	for _, tr := range t.Translations {
		if lrc := lyrics.LineLRC(tr.Content, l.OffsetMs); lrc != "" && tr.Lang != "" {
			// people's translations come first; AI's beside one is named apart
			name := fileNamePart(tr.Lang) + ".lrc"
			if tr.AI && t.Lyrics[name] != "" {
				name = fileNamePart(tr.Lang) + ".ai.lrc"
			}
			t.Lyrics[name] = lrc
		}
	}
}

// LyricsTag is the main lyric for the LYRICS tag.
func (t *packTrack) LyricsTag() string {
	return firstText(t.Lyrics["lrc"], t.Lyrics["txt"])
}

// trackTags are the tags Liner sets on a song's file.
func (p *albumPack) trackTags(t *packTrack, marks creditMarks) map[string][]string {
	d := p.Detail
	tags := map[string][]string{}
	set := func(k string, v ...string) {
		var vals []string
		for _, s := range v {
			if s = strings.TrimSpace(s); s != "" {
				vals = append(vals, s)
			}
		}
		if len(vals) > 0 {
			tags[k] = vals
		}
	}
	// what Navidrome shows is the file's, or worked out from it: only what is
	// set in Liner is written
	if t.View.OriginalTitle != nil {
		set("TITLE", t.View.Title)
	}
	if p.Meta.Title != "" {
		set("ALBUM", d.Name)
	}
	if p.Meta.Artist != "" {
		set("ALBUMARTIST", d.Artist)
	}
	if len(d.Artists) > 1 && !d.ArtistsTagged {
		names := make([]string, len(d.Artists))
		for i, x := range d.Artists {
			names[i] = x.Name
		}
		set("ALBUMARTISTS", names...)
	}
	if len(t.Song.Artists) <= 1 && t.Song.Artist != "" {
		if names := marks.split(t.Song.Artist); !whole(t.Song.Artist, names) {
			set("ARTISTS", names...)
		}
	}
	if p.Meta.Year > 0 {
		set("ORIGINALDATE", fmt.Sprintf("%04d", p.Meta.Year))
	}
	if p.Meta.ReleaseDate != "" {
		set("RELEASEDATE", p.Meta.ReleaseDate)
		set("DATE", p.Meta.ReleaseDate)
	}
	// the album's genre is one of its songs': only Liner's own goes to all
	if p.Meta.Genre != "" {
		set("GENRE", p.Meta.Genre)
	}
	set("MUSICBRAINZ_ALBUMID", d.ReleaseID)
	set("LYRICS", t.LyricsTag())
	return tags
}

// tagChanges are the tags of want that the file (cur) does not have yet.
func tagChanges(cur, want map[string][]string) map[string][]string {
	out := map[string][]string{}
	for k, v := range want {
		have := cur[k]
		switch k {
		case "ORIGINALDATE":
			// a fuller date of the same year stays
			if have == nil {
				have = cur["ORIGINALYEAR"]
			}
			if len(have) > 0 && strings.HasPrefix(strings.TrimSpace(have[0]), v[0]) {
				continue
			}
		case "LYRICS":
			if len(have) > 0 && strings.TrimSpace(strings.ReplaceAll(have[0], "\r\n", "\n")) == strings.TrimSpace(v[0]) {
				continue
			}
		case "MUSICBRAINZ_ALBUMID":
			if len(have) > 0 && strings.EqualFold(strings.TrimSpace(have[0]), v[0]) {
				continue
			}
		}
		if trimmed(have, v) {
			continue
		}
		out[k] = v
	}
	if _, ok := out["ORIGINALDATE"]; ok && cur["ORIGINALYEAR"] != nil {
		out["ORIGINALYEAR"] = []string{out["ORIGINALDATE"][0][:4]}
	}
	return out
}

func trimmed(a, b []string) bool {
	return slices.EqualFunc(a, b, func(x, y string) bool { return strings.TrimSpace(x) == strings.TrimSpace(y) })
}

// albumAssetNames name the pictures of the case in the Scans folder.
var albumAssetNames = map[string]string{
	store.KindCover: "cover", store.KindFront: "front", store.KindBack: "back", store.KindSpine: "spine",
	store.KindSpineRight: "spine-right", store.KindDisc: "disc", store.KindObi: "obi",
	store.KindSlipcase: "slipcase", store.KindSlipcaseTop: "slipcase-top", store.KindSlipcaseBottom: "slipcase-bottom",
	store.KindBookletBack: "booklet-back", store.KindBackInside: "back-inside",
	store.KindSpineInside: "spine-inside", store.KindSpineRightInside: "spine-right-inside",
}

// packImages lists the album's pictures: those of the case, the booklet's and
// extras' pages, its photos, and the kept scans of its release.
func (s *Server) packImages(p *albumPack) error {
	id := p.Album.ID
	var assets []store.Asset
	if err := s.db.Where("album_id = ? AND kind IN ?", id, slices.Collect(maps.Keys(albumAssetNames))).Order("kind, disc_no, id").Find(&assets).Error; err != nil {
		return err
	}
	slices.SortStableFunc(assets, func(a, b store.Asset) int {
		return strings.Compare(albumAssetNames[a.Kind], albumAssetNames[b.Kind])
	})
	for _, a := range assets {
		name := albumAssetNames[a.Kind]
		if a.Kind == store.KindDisc {
			name += strconv.Itoa(max(a.DiscNo, 1))
		}
		if a.Kind == store.KindCover {
			p.Cover = a
		}
		p.Images = append(p.Images, packImage{Name: name + imageExt(a.Mime), SHA256: a.SHA256, Cut: a.Cut, Mime: a.Mime, asset: a.ID})
	}

	var pages []store.BookletPage
	if err := s.db.Where("album_id = ? AND asset_id IS NOT NULL", id).Order("extra_id, position, id").Find(&pages).Error; err != nil {
		return err
	}
	var extras []store.Extra
	s.db.Where("album_id = ?", id).Order("position, id").Find(&extras)
	extraNo := map[uint]int{}
	for i, x := range extras {
		extraNo[x.ID] = i + 1
	}
	var pageAssets []store.Asset
	if ids := pageAssetIDs(pages); len(ids) > 0 {
		s.db.Where("id IN ?", ids).Find(&pageAssets)
	}
	pa := map[uint]store.Asset{}
	for _, a := range pageAssets {
		pa[a.ID] = a
	}
	n := map[uint]int{}
	for _, pg := range pages {
		a, ok := pa[*pg.AssetID]
		if !ok {
			continue
		}
		n[pg.ExtraID]++
		name := fmt.Sprintf("booklet-%02d", n[pg.ExtraID])
		if pg.ExtraID != 0 {
			name = fmt.Sprintf("extra%d-%02d", extraNo[pg.ExtraID], n[pg.ExtraID])
		}
		p.Images = append(p.Images, packImage{Name: name + imageExt(a.Mime), SHA256: a.SHA256, Cut: a.Cut, Mime: a.Mime, asset: a.ID})
	}

	var photos []store.Asset
	s.db.Where("album_id = ? AND kind = ?", id, store.KindPhoto).Order("id").Find(&photos)
	for i, a := range photos {
		p.Images = append(p.Images, packImage{Name: fmt.Sprintf("photo-%02d%s", i+1, imageExt(a.Mime)), SHA256: a.SHA256, Cut: a.Cut, Mime: a.Mime, asset: a.ID})
	}

	if p.Detail.ReleaseID != "" {
		var scans []store.ReleaseScan
		s.db.Where("release_id = ? AND original AND sha256 <> ''", p.Detail.ReleaseID).Order("position, file").Find(&scans)
		for _, sc := range scans {
			name := "caa-" + strings.TrimSuffix(sc.File, path.Ext(sc.File))
			p.Images = append(p.Images, packImage{Name: fileNamePart(name) + imageExt(sc.Mime), SHA256: sc.SHA256, Mime: sc.Mime, scan: sc.File})
		}
	}
	taken := map[string]bool{}
	for i := range p.Images {
		p.Images[i].Name = uniqueName(taken, p.Images[i].Name)
	}
	return nil
}

func pageAssetIDs(pages []store.BookletPage) []uint {
	var ids []uint
	for _, pg := range pages {
		ids = append(ids, *pg.AssetID)
	}
	return ids
}

// imageData reads a picture of the package.
func (s *Server) imageData(im packImage) ([]byte, error) {
	if im.scan != "" {
		return s.files.Scans.Read(im.SHA256)
	}
	return s.pictureFile(im.SHA256, im.Cut, 0)
}

// sourceFolder is the folder the located files share; each track's Sub is
// then its folder below it (a disc's own folder).
func sourceFolder(tracks []*packTrack) string {
	var common []string
	first := true
	for _, t := range tracks {
		if t.Rel == "" {
			continue
		}
		dir := strings.Split(path.Dir(t.Rel), "/")
		if dir[0] == "." {
			dir = nil
		}
		if first {
			common, first = dir, false
			continue
		}
		n := 0
		for n < len(common) && n < len(dir) && common[n] == dir[n] {
			n++
		}
		common = common[:n]
	}
	folder := strings.Join(common, "/")
	for _, t := range tracks {
		if t.Rel == "" {
			continue
		}
		sub := path.Dir(t.Rel)
		if sub == "." {
			sub = ""
		}
		t.Sub = strings.TrimPrefix(strings.TrimPrefix(sub, folder), "/")
	}
	return folder
}
