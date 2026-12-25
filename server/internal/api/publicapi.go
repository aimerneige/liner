package api

import (
	"context"
	"net/url"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// The public API, /api/v1, is for programs and devices people connect
// themselves. Its answers have types of their own, so that the web client's
// can change freely: here, fields are only ever added.

func (s *Server) publicAPI(v1 *gin.RouterGroup) {
	lib := v1.Group("", s.requireToken(scopeLibrary))
	lib.GET("/albums", s.v1Albums)
	lib.GET("/albums/:id", s.v1Album)
	lib.GET("/artists", s.v1Artists)
	lib.GET("/artists/:id", s.v1Artist)
	lib.GET("/songs/:id", s.v1Song)
	lib.GET("/songs/:id/lyrics", s.v1Lyrics)
	lib.GET("/search", s.v1Search)
	// a display of what plays needs the cover too
	v1.GET("/albums/:id/cover", s.requireToken(scopeLibrary, scopePlayback), s.v1Cover)

	play := v1.Group("", s.requireToken(scopePlayback))
	play.GET("/devices", s.v1Devices)
	play.GET("/now-playing", s.v1NowPlaying)
	play.GET("/events", s.v1Events)

	ctl := v1.Group("/player", s.requireToken(scopeControl))
	for _, command := range playerCommands {
		ctl.POST("/"+command, s.v1Command(command))
	}
}

type v1AlbumView struct {
	ID          string      `json:"id"`
	Title       string      `json:"title"`
	Artist      string      `json:"artist"`
	Artists     []ArtistRef `json:"artists"`
	Year        int         `json:"year,omitempty"`
	ReleaseDate string      `json:"releaseDate,omitempty"`
	Edition     string      `json:"edition,omitempty"`
	Genre       string      `json:"genre,omitempty"`
	SongCount   int         `json:"songCount"`
	Duration    int         `json:"duration"` // seconds
	Starred     bool        `json:"starred"`
	CoverURL    string      `json:"coverUrl"`
}

type v1SongView struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Artist   string `json:"artist"`
	ArtistID string `json:"artistId,omitempty"`
	Album    string `json:"album"`
	AlbumID  string `json:"albumId"`
	Disc     int    `json:"disc"`
	Track    int    `json:"track"`
	Duration int    `json:"duration"` // seconds
	Starred  bool   `json:"starred"`
	CoverURL string `json:"coverUrl,omitempty"`
}

type v1ArtistView struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Aliases    []string `json:"aliases,omitempty"`
	AlbumCount int      `json:"albumCount"`
	Starred    bool     `json:"starred"`
}

type v1Disc struct {
	No    int          `json:"no"`
	Title string       `json:"title,omitempty"`
	Songs []v1SongView `json:"songs"`
}

type v1Translation struct {
	Lang    string `json:"lang"`
	AI      bool   `json:"ai"`
	Content string `json:"content"`
}

type v1LyricsView struct {
	Found        bool            `json:"found"`
	Instrumental bool            `json:"instrumental"`
	Format       string          `json:"format,omitempty"`
	Content      string          `json:"content,omitempty"`
	OffsetMs     int             `json:"offsetMs"`
	Romaji       string          `json:"romaji,omitempty"`
	Translations []v1Translation `json:"translations"`
}

func v1CoverURL(albumID string) string {
	if albumID == "" {
		return ""
	}
	return "/api/v1/albums/" + url.PathEscape(albumID) + "/cover"
}

func v1AlbumOf(a AlbumView) v1AlbumView {
	return v1AlbumView{
		ID: a.ID, Title: a.Name, Artist: a.Artist, Artists: nonNil(a.Artists), Year: a.Year, ReleaseDate: a.ReleaseDate,
		Edition: a.Edition, Genre: a.Genre, SongCount: a.SongCount, Duration: a.Duration, Starred: a.Starred,
		CoverURL: v1CoverURL(a.ID),
	}
}

func v1SongOf(s SongView) v1SongView {
	return v1SongView{
		ID: s.ID, Title: s.Title, Artist: s.Artist, ArtistID: s.ArtistID, Album: s.Album, AlbumID: s.AlbumID,
		Disc: s.DiscNumber, Track: s.Track, Duration: s.Duration, Starred: s.Starred, CoverURL: v1CoverURL(s.AlbumID),
	}
}

func v1ArtistOf(a ArtistView) v1ArtistView {
	return v1ArtistView{ID: a.ID, Name: a.Name, Aliases: a.Aliases, AlbumCount: a.AlbumCount, Starred: a.Starred}
}

func each[A, B any](list []A, f func(A) B) []B {
	out := make([]B, len(list))
	for i, x := range list {
		out[i] = f(x)
	}
	return out
}

