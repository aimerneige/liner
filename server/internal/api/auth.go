package api

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

const cookieName = "liner_session"

// limitCredentials bounds a request that carries passwords: login and setup
// are open to anyone, who must not be able to fill the memory.
func limitCredentials(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	c.Next()
}

// sameOrigin refuses changes that another web site makes a browser send. The
// cookie is SameSite=Lax, but other ports and subdomains are the same site,
// and login and setup need no cookie.
func sameOrigin() gin.HandlerFunc {
	check := http.NewCrossOriginProtection()
	return func(c *gin.Context) {
		if check.Check(c.Request) != nil && !forwardedOrigin(c.Request) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "refused a request from another web site; behind a reverse proxy, pass on the Host header", "code": "crossOrigin"})
			return
		}
		c.Next()
	}
}

// forwardedOrigin recognises Liner's own page behind a proxy that replaces
// the Host header, for browsers that do not send Sec-Fetch-Site (plain HTTP).
// Another site cannot add X-Forwarded-Host without a CORS permission.
func forwardedOrigin(r *http.Request) bool {
	host := r.Header.Get("X-Forwarded-Host")
	if host == "" || r.Header.Get("Sec-Fetch-Site") != "" {
		return false
	}
	o, err := url.Parse(r.Header.Get("Origin"))
	return err == nil && strings.EqualFold(o.Host, host)
}

// setCookie stores the session token in the browser; an empty one removes it.
func (s *Server) setCookie(c *gin.Context, token string, maxAge int) {
	// X-Forwarded-Proto needs no trust: a false one only affects its sender
	proto, _, _ := strings.Cut(c.GetHeader("X-Forwarded-Proto"), ",")
	secure := s.cfg.CookieSecure || c.Request.TLS != nil || strings.EqualFold(strings.TrimSpace(proto), "https")
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(cookieName, token, maxAge, "/", "", secure, true)
}

func tooManyAttempts(c *gin.Context) {
	c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "too many failed attempts, try again later", "code": "tooManyAttempts"})
}

// beginAttempt waits for a turn to check a password, a deliberately slow
// operation, or answers the request and returns false. End it with endAttempt.
func (s *Server) beginAttempt(c *gin.Context, name string) bool {
	if s.limiter.blocked(c.ClientIP(), name) {
		tooManyAttempts(c)
		return false
	}
	select {
	case s.hashing <- struct{}{}:
	case <-c.Request.Context().Done():
		c.Abort()
		return false
	}
	// others may have failed while this one waited
	if s.limiter.blocked(c.ClientIP(), name) {
		s.endAttempt()
		tooManyAttempts(c)
		return false
	}
	return true
}

func (s *Server) endAttempt() { <-s.hashing }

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
	if !s.beginAttempt(c, body.Username) {
		return
	}
	defer s.endAttempt()
	s.accountsMu.RLock()
	defer s.accountsMu.RUnlock()
	u, err := store.FindUser(s.db, body.Username)
	if err != nil {
		fail(c, err)
		return
	}
	ok := store.CheckPassword(u, body.Password)
	if !s.limiter.settle(c.ClientIP(), body.Username, ok) {
		tooManyAttempts(c)
		return
	}
	if !ok {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "wrong username or password", "code": "wrongPassword"})
		return
	}
	s.startSession(c, u)
}

// startSession logs the browser in as u; the caller holds accountsMu.
func (s *Server) startSession(c *gin.Context, u *store.User) {
	now := time.Now().UTC()
	token := randomID()
	sess := &store.Session{ID: store.SessionID(token), Username: u.Key, ExpiresAt: now.Add(s.cfg.SessionTTL),
		UserAgent: userAgent(c), LastSeenAt: &now}
	if err := s.db.Create(sess).Error; err != nil {
		fail(c, err)
		return
	}
	s.db.Model(&store.User{}).Where("user_key = ?", u.Key).Update("last_login_at", now)
	s.users.drop(u.Key)
	// Opportunistically purge expired sessions.
	s.db.Where("expires_at < ?", now).Delete(&store.Session{})

	s.setCookie(c, token, int(s.cfg.SessionTTL.Seconds()))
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
		failAccount(c, err)
		return
	}
	log.Printf("created administrator %s", u.Name)
	s.startSession(c, u)
}

func (s *Server) logout(c *gin.Context) {
	if id := sessionID(c); id != "" {
		err := s.db.Delete(&store.Session{}, "id = ?", id).Error
		s.sessions.drop(id)
		if err != nil { // still logged in: say so
			fail(c, err)
			return
		}
	}
	s.setCookie(c, "", -1)
	c.Status(http.StatusNoContent)
}

func (s *Server) me(c *gin.Context) { c.JSON(200, s.meBody(session(c))) }

