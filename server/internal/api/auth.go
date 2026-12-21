package api

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

const cookieName = "liner_session"

func session(c *gin.Context) *store.Session {
	v, _ := c.Get("session")
	s, _ := v.(*store.Session)
	return s
}

func (s *Server) login(c *gin.Context) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.Username) == "" || body.Password == "" {
		bad(c, "username and password are required")
		return
	}
	ip := c.ClientIP()
	if s.limiter.blocked(ip) {
		c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "too many failed attempts, try again later", "code": "tooManyAttempts"})
		return
	}
	s.accountsMu.RLock()
	defer s.accountsMu.RUnlock()
	u, err := store.FindUser(s.db, body.Username)
	if err != nil {
		fail(c, err)
		return
	}
	if !store.CheckPassword(u, body.Password) {
		s.limiter.fail(ip)
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "wrong username or password", "code": "wrongPassword"})
		return
	}
	s.limiter.reset(ip)
	s.startSession(c, u)
}

// startSession logs the browser in as u; the caller holds accountsMu.
func (s *Server) startSession(c *gin.Context, u *store.User) {
	now := time.Now().UTC()
	id := randomID()
	sess := &store.Session{ID: id, Username: u.Key, ExpiresAt: now.Add(s.cfg.SessionTTL)}
	if err := s.db.Create(sess).Error; err != nil {
		fail(c, err)
		return
	}
	s.db.Model(&store.User{}).Where("user_key = ?", u.Key).Update("last_login_at", now)
	s.users.drop(u.Key)
	// Opportunistically purge expired sessions.
	s.db.Where("expires_at < ?", now).Delete(&store.Session{})

	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(cookieName, id, int(s.cfg.SessionTTL.Seconds()), "/", "", s.cfg.CookieSecure, true)
	c.JSON(200, s.meBody(sess))
}

// createFirstAdmin makes the administrator named in the environment, once.
func (s *Server) createFirstAdmin() {
	if s.cfg.AdminUser == "" {
		return
	}
	if has, err := store.HasUsers(s.db); err != nil || has {
		return
	}
	if _, err := store.PutUser(s.db, s.cfg.AdminUser, s.cfg.AdminPassword, store.RoleAdmin); err != nil {
		log.Printf("create administrator %s (LINER_ADMIN_USER): %v", s.cfg.AdminUser, err)
		return
	}
	log.Printf("created administrator %s", s.cfg.AdminUser)
}

// setupStatus tells the login page whether to ask for the first account.
func (s *Server) setupStatus(c *gin.Context) {
	has, err := store.HasUsers(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"required": !has})
}

// setup creates the first administrator and logs in. It is open to anyone,
// but only until that account exists.
func (s *Server) setup(c *gin.Context) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "username and password are required")
		return
	}
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	has, err := store.HasUsers(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	if has {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "an administrator already exists; log in instead", "code": "setupDone"})
		return
	}
	u, err := store.PutUser(s.db, body.Username, body.Password, store.RoleAdmin)
	if err != nil {
		bad(c, err.Error())
		return
	}
	log.Printf("created administrator %s", u.Name)
	s.startSession(c, u)
}

func (s *Server) logout(c *gin.Context) {
	if id := sessionID(c); id != "" {
		s.db.Delete(&store.Session{}, "id = ?", id)
		s.sessions.drop(id)
	}
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(cookieName, "", -1, "/", "", s.cfg.CookieSecure, true)
	c.Status(http.StatusNoContent)
}

func (s *Server) me(c *gin.Context) { c.JSON(200, s.meBody(session(c))) }

func (s *Server) meBody(sess *store.Session) gin.H {
	u, err := s.user(sess)
	if err != nil { // only if the database fails: requireAuth has read it
		u = &store.User{Name: sess.Username}
	}
	return gin.H{
		"username":  u.Name,
		"avatarUrl": avatarURL(u),
		"isAdmin":   u.Admin(),
		"canEdit":   s.canEdit(sess),
		"fanart":    s.fanartOn(),
		"netease":   s.settingOn(setNetEase),
		// scanArchive: editors may keep scans on the server
		"scanArchive": s.scanArchiveOn(),
		// connected: a Navidrome account is configured (not: reachable)
		"connected": s.creds().User != "",
	}
}

func sessionID(c *gin.Context) string {
	if h := c.GetHeader("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimSpace(strings.TrimPrefix(h, "Bearer "))
	}
	v, _ := c.Cookie(cookieName)
	return v
}

func (s *Server) requireAuth(c *gin.Context) {
	id := sessionID(c)
	if id == "" {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "not logged in", "code": "sessionExpired"})
		return
	}
	sess, gen := s.sessions.get(id)
	if sess == nil {
		var row store.Session
		if err := s.db.First(&row, "id = ?", id).Error; err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session expired", "code": "sessionExpired"})
			return
		}
		sess = &row
		s.sessions.put(sess, gen)
	}
	if time.Now().After(sess.ExpiresAt) {
		s.sessions.drop(id)
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session expired", "code": "sessionExpired"})
		return
	}
	if _, err := s.user(sess); err != nil {
		if errors.Is(err, errNoUser) {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session expired", "code": "sessionExpired"})
			return
		}
		fail(c, err)
		return
	}
	c.Set("session", sess)
	c.Next()
}

func randomID() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// sessionCache avoids a DB lookup for every audio range request / image.
type sessionCache struct {
	mu sync.RWMutex
	m  map[string]*store.Session
	// gen counts clears: a session read from the database before a clear must
	// not be cached after it.
	gen uint64
}

func newSessionCache() *sessionCache { return &sessionCache{m: map[string]*store.Session{}} }

func (sc *sessionCache) get(id string) (*store.Session, uint64) {
	sc.mu.RLock()
	defer sc.mu.RUnlock()
	return sc.m[id], sc.gen
}

func (sc *sessionCache) clear() {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	sc.m = map[string]*store.Session{}
	sc.gen++
}

func (sc *sessionCache) put(s *store.Session, gen uint64) {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	if gen != sc.gen {
		return
	}
	if len(sc.m) > 10000 {
		sc.m = map[string]*store.Session{}
	}
	sc.m[s.ID] = s
}

func (sc *sessionCache) drop(id string) {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	delete(sc.m, id)
}

// failLimiter blocks an IP after max failed logins within 15 minutes.
type failLimiter struct {
	mu  sync.Mutex
	max int
	m   map[string][]time.Time
}

func newFailLimiter(max int) *failLimiter { return &failLimiter{max: max, m: map[string][]time.Time{}} }

func (l *failLimiter) prune(ip string) []time.Time {
	cut := time.Now().Add(-15 * time.Minute)
	ts := l.m[ip][:0]
	for _, t := range l.m[ip] {
		if t.After(cut) {
			ts = append(ts, t)
		}
	}
	l.m[ip] = ts
	return ts
}

func (l *failLimiter) blocked(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.prune(ip)) >= l.max
}

func (l *failLimiter) fail(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.m[ip] = append(l.prune(ip), time.Now())
}

func (l *failLimiter) reset(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.m, ip)
}
