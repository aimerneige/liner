package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// The browser reports what was played and which cases were looked at; the
// statistics page reads them back (statsquery.go). Everything here is the
// person's own: no one sees another's history.

const (
	maxPlaysPerPost = 200
	maxLooksPerPost = 500
	// a play may be sent this long after it ended: the browser keeps the plays
	// it could not send, and tries again when Liner is next opened
	maxPlayAge = 30 * 24 * time.Hour
)

var eventID = regexp.MustCompile(`^[A-Za-z0-9-]{8,40}$`)

// playIn is a play as the browser reports it. The names are what it showed,
// used when Navidrome cannot be asked.
type playIn struct {
	ID        string    `json:"id"`
	SongID    string    `json:"songId"`
	StartedAt time.Time `json:"startedAt"`
	EndedAt   time.Time `json:"endedAt"`
	Listened  float64   `json:"listened"`
	EndReason string    `json:"endReason"`
	Source    string    `json:"source"`
	Shuffle   bool      `json:"shuffle"`
	Repeat    string    `json:"repeat"`
	Karaoke   bool      `json:"karaoke"`

	Title    string `json:"title"`
	Artist   string `json:"artist"`
	Album    string `json:"album"`
	AlbumID  string `json:"albumId"`
	DiscNo   int    `json:"discNo"`
	Track    int    `json:"track"`
	Year     int    `json:"year"`
	Duration int    `json:"duration"`
	Genre    string `json:"genre"`
}

type lookIn struct {
	ID      string    `json:"id"`
	AlbumID string    `json:"albumId"`
	Kind    string    `json:"kind"`
	From    string    `json:"from"`
	At      time.Time `json:"at"`
	Seconds float64   `json:"seconds"`
	Pages   int       `json:"pages"`
	Album   string    `json:"album"`
	Artist  string    `json:"artist"`
}

// postStatsEvents stores plays and looks. sendBeacon cannot read the answer,
// so what is wrong with one event is logged and the rest are kept.
func (s *Server) postStatsEvents(c *gin.Context) {
	var body struct {
		Plays []playIn `json:"plays"`
		Looks []lookIn `json:"looks"`
	}
	// sendBeacon sends text/plain to stay a "simple" request
	if err := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)).Decode(&body); err != nil {
		bad(c, "plays and looks expected")
		return
	}
	if len(body.Plays) > maxPlaysPerPost || len(body.Looks) > maxLooksPerPost {
		bad(c, "too many events at once")
		return
	}
	user := session(c).Username
	now := time.Now().UTC()
	// the beacon's request ends with the page: finish without it
	ctx := context.WithoutCancel(c.Request.Context())
	for _, in := range body.Plays {
		p, title, ok := s.playFrom(ctx, in, user, now)
		if !ok {
			continue
		}
		if err := store.SavePlay(s.db, &p); err != nil {
			fail(c, err)
			return
		}
		if err := s.queueScrobble(&p, title); err != nil {
			fail(c, err)
			return
		}
	}
	looks := make([]store.CaseLook, 0, len(body.Looks))
	for _, in := range body.Looks {
		if l, ok := lookFrom(in, user, now); ok {
			looks = append(looks, l)
		}
	}
	if err := store.SaveLooks(s.db, looks); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// playFrom checks a reported play and fills in what Liner knows of the song;
// title is the one in the file's tags.
func (s *Server) playFrom(ctx context.Context, in playIn, user string, now time.Time) (p store.Play, title string, ok bool) {
	if !eventID.MatchString(in.ID) || in.SongID == "" || len(in.SongID) > 64 || in.Listened < 1 {
		return store.Play{}, "", false
	}
	end := in.EndedAt.UTC()
	if end.IsZero() || end.After(now.Add(time.Minute)) {
		end = now
	}
	start := in.StartedAt.UTC()
	if start.IsZero() || start.After(end) || end.Sub(start) > 24*time.Hour || now.Sub(end) > maxPlayAge {
		return store.Play{}, "", false
	}
	// a song is heard at most as long as it played, give or take the clocks
	listened := min(in.Listened, end.Sub(start).Seconds()+5)
	p = store.Play{
		ID: in.ID, UserKey: user, StartedAt: start, EndedAt: end, Listened: listened,
		EndReason: oneOf(in.EndReason, store.PlayEnds, store.PlayEndSkipped),
		Source:    oneOf(in.Source, store.PlaySources, ""),
		Shuffle:   in.Shuffle, Repeat: oneOf(in.Repeat, []string{"off", "all", "one"}, ""), Karaoke: in.Karaoke,
		SongID: in.SongID, AlbumID: limit(in.AlbumID, 64), Title: limit(in.Title, 512), Artist: limit(in.Artist, 512),
		Album: limit(in.Album, 512), DiscNo: in.DiscNo, Track: in.Track, Year: in.Year, Duration: in.Duration,
		Genre: limit(in.Genre, 191),
	}
	title = s.describePlay(ctx, &p)
	p.Counted = store.PlayCounts(p.Listened, p.Duration)
	p.Completed = store.PlayCompleted(p.Listened, p.Duration)
	return p, title, true
}