func (s *Server) v1Albums(c *gin.Context) {
	if albums, hasMore, ok := s.albumList(c); ok {
		c.JSON(200, gin.H{"albums": each(albums, v1AlbumOf), "hasMore": hasMore})
	}
}

func (s *Server) v1Album(c *gin.Context) {
	d, err := s.v1AlbumDetail(work(c), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, d)
}

type v1AlbumFull struct {
	v1AlbumView
	Notes string   `json:"notes,omitempty"`
	Discs []v1Disc `json:"discs"`
}

func (s *Server) v1AlbumDetail(ctx context.Context, id string) (v1AlbumFull, error) {
	a, err := s.sub.Album(ctx, s.creds(), id)
	if err != nil {
		return v1AlbumFull{}, err
	}
	d := s.albumDetail(id, a)
	return v1AlbumFull{v1AlbumOf(d.AlbumView), d.Notes, each(d.Discs, func(x DiscView) v1Disc {
		return v1Disc{No: x.No, Title: x.Title, Songs: each(x.Tracks, func(so SongView) v1SongView {
			so.Album = d.Name // as set in Liner
			return v1SongOf(so)
		})}
	})}, nil
}

// v1Cover is the album's cover as Liner shows it: the uploaded one, else
// Navidrome's. ?format=jpeg makes it a JPEG.
func (s *Server) v1Cover(c *gin.Context) {
	id := c.Param("id")
	var up []uint
	if err := s.db.Model(&store.Asset{}).Where("album_id = ? AND kind = ?", id, store.KindCover).Limit(1).Pluck("id", &up).Error; err != nil {
		fail(c, err)
		return
	}
	asJPEG := c.Query("format") == "jpeg"
	if len(up) > 0 && asJPEG {
		s.sendJPEGCover(c, up[0], "")
		return
	}
	if len(up) > 0 {
		// this address may lead to another picture later
		s.sendAsset(c, up[0], "private, no-cache")
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), id)
	if err != nil {
		fail(c, err)
		return
	}
	if a.CoverArt == "" {
		c.AbortWithStatusJSON(404, gin.H{"error": "not found", "code": "notFound"})
		return
	}
	if asJPEG {
		s.sendJPEGCover(c, 0, a.CoverArt)
		return
	}
	s.sendCover(c, a.CoverArt)
}

func (s *Server) v1Artists(c *gin.Context) {
	as, err := s.artistGroups(work(c))
	if err != nil {
		fail(c, err)
		return
	}
	sortArtists(as)
	c.JSON(200, gin.H{"artists": each(as, func(g *artistGroup) v1ArtistView { return v1ArtistOf(g.view()) })})
}

func (s *Server) v1Artist(c *gin.Context) {
	a, err := s.v1ArtistDetail(work(c), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, a)
}

type v1ArtistFull struct {
	v1ArtistView
	Albums []v1AlbumView `json:"albums"`
}

func (s *Server) v1ArtistDetail(ctx context.Context, id string) (v1ArtistFull, error) {
	a, err := s.findArtist(ctx, id)
	if err != nil {
		return v1ArtistFull{}, err
	}
	albums, _, err := s.artistAlbumViews(ctx, a)
	if err != nil {
		return v1ArtistFull{}, err
	}
	return v1ArtistFull{v1ArtistOf(a.view()), each(albums, v1AlbumOf)}, nil
}

func (s *Server) v1Song(c *gin.Context) {
	so, err := s.song(work(c), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, v1SongOf(so))
}

func (s *Server) v1Lyrics(c *gin.Context) {
	c.JSON(200, v1LyricsOf(s.shownLyrics(work(c), c.Param("id"))))
}

func v1LyricsOf(v LyricsView) v1LyricsView {
	return v1LyricsView{
		Found: v.Found, Instrumental: v.Instrumental, Format: v.Format, Content: v.Content, OffsetMs: v.OffsetMs, Romaji: v.Romaji,
		Translations: each(v.Translations, func(t TranslationView) v1Translation {
			return v1Translation{Lang: t.Lang, AI: t.AI, Content: t.Content}
		}),
	}
}

func (s *Server) v1Search(c *gin.Context) {
	r, err := s.v1Find(work(c), c.Query("q"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, r)
}

type v1Found struct {
	Artists []v1ArtistView `json:"artists"`
	Albums  []v1AlbumView  `json:"albums"`
	Songs   []v1SongView   `json:"songs"`
}

func (s *Server) v1Find(ctx context.Context, q string) (v1Found, error) {
	var artists []ArtistView
	var albums []AlbumView
	var songs []SongView
	if q != "" {
		var err error
		if artists, albums, songs, err = s.searchLibrary(ctx, q); err != nil {
			return v1Found{}, err
		}
	}
	return v1Found{each(artists, v1ArtistOf), each(albums, v1AlbumOf), each(songs, v1SongOf)}, nil
}
