package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/listenbrainz"
	"liner/internal/musicbrainz"
	"liner/internal/store"
)

// Plays are sent on to ListenBrainz for each user who linked their account
// there. Liner does it itself: through Navidrome everybody's plays would end
// up in the one account it has. What is sent comes from the listening history,
// so plays a browser reports late, or that could not be sent, are made up for.

const (
	// scrobbleRetry is the first pause after a failure; it doubles up to scrobbleRetryMax.
	scrobbleRetry    = time.Minute
	scrobbleRetryMax = time.Hour
	// scrobbleKeep: browsers report plays up to maxPlayAge late
	scrobbleKeep = 2 * maxPlayAge
)

// scrobbleCounts is the rule of ListenBrainz (and Last.fm) for a listen: half
// of the song or four minutes. Liner's own statistics count sooner.
func scrobbleCounts(p *store.Play) bool {
	need := 240.0
	if d := float64(p.Duration) / 2; d > 0 {
		need = min(need, d)
	}
	return p.Listened >= need
}

// queueScrobble has the play sent where its user wants it. title is the one in
// the file's tags, which the services know better than one given in Liner.
func (s *Server) queueScrobble(p *store.Play, title string) error {
	// a karaoke track is not the song it belongs to
	if p.Kind == store.SongKindAccompaniment || !scrobbleCounts(p) {
		return nil
	}
	var accounts []store.ScrobbleAccount
	if err := s.db.Where("user_key = ?", p.UserKey).Find(&accounts).Error; err != nil {
		return err
	}
	for _, a := range accounts {
		if p.StartedAt.Before(a.LinkedAt) {
			continue
		}
		var artists []string
		_ = json.Unmarshal([]byte(p.Artists), &artists)
		track := listenTrack(title, p.Artist, p.Album, p.Duration, p.Track, p.MusicBrainzID, artists)
		if track.Title == "" || track.Artist == "" {
			continue
		}
		b, err := json.Marshal(listenbrainz.Listen{ListenedAt: p.StartedAt.Unix(), Track: track})
		if err != nil {
			return err
		}
		if err := store.QueueScrobble(s.db, &store.Scrobble{PlayID: p.ID, Service: a.Service, UserKey: p.UserKey, Listen: string(b), StartedAt: p.StartedAt}); err != nil {
			return err
		}
		s.wakeScrobbles()
	}
	return nil
}

func listenTrack(title, artist, album string, duration, number int, recording string, artists []string) listenbrainz.Track {
	t := listenbrainz.Track{
		Title: limit(strings.TrimSpace(title), 1000), Artist: limit(strings.TrimSpace(artist), 1000), Release: limit(strings.TrimSpace(album), 1000),
		Info: listenbrainz.Info{Player: "Liner", Client: "Liner", Duration: max(duration, 0), TrackNumber: max(number, 0)},
	}
	if recording = strings.ToLower(recording); musicbrainz.IsID(recording) {
		t.Info.RecordingID = recording
	}
	if len(artists) > 1 {
		t.Info.ArtistNames = artists
	}
	return t
}

func (s *Server) wakeScrobbles() {
	select {
	case s.newScrobble <- struct{}{}:
	default:
	}
}

// SendScrobbles sends the plays that wait, until ctx ends.
func (s *Server) SendScrobbles(ctx context.Context) {
	pause := map[string]time.Duration{} // of accounts that failed last time
	until := map[string]time.Time{}
	for {
		if err := s.db.Where("done_at < ?", time.Now().UTC().Add(-scrobbleKeep)).Delete(&store.Scrobble{}).Error; err != nil {
			log.Printf("listenbrainz: %v", err)
		}
		var accounts []store.ScrobbleAccount
		if err := s.db.Where("refused = ?", false).Find(&accounts).Error; err != nil {
			log.Printf("listenbrainz: %v", err)
		}
		next := scrobbleRetryMax
		for _, a := range accounts {
			// linked anew, an account is tried at once
			key := a.UserKey + "\n" + a.Token
			if wait := time.Until(until[key]); wait > 0 {
				next = min(next, wait)
				continue
			}
			err := s.sendWaiting(ctx, a)
			if ctx.Err() != nil {
				return
			}
			var limited *listenbrainz.Limited
			switch {
			case err == nil:
				delete(pause, key)
				delete(until, key)
				continue
			case errors.Is(err, listenbrainz.ErrToken):
				log.Printf("listenbrainz: the token of %s is no longer accepted", a.UserKey)
				if err := s.db.Model(&store.ScrobbleAccount{}).Where("user_key = ? AND service = ? AND token = ?", a.UserKey, a.Service, a.Token).
					Update("refused", true).Error; err != nil {
					log.Printf("listenbrainz: %v", err)
				}
				continue
			case errors.As(err, &limited):
				until[key] = time.Now().Add(limited.Wait)
			default:
				pause[key] = min(max(2*pause[key], scrobbleRetry), scrobbleRetryMax)
				until[key] = time.Now().Add(pause[key])
				log.Printf("listenbrainz: %v; trying again in %v", err, pause[key])
			}
			next = min(next, time.Until(until[key]))
		}
		timer := time.NewTimer(max(next, time.Second))
		select {
		case <-s.newScrobble:
		case <-timer.C:
		case <-ctx.Done():
			timer.Stop()
			return
		}
		timer.Stop()
	}
}

