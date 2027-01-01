package api

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
	"liner/internal/lyrics"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// Server settings an administrator can change at runtime. The environment
// (compose file, .env) gives the default; a value saved in the database wins.
//
// To add a switch: add its key and an entry in switches, then a ServerToggle in
// the section it belongs to (web/src/pages/settings/OnlineSection.tsx, …).
const (
	setNetEase      = "netease"
	setAutoLyrics   = "autoLyrics"
	setArtistImages = "artistImages"
	setAlbumCovers  = "albumCovers"
	setReleases     = "musicbrainz"
	setVGMdb        = "vgmdb"
	setScanArchive  = "scanArchive"
	setCollection   = "collection"

	// The lyric source whose matches go first; not saved when only the score counts.
	setLyricsFirst = "lyricsFirst"

	// The Navidrome connection is saved as a whole, see putNavidrome.
	setNavidromeURL   = "navidromeUrl"
	setNavidromeUser  = "navidromeUser"
	setNavidromeToken = "navidromeToken" // token + ":" + salt, never the password
)

type switchDef struct {
	key string
	// def is the environment's value.
	def func(config.Config) bool
	// apply puts a changed value into effect; nil when it is read on use.
	apply func(*Server, bool)
}

var switches = []switchDef{
	{
		key:   setNetEase,
		def:   func(c config.Config) bool { return c.EnableNetEase },
		apply: func(s *Server, on bool) { s.lyrics.SetNetEase(on) },
	},
	{
		key: setAutoLyrics,
		def: func(c config.Config) bool { return c.EnableAutoLyrics },
	},
	{
		key: setArtistImages,
		def: func(c config.Config) bool { return c.EnableArtistLookup },
	},
	{
		key: setAlbumCovers,
		def: func(c config.Config) bool { return c.EnableCoverLookup },
	},
	{
		key: setReleases,
		def: func(c config.Config) bool { return c.EnableReleaseLookup },
	},
	{
		key: setVGMdb,
		def: func(c config.Config) bool { return c.EnableVGMdb },
	},
	{
		key: setScanArchive,
		def: func(c config.Config) bool { return c.EnableScanArchive },
	},
	{
		key: setCollection,
		def: func(c config.Config) bool { return c.EnableCollection },
	},
}

func findSwitch(key string) *switchDef {
	for i := range switches {
		if switches[i].key == key {
			return &switches[i]
		}
	}
	return nil
}

// savedSettings mirrors the settings table in memory.
type savedSettings struct {
	mu sync.RWMutex
	m  map[string]string
}

func (ss *savedSettings) get(key string) (string, bool) {
	ss.mu.RLock()
	defer ss.mu.RUnlock()
	v, ok := ss.m[key]
	return v, ok
}

func (ss *savedSettings) set(values map[string]*string) {
	ss.mu.Lock()
	defer ss.mu.Unlock()
	for k, v := range values {
		if v == nil {
			delete(ss.m, k)
		} else {
			ss.m[k] = *v
		}
	}
}

// loadSettings reads the saved settings at startup.
func (s *Server) loadSettings() {
	s.saved = &savedSettings{m: map[string]string{}}
	if s.cfg.NavidromeUser != "" {
		s.envCreds = subsonic.NewCreds(s.cfg.NavidromeUser, s.cfg.NavidromePassword)
	}
	m, err := store.Settings(s.db)
	if err != nil {
		log.Printf("read saved settings: %v (using the environment)", err)
	} else {
		s.saved.m = m
	}
	for _, d := range switches {
		if d.apply != nil {
			d.apply(s, s.settingOn(d.key))
		}
	}
	s.lyrics.Prefer(s.lyricsFirst())
	s.applyNavidrome()
}

// settingOn is the switch's value in effect: saved, else the environment's.
func (s *Server) settingOn(key string) bool {
	if v, ok := s.saved.get(key); ok {
		return v == "true"
	}
	return findSwitch(key).def(s.cfg)
}

// --- Navidrome connection ------------------------------------------------------

