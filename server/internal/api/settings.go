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
	"gorm.io/gorm"

	"liner/internal/config"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// Server settings an administrator can change at runtime. The environment
// (compose file, .env) gives the default; a value saved in the database wins.
//
// To add one: add its key and an entry in settingDefs, then a control in
// web/src/pages/settings/ServerSection.tsx.
const (
	setNavidromeURL = "navidromeUrl"
	setNetEase      = "netease"
	setArtistImages = "artistImages"
)

type settingDef struct {
	key string
	// def is the environment's value.
	def func(config.Config) string
	// normalize checks a new value and returns the form to store.
	normalize func(string) (string, error)
	isBool    bool
	// apply puts a changed value into effect; nil when it is read on use.
	apply func(*Server, string)
}

var settingDefs = []settingDef{
	{
		key:       setNavidromeURL,
		def:       func(c config.Config) string { return c.NavidromeURL },
		normalize: normalizeBaseURL,
		apply:     func(s *Server, v string) { s.sub.SetBase(v) },
	},
	{
		key:       setNetEase,
		def:       func(c config.Config) string { return strconv.FormatBool(c.EnableNetEase) },
		normalize: normalizeBool,
		isBool:    true,
		apply:     func(s *Server, v string) { s.lyrics.SetNetEase(v == "true") },
	},
	{
		key:       setArtistImages,
		def:       func(c config.Config) string { return strconv.FormatBool(c.EnableArtistLookup) },
		normalize: normalizeBool,
		isBool:    true,
	},
}

func findSetting(key string) *settingDef {
	for i := range settingDefs {
		if settingDefs[i].key == key {
			return &settingDefs[i]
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

func (ss *savedSettings) set(key string, v *string) {
	ss.mu.Lock()
	defer ss.mu.Unlock()
	if v == nil {
		delete(ss.m, key)
	} else {
		ss.m[key] = *v
	}
}

// loadSettings reads the saved settings at startup. LINER_IGNORE_SAVED_SETTINGS
// starts from the environment alone, the way back in when a saved Navidrome
// address stopped working and nobody can log in to change it.
func (s *Server) loadSettings() {
	s.saved = &savedSettings{m: map[string]string{}}
	if s.cfg.IgnoreSavedSettings {
		log.Print("ignoring settings saved in the database (LINER_IGNORE_SAVED_SETTINGS)")
		return
	}
	m, err := store.Settings(s.db)
	if err != nil {
		log.Printf("read saved settings: %v (using the environment)", err)
		return
	}
	for k, raw := range m {
		d := findSetting(k)
		if d == nil {
			continue
		}
		v, err := d.normalize(raw)
		if err != nil {
			log.Printf("saved setting %s is invalid: %v (using the environment)", k, err)
			continue
		}
		s.saved.m[k] = v
		if d.apply != nil {
			d.apply(s, v)
		}
		if k == setNavidromeURL {
			log.Printf("navidrome address from settings: %s", v)
		}
	}
}

// setting is the value in effect: saved, else the environment's.
func (s *Server) setting(key string) string {
	if v, ok := s.saved.get(key); ok {
		return v
	}
	return findSetting(key).def(s.cfg)
}

func (s *Server) settingOn(key string) bool { return s.setting(key) == "true" }

type settingView struct {
	Key     string `json:"key"`
	Value   any    `json:"value"`
	Default any    `json:"default"` // from the environment
	Saved   bool   `json:"saved"`   // the value comes from the database
}

func (s *Server) settingsBody() gin.H {
	out := make([]settingView, len(settingDefs))
	for i, d := range settingDefs {
		_, saved := s.saved.get(d.key)
		out[i] = settingView{Key: d.key, Value: d.json(s.setting(d.key)), Default: d.json(d.def(s.cfg)), Saved: saved}
	}
	return gin.H{"settings": out}
}

func (d *settingDef) json(v string) any {
	if d.isBool {
		return v == "true"
	}
	return v
}

func (s *Server) getSettings(c *gin.Context) { c.JSON(200, s.settingsBody()) }

// putSetting saves one setting; a null value returns to the environment's.
func (s *Server) putSetting(c *gin.Context) {
	d := findSetting(c.Param("key"))
	if d == nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "unknown setting"})
		return
	}
	var body struct {
		Value any `json:"value"`
		// navidromeUrl only: an account on the new server
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "value required")
		return
	}
	var value *string
	if body.Value != nil {
		v, err := d.normalize(fmt.Sprint(body.Value))
		if err != nil {
			bad(c, err.Error())
			return
		}
		value = &v
	}
	effective := d.def(s.cfg)
	if value != nil {
		effective = *value
	}

	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if d.key == setNavidromeURL && effective != s.sub.Base() {
		if !s.switchNavidrome(c, effective, value, strings.TrimSpace(body.Username), body.Password) {
			return
		}
	} else if err := store.SaveSetting(s.db, d.key, value, session(c).Username); err != nil {
		fail(c, err)
		return
	}
	s.saved.set(d.key, value)
	if d.apply != nil {
		d.apply(s, effective)
	}
	c.JSON(200, s.settingsBody())
}

