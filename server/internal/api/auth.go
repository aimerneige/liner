package api

import (
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
)

const cookieName = "liner_session"

func session(c *gin.Context) *store.Session {
	v, _ := c.Get("session")
	s, _ := v.(*store.Session)
	return s
}

func creds(c *gin.Context) subsonic.Creds {
	s := session(c)
	return subsonic.Creds{User: s.Username, Token: s.SubToken, Salt: s.SubSalt}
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
		c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "too many failed attempts, try again later"})
		return
	}
	cr := subsonic.NewCreds(strings.TrimSpace(body.Username), body.Password)
	if err := s.sub.Ping(c, cr); err != nil {
		if subsonic.IsCode(err, subsonic.ErrCodeWrongCreds) {
			s.limiter.fail(ip)
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "wrong username or password"})
			return
		}
		fail(c, err)
		return
	}
	s.limiter.reset(ip)
	isAdmin := false
	if u, err := s.sub.GetUser(c, cr); err == nil {
		isAdmin = u.AdminRole
	}
	id := randomID()
	sess := &store.Session{
		ID: id, Username: cr.User, SubToken: cr.Token, SubSalt: cr.Salt, IsAdmin: isAdmin,
		ExpiresAt: time.Now().Add(s.cfg.SessionTTL),
	}
	if err := s.db.Create(sess).Error; err != nil {
		fail(c, err)
		return
	}
	// Opportunistically purge expired sessions.
	s.db.Where("expires_at < ?", time.Now()).Delete(&store.Session{})

	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(cookieName, id, int(s.cfg.SessionTTL.Seconds()), "/", "", s.cfg.CookieSecure, true)
	c.JSON(200, s.meBody(sess))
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
	return gin.H{
		"username":  sess.Username,
		"isAdmin":   sess.IsAdmin,
		"canEdit":   s.canEdit(sess),
		"netease":   s.cfg.EnableNetEase,
		"navidrome": s.cfg.NavidromePublicURL,
	}
}

func (s *Server) canEdit(sess *store.Session) bool { return s.cfg.Editors == "all" || sess.IsAdmin }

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
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "not logged in"})
		return
	}
	sess := s.sessions.get(id)
	if sess == nil {
		var row store.Session
		if err := s.db.First(&row, "id = ?", id).Error; err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session expired"})
			return
		}
		sess = &row
		s.sessions.put(sess)
	}
	if time.Now().After(sess.ExpiresAt) {
		s.sessions.drop(id)
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session expired"})
		return
	}
	c.Set("session", sess)
	c.Next()
}

func (s *Server) requireEditor(c *gin.Context) {
	if !s.canEdit(session(c)) {
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "editing requires a Navidrome admin account"})
		return
	}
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
}

func newSessionCache() *sessionCache { return &sessionCache{m: map[string]*store.Session{}} }

func (sc *sessionCache) get(id string) *store.Session {
	sc.mu.RLock()
	defer sc.mu.RUnlock()
	return sc.m[id]
}

func (sc *sessionCache) put(s *store.Session) {
	sc.mu.Lock()
	defer sc.mu.Unlock()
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
