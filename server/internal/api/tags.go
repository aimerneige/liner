package api

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/encfix"
	"liner/internal/tagfile"
	"liner/internal/taghistory"
)

// The tag editor rewrites the tags inside the music files (Navidrome only
// reads them). It needs the music folder mounted writable, LINER_MUSIC_DIR,
// and is for administrators only. Every save is kept in a history so it can
// be undone.

type tagEditor struct {
	lib  *tagfile.Library
	hist *taghistory.Store
	// problem says why the editor is off although a folder is configured
	problem string
}

func newTagEditor(musicDir, dataDir string) *tagEditor {
	if musicDir == "" {
		return nil
	}
	te := &tagEditor{}
	lib, err := tagfile.New(musicDir)
	if err != nil {
		log.Printf("tag editor off: music folder %s: %v", musicDir, err)
		te.problem = "musicDirMissing"
		return te
	}
	hist, err := taghistory.Open(filepath.Join(dataDir, "tag-history"))
	if err != nil {
		log.Printf("tag editor off: history folder: %v", err)
		te.problem = "tagHistoryFailed"
		return te
	}
	te.lib, te.hist = lib, hist
	go lib.CleanTemp()
	return te
}

func (te *tagEditor) ready() bool { return te != nil && te.lib != nil }

// requireTags stops requests while the tag editor is off.
func (s *Server) requireTags(c *gin.Context) {
	if !s.tags.ready() {
		c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{"error": "the tag editor is off: set LINER_MUSIC_DIR to the music folder", "code": "tagsOff"})
		return
	}
	c.Next()
}

// tagsStatus tells the settings page whether the editor can be used.
func (s *Server) tagsStatus(c *gin.Context) {
	out := gin.H{"configured": s.tags != nil, "ready": s.tags.ready(), "writable": false}
	if s.tags != nil {
		out["folder"] = s.cfg.MusicDir
		if s.tags.problem != "" {
			out["problem"] = s.tags.problem
		}
	}
	if s.tags.ready() {
		out["writable"] = writable(s.tags.lib.Root())
		if p := s.navidromePaths(work(c)); p != "" {
			out["paths"] = p
		}
	}
	c.JSON(200, out)
}

// navidromePaths says whether Navidrome's paths lead to the music folder,
// tried on a few songs: "found", "madeUp" ("Report Real Path" is off for
// Liner's player) or "elsewhere" (mounted somewhere else, or another
// library). Empty when Navidrome can't be asked or has no songs.
func (s *Server) navidromePaths(ctx context.Context) string {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	songs, err := s.sub.AllSongs(ctx, s.creds(), 5, 0)
	if err != nil || len(songs) == 0 {
		return ""
	}
	madeUp := true
	for _, so := range songs {
		if _, ok := s.tags.lib.Locate(so.Path); ok {
			return "found"
		}
		madeUp = madeUp && tagfile.MadeUp(so.Path)
	}
	if madeUp {
		return "madeUp"
	}
	return "elsewhere"
}

// writable tries to create a file in dir (and removes it).
func writable(dir string) bool {
	f, err := os.CreateTemp(dir, ".liner-tags-check-*")
	if err != nil {
		return false
	}
	f.Close()
	os.Remove(f.Name())
	return true
}

// tagFileCode maps a file error to a code the client translates.
func tagFileCode(err error) string {
	switch {
	case errors.Is(err, tagfile.ErrNotFound):
		return "notFound"
	case errors.Is(err, tagfile.ErrOutside):
		return "pathOutside"
	case errors.Is(err, tagfile.ErrNotAudio):
		return "notAudio"
	case errors.Is(err, tagfile.ErrChanged):
		return "audioChanged"
	case errors.Is(err, tagfile.ErrTagName):
		return "badTagName"
	case errors.Is(err, tagfile.ErrInUse): // also a permission error
		return "fileInUse"
	case errors.Is(err, os.ErrPermission), errors.Is(err, syscall.EROFS):
		return "musicReadOnly"
	}
	return "tagWriteFailed"
}

func tagFail(c *gin.Context, err error) {
	code := tagFileCode(err)
	status := http.StatusInternalServerError
	switch code {
	case "notFound":
		status = http.StatusNotFound
	case "pathOutside", "notAudio":
		status = http.StatusBadRequest
	case "tagWriteFailed":
		code = "tagReadFailed"
	}
	c.AbortWithStatusJSON(status, gin.H{"error": err.Error(), "code": code})
}

// --- browsing ---

func (s *Server) tagsDir(c *gin.Context) {
	l, err := s.tags.lib.List(c.Query("path"))
	if err != nil {
		tagFail(c, err)
		return
	}
	c.JSON(200, l)
}