// describePlay copies what Navidrome and Liner say of the song into the play;
// what the browser sent stays where they cannot be asked. It returns the title in the file's tags.
func (s *Server) describePlay(ctx context.Context, p *store.Play) (title string) {
	title = p.Title
	if so, err := s.sub.Song(ctx, s.creds(), p.SongID); err != nil {
		log.Printf("play %s: song %s: %v", p.ID, p.SongID, err)
	} else {
		v := []SongView{songView(*so)}
		s.decorateSongs(v)
		p.Title, p.Artist, p.Album, p.AlbumID = noNUL(v[0].Title), noNUL(so.Artist), noNUL(so.Album), so.AlbumID
		title = noNUL(so.Title)
		p.DiscNo, p.Track, p.Year, p.Genre, p.Kind = v[0].DiscNumber, so.Track, so.Year, noNUL(so.Genre), v[0].Kind
		p.MusicBrainzID = limit(so.MusicBrainzID, 64)
		if so.Duration > 0 {
			p.Duration = so.Duration
		}
		names := make([]string, 0, len(so.Artists))
		for _, a := range so.Artists {
			names = append(names, noNUL(a.Name))
		}
		if len(uniqueNames(names)) > 0 {
			b, _ := json.Marshal(uniqueNames(names))
			p.Artists = string(b)
		}
	}
	if p.Kind == "" {
		p.Kind = s.songKind(p.SongID)
	}
	var ref store.AlbumRef
	if p.AlbumID != "" && s.db.Where("album_id = ?", p.AlbumID).Limit(1).Find(&ref).RowsAffected > 0 {
		p.AlbumArtist = ref.Artist
	}
	if p.AlbumArtist == "" {
		p.AlbumArtist = p.Artist
	}
	p.AlbumSongs = s.albumSongCount(p.AlbumID)
	return title
}

// albumSongCount is how many songs one hears for the whole album: those
// Navidrome has, but no accompaniments.
func (s *Server) albumSongCount(albumID string) int {
	if albumID == "" {
		return 0
	}
	var ids []string
	if s.db.Model(&store.SongRef{}).Where("album_id = ? AND gone_at IS NULL", albumID).Pluck("song_id", &ids).Error != nil || len(ids) == 0 {
		return 0
	}
	var skip []string
	s.db.Model(&store.SongMark{}).Where("song_id IN ? AND kind = ?", ids, store.SongKindAccompaniment).Pluck("song_id", &skip)
	var bound []string
	s.db.Model(&store.SongAccompaniment{}).Where("accompaniment_song_id IN ?", ids).Pluck("accompaniment_song_id", &bound)
	n := 0
	for _, id := range ids {
		if !slices.Contains(skip, id) && !slices.Contains(bound, id) {
			n++
		}
	}
	return n
}

func lookFrom(in lookIn, user string, now time.Time) (store.CaseLook, bool) {
	at := in.At.UTC()
	if !eventID.MatchString(in.ID) || in.AlbumID == "" || len(in.AlbumID) > 64 || !slices.Contains(store.LookKinds, in.Kind) ||
		at.IsZero() || now.Sub(at) > maxPlayAge {
		return store.CaseLook{}, false
	}
	if at.After(now) {
		at = now
	}
	return store.CaseLook{
		ID: in.ID, UserKey: user, At: at, AlbumID: in.AlbumID, Kind: in.Kind,
		From:    oneOf(in.From, store.LookFroms, ""),
		Seconds: min(max(in.Seconds, 0), 24*3600), Pages: min(max(in.Pages, 0), 10000),
		Album: limit(in.Album, 512), Artist: limit(in.Artist, 512),
	}, true
}

func oneOf(v string, allowed []string, otherwise string) string {
	if slices.Contains(allowed, v) {
		return v
	}
	return otherwise
}

// limit cuts s to at most n bytes, on a character boundary.
func limit(s string, n int) string {
	s = noNUL(s)
	if len(s) <= n {
		return s
	}
	return strings.ToValidUTF8(s[:n], "")
}
