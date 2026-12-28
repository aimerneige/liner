package subsonic

import (
	"context"
	"net/url"
	"strconv"
	"time"
)

type Song struct {
	ID           string `json:"id"`
	Parent       string `json:"parent,omitempty"`
	Title        string `json:"title"`
	Album        string `json:"album,omitempty"`
	AlbumID      string `json:"albumId,omitempty"`
	Artist       string `json:"artist,omitempty"`
	ArtistID     string `json:"artistId,omitempty"`
	Track        int    `json:"track,omitempty"`
	DiscNumber   int    `json:"discNumber,omitempty"`
	Path         string `json:"path,omitempty"` // see FolderDisc
	Year         int    `json:"year,omitempty"`
	Genre        string `json:"genre,omitempty"`
	CoverArt     string `json:"coverArt,omitempty"`
	Size         int64  `json:"size,omitempty"`
	ContentType  string `json:"contentType,omitempty"`
	Suffix       string `json:"suffix,omitempty"`
	Duration     int    `json:"duration,omitempty"`
	BitRate      int    `json:"bitRate,omitempty"`
	SamplingRate int    `json:"samplingRate,omitempty"`
	BitDepth     int    `json:"bitDepth,omitempty"`
	Starred      string `json:"starred,omitempty"`
	PlayCount    int    `json:"playCount,omitempty"`
	// OpenSubsonic: everybody credited, with the composers and so on
	Artists      []ArtistID3 `json:"artists,omitempty"`
	AlbumArtists []ArtistID3 `json:"albumArtists,omitempty"`
	Contributors []struct {
		Artist ArtistID3 `json:"artist"`
	} `json:"contributors,omitempty"`
	// OpenSubsonic: the recording
	MusicBrainzID string `json:"musicBrainzId,omitempty"`
	// OpenSubsonic: recording codes, whose first two letters name the country
	ISRC       []string    `json:"isrc,omitempty"`
	ReplayGain *ReplayGain `json:"replayGain,omitempty"`
}

// ReplayGain is how loud a song and its album are: what to change in dB, and
// the loudest sample, where 1 is full scale.
type ReplayGain struct {
	TrackGain *float64 `json:"trackGain,omitempty"`
	TrackPeak *float64 `json:"trackPeak,omitempty"`
	AlbumGain *float64 `json:"albumGain,omitempty"`
	AlbumPeak *float64 `json:"albumPeak,omitempty"`
}

// Tagged leaves out what the file has no tag for, which some versions of Navidrome
// send as a gain of exactly 0 with a peak of 0 or 1; nil without any gain.
func (g *ReplayGain) Tagged() *ReplayGain {
	if g == nil {
		return nil
	}
	pair := func(gain, peak *float64) (*float64, *float64) {
		if gain == nil || *gain == 0 && (peak == nil || *peak == 0 || *peak == 1) {
			return nil, nil
		}
		if peak != nil && *peak <= 0 {
			peak = nil
		}
		return gain, peak
	}
	var out ReplayGain
	out.TrackGain, out.TrackPeak = pair(g.TrackGain, g.TrackPeak)
	out.AlbumGain, out.AlbumPeak = pair(g.AlbumGain, g.AlbumPeak)
	if out.TrackGain == nil && out.AlbumGain == nil {
		return nil
	}
	return &out
}

type DiscTitle struct {
	Disc  int    `json:"disc"`
	Title string `json:"title"`
}

// ItemDate is a date of which only the year may be known; 0 = unknown.
type ItemDate struct {
	Year  int `json:"year,omitempty"`
	Month int `json:"month,omitempty"`
	Day   int `json:"day,omitempty"`
}

