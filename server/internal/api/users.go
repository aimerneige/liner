package api

import (
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"liner/internal/store"
)

// userCache keeps user rows in memory: the role is checked on every request
// that edits. Loading happens under the lock, so a row read before a change
// can never be cached after that change dropped it.
type userCache struct {
	mu sync.Mutex
	m  map[string]*store.User
}

func newUserCache() *userCache { return &userCache{m: map[string]*store.User{}} }

func (uc *userCache) drop(name string) {
	uc.mu.Lock()
	defer uc.mu.Unlock()
	delete(uc.m, store.UserKey(name))
}

var errNoUser = errors.New("no such user")

// user returns the session's user row (shared: do not modify). Must not be
// called inside a transaction: SQLite has a single connection.
func (s *Server) user(sess *store.Session) (*store.User, error) {
	s.users.mu.Lock()
	defer s.users.mu.Unlock()
	key := store.UserKey(sess.Username)
	if u := s.users.m[key]; u != nil {
		return u, nil
	}
	u, err := store.FindUser(s.db, key)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, errNoUser
	}
	s.users.m[key] = u
	return u, nil
}

// isAdmin refuses when the user cannot be read.
func (s *Server) isAdmin(sess *store.Session) bool {
	u, err := s.user(sess)
	return err == nil && u.Admin()
}

// canEdit: administrators write, everyone else reads.
func (s *Server) canEdit(sess *store.Session) bool { return s.isAdmin(sess) }

func (s *Server) requireEditor(c *gin.Context) {
	if !s.canEdit(session(c)) {
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "this account is read-only", "code": "readOnly"})
		return
	}
	c.Next()
}

func (s *Server) requireAdmin(c *gin.Context) {
	if !s.isAdmin(session(c)) {
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "administrators only", "code": "adminOnly"})
		return
	}
	c.Next()
}

func avatarURL(u *store.User) string {
	if u.AvatarID == nil {
		return ""
	}
	return assetURL(*u.AvatarID)
}

type userView struct {
	Username  string `json:"username"`
	Role      string `json:"role"` // admin | readonly
	AvatarURL string `json:"avatarUrl,omitempty"`
	// HasPassword is false for accounts that cannot log in yet.
	HasPassword bool       `json:"hasPassword"`
	LastLoginAt *time.Time `json:"lastLoginAt,omitempty"`
}

func viewUser(u *store.User) userView {
	role := store.RoleReadOnly
	if u.Admin() {
		role = store.RoleAdmin
	}
	return userView{Username: u.Name, Role: role, AvatarURL: avatarURL(u), HasPassword: u.PasswordHash != "", LastLoginAt: u.LastLoginAt}
}

func (s *Server) listUsers(c *gin.Context) {
	var rows []store.User
	if err := s.db.Order("user_key").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	out := make([]userView, len(rows))
	for i := range rows {
		out[i] = viewUser(&rows[i])
	}
	c.JSON(200, gin.H{"users": out})
}

func validRole(r string) bool { return r == store.RoleAdmin || r == store.RoleReadOnly }

