package api

import (
	"errors"
	"log"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

const (
	// tokenPrefix makes a leaked token easy to recognise.
	tokenPrefix = "liner_"
	// maxTokens is how many one user may have.
	maxTokens = 50
	// maxTokenName in characters
	maxTokenName = 60
)

// What a token may do.
const (
	// scopeLibrary: read albums, artists, songs, lyrics and covers
	scopeLibrary = "library"
	// scopePlayback: see what the user's open pages play
	scopePlayback = "playback"
	// scopeHistory: the user's listening history and statistics
	scopeHistory = "history"
	// scopeControl: tell those pages what to play; comes with scopePlayback
	scopeControl = "control"
)

var allScopes = []string{scopeLibrary, scopeHistory, scopePlayback, scopeControl}

// tokenScopes puts the scopes asked for in order; false when one is unknown or
// there is none.
func tokenScopes(asked []string) ([]string, bool) {
	var out []string
	for _, x := range asked {
		if !slices.Contains(allScopes, x) {
			return nil, false
		}
	}
	for _, x := range allScopes {
		if slices.Contains(asked, x) || x == scopePlayback && slices.Contains(asked, scopeControl) {
			out = append(out, x)
		}
	}
	return out, len(out) > 0
}

type tokenView struct {
	ID         string     `json:"id"` // not the token itself
	Name       string     `json:"name"`
	Scopes     []string   `json:"scopes"`
	CreatedAt  time.Time  `json:"createdAt"`
	LastUsedAt *time.Time `json:"lastUsedAt,omitempty"`
}

func viewToken(t store.APIToken) tokenView {
	return tokenView{ID: t.ID, Name: t.Name, Scopes: strings.Fields(t.Scopes), CreatedAt: t.CreatedAt, LastUsedAt: t.LastUsedAt}
}

// listTokens lists the user's own tokens, the newest first.
func (s *Server) listTokens(c *gin.Context) {
	var rows []store.APIToken
	if err := s.db.Where("username = ?", store.UserKey(session(c).Username)).Order("created_at DESC, id").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	out := make([]tokenView, len(rows))
	for i, r := range rows {
		out[i] = viewToken(r)
	}
	c.JSON(200, gin.H{"tokens": out})
}

// createToken answers with the new token, which cannot be read again.
func (s *Server) createToken(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
	var body struct {
		Name   string   `json:"name"`
		Scopes []string `json:"scopes"`
	}
	err := c.ShouldBindJSON(&body)
	name := strings.TrimSpace(body.Name)
	if err != nil || name == "" || utf8.RuneCountInString(name) > maxTokenName || !utf8.ValidString(name) || strings.ContainsFunc(name, unicode.IsControl) {
		bad(c, "a name of 1 to 60 characters is required")
		return
	}
	scopes, ok := tokenScopes(body.Scopes)
	if !ok {
		bad(c, "scopes must name at least one of library, history, playback and control")
		return
	}
	// not while the account is deleted or its password is reset
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	key := store.UserKey(session(c).Username)
	var alive, n int64
	err = s.db.Model(&store.Session{}).Where("id = ?", session(c).ID).Count(&alive).Error
	if err == nil {
		err = s.db.Model(&store.APIToken{}).Where("username = ?", key).Count(&n).Error
	}
	if err != nil {
		fail(c, err)
		return
	}
	if alive == 0 {
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "session expired", "code": "sessionExpired"})
		return
	}
	if n >= maxTokens {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "too many API tokens; delete one first", "code": "tooManyTokens"})
		return
	}
	token := tokenPrefix + randomID()
	row := store.APIToken{ID: store.SessionID(token), Username: key, Name: name, Scopes: strings.Join(scopes, " ")}
	if err := s.db.Create(&row).Error; err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.JSON(201, gin.H{"token": token, "info": viewToken(row)})
}

// deleteToken: one that is gone, or is someone else's, is left as it is.
func (s *Server) deleteToken(c *gin.Context) {
	if err := s.db.Delete(&store.APIToken{}, "id = ? AND username = ?", c.Param("id"), store.UserKey(session(c).Username)).Error; err != nil {
		fail(c, err)
		return
	}
	s.sessions.ended.fire() // event streams opened with it end
	c.Status(http.StatusNoContent)
}

func (s *Server) tokenLives(id string) bool {
	var n int64
	err := s.db.Model(&store.APIToken{}).Where("id = ?", id).Count(&n).Error
	return err != nil || n > 0
}

// requireToken admits requests with an API token that has one of the scopes. Neither
// a cookie nor a session's token will do, and an API token is no session: it
// opens nothing outside the public API and MCP. Tokens are read from the database each
// time, so a deleted one stops working at once.
func (s *Server) requireToken(scopes ...string) gin.HandlerFunc {
	refuse := func(c *gin.Context) {
		c.Header("WWW-Authenticate", `Bearer realm="Liner"`)
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "a valid API token is required", "code": "invalidToken"})
	}
	return func(c *gin.Context) {
		scheme, token, _ := strings.Cut(c.GetHeader("Authorization"), " ")
		token = strings.TrimSpace(token)
		if !strings.EqualFold(scheme, "Bearer") || !strings.HasPrefix(token, tokenPrefix) {
			refuse(c)
			return
		}
		var row store.APIToken
		res := s.db.Limit(1).Find(&row, "id = ?", store.SessionID(token))
		if res.Error != nil {
			fail(c, res.Error)
			return
		}
		if res.RowsAffected == 0 {
			refuse(c)
			return
		}
		as := &store.Session{ID: row.ID, Username: row.Username}
		if _, err := s.user(as); errors.Is(err, errNoUser) {
			refuse(c)
			return
		} else if err != nil {
			fail(c, err)
			return
		}
		has := strings.Fields(row.Scopes)
		if !slices.ContainsFunc(scopes, func(x string) bool { return slices.Contains(has, x) }) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "this API token lacks the scope " + strings.Join(scopes, " or "), "code": "tokenScope"})
			return
		}
		if now := time.Now().UTC(); row.LastUsedAt == nil || now.Sub(*row.LastUsedAt) > sessionSeenEvery {
			// an update, never an insert: the token may have been deleted meanwhile
			if err := s.db.Model(&store.APIToken{}).Where("id = ?", row.ID).Update("last_used_at", now).Error; err != nil {
				log.Printf("note the use of an API token: %v", err)
			}
		}
		c.Set("session", as)
		c.Set("scopes", has)
		c.Next()
	}
}