func (s *Server) tagsFolders(c *gin.Context) {
	q := strings.ToLower(strings.TrimSpace(c.Query("q")))
	type hit struct {
		Path  string `json:"path"`
		Audio int    `json:"audio"`
	}
	out := []hit{}
	err := s.tags.lib.Walk(func(rel string, audio int) bool {
		if q == "" || strings.Contains(strings.ToLower(rel), q) {
			out = append(out, hit{rel, audio})
		}
		return len(out) < 300
	})
	if err != nil {
		tagFail(c, err)
		return
	}
	c.JSON(200, gin.H{"folders": out})
}

// tagsAlbumFolder finds the folder that holds an album's files, so the
// album page can open the editor there. Navidrome's paths are its own; they
// are matched by their tails. Discs in folders of their own give the folder
// they share.
func (s *Server) tagsAlbumFolder(c *gin.Context) {
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	var dirs [][]string
	nf := albumFilesError{}
	for _, so := range a.Song {
		nf.paths = append(nf.paths, so.Path)
		if rel, ok := s.tags.lib.Locate(so.Path); ok {
			dirs = append(dirs, strings.Split(path.Dir(rel), "/"))
		}
	}
	if len(dirs) == 0 {
		s.writebackFail(c, nf)
		return
	}
	common := dirs[0]
	for _, d := range dirs[1:] {
		n := 0
		for n < len(common) && n < len(d) && common[n] == d[n] {
			n++
		}
		common = common[:n]
	}
	folder := strings.Join(common, "/")
	if folder == "." {
		folder = ""
	}
	c.JSON(200, gin.H{"folder": folder, "found": len(dirs), "songs": len(a.Song)})
}

func (s *Server) tagsImage(c *gin.Context) {
	b, err := s.tags.lib.Image(c.Query("path"))
	if err != nil {
		tagFail(c, err)
		return
	}
	mime := http.DetectContentType(b)
	// what is in the file may be anything, such as a web page
	if !strings.HasPrefix(mime, "image/") {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "no embedded picture", "code": "notFound"})
		return
	}
	c.Header("Cache-Control", "private, max-age=60")
	c.Data(200, mime, b)
}

func (s *Server) tagsEncoding(c *gin.Context) {
	var body struct {
		Texts []string `json:"texts"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.Texts) > 20000 {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "texts: at most 20000 strings", "code": "badRequest"})
		return
	}
	c.JSON(200, encfix.Analyze(body.Texts))
}

// --- saving ---

type tagFileError struct {
	Path  string `json:"path"`
	Error string `json:"error"`
	Code  string `json:"code"`
}

func (s *Server) tagsSave(c *gin.Context) {
	var body struct {
		Folder  string           `json:"folder"`
		Note    string           `json:"note"`
		Changes []tagfile.Change `json:"changes"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.Changes) == 0 {
		c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "nothing to save", "code": "noChanges"})
		return
	}
	e := &taghistory.Entry{Time: time.Now(), User: session(c).Username, Folder: tagfile.Clean(body.Folder), Note: body.Note}
	j := s.beginHistory(c, e)
	if j == nil {
		return
	}
	files, errs := s.applyTags(body.Changes, j)
	s.finishTags(c, j, e, files, errs)
}

// beginHistory starts the journal of a change to the music files, or answers
// the request and returns nil: what could not be undone is not done.
func (s *Server) beginHistory(c *gin.Context, e *taghistory.Entry) *taghistory.Journal {
	j, err := s.tags.hist.Begin(e)
	if err != nil {
		log.Printf("tag history: %v", err)
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": err.Error(), "code": "tagHistoryFailed"})
		return nil
	}
	return j
}

func (s *Server) applyTags(changes []tagfile.Change, j *taghistory.Journal) ([]tagfile.File, []tagFileError) {
	files, errs := []tagfile.File{}, []tagFileError{}
	for _, ch := range changes {
		after, err := s.writeTags(j, ch)
		if err != nil {
			errs = append(errs, tagFileError{tagfile.Clean(ch.Path), err.Error(), tagFileCode(err)})
			continue
		}
		files = append(files, after)
	}
	return files, errs
}

// writeTags changes the tags of one file as a step of j.
func (s *Server) writeTags(j *taghistory.Journal, ch tagfile.Change) (tagfile.File, error) {
	_, after, err := s.tags.lib.WriteWith(ch, func(before tagfile.File, write func() (tagfile.File, error)) error {
		f := &taghistory.FileChange{Path: before.Path, Before: before.Tags}
		return j.Do(taghistory.Step{File: f}, func() error {
			after, err := write()
			f.After = after.Tags
			return err
		})
	})
	return after, err
}

// recoverHistory makes the changes undoable that Liner was stopped in.
func (s *Server) recoverHistory() {
	if !s.tags.ready() {
		return
	}
	entries, err := s.tags.hist.Recover(s.tags.happened)
	if err != nil {
		log.Printf("tag history: %v", err)
	}
	for _, e := range entries {
		log.Printf("tag history: Liner was stopped while it changed music files in %q; what was done can be undone in the tag editor's history", e.Folder)
		if e.NavRoot != "" {
			s.keepMoves(e)
		}
	}
	if len(entries) > 0 {
		go s.rescanNavidrome()
	}
}

