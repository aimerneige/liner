package api

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"slices"
	"sort"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
)

type SongView struct {
	ID                    string `json:"id"`
	Title                 string `json:"title"`
	Album                 string `json:"album"`
	AlbumID               string `json:"albumId"`
	Artist                string `json:"artist"`
	ArtistID              string `json:"artistId,omitempty"`
	Track                 int    `json:"track"`
	DiscNumber            int    `json:"discNumber"`
	Year                  int    `json:"year,omitempty"`
	Duration              int    `json:"duration"`
	CoverURL              string `json:"coverUrl"`
	Suffix                string `json:"suffix,omitempty"`
	BitRate               int    `json:"bitRate,omitempty"`
	SampleRate            int    `json:"sampleRate,omitempty"`
	BitDepth              int    `json:"bitDepth,omitempty"`
	ContentType           string `json:"contentType,omitempty"`
	Starred               bool   `json:"starred"`
	HasLyrics             bool   `json:"hasLyrics"`
	AccompanimentSongID   string `json:"accompanimentSongId,omitempty"`
	AccompanimentOffsetMs int    `json:"accompanimentOffsetMs,omitempty"`
	IsAccompaniment       bool   `json:"isAccompaniment,omitempty"`
	// VocalSongID: for an accompaniment, the song it is bound to
	VocalSongID string `json:"vocalSongId,omitempty"`
	// the link's "show lyrics while the accompaniment plays" switch, seen from
	// the song (AccompanimentShowLyrics) and from the accompaniment
	AccompanimentShowLyrics bool `json:"accompanimentShowLyrics,omitempty"`
	VocalShowLyrics         bool `json:"vocalShowLyrics,omitempty"`
	// Kind is a hand-set mark: "accompaniment" or "instrumental"; empty = normal song
	Kind string `json:"kind,omitempty"`
	// OriginalTitle is present only when the title is overridden in Liner.
	OriginalTitle *string `json:"originalTitle,omitempty"`
	// Titles are those given to the song in Liner, by language; TitleLang is
	// the language of the one in Title, unset while that is the file's.
	Titles    map[string]string `json:"titles,omitempty"`
	TitleLang string            `json:"titleLang,omitempty"`
	// Genre and ISRC help the client tell the song's language
	Genre string   `json:"genre,omitempty"`
	ISRC  []string `json:"isrc,omitempty"`
	// Language is hand-set (SongLanguages); the album's when the song has none
	Language string `json:"language,omitempty"`
	// LanguageSource: "song" or "album", with Language
	LanguageSource string `json:"languageSource,omitempty"`
	// ReplayGain are the loudness tags; nil without any
	ReplayGain *subsonic.ReplayGain `json:"replayGain,omitempty"`
}

type AlbumView struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Artist   string `json:"artist"`
	ArtistID string `json:"artistId,omitempty"`
	// Artists are the people Artist names: more than one for a joint credit
	Artists []ArtistRef `json:"artists"`
	// Year is when the album first came out, ReleaseDate when this edition did:
	// YYYY, YYYY-MM or YYYY-MM-DD
	Year        int    `json:"year,omitempty"`
	ReleaseDate string `json:"releaseDate,omitempty"`
	// Digital: only released online, marked by hand
	Digital bool `json:"digital,omitempty"`
	// Owned: somebody has the disc, see collection.go
	Owned bool `json:"owned,omitempty"`
	// Edition is the label that tells it from another edition of the album,
	// see editions.go
	Edition   string `json:"edition,omitempty"`
	Genre     string `json:"genre,omitempty"`
	SongCount int    `json:"songCount"`
	Duration  int    `json:"duration"`
	Created   string `json:"created,omitempty"`
	Starred   bool   `json:"starred"`
	CoverURL  string `json:"coverUrl"`
	// Navidrome's cover, always set (CoverURL may be an uploaded replacement)
	SourceCoverURL string `json:"sourceCoverUrl"`
	// the uploaded front of the case (booklet front), when it is not the album cover
	CaseCoverURL string `json:"caseCoverUrl,omitempty"`
	// Outer folds in scan order. The right fold is visible on the shelf for plastic cases.
	SpineURL      string `json:"spineUrl,omitempty"`
	RightSpineURL string `json:"rightSpineUrl,omitempty"`
	ObiURL        string `json:"obiUrl,omitempty"`
	SlipcaseURL   string `json:"slipcaseUrl,omitempty"`
	// uploaded label of the first disc, if any
	DiscURL string `json:"discUrl,omitempty"`
	Color   string `json:"color,omitempty"`
	Ink     string `json:"ink,omitempty"`
	// cd-cabinet packaging settings (JSON object) and cabinet position
	Packaging  json.RawMessage `json:"packaging,omitempty"`
	ShelfOrder *int            `json:"shelfOrder,omitempty"`
	ShelfFlat  bool            `json:"shelfFlat,omitempty"`
	// Language is hand-set for the album's songs; empty = worked out per song
	Language string `json:"language,omitempty"`
}

