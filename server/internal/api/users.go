package api

import (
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

// user returns the session's user row (shared: do not modify). Sessions from
// before Liner kept users create theirs here. Must not be called inside a
// transaction: SQLite has a single connection.
func (s *Server) user(sess *store.Session) (*store.User, error) {
	s.users.mu.Lock()
	defer s.users.mu.Unlock()
	key := store.UserKey(sess.Username)
	if u := s.users.m[key]; u != nil {
		return u, nil
	}
	u, err := store.EnsureUser(s.db, store.User{Name: sess.Username, NavidromeAdmin: sess.IsAdmin, LastLoginAt: sess.CreatedAt})
	if err != nil {
		return nil, err
	}
	s.users.m[key] = u
	return u, nil
}

// isAdmin and canEdit refuse when the user cannot be read.
func (s *Server) isAdmin(sess *store.Session) bool {
	u, err := s.user(sess)
	return err == nil && u.Admin()
}

func (s *Server) canEdit(sess *store.Session) bool {
	u, err := s.user(sess)
	return err == nil && s.userCanEdit(u)
}

// userCanEdit: LINER_EDITORS=all lets everyone edit who was not explicitly
// made read-only.
func (s *Server) userCanEdit(u *store.User) bool {
	return u.Admin() || (u.Role == store.RoleAuto && s.cfg.Editors == "all")
}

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
	Username       string    `json:"username"`
	Role           string    `json:"role"` // "" | admin | readonly
	NavidromeAdmin bool      `json:"navidromeAdmin"`
	IsAdmin        bool      `json:"isAdmin"`
	CanEdit        bool      `json:"canEdit"`
	AvatarURL      string    `json:"avatarUrl,omitempty"`
	LastLoginAt    time.Time `json:"lastLoginAt"`
}

func (s *Server) userView(u *store.User) userView {
	return userView{
		Username: u.Name, Role: u.Role, NavidromeAdmin: u.NavidromeAdmin,
		IsAdmin: u.Admin(), CanEdit: s.userCanEdit(u), AvatarURL: avatarURL(u), LastLoginAt: u.LastLoginAt,
	}
}

func (s *Server) listUsers(c *gin.Context) {
	var rows []store.User
	if err := s.db.Order("user_key").Find(&rows).Error; err != nil {
		fail(c, err)
		return
	}
	out := make([]userView, len(rows))
	for i := range rows {
		out[i] = s.userView(&rows[i])
	}
	c.JSON(200, gin.H{"users": out})
}

// putUserRole changes another user's role. Nobody changes their own, so there
// is always an administrator left.
func (s *Server) putUserRole(c *gin.Context) {
	var body struct {
		Username string `json:"username"`
		Role     string `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "username and role are required")
		return
	}
	switch body.Role {
	case store.RoleAuto, store.RoleAdmin, store.RoleReadOnly:
	default:
		bad(c, "role must be admin, readonly or empty (follow Navidrome)")
		return
	}
	key := store.UserKey(body.Username)
	if key == store.UserKey(session(c).Username) {
		bad(c, "you cannot change your own role")
		return
	}
	var row store.User
	if err := s.db.First(&row, "user_key = ?", key).Error; err != nil {
		fail(c, err)
		return
	}
	if err := s.db.Model(&store.User{}).Where("user_key = ?", key).Update("role", body.Role).Error; err != nil {
		fail(c, err)
		return
	}
	s.users.drop(key)
	row.Role = body.Role
	c.JSON(200, s.userView(&row))
}

// --- own picture -------------------------------------------------------------

const maxAvatarMB = 4 // the web client sends a 512 px crop

// setAvatar replaces the session user's picture; a nil asset removes it.
func (s *Server) setAvatar(sess *store.Session, a *store.Asset, data []byte) error {
	u, err := s.user(sess) // make sure the row exists
	if err != nil {
		return err
	}
	defer s.users.drop(u.Key)
	return s.db.Transaction(func(tx *gorm.DB) error {
		var row store.User
		if err := tx.First(&row, "user_key = ?", u.Key).Error; err != nil {
			return err
		}
		if row.AvatarID != nil {
			if err := deleteAssets(tx, []uint{*row.AvatarID}); err != nil {
				return err
			}
		}
		var id *uint
		if a != nil {
			a.Kind = store.KindAvatar
			if err := createAsset(tx, a, data); err != nil {
				return err
			}
			id = &a.ID
		}
		return tx.Model(&store.User{}).Where("user_key = ?", u.Key).Update("avatar_id", id).Error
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