// happened tells whether a step was done that Liner was stopped in.
func (te *tagEditor) happened(st *taghistory.Step) bool {
	switch {
	case st.File != nil:
		cur, err := te.lib.Read(st.File.Path)
		if err != nil || cur.Error != "" || sameTags(cur.Tags, st.File.Before) {
			return false
		}
		st.File.After = cur.Tags
		return true
	case st.Move != nil:
		return !te.lib.Exists(st.Move.From) && te.lib.Exists(st.Move.To)
	case st.Picture != nil:
		data, err := te.lib.Image(st.Picture.Path)
		return err == nil && len(data) > 0 && sha(data) == st.Picture.After
	case st.Added != nil:
		data, err := te.lib.ReadFile(st.Added.Path)
		return err == nil && sha(data) == st.Added.SHA256
	}
	return false
}

// finishTags records the save and asks Navidrome to read the changed files.
func (s *Server) finishTags(c *gin.Context, j *taghistory.Journal, e *taghistory.Entry, files []tagfile.File, errs []tagFileError) {
	res := gin.H{"files": files, "errors": errs}
	err := j.End()
	if len(e.Files) > 0 {
		if err != nil {
			log.Printf("tag history: %v", err)
			res["historyError"] = err.Error()
		} else {
			res["history"] = e.ID
		}
		res["scan"] = s.creds().User != ""
		go s.rescanNavidrome()
	}
	// files that failed are listed in errors, also when none was written
	c.JSON(200, res)
}

// rescanNavidrome starts a quick scan; Liner reads the library when it ends.
func (s *Server) rescanNavidrome() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cr := s.creds()
	if cr.User == "" {
		return
	}
	if err := s.sub.StartScan(ctx, cr); err != nil {
		log.Printf("navidrome scan after a tag edit: %v (Liner's Navidrome account must be an admin)", err)
	}
}

func (s *Server) tagsHistoryList(c *gin.Context) {
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "100"))
	l, err := s.tags.hist.List(tagfile.Clean(c.Query("folder")), limit)
	if err != nil {
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": err.Error(), "code": "tagHistoryFailed"})
		return
	}
	c.JSON(200, gin.H{"entries": l})
}

func (s *Server) tagsHistoryGet(c *gin.Context) {
	e, err := s.tags.hist.Get(c.Param("id"))
	if err != nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "no such history entry", "code": "notFound"})
		return
	}
	c.JSON(200, e)
}

func sameTags(a, b map[string][]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if !slices.Equal(v, b[k]) {
			return false
		}
	}
	return true
}

// tagsUndo writes each file's tags from before the save. A file whose tags
// changed again since is reported and skipped unless force is set.
func (s *Server) tagsUndo(c *gin.Context) {
	force := c.Query("force") == "1"
	old, err := s.tags.hist.Get(c.Param("id"))
	if err != nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "no such history entry", "code": "notFound"})
		return
	}
	if old.UndoneBy != "" {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "this save was undone already", "code": "alreadyUndone"})
		return
	}
	if old.Kind == taghistory.KindWriteback {
		s.undoWriteback(c, old, force)
		return
	}
	var changes []tagfile.Change
	conflicts := []string{}
	for _, f := range old.Files {
		cur, err := s.tags.lib.Read(f.Path)
		if err != nil {
			conflicts = append(conflicts, f.Path)
			continue
		}
		if !sameTags(cur.Tags, f.After) {
			conflicts = append(conflicts, f.Path)
			if !force {
				continue
			}
		}
		// Restore the old values and drop tags the save added; tags it
		// did not touch (and embedded pictures) stay as they are.
		tags := map[string][]string{}
		for k, v := range f.Before {
			tags[k] = v
		}
		for k := range f.After {
			if _, ok := f.Before[k]; !ok {
				tags[k] = []string{}
			}
		}
		changes = append(changes, tagfile.Change{Path: f.Path, Tags: tags})
	}
	if len(conflicts) > 0 && !force {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "files changed again since; undoing overwrites those changes", "code": "undoConflict", "conflicts": conflicts})
		return
	}
	e := &taghistory.Entry{Time: time.Now(), User: session(c).Username, Folder: old.Folder, Note: "undo", UndoOf: old.ID}
	j := s.beginHistory(c, e)
	if j == nil {
		return
	}
	files, errs := s.applyTags(changes, j)
	if len(e.Files) > 0 {
		_ = s.tags.hist.Update(old.ID, func(o *taghistory.Entry) { o.UndoneBy = e.ID })
	}
	s.finishTags(c, j, e, files, errs)
}