// switchNavidrome moves Liner to another Navidrome address. The caller must be
// an administrator there too, proven with the current login or the given
// account; otherwise a typo would lock everyone out. Every other session is
// ended, because its token and admin flag belong to the previous server.
// The caller holds settingsMu and puts the new address into effect.
func (s *Server) switchNavidrome(c *gin.Context, base string, value *string, username, password string) bool {
	refuse := func(code, msg string) bool {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": msg, "code": code})
		return false
	}
	cur := session(c)
	cr := creds(c)
	if username != "" {
		cr = subsonic.NewCreds(username, password)
	}
	ctx, cancel := context.WithTimeout(c, 10*time.Second)
	defer cancel()
	u, err := identify(ctx, subsonic.New(base, 1), &cr)
	if subsonic.IsCode(err, subsonic.ErrCodeWrongCreds) {
		if username != "" {
			return refuse("wrongCredentials", "wrong username or password for the new server")
		}
		return refuse("needCredentials", "the current login does not work on the new server")
	}
	if err != nil {
		return refuse("unreachable", err.Error())
	}
	var row store.User
	if err := s.db.Limit(1).Find(&row, "user_key = ?", store.UserKey(cr.User)).Error; err != nil {
		fail(c, err)
		return false
	}
	row.NavidromeAdmin = u.AdminRole
	if !row.Admin() {
		return refuse("notAdmin", "this account is not an administrator on the new server")
	}

	next := *cur
	next.Username, next.SubToken, next.SubSalt, next.IsAdmin = cr.User, cr.Token, cr.Salt, u.AdminRole
	err = s.db.Transaction(func(tx *gorm.DB) error {
		if err := store.SaveSetting(tx, setNavidromeURL, value, cur.Username); err != nil {
			return err
		}
		if err := tx.Delete(&store.Session{}, "id <> ?", cur.ID).Error; err != nil {
			return err
		}
		if err := tx.Save(&next).Error; err != nil {
			return err
		}
		return store.RecordLogin(tx, cr.User, u.AdminRole)
	})
	if err != nil {
		fail(c, err)
		return false
	}
	s.sessions.clear()
	s.users.drop(cr.User)
	log.Printf("navidrome address changed to %s by %s", base, cur.Username)
	return true
}

// identify checks the credentials and returns the account. cr.User becomes
// the name as Navidrome spells it, since it accepts other spellings.
func identify(ctx context.Context, sub *subsonic.Client, cr *subsonic.Creds) (*subsonic.User, error) {
	if err := sub.Ping(ctx, *cr); err != nil {
		return nil, err
	}
	u, err := sub.GetUser(ctx, *cr)
	if err != nil {
		return nil, err
	}
	if u.Username != "" {
		cr.User = u.Username
	}
	return u, nil
}

func normalizeBool(v string) (string, error) {
	b, err := strconv.ParseBool(v)
	if err != nil {
		return "", errors.New("value must be true or false")
	}
	return strconv.FormatBool(b), nil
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
	return u.Scheme + "://" + u.Host + strings.TrimRight(path, "/"), nil
}