// applyNavidrome puts the connection from the settings into effect. Address
// and account change in one step, so no request mixes old and new.
func (s *Server) applyNavidrome() {
	cr := s.envCreds
	cr.Base = s.cfg.NavidromeURL
	if s.cfg.Desktop { // always its own; a data folder from a server may name another
		s.navidrome.Store(&cr)
		return
	}
	if v, ok := s.saved.get(setNavidromeURL); ok {
		cr.Base = v
	}
	if user, ok := s.saved.get(setNavidromeUser); ok {
		v, _ := s.saved.get(setNavidromeToken)
		token, salt, _ := strings.Cut(v, ":")
		cr.User, cr.Token, cr.Salt = user, token, salt
	}
	s.navidrome.Store(&cr)
}

// creds is the one Navidrome account every Liner user is served through.
func (s *Server) creds() subsonic.Creds { return *s.navidrome.Load() }

type navidromeView struct {
	URL      string `json:"url"`
	Username string `json:"username"`
	// Saved: the connection comes from the database, not the environment.
	Saved           bool   `json:"saved"`
	DefaultURL      string `json:"defaultUrl"`
	DefaultUsername string `json:"defaultUsername"`
}

type switchView struct {
	Value   bool `json:"value"`
	Default bool `json:"default"` // from the environment
	Saved   bool `json:"saved"`   // the value comes from the database
}

func (s *Server) settingsBody() gin.H {
	cr := s.creds()
	_, savedURL := s.saved.get(setNavidromeURL)
	_, savedUser := s.saved.get(setNavidromeUser)
	out := gin.H{"navidrome": navidromeView{
		URL: cr.Base, Username: cr.User, Saved: savedURL || savedUser,
		DefaultURL: s.cfg.NavidromeURL, DefaultUsername: s.cfg.NavidromeUser,
	}, "fanart": s.fanartView(), "llm": s.modelsView(textModels), "images": s.modelsView(imageModels), "lyricsFirst": s.lyricsFirst()}
	for _, d := range switches {
		_, saved := s.saved.get(d.key)
		out[d.key] = switchView{Value: s.settingOn(d.key), Default: d.def(s.cfg), Saved: saved}
	}
	return out
}

func (s *Server) getSettings(c *gin.Context) { c.JSON(200, s.settingsBody()) }

func (s *Server) saveSettings(c *gin.Context, values map[string]*string) bool {
	if err := store.SaveSettings(s.db, values, session(c).Username); err != nil {
		fail(c, err)
		return false
	}
	s.saved.set(values)
	return true
}