// ArtistID3 is one artist of a credit.
type ArtistID3 struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Album struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Artist   string `json:"artist,omitempty"`
	ArtistID string `json:"artistId,omitempty"`
	// Artists are the album artists the tags name (OpenSubsonic)
	Artists    []ArtistID3 `json:"artists,omitempty"`
	CoverArt   string      `json:"coverArt,omitempty"`
	SongCount  int         `json:"songCount"`
	Duration   int         `json:"duration"`
	PlayCount  int         `json:"playCount,omitempty"`
	Created    string      `json:"created,omitempty"`
	Starred    string      `json:"starred,omitempty"`
	Year       int         `json:"year,omitempty"`
	Genre      string      `json:"genre,omitempty"`
	DiscTitles []DiscTitle `json:"discTitles,omitempty"`
	// OpenSubsonic: from the file's release date tag; Navidrome sends an empty
	// one without it
	ReleaseDate *ItemDate `json:"releaseDate,omitempty"`
	// OpenSubsonic: the release, and which edition it is ("Deluxe")
	MusicBrainzID string `json:"musicBrainzId,omitempty"`
	Version       string `json:"version,omitempty"`
	Song          []Song `json:"song,omitempty"`
	// Edition is the label the album has in Liner, see Editions
	Edition string `json:"-"`
}

type Artist struct {
	ID             string  `json:"id"`
	Name           string  `json:"name"`
	CoverArt       string  `json:"coverArt,omitempty"`
	ArtistImageURL string  `json:"artistImageUrl,omitempty"`
	AlbumCount     int     `json:"albumCount"`
	Starred        string  `json:"starred,omitempty"`
	Album          []Album `json:"album,omitempty"`
}

type User struct {
	Username   string `json:"username"`
	AdminRole  bool   `json:"adminRole"`
	StreamRole bool   `json:"streamRole"`
}

// Structured lyrics (OpenSubsonic getLyricsBySongId).
type LyricLine struct {
	Start *int   `json:"start,omitempty"` // ms
	Value string `json:"value"`
}
type StructuredLyrics struct {
	Lang   string      `json:"lang"`
	Synced bool        `json:"synced"`
	Offset int         `json:"offset,omitempty"`
	Line   []LyricLine `json:"line"`
}

func (c *Client) Ping(ctx context.Context, cr Creds) error {
	return c.Call(ctx, cr, "ping", nil, nil)
}

func (c *Client) GetUser(ctx context.Context, cr Creds) (*User, error) {
	var r struct {
		User User `json:"user"`
	}
	err := c.Call(ctx, cr, "getUser", url.Values{"username": {cr.User}}, &r)
	return &r.User, err
}

// AlbumList is a page of Navidrome's albums. Editions are not split, or pages
// could not be counted; see Expand.
func (c *Client) AlbumList(ctx context.Context, cr Creds, typ string, size, offset int, extra url.Values) ([]Album, error) {
	q := url.Values{"type": {typ}, "size": {strconv.Itoa(size)}, "offset": {strconv.Itoa(offset)}}
	for k, v := range extra {
		q[k] = v
	}
	var r struct {
		List struct {
			Album []Album `json:"album"`
		} `json:"albumList2"`
	}
	err := c.Call(ctx, cr, "getAlbumList2", q, &r)
	return r.List.Album, err
}

// album is an album as Navidrome has it.
func (c *Client) album(ctx context.Context, cr Creds, id string) (*Album, error) {
	var r struct {
		Album Album `json:"album"`
	}
	err := c.Call(ctx, cr, "getAlbum", url.Values{"id": {id}}, &r)
	return &r.Album, err
}

func (c *Client) Song(ctx context.Context, cr Creds, id string) (*Song, error) {
	var r struct {
		Song Song `json:"song"`
	}
	err := c.Call(ctx, cr, "getSong", url.Values{"id": {id}}, &r)
	so := []Song{r.Song}
	c.Editions().Place(so)
	return &so[0], err
}

func (c *Client) Artists(ctx context.Context, cr Creds) ([]Artist, error) {
	var r struct {
		Artists struct {
			Index []struct {
				Name   string   `json:"name"`
				Artist []Artist `json:"artist"`
			} `json:"index"`
		} `json:"artists"`
	}
	if err := c.Call(ctx, cr, "getArtists", nil, &r); err != nil {
		return nil, err
	}
	var out []Artist
	for _, idx := range r.Artists.Index {
		out = append(out, idx.Artist...)
	}
	return out, nil
}