func (s *Server) meBody(sess *store.Session) gin.H {
	u, err := s.user(sess)
	if err != nil { // only if the database fails: requireAuth has read it
		u = &store.User{Name: sess.Username}
	}
	return gin.H{
		"username":    u.Name,
		"avatarUrl":   avatarURL(u),
		"isAdmin":     u.Admin(),
		"canEdit":     s.canEdit(sess),
		"fanart":      s.fanartOn(),
		"netease":     s.settingOn(setNetEase),
		"lyricsFirst": s.lyricsFirst(),
		"autoLyrics":  s.settingOn(setAutoLyrics),
		// scanArchive: editors may keep scans on the server
		"scanArchive": s.scanArchiveOn(),
		// collection: the discs owned and wanted are kept track of
		"collection": s.settingOn(setCollection),
		// musicFolder: Liner can read the music files
		"musicFolder": s.tags.ready(),
		// connected: a Navidrome account is configured (not: reachable)
		"connected": s.creds().User != "",
		// version: of this server; strangers are not told
		"version": s.cfg.Version,
	}
}

// sessionID is the id of the session whose token the request carries, or "".
func sessionID(c *gin.Context) string {
	token, _ := c.Cookie(cookieName)
	if h, ok := strings.CutPrefix(c.GetHeader("Authorization"), "Bearer "); ok {
		token = strings.TrimSpace(h)
	}
	if token == "" {
		return ""
	}
	return store.SessionID(token)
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
		if time.Now().Before(sess.ExpiresAt) {
			s.touchSession(c, sess)
		}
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
	m  map[string]cachedSession
	// gen counts removals: a session read from the database before one must
	// not be cached after it.
	gen uint64
	// ended fires when sessions or API tokens may have ended, for the
	// connections that stay open.
	ended signal
}

type cachedSession struct {
	*store.Session
	read time.Time
}

// sessionRecheck is how soon a session ended by another process (liner
// reset-admin) stops working.
const sessionRecheck = 30 * time.Second

func newSessionCache() *sessionCache { return &sessionCache{m: map[string]cachedSession{}} }

func (sc *sessionCache) get(id string) (*store.Session, uint64) {
	sc.mu.RLock()
	defer sc.mu.RUnlock()
	e, ok := sc.m[id]
	if !ok || time.Since(e.read) > sessionRecheck {
		return nil, sc.gen
	}
	return e.Session, sc.gen
}

func (sc *sessionCache) clear() {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	sc.m = map[string]cachedSession{}
	sc.gen++
	sc.ended.fire()
}

func (sc *sessionCache) put(s *store.Session, gen uint64) {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	if gen != sc.gen {
		return
	}
	if len(sc.m) > 10000 {
		sc.m = map[string]cachedSession{}
	}
	sc.m[s.ID] = cachedSession{s, time.Now()}
}

func (sc *sessionCache) drop(id string) {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	delete(sc.m, id)
	sc.gen++
	sc.ended.fire()
}

const failWindow = 15 * time.Minute

// failLimiter blocks an address from an account after max wrong passwords
// within failWindow, and from all accounts after maxTotal. Everyone may have
// the same address, behind Docker or a proxy: one person's mistakes should not
// lock out the others. A right password does not clear the count: anyone with
// an account of their own could otherwise go on guessing with no end.
type failLimiter struct {
	mu            sync.Mutex
	max, maxTotal int
	m             map[string][]time.Time
	swept         time.Time
}

func newFailLimiter(max, maxTotal int) *failLimiter {
	return &failLimiter{max: max, maxTotal: maxTotal, m: map[string][]time.Time{}}
}

// attemptKeys are what a failure counts against: the address, and the account
// from there. Names longer than any account's are cut, to save memory.
func attemptKeys(ip, name string) (addr, account string) {
	addr, name = limiterKey(ip), store.UserKey(name)
	return addr, addr + "\n" + name[:min(len(name), 200)]
}

// limiterKey counts an IPv6 network as one: each customer gets at least a /64.
func limiterKey(ip string) string {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return ip
	}
	a = a.Unmap().WithZone("")
	if a.Is4() {
		return a.String()
	}
	p, _ := a.Prefix(64)
	return p.String()
}

// recent returns the failures that still count; the caller holds mu.
func (l *failLimiter) recent(key string) []time.Time {
	ts := l.m[key]
	for len(ts) > 0 && time.Since(ts[0]) > failWindow {
		ts = ts[1:]
	}
	return ts
}

// full tells whether either limit is reached; the caller holds mu.
func (l *failLimiter) full(addr, account string) bool {
	return len(l.recent(addr)) >= l.maxTotal || len(l.recent(account)) >= l.max
}

func (l *failLimiter) blocked(ip, name string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.full(attemptKeys(ip, name))
}

// settle records how an attempt ended. False means that others, checked at
// the same time, used up the limit: the result must then not be told.
func (l *failLimiter) settle(ip, name string, ok bool) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	addr, account := attemptKeys(ip, name)
	if l.full(addr, account) {
		return false
	}
	if ok {
		return true
	}
	for _, key := range []string{addr, account} {
		l.m[key] = append(l.recent(key), time.Now())
	}
	if time.Since(l.swept) > time.Minute { // forget old addresses
		l.swept = time.Now()
		for k := range l.m {
			if len(l.recent(k)) == 0 {
				delete(l.m, k)
			}
		}
	}
	return true
}