type AssetView struct {
	ID     uint   `json:"id"`
	Kind   string `json:"kind"`
	DiscNo int    `json:"discNo,omitempty"`
	URL    string `json:"url"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	// Source: "" for uploads, else the catalogue it was fetched from
	Source string `json:"source,omitempty"`
	// Original it is cut from, and how; 0 for a picture of its own
	Original uint            `json:"original,omitempty"`
	Cut      json.RawMessage `json:"cut,omitempty"`
	// AI: that original was made by an image model, it is no scan
	AI bool `json:"ai,omitempty"`
}

func assetView(a store.Asset) AssetView {
	return AssetView{Original: a.OriginalID, Cut: json.RawMessage(a.Cut), ID: a.ID, Kind: a.Kind, DiscNo: a.DiscNo, URL: assetURL(a.ID), Width: a.Width, Height: a.Height, Source: a.Source}
}

type BookletPageView struct {
	ID       uint   `json:"id"`
	Position int    `json:"position"`
	Title    string `json:"title"`
	Text     string `json:"text"`
	SongID   string `json:"songId,omitempty"`
	ImageURL string `json:"imageUrl,omitempty"`
	Width    int    `json:"width,omitempty"`
	Height   int    `json:"height,omitempty"`
	AI       bool   `json:"ai,omitempty"` // as in AssetView
}

type DiscView struct {
	No     int        `json:"no"`
	Title  string     `json:"title,omitempty"`
	ArtURL string     `json:"artUrl,omitempty"`
	Tracks []SongView `json:"tracks"`
}

type AlbumDetail struct {
	AlbumView
	Original struct {
		Name   string `json:"name"`
		Artist string `json:"artist"`
		// Year is the one shown unless it is set in Liner
		Year        int    `json:"year,omitempty"`
		ReleaseDate string `json:"releaseDate,omitempty"`
		Genre       string `json:"genre,omitempty"`
	} `json:"original"`
	// ArtistsTagged: Artists comes from the file's tags, not from Liner
	ArtistsTagged bool `json:"-"`
	// ReleaseID is the MusicBrainz release the album was matched to, see getAlbumRelease
	ReleaseID string            `json:"releaseId,omitempty"`
	Notes     string            `json:"notes"`
	ObiText   string            `json:"obiText"`
	BackURL   string            `json:"backUrl,omitempty"`
	ObiURL    string            `json:"obiUrl,omitempty"`
	Discs     []DiscView        `json:"discs"`
	Assets    []AssetView       `json:"assets"`
	Booklet   []BookletPageView `json:"booklet"`
	Extras    []ExtraView       `json:"extras"`
	Photos    []PhotoView       `json:"photos"`
	CanEdit   bool              `json:"canEdit"`
	// Copy is what is known of the disc; for editors only
	Copy *store.OwnedCopy `json:"copy,omitempty"`
	// the tag editor can open the album's files
	CanEditFiles bool `json:"canEditFiles,omitempty"`
}

func coverURL(id string) string {
	if id == "" {
		return ""
	}
	return "/api/cover/" + url.PathEscape(id)
}

func assetURL(id uint) string { return "/api/assets/" + strconv.FormatUint(uint64(id), 10) }

func songView(s subsonic.Song) SongView {
	disc, _ := s.Disc()
	return SongView{
		ID: s.ID, Title: s.Title, Album: s.Album, AlbumID: s.AlbumID, Artist: s.Artist, ArtistID: s.ArtistID,
		Track: s.Track, DiscNumber: disc, Year: s.Year, Duration: s.Duration,
		CoverURL: coverURL(s.CoverArt), Suffix: s.Suffix, BitRate: s.BitRate, SampleRate: s.SamplingRate,
		BitDepth: s.BitDepth, ContentType: s.ContentType, Starred: s.Starred != "",
		Genre: s.Genre, ISRC: s.ISRC, ReplayGain: s.ReplayGain.Tagged(),
	}
}

// albumExtras is the Liner-side data needed to decorate a list of albums.
type albumExtras struct {
	collection  bool // the discs owned are told of
	meta        map[string]store.AlbumMeta
	covers      map[string]uint
	fronts      map[string]uint
	spines      map[string]uint
	rightSpines map[string]uint
	obis        map[string]uint
	slips       map[string]uint
	discs       map[string]uint
	marks       creditMarks
}

func (s *Server) loadExtras(ids []string) albumExtras {
	x := albumExtras{
		meta: map[string]store.AlbumMeta{}, covers: map[string]uint{}, fronts: map[string]uint{},
		spines: map[string]uint{}, rightSpines: map[string]uint{},
		obis: map[string]uint{}, slips: map[string]uint{}, discs: map[string]uint{},
		collection: s.settingOn(setCollection),
	}
	if len(ids) == 0 {
		return x
	}
	x.marks = s.creditMarks()
	var metas []store.AlbumMeta
	s.db.Where("album_id IN ?", ids).Find(&metas)
	for _, m := range metas {
		x.meta[m.AlbumID] = m
	}
	var assets []store.Asset
	s.db.Select("id", "album_id", "kind", "disc_no").Where("album_id IN ? AND kind IN ?", ids, []string{
		store.KindCover, store.KindFront, store.KindSpine, store.KindSpineRight, store.KindObi, store.KindSlipcase, store.KindDisc,
	}).
		Order("disc_no DESC").Find(&assets)
	for _, a := range assets {
		switch a.Kind {
		case store.KindCover:
			x.covers[a.AlbumID] = a.ID
		case store.KindFront:
			x.fronts[a.AlbumID] = a.ID
		case store.KindSpine:
			x.spines[a.AlbumID] = a.ID
		case store.KindSpineRight:
			x.rightSpines[a.AlbumID] = a.ID
		case store.KindObi:
			x.obis[a.AlbumID] = a.ID
		case store.KindSlipcase:
			x.slips[a.AlbumID] = a.ID
		case store.KindDisc:
			x.discs[a.AlbumID] = a.ID // lowest disc number wins (sorted last)
		}
	}
	return x
}

func (x albumExtras) view(a subsonic.Album) AlbumView {
	v := AlbumView{
		ID: a.ID, Name: a.Name, Artist: a.Artist, ArtistID: a.ArtistID, Genre: a.Genre,
		SongCount: a.SongCount, Duration: a.Duration, Created: a.Created, Starred: a.Starred != "",
		CoverURL: coverURL(a.CoverArt), SourceCoverURL: coverURL(a.CoverArt),
	}
	v.Edition = a.Edition
	dates := datesOf(&a, x.meta[a.ID])
	v.Year, v.ReleaseDate = dates.Year, dates.Date
	if m, ok := x.meta[a.ID]; ok {
		if m.Title != "" {
			v.Name = m.Title
		}
		if m.Artist != "" {
			v.Artist = m.Artist
		}
		if m.Genre != "" {
			v.Genre = m.Genre
		}
		v.Color, v.Ink = m.Color, m.Ink
		v.Language, v.Digital, v.Owned = m.Language, m.Digital, x.collection && m.Copy != nil
		if m.Packaging != "" {
			v.Packaging = json.RawMessage(m.Packaging)
		}
		v.ShelfOrder = m.ShelfOrder
		v.ShelfFlat = m.ShelfOrder != nil && m.ShelfFlat
	}
	v.Artists = x.marks.refs(&a, v.Artist)
	if id, ok := x.covers[a.ID]; ok {
		v.CoverURL = assetURL(id)
	}
	if id, ok := x.fronts[a.ID]; ok {
		v.CaseCoverURL = assetURL(id)
	}
	if id, ok := x.spines[a.ID]; ok {
		v.SpineURL = assetURL(id)
	}
	if id, ok := x.rightSpines[a.ID]; ok {
		v.RightSpineURL = assetURL(id)
	}
	if id, ok := x.obis[a.ID]; ok {
		v.ObiURL = assetURL(id)
	}
	if id, ok := x.slips[a.ID]; ok {
		v.SlipcaseURL = assetURL(id)
	}
	if id, ok := x.discs[a.ID]; ok {
		v.DiscURL = assetURL(id)
	}
	return v
}

var listTypes = map[string]bool{
	"newest": true, "recent": true, "frequent": true, "random": true, "highest": true,
	"alphabeticalByName": true, "alphabeticalByArtist": true, "starred": true, "byGenre": true,
	byYear: true, byReleaseDate: true, byPurchase: true,
}

func (s *Server) listAlbums(c *gin.Context) {
	if albums, hasMore, ok := s.albumList(c); ok {
		c.JSON(200, gin.H{"albums": albums, "hasMore": hasMore})
	}
}

// albumList is the page of albums the query asks for, or answers the request
// itself and returns false.
func (s *Server) albumList(c *gin.Context) (list []AlbumView, hasMore, ok bool) {
	q := albumQuery{typ: c.Query("type"), order: c.Query("order"), owned: c.Query("owned") == "true" && s.settingOn(setCollection), size: 60, extra: url.Values{}}
	if v, has := c.GetQuery("size"); has {
		q.size, _ = strconv.Atoi(v)
	}
	q.offset, _ = strconv.Atoi(c.Query("offset"))
	for _, k := range []string{"fromYear", "toYear", "genre"} {
		if v := c.Query(k); v != "" {
			q.extra.Set(k, v)
		}
	}
	list, hasMore, err := s.albumPageOf(work(c), q)
	if errors.Is(err, errListType) || errors.Is(err, errListOrder) {
		bad(c, err.Error())
	} else if err != nil {
		fail(c, err)
	}
	return list, hasMore, err == nil
}

// albumQuery asks for a page of the albums. No type is by name, no order the
// type's usual one.
type albumQuery struct {
	typ, order   string
	owned        bool // only those with a disc
	size, offset int
	extra        url.Values
}

var (
	errListType  = errors.New("unknown list type")
	errListOrder = errors.New("order must be asc or desc")
)

func (s *Server) albumPageOf(ctx context.Context, q albumQuery) ([]AlbumView, bool, error) {
	typ := cmp.Or(q.typ, "alphabeticalByName")
	if !listTypes[typ] {
		return nil, false, errListType
	}
	order := cmp.Or(q.order, listOrder(typ))
	if order != "asc" && order != "desc" {
		return nil, false, errListOrder
	}
	size, offset, extra := min(max(q.size, 1), 500), max(q.offset, 0), q.extra
	var albums []subsonic.Album
	var err error
	if q.owned {
		albums, err = s.ownedAlbums(ctx, typ, order, size, offset, extra)
	} else if typ == byPurchase || typ == byReleaseDate || typ == byYear && extra.Get("fromYear") == "" {
		albums, err = s.albumsByDate(ctx, typ, order, size, offset)
	} else if typ == "random" {
		albums, err = s.sub.AlbumList(ctx, s.creds(), typ, size, offset, extra)
		if err == nil {
			albums, err = s.sub.Expand(ctx, s.creds(), albums)
			albums = albums[:min(size, len(albums))]
		}
	} else if order != listOrder(typ) && typ != byYear {
		albums, err = s.reversedAlbums(ctx, typ, size, offset, extra)
	} else {
		if order != listOrder(typ) {
			// Navidrome turns the years around when the first is the later one
			extra["fromYear"], extra["toYear"] = extra["toYear"], extra["fromYear"]
		}
		albums, err = s.albumPage(ctx, typ, size, offset, extra)
	}
	if err != nil {
		return nil, false, err
	}
	// the page counts Navidrome's albums; offsets stay Navidrome's too
	hasMore := len(albums) == size
	albums = knownAlbums(albums)
	ids := make([]string, len(albums))
	for i, a := range albums {
		ids[i] = a.ID
	}
	x := s.loadExtras(ids)
	out := make([]AlbumView, len(albums))
	for i, a := range albums {
		out[i] = x.view(a)
	}
	return out, hasMore, nil
}

func (s *Server) getAlbum(c *gin.Context) {
	id := c.Param("id")
	a, err := s.sub.Album(work(c), s.creds(), id)
	if err != nil {
		fail(c, err)
		return
	}
	s.writeAlbum(c, a)
}

func (s *Server) writeAlbum(c *gin.Context, a *subsonic.Album) {
	d := s.albumDetail(c.Param("id"), a)
	d.CanEdit = s.canEdit(session(c))
	if d.CanEdit && s.settingOn(setCollection) {
		var m store.AlbumMeta
		if err := s.db.Select("owned_copy").Where("album_id = ?", c.Param("id")).Limit(1).Find(&m).Error; err != nil {
			fail(c, err)
			return
		}
		d.Copy = m.Copy
	}
	d.CanEditFiles = s.isAdmin(session(c)) && s.tags.ready()
	c.JSON(200, d)
}

// albumDetail is everything Liner shows of an album, as it shows it.
func (s *Server) albumDetail(id string, a *subsonic.Album) AlbumDetail {
	x := s.loadExtras([]string{id})
	d := AlbumDetail{AlbumView: x.view(*a)}
	d.ArtistsTagged = taggedArtists(a, d.Artist)
	d.Original.Name, d.Original.Artist, d.Original.ReleaseDate, d.Original.Genre = a.Name, a.Artist, sourceReleaseDate(a), a.Genre
	d.Original.Year = datesOf(a, store.AlbumMeta{ReleaseDate: d.ReleaseDate}).Year
	if m, ok := x.meta[id]; ok {
		d.Notes, d.ObiText, d.ReleaseID = m.Notes, m.ObiText, m.ReleaseID
	}

	var assets []store.Asset
	s.db.Where("album_id = ? AND kind NOT IN ?", id, []string{store.KindBooklet, store.KindPhoto, store.KindOriginal, store.KindCoverOriginal}).Order("kind, disc_no").Find(&assets)
	discArt := map[int]string{}
	d.Assets = make([]AssetView, 0, len(assets))
	ai := s.madeByAI(assets)
	for _, as := range assets {
		v := assetView(as)
		v.AI = ai[as.OriginalID]
		d.Assets = append(d.Assets, v)
		switch as.Kind {
		case store.KindBack:
			d.BackURL = v.URL
		case store.KindObi:
			d.ObiURL = v.URL
		case store.KindDisc:
			discArt[as.DiscNo] = v.URL
		}
	}
	d.Booklet, d.Extras = s.bookletViews(id), s.extraViews(id)
	d.Photos = s.ownerPhotos("album_id", id)

	// Lyrics availability for every song in one query.
	songIDs := make([]string, len(a.Song))
	for i, so := range a.Song {
		songIDs[i] = so.ID
	}
	has := map[string]bool{}
	if len(songIDs) > 0 {
		var rows []string
		s.db.Model(&store.Lyric{}).Where("song_id IN ?", songIDs).Pluck("song_id", &rows)
		for _, r := range rows {
			has[r] = true
		}
	}

	titles := map[int]string{}
	for _, t := range a.DiscTitles {
		titles[t.Disc] = t.Title
	}
	allSongs := make([]SongView, 0, len(a.Song))
	for _, so := range a.Song {
		v := songView(so)
		if no, title := so.Disc(); titles[no] == "" {
			titles[no] = title
		}
		v.HasLyrics = has[so.ID]
		if x.covers[id] != 0 {
			v.CoverURL = assetURL(x.covers[id])
		}
		allSongs = append(allSongs, v)
	}
	s.decorateSongs(allSongs)
	byDisc := map[int][]SongView{}
	for _, v := range allSongs {
		byDisc[v.DiscNumber] = append(byDisc[v.DiscNumber], v)
	}
	nos := make([]int, 0, len(byDisc))
	for n := range byDisc {
		nos = append(nos, n)
	}
	sort.Ints(nos)
	for _, n := range nos {
		tr := byDisc[n]
		sort.SliceStable(tr, func(i, j int) bool { return tr[i].Track < tr[j].Track })
		d.Discs = append(d.Discs, DiscView{No: n, Title: titles[n], ArtURL: discArt[n], Tracks: tr})
	}
	if d.Discs == nil {
		d.Discs = []DiscView{}
	}
	return d
}

func (s *Server) bookletViews(albumID string) []BookletPageView {
	return nonNil(s.pageViews("album_id = ? AND extra_id = 0", albumID)[0])
}

func nonNil[T any](list []T) []T {
	if list == nil {
		return []T{}
	}
	return list
}

// pageViews are the pages a condition picks, in order, by the extra they
// belong to (0 = the booklet).
func (s *Server) pageViews(where string, args ...any) map[uint][]BookletPageView {
	var pages []store.BookletPage
	s.db.Where(where, args...).Order("position, id").Find(&pages)
	ids := []uint{}
	for _, p := range pages {
		if p.AssetID != nil {
			ids = append(ids, *p.AssetID)
		}
	}
	dims := map[uint]store.Asset{}
	var as []store.Asset
	if len(ids) > 0 {
		s.db.Select("id", "width", "height", "original_id").Where("id IN ?", ids).Find(&as)
		for _, a := range as {
			dims[a.ID] = a
		}
	}
	ai := s.madeByAI(as)
	out := map[uint][]BookletPageView{}
	for _, p := range pages {
		v := BookletPageView{ID: p.ID, Position: p.Position, Title: p.Title, Text: p.Text, SongID: p.SongID}
		if p.AssetID != nil {
			v.ImageURL = assetURL(*p.AssetID)
			a := dims[*p.AssetID]
			v.Width, v.Height, v.AI = a.Width, a.Height, ai[a.OriginalID]
		}
		out[p.ExtraID] = append(out[p.ExtraID], v)
	}
	return out
}

type ArtistView struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	AlbumCount int    `json:"albumCount"`
	CoverURL   string `json:"coverUrl,omitempty"`
	ImageURL   string `json:"imageUrl,omitempty"`
	// ImageSource: "upload", "fanart" or "deezer" when the picture is Liner's own,
	// empty when it comes from Navidrome (or there is none).
	ImageSource string `json:"imageSource,omitempty"`
	Starred     bool   `json:"starred"`
	// AlbumArtist: has albums, rather than only songs on those of others
	AlbumArtist bool `json:"albumArtist"`
	// SongCount is how many songs the artist performs, as far as known
	SongCount int `json:"songCount,omitempty"`
	// Aliases are the other names merged into this artist
	Aliases []string `json:"aliases,omitempty"`
	// Joint are the credits split by hand that name this artist, by the id to
	// restore them with
	Joint []ArtistRef `json:"joint,omitempty"`
	// ids, besides ID, the artist's pictures may be filed under
	ids []string
}

func (g *artistGroup) view() ArtistView {
	v := artistView(g.Artist)
	v.AlbumArtist, v.SongCount, v.Aliases, v.Joint, v.ids = len(g.sources) > 0, g.songs, g.aliases, g.joint, g.ids
	return v
}

func artistView(a subsonic.Artist) ArtistView {
	v := ArtistView{ID: a.ID, AlbumArtist: a.AlbumCount > 0, Name: a.Name, AlbumCount: a.AlbumCount, CoverURL: coverURL(a.CoverArt), Starred: a.Starred != ""}
	if v.CoverURL == "" {
		// Navidrome builds this URL from the address Liner reaches it under,
		// often one the browser cannot (http://navidrome:4533), so it is only
		// used when the picture cannot go through Liner.
		v.ImageURL = a.ArtistImageURL
	}
	return v
}

func (s *Server) listArtists(c *gin.Context) {
	as, err := s.artistGroups(work(c))
	if err != nil {
		fail(c, err)
		return
	}
	sortArtists(as)
	out := make([]ArtistView, len(as))
	for i, a := range as {
		out[i] = a.view()
	}
	s.withArtistImages(out)
	c.JSON(200, gin.H{"artists": out})
}

func (s *Server) getArtist(c *gin.Context) {
	a, err := s.findArtist(work(c), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	albums, ids, err := s.artistAlbumViews(work(c), a)
	if err != nil {
		fail(c, err)
		return
	}
	songs, err := s.artistSongs(work(c), a, ids)
	if err != nil {
		fail(c, err)
		return
	}
	av := []ArtistView{a.view()}
	s.withArtistImages(av)
	var art []store.Asset
	s.db.Where("artist_id IN ? AND kind IN ?", append([]string{a.ID}, a.ids...), []string{store.KindLogo, store.KindBackground}).Order("id DESC").Find(&art)
	visuals := map[string]AssetView{}
	for _, im := range art {
		if _, ok := visuals[im.Kind]; !ok {
			visuals[im.Kind] = assetView(im)
		}
	}
	c.JSON(200, gin.H{"artwork": visuals, "artist": av[0], "albums": albums, "songs": songs, "photos": s.ownerPhotos("artist_id", a.ids...)})
}

// artistAlbumViews are the artist's albums, the oldest first, and their ids.
func (s *Server) artistAlbumViews(ctx context.Context, a *artistGroup) ([]AlbumView, []string, error) {
	list, err := s.artistAlbums(ctx, a)
	if err != nil {
		return nil, nil, err
	}
	list = knownAlbums(list)
	if len(a.sources) > 1 {
		a.AlbumCount = len(list)
	}
	ids := make([]string, len(list))
	for i, al := range list {
		ids[i] = al.ID
	}
	x := s.loadExtras(ids)
	albums := make([]AlbumView, len(list))
	for i, al := range list {
		albums[i] = x.view(al)
	}
	slices.SortStableFunc(albums, func(a, b AlbumView) int {
		return compareYears(albumDates{a.Year, a.ReleaseDate}, albumDates{b.Year, b.ReleaseDate}, true)
	})
	return albums, ids, nil
}

func (s *Server) search(c *gin.Context) {
	q := c.Query("q")
	if q == "" {
		c.JSON(200, gin.H{"artists": []any{}, "albums": []any{}, "songs": []any{}})
		return
	}
	artists, albums, songs, err := s.searchLibrary(work(c), q)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"artists": artists, "albums": albums, "songs": songs})
}

func (s *Server) searchLibrary(ctx context.Context, q string) ([]ArtistView, []AlbumView, []SongView, error) {
	const limit = 20
	r, err := s.sub.Search(ctx, s.creds(), q, limit)
	if err != nil {
		return nil, nil, nil, err
	}
	r.Album, r.Song, r.Artist = knownAlbums(r.Album), knownSongs(r.Song), knownArtists(r.Artist)
	artists, err := s.artistHits(ctx, q, r.Artist)
	if err != nil {
		return nil, nil, nil, err
	}
	s.withArtistImages(artists)
	ids := make([]string, len(r.Album))
	for i, a := range r.Album {
		ids[i] = a.ID
	}
	x := s.loadExtras(ids)
	albums := make([]AlbumView, len(r.Album))
	for i, a := range r.Album {
		albums[i] = x.view(a)
	}
	r.Song = knownSongs(s.mergeTitleMatches(ctx, q, r.Song, limit))
	songs := make([]SongView, len(r.Song))
	for i, so := range r.Song {
		songs[i] = songView(so)
	}
	s.decorateSongs(songs)
	return artists, albums, songs, nil
}

func (s *Server) getSong(c *gin.Context) {
	so, err := s.song(work(c), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, so)
}

// song is one song as Liner shows it.
func (s *Server) song(ctx context.Context, id string) (SongView, error) {
	so, err := s.sub.Song(ctx, s.creds(), id)
	if err != nil {
		return SongView{}, err
	}
	songs := []SongView{songView(*so)}
	s.decorateSongs(songs)
	return songs[0], nil
}

func (s *Server) star(c *gin.Context) {
	var body struct {
		ID string `json:"id"`
		On bool   `json:"on"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.ID == "" {
		bad(c, "id required")
		return
	}
	if err := s.sub.Star(work(c), s.creds(), body.ID, body.On); err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

func (s *Server) scrobble(c *gin.Context) {
	submission := c.DefaultQuery("submission", "true") == "true"
	if !submission { // a play that is over comes with the statistics
		go s.tellPlaying(session(c).Username, c.Param("id"))
	}
	// one played without a connection is told later
	var at time.Time
	if ms, err := strconv.ParseInt(c.Query("at"), 10, 64); err == nil && ms > time.Now().Add(-maxPlayAge).UnixMilli() && ms < time.Now().UnixMilli() {
		at = time.UnixMilli(ms)
	}
	if err := s.sub.Scrobble(work(c), s.creds(), c.Param("id"), submission, at); err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}