// putSwitch saves one switch; a null value returns to the environment's.
func (s *Server) putSwitch(c *gin.Context) {
	d := findSwitch(c.Param("key"))
	if d == nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "unknown setting", "code": "notFound"})
		return
	}
	var body struct {
		Value *bool `json:"value"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "value must be true, false or null")
		return
	}
	var v *string
	if body.Value != nil {
		str := strconv.FormatBool(*body.Value)
		v = &str
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if !s.saveSettings(c, map[string]*string{d.key: v}) {
		return
	}
	if d.apply != nil {
		d.apply(s, s.settingOn(d.key))
	}
	c.JSON(200, s.settingsBody())
}

func (s *Server) lyricsFirst() string {
	v, _ := s.saved.get(setLyricsFirst)
	return v
}

// putLyricsFirst chooses the lyric source to prefer; "" goes by score alone.
func (s *Server) putLyricsFirst(c *gin.Context) {
	var body struct {
		Source string `json:"source"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || !lyrics.ValidSource(body.Source) {
		bad(c, "unknown lyric source")
		return
	}
	var v *string
	if body.Source != "" {
		v = &body.Source
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if !s.saveSettings(c, map[string]*string{setLyricsFirst: v}) {
		return
	}
	s.lyrics.Prefer(body.Source)
	c.JSON(200, s.settingsBody())
}

// newConnection reads a connection from the request and logs in with it. If
// that fails it has answered the request.
func newConnection(c *gin.Context) (cr subsonic.Creds, password string, ok bool) {
	var body struct {
		URL      string `json:"url"`
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.Username) == "" || body.Password == "" {
		bad(c, "url, username and password are required")
		return
	}
	base, err := normalizeBaseURL(body.URL)
	if err != nil {
		bad(c, err.Error())
		return
	}
	cr = subsonic.NewCreds(strings.TrimSpace(body.Username), body.Password)
	cr.Base = base
	if !pingConnection(c, cr) {
		return
	}
	return cr, body.Password, true
}

// pingConnection logs in to the server cr points at, answering the request
// with why that failed when it does.
func pingConnection(c *gin.Context, cr subsonic.Creds) bool {
	ctx, cancel := context.WithTimeout(work(c), 10*time.Second)
	defer cancel()
	if err := subsonic.New(cr.Base, 1).Ping(ctx, cr); err != nil {
		code := "unreachable"
		if subsonic.IsCode(err, subsonic.ErrCodeWrongCreds) {
			code = "wrongCredentials"
		}
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": err.Error(), "code": code})
		return false
	}
	return true
}

// defaultConnection is the environment's connection, the one resetNavidrome
// returns to, once it is known to work.
func (s *Server) defaultConnection(c *gin.Context) (cr subsonic.Creds, ok bool) {
	cr = s.envCreds
	cr.Base = s.cfg.NavidromeURL
	if cr.User == "" || cr.Base == "" {
		bad(c, "no connection in the compose file / environment")
		return
	}
	return cr, pingConnection(c, cr)
}

// putNavidrome connects Liner to a Navidrome server with one account there.
// Nothing is saved unless that login works. The password is always required:
// the stored token is never sent to a newly entered address.
func (s *Server) putNavidrome(c *gin.Context) {
	cr, password, ok := newConnection(c)
	if !ok {
		return
	}
	s.rememberLibrary(work(c))
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	token := cr.Token + ":" + cr.Salt
	if !s.saveSettings(c, map[string]*string{setNavidromeURL: &cr.Base, setNavidromeUser: &cr.User, setNavidromeToken: &token}) {
		return
	}
	s.applyNavidrome()
	s.wakeLibrary()
	// now, while the password is known; without it only untagged discs are missed
	ctx, cancel := context.WithTimeout(work(c), 10*time.Second)
	defer cancel()
	if err := s.sub.ReportRealPaths(ctx, cr.Base, cr.User, password); err != nil {
		log.Printf("navidrome: real paths not enabled, discs without a disc number tag will not be told apart: %v", err)
	}
	log.Printf("navidrome connection changed to %s as %s by %s", cr.Base, cr.User, session(c).Username)
	c.JSON(200, s.settingsBody())
}

// rememberLibrary takes a last look at the server about to be replaced: its
// ids mean nothing once it is gone. It must not hold up the change for long.
func (s *Server) rememberLibrary(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	s.syncLibrary(ctx)
}

// resetNavidrome returns to the environment's connection.
func (s *Server) resetNavidrome(c *gin.Context) {
	s.rememberLibrary(work(c))
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if !s.saveSettings(c, map[string]*string{setNavidromeURL: nil, setNavidromeUser: nil, setNavidromeToken: nil}) {
		return
	}
	s.applyNavidrome()
	s.wakeLibrary()
	go s.reportRealPathsFromEnv(s.sub)
	c.JSON(200, s.settingsBody())
}

// reportRealPathsFromEnv does for the environment's account what putNavidrome
// does for a saved one. Navidrome may still be starting, so it tries for a while.
func (s *Server) reportRealPathsFromEnv(sub *subsonic.Client) {
	var err error
	for range 12 {
		cr := s.creds()
		if cr.User == "" || cr.Token != s.envCreds.Token {
			return // not the account in effect
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		err = sub.ReportRealPaths(ctx, cr.Base, s.cfg.NavidromeUser, s.cfg.NavidromePassword)
		cancel()
		if err == nil || subsonic.IsCode(err, subsonic.ErrCodeWrongCreds) {
			break
		}
		time.Sleep(5 * time.Second)
	}
	if err != nil {
		log.Printf("navidrome: real paths not enabled, discs without a disc number tag will not be told apart: %v", err)
	}
}

// normalizeBaseURL accepts what people paste: without a scheme, with a
// trailing slash, or the address of Navidrome's own web page (/app/#/...).
func normalizeBaseURL(v string) (string, error) {
	v = strings.TrimSpace(v)
	if v != "" && !strings.Contains(v, "://") {
		v = "http://" + v
	}
	u, err := url.Parse(v)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return "", errors.New("enter an address like http://navidrome:4533")
	}
	if u.User != nil {
		return "", errors.New("the address must not contain a username or password")
	}
	path := strings.TrimSuffix(strings.TrimRight(u.Path, "/"), "/app")
	return fmt.Sprintf("%s://%s%s", u.Scheme, u.Host, strings.TrimRight(path, "/")), nil
}
