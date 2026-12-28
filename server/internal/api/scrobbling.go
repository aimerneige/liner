package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/lastfm"
	"liner/internal/listenbrainz"
	"liner/internal/musicbrainz"
	"liner/internal/store"
)

// Plays are sent on to ListenBrainz and Last.fm for each user who linked their
// account there. Liner does it itself: through Navidrome everybody's plays would end
// up in the one account it has. What is sent comes from the listening history,
// so plays a browser reports late, or that could not be sent, are made up for.

const (
	// scrobbleRetry is the first pause after a failure; it doubles up to scrobbleRetryMax.
	scrobbleRetry    = time.Minute
	scrobbleRetryMax = time.Hour
	// scrobbleKeep: browsers report plays up to maxPlayAge late
	scrobbleKeep = 2 * maxPlayAge

	// the API account at Last.fm, which all users share
	lastFMKey    = "lastfmKey"
	lastFMSecret = "lastfmSecret"
)

var scrobbleServices = []string{store.ServiceListenBrainz, store.ServiceLastFM}

// errScrobbleAccount: the service no longer takes what the account was linked with.
var errScrobbleAccount = errors.New("the account has to be linked again")

// scrobbleCounts is the rule of ListenBrainz and Last.fm for a listen: half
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
		if a.Service == store.ServiceLastFM && p.Duration > 0 && p.Duration <= lastfm.MinDuration {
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

// lastFMTrack is a listen, which waits in the form ListenBrainz takes, for Last.fm.
func lastFMTrack(l listenbrainz.Listen) lastfm.Track {
	t := l.Track
	return lastfm.Track{
		Artist: t.Artist, Title: t.Title, Album: t.Release, Number: t.Info.TrackNumber, Duration: t.Info.Duration,
		RecordingID: t.Info.RecordingID, StartedAt: l.ListenedAt,
	}
}

func (s *Server) lastFMKeys() lastfm.Keys {
	s.saved.mu.RLock()
	defer s.saved.mu.RUnlock()
	return lastfm.Keys{Key: s.saved.m[lastFMKey], Secret: s.saved.m[lastFMSecret]}
}

// SendScrobbles sends the plays that wait, until ctx ends.
func (s *Server) SendScrobbles(ctx context.Context) {
	pause := map[string]time.Duration{} // of accounts that failed last time
	until := map[string]time.Time{}
	for {
		if err := s.db.Where("done_at < ?", time.Now().UTC().Add(-scrobbleKeep)).Delete(&store.Scrobble{}).Error; err != nil {
			log.Printf("scrobbling: %v", err)
		}
		var accounts []store.ScrobbleAccount
		if err := s.db.Where("refused = ?", false).Find(&accounts).Error; err != nil {
			log.Printf("scrobbling: %v", err)
		}
		next := scrobbleRetryMax
		for _, a := range accounts {
			// linked anew, or with other keys, an account is tried at once
			key := a.Service + "\n" + a.UserKey + "\n" + a.Token
			if a.Service == store.ServiceLastFM {
				keys := s.lastFMKeys()
				if !keys.Set() || keys.Key != a.App {
					continue // waits for the keys, or to be linked again
				}
				key += "\n" + keys.Secret
			}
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
			case errors.Is(err, errScrobbleAccount):
				log.Printf("%s: the account of %s has to be linked again", a.Service, a.UserKey)
				if err := s.db.Model(&store.ScrobbleAccount{}).Where("user_key = ? AND service = ? AND token = ?", a.UserKey, a.Service, a.Token).
					Update("refused", true).Error; err != nil {
					log.Printf("%s: %v", a.Service, err)
				}
				continue
			case errors.As(err, &limited):
				until[key] = time.Now().Add(limited.Wait)
			default:
				pause[key] = min(max(2*pause[key], scrobbleRetry), scrobbleRetryMax)
				until[key] = time.Now().Add(pause[key])
				log.Printf("%s: %v; trying again in %v", a.Service, err, pause[key])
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

// errRefusedListens: something is wrong with the listens; sending them again is no use.
var errRefusedListens = errors.New("refused")

// submitListens sends listens to the account's service. later are the indexes
// of those the service takes another day only.
func (s *Server) submitListens(ctx context.Context, a store.ScrobbleAccount, listens []listenbrainz.Listen) (later []int, err error) {
	if a.Service == store.ServiceListenBrainz {
		err = s.listenBrainz.Submit(ctx, a.Token, listens)
		switch {
		case errors.Is(err, listenbrainz.ErrToken):
			err = errScrobbleAccount
		case errors.Is(err, listenbrainz.ErrRefused):
			err = fmt.Errorf("%w: %w", errRefusedListens, err)
		}
		return nil, err
	}
	tracks := make([]lastfm.Track, len(listens))
	for i, l := range listens {
		tracks[i] = lastFMTrack(l)
	}
	ignored, err := s.lastFM.Scrobble(ctx, s.lastFMKeys(), a.Token, tracks)
	switch {
	case errors.Is(err, lastfm.ErrSession):
		err = errScrobbleAccount
	case errors.Is(err, lastfm.ErrRefused):
		err = fmt.Errorf("%w: %w", errRefusedListens, err)
	}
	for _, x := range ignored {
		if x.Later() {
			later = append(later, x.Index)
		} else { // filtered, or too long ago
			log.Printf("lastfm: a play of %s from %v was ignored, code %d", a.UserKey, time.Unix(tracks[x.Index].StartedAt, 0).UTC(), x.Code)
		}
	}
	return later, err
}

// sendWaiting sends what waits for one account, the oldest first.
func (s *Server) sendWaiting(ctx context.Context, a store.ScrobbleAccount) error {
	size := min(listenbrainz.MaxListens, lastfm.MaxScrobbles)
	for {
		var rows []store.Scrobble
		if err := s.db.Where("user_key = ? AND service = ? AND done_at IS NULL", a.UserKey, a.Service).
			Order("started_at, play_id").Limit(size).Find(&rows).Error; err != nil || len(rows) == 0 {
			return err
		}
		listens := make([]listenbrainz.Listen, len(rows))
		for i, r := range rows {
			if err := json.Unmarshal([]byte(r.Listen), &listens[i]); err != nil {
				return err
			}
		}
		later, err := s.submitListens(ctx, a, listens)
		if errors.Is(err, errRefusedListens) {
			if len(rows) > 1 { // find the one it is about
				size = 1
				continue
			}
			log.Printf("%s: play %s is given up: %v", a.Service, rows[0].PlayID, err)
		} else if err != nil {
			return err
		}
		done := make([]string, 0, len(rows))
		for i, r := range rows {
			if !slices.Contains(later, i) {
				done = append(done, r.PlayID)
			}
		}
		if err := s.db.Model(&store.Scrobble{}).Where("play_id IN ? AND service = ?", done, a.Service).Update("done_at", time.Now().UTC()).Error; err != nil {
			return err
		}
		if len(later) > 0 {
			return errors.New("the limit of plays for a day is reached")
		}
	}
}

// tellPlaying tells the services what the user has just started. It is worth
// nothing later, so it is not tried again.
func (s *Server) tellPlaying(user, songID string) {
	var accounts []store.ScrobbleAccount
	if s.db.Where("user_key = ? AND refused = ?", store.UserKey(user), false).Find(&accounts).RowsAffected == 0 {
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
	var all sync.WaitGroup
	for _, a := range accounts {
		all.Go(func() { // none waits for another
			var err error
			if a.Service == store.ServiceListenBrainz {
				err = s.listenBrainz.PlayingNow(ctx, a.Token, t)
			} else if keys := s.lastFMKeys(); keys.Set() && keys.Key == a.App {
				err = s.lastFM.PlayingNow(ctx, keys, a.Token, lastFMTrack(listenbrainz.Listen{Track: t}))
			}
			if err != nil {
				log.Printf("%s: playing now: %v", a.Service, err)
			}
		})
	}
	all.Wait()
}

// --- the user's own accounts ---------------------------------------------------

type scrobbleAccountView struct {
	// Name of the linked account; empty when there is none
	Name string `json:"name,omitempty"`
	// Refused: the account has to be linked again
	Refused bool `json:"refused,omitempty"`
	// Waiting is how many plays have yet to be sent
	Waiting int64 `json:"waiting,omitempty"`
	// Ready: Last.fm only, there is an API key to link accounts with
	Ready bool `json:"ready,omitempty"`
}

func (s *Server) sendScrobbleAccounts(c *gin.Context) {
	key := store.UserKey(session(c).Username)
	var accounts []store.ScrobbleAccount
	if err := s.db.Where("user_key = ?", key).Find(&accounts).Error; err != nil {
		fail(c, err)
		return
	}
	keys := s.lastFMKeys()
	views := map[string]*scrobbleAccountView{store.ServiceListenBrainz: {}, store.ServiceLastFM: {Ready: keys.Set()}}
	for _, a := range accounts {
		v := views[a.Service]
		if v == nil {
			continue
		}
		v.Name, v.Refused = a.Name, a.Refused
		if a.Service == store.ServiceLastFM && keys.Set() && keys.Key != a.App {
			v.Refused = true
		}
		if err := s.db.Model(&store.Scrobble{}).Where("user_key = ? AND service = ? AND done_at IS NULL", key, a.Service).Count(&v.Waiting).Error; err != nil {
			fail(c, err)
			return
		}
	}
	c.JSON(200, views)
}

func (s *Server) linkListenBrainz(c *gin.Context) {
	token, ok := scrobbleToken(c)
	if !ok {
		return
	}
	plain := !strings.ContainsFunc(token, func(r rune) bool { return r <= ' ' || r > '~' })
	name, err := "", listenbrainz.ErrToken
	if plain && len(token) <= 191 {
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
	s.linkScrobbling(c, store.ScrobbleAccount{Service: store.ServiceListenBrainz, Name: name, Token: token})
}

func scrobbleToken(c *gin.Context) (string, bool) {
	var body struct {
		Token string `json:"token"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	err := c.ShouldBindJSON(&body)
	token := strings.TrimSpace(body.Token)
	if err != nil || token == "" {
		bad(c, "a token is required")
		return "", false
	}
	return token, true
}

// linkScrobbling saves the account a service has just confirmed for the user.
func (s *Server) linkScrobbling(c *gin.Context, a store.ScrobbleAccount) {
	// not while the account is deleted
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	a.UserKey, a.Name, a.LinkedAt = store.UserKey(session(c).Username), limit(a.Name, 191), time.Now().UTC()
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if !s.cfg.Desktop {
			var alive int64
			if err := tx.Model(&store.User{}).Where("user_key = ?", a.UserKey).Count(&alive).Error; err != nil {
				return err
			}
			if alive == 0 {
				return gorm.ErrRecordNotFound
			}
		}
		var old store.ScrobbleAccount
		if err := tx.Where("user_key = ? AND service = ?", a.UserKey, a.Service).Limit(1).Find(&old).Error; err != nil {
			return err
		}
		if old.Name == a.Name {
			a.LinkedAt = old.LinkedAt // a new token for the same account: what waits goes there
		} else if old.Name != "" {
			if err := store.UnlinkScrobbles(tx, a.UserKey, a.Service); err != nil {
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

func (s *Server) unlinkScrobbling(c *gin.Context) {
	service := c.Param("service")
	if !slices.Contains(scrobbleServices, service) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "unknown service", "code": "notFound"})
		return
	}
	if err := store.UnlinkScrobbles(s.db, store.UserKey(session(c).Username), service); err != nil {
		fail(c, err)
		return
	}
	s.sendScrobbleAccounts(c)
}

// --- Last.fm ---------------------------------------------------------------------

// Accounts are linked the way Last.fm has for desktop programs: Liner asks for
// a token, the user allows it on a page there, then it is exchanged. So Last.fm
// never has to know the address of Liner.

func failLastFM(c *gin.Context, err error) {
	status, code := http.StatusBadGateway, "lastfmUnreachable"
	for _, x := range []struct {
		err  error
		code string
	}{{lastfm.ErrKeys, "lastfmKey"}, {lastfm.ErrNotAllowed, "lastfmNotAllowed"}, {lastfm.ErrExpired, "lastfmExpired"}} {
		if errors.Is(err, x.err) {
			status, code = http.StatusBadRequest, x.code
		}
	}
	if code == "lastfmUnreachable" {
		log.Printf("lastfm: %v", err)
	}
	c.AbortWithStatusJSON(status, gin.H{"error": err.Error(), "code": code})
}

func (s *Server) readyLastFM(c *gin.Context) (lastfm.Keys, bool) {
	keys := s.lastFMKeys()
	if !keys.Set() {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "there is no Last.fm API key", "code": "lastfmNoKey"})
	}
	return keys, keys.Set()
}

// askLastFM starts linking: the user opens the address and allows access.
func (s *Server) askLastFM(c *gin.Context) {
	keys, ok := s.readyLastFM(c)
	if !ok {
		return
	}
	token, err := s.lastFM.Token(c.Request.Context(), keys)
	if err != nil {
		failLastFM(c, err)
		return
	}
	c.JSON(200, gin.H{"token": token, "url": lastfm.AuthURL(keys, token)})
}

// linkLastFM finishes it once access is allowed.
func (s *Server) linkLastFM(c *gin.Context) {
	token, ok := scrobbleToken(c)
	if !ok {
		return
	}
	keys, ok := s.readyLastFM(c)
	if !ok {
		return
	}
	// the token is used up by this, even if the browser does not wait
	name, sk, err := s.lastFM.Session(context.WithoutCancel(c.Request.Context()), keys, token)
	if err != nil {
		failLastFM(c, err)
		return
	}
	s.linkScrobbling(c, store.ScrobbleAccount{Service: store.ServiceLastFM, Name: name, Token: sk, App: keys.Key})
}

// putLastFMKeys saves or, with DELETE, forgets the API key and its secret.
func (s *Server) putLastFMKeys(c *gin.Context) {
	values := map[string]*string{lastFMKey: nil, lastFMSecret: nil}
	if c.Request.Method == http.MethodPut {
		var body struct{ Key, Secret string }
		if c.ShouldBindJSON(&body) != nil {
			bad(c, "missing Last.fm settings")
			return
		}
		keys := lastfm.Keys{Key: strings.TrimSpace(body.Key), Secret: strings.TrimSpace(body.Secret)}
		err := error(lastfm.ErrKeys)
		if keys.Set() && len(keys.Key) <= 191 && len(keys.Secret) <= 191 {
			_, err = s.lastFM.Token(c.Request.Context(), keys) // only right ones get a token
		}
		if err != nil {
			failLastFM(c, err)
			return
		}
		values[lastFMKey], values[lastFMSecret] = &keys.Key, &keys.Secret
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if s.saveSettings(c, values) {
		s.wakeScrobbles()
		s.sendScrobbleAccounts(c)
	}
}