func (s *Server) createUser(c *gin.Context) {
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Role     string `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || !validRole(body.Role) {
		bad(c, "username, password and role (admin or readonly) are required")
		return
	}
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	old, err := store.FindUser(s.db, body.Username)
	if err != nil {
		fail(c, err)
		return
	}
	if old != nil {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "this username is taken", "code": "userExists"})
		return
	}
	u, err := store.PutUser(s.db, body.Username, body.Password, body.Role)
	if err != nil {
		failAccount(c, err)
		return
	}
	s.users.drop(u.Key)
	c.JSON(201, viewUser(u))
}

// otherUser finds the user an administrator is about to change. Nobody does
// this to their own account, so an administrator always remains; the caller
// holds accountsMu, and the check that the actor still is one is repeated
// under it.
func (s *Server) otherUser(c *gin.Context, name string) *store.User {
	if !s.isAdmin(session(c)) {
		s.requireAdmin(c)
		return nil
	}
	if store.UserKey(name) == store.UserKey(session(c).Username) {
		bad(c, "you cannot do this to your own account")
		return nil
	}
	u, err := store.FindUser(s.db, name)
	if err != nil {
		fail(c, err)
		return nil
	}
	if u == nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": errNoUser.Error(), "code": "noUser"})
		return nil
	}
	return u
}

// updateUser changes another user's role and / or password. A new password
// ends that user's sessions.
func (s *Server) updateUser(c *gin.Context) {
	var body struct {
		Username string  `json:"username"`
		Role     *string `json:"role"`
		Password *string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || (body.Role != nil && !validRole(*body.Role)) {
		bad(c, "username and role (admin or readonly) or password are required")
		return
	}
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	u := s.otherUser(c, body.Username)
	if u == nil {
		return
	}
	set := map[string]any{}
	if body.Role != nil {
		set["role"], u.Role = *body.Role, *body.Role
	}
	if body.Password != nil {
		hash, err := store.HashPassword(*body.Password)
		if err != nil {
			failAccount(c, err)
			return
		}
		set["password_hash"], u.PasswordHash = hash, hash
	}
	if len(set) == 0 {
		bad(c, "nothing to change")
		return
	}
	if err := s.changeUser(u.Key, set, body.Password != nil, ""); err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, viewUser(u))
}

// changeUser updates the row, and with endSessions logs the user out
// everywhere except in the session keep; without one, API tokens end too. The
// caller holds accountsMu.
func (s *Server) changeUser(key string, set map[string]any, endSessions bool, keep string) error {
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&store.User{}).Where("user_key = ?", key).Updates(set).Error; err != nil {
			return err
		}
		if !endSessions {
			return nil
		}
		if keep == "" { // reset by someone else: whoever had the account is out
			if err := tx.Delete(&store.APIToken{}, "username = ?", key).Error; err != nil {
				return err
			}
		}
		return tx.Delete(&store.Session{}, "username = ? AND id <> ?", key, keep).Error
	})
	s.users.drop(key)
	if endSessions {
		s.sessions.clear()
	}
	return err
}

func (s *Server) deleteUser(c *gin.Context) {
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	u := s.otherUser(c, c.Query("username"))
	if u == nil {
		return
	}
	err := s.assetTransaction(nil, nil, func(tx *assetTx) error {
		if u.AvatarID != nil {
			if err := tx.deleteAssets(*u.AvatarID); err != nil {
				return err
			}
		}
		if err := tx.Delete(&store.Session{}, "username = ?", u.Key).Error; err != nil {
			return err
		}
		if err := tx.Delete(&store.APIToken{}, "username = ?", u.Key).Error; err != nil {
			return err
		}
		if err := store.UnlinkScrobbles(tx.DB, u.Key, ""); err != nil {
			return err
		}
		return tx.Delete(&store.User{}, "user_key = ?", u.Key).Error
	})
	s.users.drop(u.Key)
	s.sessions.clear()
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// --- own account ---------------------------------------------------------------

// changePassword replaces the session user's password and ends their other
// sessions.
func (s *Server) changePassword(c *gin.Context) {
	var body struct {
		Current  string `json:"current"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "current and new password are required")
		return
	}
	if !s.beginAttempt(c, session(c).Username) {
		return
	}
	defer s.endAttempt()
	s.accountsMu.Lock()
	defer s.accountsMu.Unlock()
	u, err := store.FindUser(s.db, session(c).Username)
	if err != nil {
		fail(c, err)
		return
	}
	ok := store.CheckPassword(u, body.Current)
	if !s.limiter.settle(c.ClientIP(), session(c).Username, ok) {
		tooManyAttempts(c)
		return
	}
	if !ok {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "the current password is wrong", "code": "wrongPassword"})
		return
	}
	hash, err := store.HashPassword(body.Password)
	if err != nil {
		failAccount(c, err)
		return
	}
	if err := s.changeUser(u.Key, map[string]any{"password_hash": hash}, true, session(c).ID); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// Pictures of people: the web client sends a 512 px crop. Everyone may upload
// one, so the pixels are limited too: a small file can take a lot of memory.
const (
	maxAvatarMB     = 4
	maxAvatarPixels = 2048 * 2048
)

// setAvatar replaces the session user's picture; a nil asset removes it.
func (s *Server) setAvatar(sess *store.Session, a *store.Asset, data []byte) error {
	key := store.UserKey(sess.Username)
	defer s.users.drop(key)
	return s.assetTransaction(a, data, func(tx *assetTx) error {
		var row store.User
		if err := tx.First(&row, "user_key = ?", key).Error; err != nil {
			return err
		}
		if row.AvatarID != nil {
			if err := tx.deleteAssets(*row.AvatarID); err != nil {
				return err
			}
		}
		var id *uint
		if a != nil {
			a.Kind = store.KindAvatar
			if err := tx.Create(a).Error; err != nil {
				return err
			}
			id = &a.ID
		}
		return tx.Model(&store.User{}).Where("user_key = ?", key).Update("avatar_id", id).Error
	})
}

func (s *Server) uploadAvatar(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, (maxAvatarMB+1)<<20)
	fh, err := c.FormFile("file")
	if err != nil {
		bad(c, "an image file is required (max 4 MB)")
		return
	}
	a, data, err := readImageMax(fh, maxAvatarMB)
	if err != nil {
		bad(c, err.Error())
		return
	}
	if int64(a.Width)*int64(a.Height) > maxAvatarPixels {
		bad(c, "the picture is too large (max 2048 x 2048 pixels)")
		return
	}
	if err := s.setAvatar(session(c), a, data); err != nil {
		fail(c, err)
		return
	}
	s.me(c)
}

func (s *Server) deleteAvatar(c *gin.Context) {
	if err := s.setAvatar(session(c), nil, nil); err != nil {
		fail(c, err)
		return
	}
	s.me(c)
}