func (c *Client) Artist(ctx context.Context, cr Creds, id string) (*Artist, error) {
	var r struct {
		Artist Artist `json:"artist"`
	}
	err := c.Call(ctx, cr, "getArtist", url.Values{"id": {id}}, &r)
	if err == nil {
		r.Artist.Album, err = c.Expand(ctx, cr, r.Artist.Album)
	}
	return &r.Artist, err
}

type SearchResult struct {
	Artist []Artist `json:"artist"`
	Album  []Album  `json:"album"`
	Song   []Song   `json:"song"`
}

func (c *Client) Search(ctx context.Context, cr Creds, q string, n int) (*SearchResult, error) {
	s := strconv.Itoa(n)
	var r struct {
		R SearchResult `json:"searchResult3"`
	}
	err := c.Call(ctx, cr, "search3", url.Values{"query": {q}, "artistCount": {s}, "albumCount": {s}, "songCount": {s}}, &r)
	if err == nil {
		c.Editions().Place(r.R.Song)
		r.R.Album, err = c.Expand(ctx, cr, r.R.Album)
	}
	return &r.R, err
}

// AllSongs is one page of every song there is: Navidrome answers an empty
// search with the whole library.
func (c *Client) AllSongs(ctx context.Context, cr Creds, size, offset int) ([]Song, error) {
	var r struct {
		R SearchResult `json:"searchResult3"`
	}
	err := c.Call(ctx, cr, "search3", url.Values{
		"query": {""}, "artistCount": {"0"}, "albumCount": {"0"},
		"songCount": {strconv.Itoa(size)}, "songOffset": {strconv.Itoa(offset)},
	}, &r)
	c.Editions().Place(r.R.Song)
	return r.R.Song, err
}

// ScanStatus tells when Navidrome last looked for changed files.
type ScanStatus struct {
	Scanning bool   `json:"scanning"`
	LastScan string `json:"lastScan"`
	// Count is how many songs there are, or so far while it is scanning.
	Count int `json:"count"`
}

func (c *Client) ScanStatus(ctx context.Context, cr Creds) (*ScanStatus, error) {
	var r struct {
		Status ScanStatus `json:"scanStatus"`
	}
	err := c.Call(ctx, cr, "getScanStatus", nil, &r)
	return &r.Status, err
}

// StartScan asks Navidrome to look for changed files; it needs an admin account.
func (c *Client) StartScan(ctx context.Context, cr Creds) error {
	return c.Call(ctx, cr, "startScan", nil, nil)
}

// LyricsBySongID returns embedded/sidecar lyrics known to Navidrome
// (OpenSubsonic extension). Returns nil when unsupported or absent.
func (c *Client) LyricsBySongID(ctx context.Context, cr Creds, id string) ([]StructuredLyrics, error) {
	var r struct {
		List struct {
			Structured []StructuredLyrics `json:"structuredLyrics"`
		} `json:"lyricsList"`
	}
	err := c.Call(ctx, cr, "getLyricsBySongId", url.Values{"id": {id}}, &r)
	return r.List.Structured, err
}

func (c *Client) Star(ctx context.Context, cr Creds, id string, on bool) error {
	ep := "unstar"
	if on {
		ep = "star"
	}
	// Navidrome has one star for all editions of an album
	return c.Call(ctx, cr, ep, url.Values{"id": {c.Editions().Base(id)}}, nil)
}

// `at` is when it was played; the zero time means now.
func (c *Client) Scrobble(ctx context.Context, cr Creds, id string, submission bool, at time.Time) error {
	q := url.Values{"id": {id}, "submission": {strconv.FormatBool(submission)}}
	if submission && !at.IsZero() {
		q.Set("time", strconv.FormatInt(at.UnixMilli(), 10))
	}
	return c.Call(ctx, cr, "scrobble", q, nil)
}
