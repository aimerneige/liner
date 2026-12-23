package api

import (
	"os"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// DesktopCookie is the cookie that carries what LocalSession returns.
const DesktopCookie = cookieName

// localUser is the account of a new desktop client. Its name is not shown.
const localUser = "Liner"

// LocalSession logs the desktop client in and returns the session's token.
// Other programs on this computer can reach the port too, so the client needs
// a session like everyone else; it just never has to ask for a password.
// Sessions from earlier runs end.
func (s *Server) LocalSession() (string, error) {
	// a data folder brought over from a server has an administrator already
	var u store.User
	res := s.db.Where("role = ?", store.RoleAdmin).Order("created_at, user_key").Limit(1).Find(&u)
	if res.Error != nil {
		return "", res.Error
	}
	if res.RowsAffected == 0 {
		// nobody needs to know the password: there is no login
		p, err := store.PutUser(s.db, localUser, randomID(), store.RoleAdmin)
		if err != nil {
			return "", err
		}
		u = *p
	}
	if err := s.db.Where("1 = 1").Delete(&store.Session{}).Error; err != nil {
		return "", err
	}
	s.sessions.clear()
	now := time.Now().UTC()
	token := randomID()
	err := s.db.Create(&store.Session{ID: store.SessionID(token), Username: u.Key, ExpiresAt: now.Add(s.cfg.SessionTTL), LastSeenAt: &now}).Error
	return token, err
}

// scanProgress tells whether the music is being read, and how many songs
// were found so far.
func (s *Server) scanProgress(c *gin.Context) {
	st, err := s.scanStatus(work(c), s.creds())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"scanning": st.Scanning, "songs": st.Count})
}

// folderCheck looks whether the music folder is there. An external drive may
// be unplugged and a network folder out of reach; looking at the latter can
// take a minute, so nobody waits for the end of it.
type folderCheck struct {
	looking sync.Mutex
	gone    atomic.Bool
}

const folderPatience = 3 * time.Second

func (f *folderCheck) missing(dir string) bool {
	if f.looking.TryLock() {
		done := make(chan struct{})
		go func() {
			defer close(done)
			defer f.looking.Unlock()
			st, err := os.Stat(dir)
			f.gone.Store(err != nil || !st.IsDir())
		}()
		select {
		case <-done:
		case <-time.After(folderPatience):
		}
	}
	return f.gone.Load()
}

// musicFolder tells the desktop client whether its music folder is there.
// Navidrome goes on listing the albums of a folder that has gone.
func (s *Server) musicFolder(c *gin.Context) {
	dir := s.cfg.MusicDir
	c.JSON(200, gin.H{"folder": dir, "missing": dir != "" && s.folder.missing(dir)})
}