// sendWaiting sends what waits for one account, the oldest first.
func (s *Server) sendWaiting(ctx context.Context, a store.ScrobbleAccount) error {
	size := listenbrainz.MaxListens
	for {
		var rows []store.Scrobble
		if err := s.db.Where("user_key = ? AND service = ? AND done_at IS NULL", a.UserKey, a.Service).
			Order("started_at, play_id").Limit(size).Find(&rows).Error; err != nil || len(rows) == 0 {
			return err
		}
		listens := make([]listenbrainz.Listen, len(rows))
		ids := make([]string, len(rows))
		for i, r := range rows {
			if err := json.Unmarshal([]byte(r.Listen), &listens[i]); err != nil {
				return err
			}
			ids[i] = r.PlayID
		}
		err := s.listenBrainz.Submit(ctx, a.Token, listens)
		if errors.Is(err, listenbrainz.ErrRefused) {
			if len(rows) > 1 { // find the one it is about
				size = 1
				continue
			}
			log.Printf("listenbrainz: play %s is given up: %v", ids[0], err)
		} else if err != nil {
			return err
		}
		if err := s.db.Model(&store.Scrobble{}).Where("play_id IN ? AND service = ?", ids, a.Service).Update("done_at", time.Now().UTC()).Error; err != nil {
			return err
		}
	}
}

// tellPlaying tells the services what the user has just started. It is worth
// nothing later, so it is not tried again.
func (s *Server) tellPlaying(user, songID string) {
	var a store.ScrobbleAccount
	if s.db.Where("user_key = ? AND service = ? AND refused = ?", store.UserKey(user), store.ServiceListenBrainz, false).Limit(1).Find(&a).RowsAffected == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	so, err := s.sub.Song(ctx, s.creds(), songID)
	if err != nil || s.songKind(songID) == store.SongKindAccompaniment {
		return
	}
	names := make([]string, len(so.Artists))
	for i, x := range so.Artists {
		names[i] = x.Name
	}
	t := listenTrack(so.Title, so.Artist, so.Album, so.Duration, so.Track, so.MusicBrainzID, uniqueNames(names))
	if t.Title == "" || t.Artist == "" {
		return
	}
	if err := s.listenBrainz.PlayingNow(ctx, a.Token, t); err != nil {
		log.Printf("listenbrainz: playing now: %v", err)
	}
}

// --- the user's own accounts ---------------------------------------------------

type scrobbleAccountView struct {
	// Name of the linked account; empty when there is none
	Name string `json:"name,omitempty"`
	// Refused: the service no longer takes the token
	Refused bool `json:"refused,omitempty"`
	// Waiting is how many plays have yet to be sent
	Waiting int64 `json:"waiting,omitempty"`
}

func (s *Server) sendScrobbleAccounts(c *gin.Context) {
	key := store.UserKey(session(c).Username)
	var a store.ScrobbleAccount
	err := s.db.Where("user_key = ? AND service = ?", key, store.ServiceListenBrainz).Limit(1).Find(&a).Error
	v := scrobbleAccountView{Name: a.Name, Refused: a.Refused}
	if err == nil && a.Name != "" {
		err = s.db.Model(&store.Scrobble{}).Where("user_key = ? AND service = ? AND done_at IS NULL", key, a.Service).Count(&v.Waiting).Error
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{store.ServiceListenBrainz: v})
}

func (s *Server) linkListenBrainz(c *gin.Context) {
	var body struct {
		Token string `json:"token"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	err := c.ShouldBindJSON(&body)
	token := strings.TrimSpace(body.Token)
	plain := !strings.ContainsFunc(token, func(r rune) bool { return r <= ' ' || r > '~' })
	if err != nil || token == "" {
		bad(c, "a token is required")
		return
	}
	name := ""
	if err = listenbrainz.ErrToken; plain && len(token) <= 191 {
		name, err = s.listenBrainz.Validate(c.Request.Context(), token)
	}
	if errors.Is(err, listenbrainz.ErrToken) {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": err.Error(), "code": "listenBrainzToken"})
		return
	}
	if err != nil {
		log.Printf("listenbrainz: %v", err)
		c.AbortWithStatusJSON(http.StatusBadGateway, gin.H{"error": "ListenBrainz cannot be reached", "code": "listenBrainzUnreachable"})
		return
	}
	// not while the account is deleted
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	key := store.UserKey(session(c).Username)
	err = s.db.Transaction(func(tx *gorm.DB) error {
		if !s.cfg.Desktop {
			var alive int64
			if err := tx.Model(&store.User{}).Where("user_key = ?", key).Count(&alive).Error; err != nil {
				return err
			}
			if alive == 0 {
				return gorm.ErrRecordNotFound
			}
		}
		var old store.ScrobbleAccount
		if err := tx.Where("user_key = ? AND service = ?", key, store.ServiceListenBrainz).Limit(1).Find(&old).Error; err != nil {
			return err
		}
		a := store.ScrobbleAccount{UserKey: key, Service: store.ServiceListenBrainz, Name: limit(name, 191), Token: token, LinkedAt: time.Now().UTC()}
		if old.Name == a.Name {
			a.LinkedAt = old.LinkedAt // a new token for the same account: what waits goes there
		} else if old.Name != "" {
			if err := store.UnlinkScrobbles(tx, key, store.ServiceListenBrainz); err != nil {
				return err
			}
		}
		return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&a).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.wakeScrobbles()
	s.sendScrobbleAccounts(c)
}

func (s *Server) unlinkListenBrainz(c *gin.Context) {
	if err := store.UnlinkScrobbles(s.db, store.UserKey(session(c).Username), store.ServiceListenBrainz); err != nil {
		fail(c, err)
		return
	}
	s.sendScrobbleAccounts(c)
}
