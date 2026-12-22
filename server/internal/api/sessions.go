package api

import (
	"cmp"
	"log"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// sessionSeenEvery is how exact the last use of a session is: writing it down
// for every request would keep the database busy.
const sessionSeenEvery = 5 * time.Minute

// userAgent is what the browser calls itself, cut to fit the database.
func userAgent(c *gin.Context) string {
	ua := c.Request.UserAgent()
	return strings.ToValidUTF8(ua[:min(len(ua), 512)], "")
}

// touchSession notes that the session, just read from the database, is in use.
func (s *Server) touchSession(c *gin.Context, sess *store.Session) {
	set := map[string]any{}
	now := time.Now().UTC()
	if sess.LastSeenAt == nil || now.Sub(*sess.LastSeenAt) > sessionSeenEvery {
		set["last_seen_at"], sess.LastSeenAt = now, &now
	}
	// Sessions from before user agents were kept learn theirs from the page
	// itself: media players name themselves differently from their browser.
	if sess.UserAgent == "" && c.FullPath() == "/api/auth/me" {
		if ua := userAgent(c); ua != "" {
			set["user_agent"], sess.UserAgent = ua, ua
		}
	}
	if len(set) == 0 {
		return
	}
	// an update, never an insert: the session may have been ended meanwhile
	if err := s.db.Model(&store.Session{}).Where("id = ?", sess.ID).Updates(set).Error; err != nil {
		log.Printf("note the use of a session: %v", err)
	}
}

type sessionView struct {
	ID         string    `json:"id"` // not the token: logs nobody in
	UserAgent  string    `json:"userAgent"`
	CreatedAt  time.Time `json:"createdAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
	Current    bool      `json:"current"`
}

// listSessions tells where the session's user is logged in: this browser
// first, then the last used.
func (s *Server) listSessions(c *gin.Context) {
	me := session(c)
	var rows []store.Session
	if err := s.db.Where("username = ? AND expires_at > ?", me.Username, time.Now().UTC()).Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	out := make([]sessionView, len(rows))
	for i, r := range rows {
		out[i] = sessionView{ID: r.ID, UserAgent: r.UserAgent, CreatedAt: r.CreatedAt, LastSeenAt: r.CreatedAt, Current: r.ID == me.ID}
		if r.LastSeenAt != nil {
			out[i].LastSeenAt = *r.LastSeenAt
		}
	}
	slices.SortFunc(out, func(a, b sessionView) int {
		if a.Current != b.Current {
			if a.Current {
				return -1
			}
			return 1
		}
		return cmp.Or(b.LastSeenAt.Compare(a.LastSeenAt), cmp.Compare(a.ID, b.ID))
	})
	c.JSON(200, gin.H{"sessions": out})
}

// endSession logs the user out in one browser. One that is already logged out,
// or is someone else's, is left as it is.
func (s *Server) endSession(c *gin.Context) {
	id := c.Param("id")
	err := s.db.Delete(&store.Session{}, "id = ? AND username = ?", id, session(c).Username).Error
	s.sessions.drop(id)
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// endOtherSessions logs the user out everywhere but here.
func (s *Server) endOtherSessions(c *gin.Context) {
	me := session(c)
	err := s.db.Delete(&store.Session{}, "username = ? AND id <> ?", me.Username, me.ID).Error
	s.sessions.clear()
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
