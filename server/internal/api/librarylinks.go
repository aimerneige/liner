package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// The settings page's view of data whose Navidrome ids changed, see
// store.SyncLibrary.

const linkHistoryGroups = 50

type linkView struct {
	Kind       string `json:"kind"`
	FromName   string `json:"fromName"`
	FromDetail string `json:"fromDetail"` // an album's artist, a song's album
	ToName     string `json:"toName"`
	ToDetail   string `json:"toDetail"`
	Deleted    bool   `json:"deleted,omitempty"` // marked as deleted, not moved
}

// linkGroupView is links that were made, and can be undone, together.
type linkGroupView struct {
	ID     uint       `json:"id"`
	At     time.Time  `json:"at"`
	By     string     `json:"by,omitempty"` // empty: made without asking
	Undone bool       `json:"undone"`
	Links  []linkView `json:"links"`
}

func (s *Server) writeLibraryLinks(c *gin.Context) {
	lost, err := store.FindLost(s.db)
	if err != nil {
		fail(c, err)
		return
	}
	groups, err := store.LinkHistory(s.db, linkHistoryGroups)
	if err != nil {
		fail(c, err)
		return
	}
	history := make([]linkGroupView, 0, len(groups))
	for _, g := range groups {
		v := linkGroupView{ID: g[0].GroupID, At: g[0].CreatedAt, By: g[0].CreatedBy, Undone: g[0].UndoneAt != nil}
		for _, l := range g {
			v.Links = append(v.Links, linkView{l.Kind, l.FromName, l.FromDetail, l.ToName, l.ToDetail, l.ToID == ""})
		}
		history = append(history, v)
	}
	status := s.library.status.Load()
	if status == nil {
		status = &libraryStatus{}
	}
	c.JSON(200, gin.H{"status": status, "lost": lost, "history": history})
}

func (s *Server) getLibraryLinks(c *gin.Context) { s.writeLibraryLinks(c) }

// checkLibrary reads Navidrome's library now instead of after its next scan.
func (s *Server) checkLibrary(c *gin.Context) {
	if !s.syncLibraryNow(work(c), true) {
		c.JSON(http.StatusConflict, gin.H{"error": "the library is being read already", "code": "busy"})
		return
	}
	s.writeLibraryLinks(c)
}

// linkTargets searches what Navidrome has, to pick a target by hand.
func (s *Server) linkTargets(c *gin.Context) {
	found, err := store.SearchTargets(s.db, c.Query("kind"), c.Query("q"), 20)
	if err != nil {
		failLink(c, err)
		return
	}
	c.JSON(200, gin.H{"targets": found})
}

func (s *Server) postLibraryLink(c *gin.Context) {
	var body struct {
		Kind    string `json:"kind"`
		From    string `json:"from"`
		To      string `json:"to"`
		Replace bool   `json:"replace"` // the target's own data, until undone
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.From == "" || body.To == "" {
		bad(c, "kind, from and to are required")
		return
	}
	s.library.refs.Lock()
	err := store.Link(s.db, body.Kind, body.From, body.To, session(c).Username, body.Replace)
	s.library.refs.Unlock()
	if err != nil {
		failLink(c, err)
		return
	}
	log.Printf("library links: %s %s linked to %s by %s", body.Kind, body.From, body.To, session(c).Username)
	s.writeLibraryLinks(c)
}

// dismissLibraryData marks lost data as belonging to something deleted.
func (s *Server) dismissLibraryData(c *gin.Context) {
	var body struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.ID == "" {
		bad(c, "kind and id are required")
		return
	}
	s.library.refs.Lock()
	err := store.Dismiss(s.db, body.Kind, body.ID, session(c).Username)
	s.library.refs.Unlock()
	if err != nil {
		failLink(c, err)
		return
	}
	log.Printf("library links: %s %s marked deleted by %s", body.Kind, body.ID, session(c).Username)
	s.writeLibraryLinks(c)
}

func (s *Server) deleteLibraryLink(c *gin.Context) {
	group, err := strconv.ParseUint(c.Param("group"), 10, 32)
	if err != nil {
		bad(c, "bad id")
		return
	}
	s.library.refs.Lock()
	err = store.Unlink(s.db, uint(group), session(c).Username)
	s.library.refs.Unlock()
	if err != nil {
		failLink(c, err)
		return
	}
	log.Printf("library links: %d undone by %s", group, session(c).Username)
	s.writeLibraryLinks(c)
}

// failLink tells the client which of the expected obstacles it is.
func failLink(c *gin.Context, err error) {
	for target, code := range map[error]string{
		store.ErrLinkOccupied: "occupied",
		store.ErrLinkNotLost:  "notLost",
		store.ErrLinkNoTarget: "noTarget",
		store.ErrLinkSelf:     "self",
		store.ErrLinkLater:    "later",
	} {
		if errors.Is(err, target) {
			c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": err.Error(), "code": code})
			return
		}
	}
	if errors.Is(err, store.ErrLinkKind) {
		bad(c, err.Error())
		return
	}
	fail(c, err)
}

// previewNavidrome tells what connecting to another server would mean for the
// data Liner has. Nothing changes but the refs of the current server.
func (s *Server) previewNavidrome(c *gin.Context) {
	cr, _, ok := newConnection(c)
	if ok {
		s.previewLibrary(c, cr)
	}
}

// previewDefaultNavidrome tells the same for going back to the environment's connection.
func (s *Server) previewDefaultNavidrome(c *gin.Context) {
	if cr, ok := s.defaultConnection(c); ok {
		s.previewLibrary(c, cr)
	}
}

func (s *Server) previewLibrary(c *gin.Context, cr subsonic.Creds) {
	s.rememberLibrary(work(c))
	ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Minute)
	defer cancel()
	status, err := s.scanStatus(ctx, cr)
	if err != nil {
		fail(c, err)
		return
	}
	if status.Scanning {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": errScanning.Error(), "code": "scanning"})
		return
	}
	lib, err := s.readLibrary(ctx, cr)
	if err != nil {
		fail(c, err)
		return
	}
	if len(lib.Songs) == 0 {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": errNoSongs.Error(), "code": "empty"})
		return
	}
	s.library.refs.Lock()
	res, err := store.PreviewLibrary(s.db, lib, time.Now().UTC().Truncate(time.Millisecond))
	s.library.refs.Unlock()
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, res)
}
