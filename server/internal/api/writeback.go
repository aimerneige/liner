package api

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/tagfile"
	"liner/internal/taghistory"
)

// The write-back puts an album's package (albumpack.go) into the music folder
// itself: tidy names for the album's folder and its files, Liner's tags, the
// cover embedded, lyrics beside the songs and the pictures in Scans. It is
// shown first (GET) and done on request (POST), all of it one entry of the
// tag history that can be undone. The files' new paths are kept so that the
// next library sync hands Liner's data to the ids Navidrome then gives them.

var writebackMu sync.Mutex

type tagDiff struct {
	Before []string `json:"before"`
	After  []string `json:"after"`
}

type wbFile struct {
	SongID string             `json:"songId"`
	Title  string             `json:"title"`
	From   string             `json:"from"`
	To     string             `json:"to"`
	Tags   map[string]tagDiff `json:"tags,omitempty"`
	Cover  bool               `json:"cover,omitempty"`
	// Lyrics are the files written beside it.
	Lyrics []string `json:"lyrics,omitempty"`

	changes map[string][]string
	lyrics  map[string][]byte // path -> content
	// beside are other files of the song (an old .lrc) that move with it.
	beside []taghistory.Move
}

type wbProblem struct {
	Code string `json:"code"`
	Path string `json:"path,omitempty"`
}

type wbPlan struct {
	Folder struct {
		From string `json:"from"`
		To   string `json:"to"`
	} `json:"folder"`
	Files []*wbFile `json:"files"`
	// Scans are the pictures added.
	Scans []string `json:"scans"`
	// Missing: songs whose files are not in the music folder.
	Missing []string `json:"missing"`
	// Warnings say what is left as it is, and why; Conflicts stop the
	// write-back.
	Warnings  []wbProblem `json:"warnings"`
	Conflicts []wbProblem `json:"conflicts"`
	Changes   int         `json:"changes"`

	pack    *albumPack
	scans   map[string][]byte
	cover   []byte
	navRoot string
}

func (pl *wbPlan) warn(code, p string)     { pl.Warnings = append(pl.Warnings, wbProblem{code, p}) }
func (pl *wbPlan) conflict(code, p string) { pl.Conflicts = append(pl.Conflicts, wbProblem{code, p}) }

func sha(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// planWriteback works out what the write-back of an album changes.
func (s *Server) planWriteback(c *gin.Context, id string) (*wbPlan, error) {
	lib := s.tags.lib
	p, err := s.albumPackage(work(c), id, lib.Locate)
	if err != nil {
		return nil, err
	}
	pl := &wbPlan{pack: p, Files: []*wbFile{}, Scans: []string{}, Missing: []string{}, Warnings: []wbProblem{}, Conflicts: []wbProblem{}, scans: map[string][]byte{}}
	var found []*packTrack
	ours := map[string]bool{}
	for _, t := range p.Tracks {
		if t.Rel == "" {
			pl.Missing = append(pl.Missing, t.View.Title)
			continue
		}
		found = append(found, t)
		ours[t.Rel] = true
		if nav := strings.ReplaceAll(t.Song.Path, "\\", "/"); pl.navRoot == "" && strings.HasSuffix(nav, t.Rel) {
			pl.navRoot = strings.TrimSuffix(nav, t.Rel)
		}
	}
	if len(found) == 0 {
		nf := albumFilesError{}
		for _, t := range p.Tracks {
			nf.paths = append(nf.paths, t.Song.Path)
		}
		return nil, nf
	}

	// the folder moves when it holds this album and nothing else
	src, folder := p.Source, p.Source
	pl.Folder.From, pl.Folder.To = src, src
	var inFolder []string
	if src != "" {
		if inFolder, err = lib.Files(src); err != nil {
			return nil, err
		}
	}
	shared := src == ""
	cue := false
	for _, f := range inFolder {
		if tagfile.IsAudio(path.Base(f)) && !ours[f] {
			shared = true
		}
		if strings.EqualFold(path.Ext(f), ".cue") {
			cue = true
		}
	}
	switch {
	case shared:
		pl.warn("folderShared", src)
	case p.Folder != src:
		if lib.Exists(p.Folder) && !strings.EqualFold(p.Folder, src) {
			pl.conflict("folderExists", p.Folder)
		} else if strings.HasPrefix(src, p.Folder+"/") {
			pl.conflict("folderExists", p.Folder)
		} else {
			folder = p.Folder
			pl.Folder.To = folder
		}
	}
	if cue {
		pl.warn("cueSheet", src) // a cue sheet names the files: they keep their names
	}
	moved := func(rel string) string { // where rel is once the folder moved
		if folder != src && (rel == src || strings.HasPrefix(rel, src+"/")) {
			return folder + strings.TrimPrefix(rel, src)
		}
		return rel
	}

	if p.Cover.ID != 0 {
		if pl.cover, err = s.pictureFile(p.Cover.SHA256, p.Cover.Cut, maxCoverPx); err != nil {
			log.Printf("write-back %s: cover: %v", id, err)
			pl.cover = nil
		}
	}

	targets := map[string]bool{}
	besides := map[string]bool{}
	for _, t := range found {
		f := &wbFile{SongID: t.View.ID, Title: t.View.Title, From: t.Rel, lyrics: map[string][]byte{}}
		dir := path.Dir(moved(t.Rel))
		name := path.Base(t.Rel)
		if !cue {
			name = t.Name
		}
		f.To = uniqueName(targets, path.Join(dir, name))
		if f.To != moved(t.Rel) && lib.Exists(f.To) && !ours[unmoved(f.To, src, folder)] {
			pl.conflict("fileExists", f.To)
		}
		// files named after the song move with it: "01.lrc" for "01.flac"
		oldStem := strings.TrimSuffix(path.Base(t.Rel), path.Ext(t.Rel))
		newStem := strings.TrimSuffix(path.Base(f.To), path.Ext(f.To))
		if oldStem != newStem {
			for _, other := range inFolder {
				if path.Dir(other) == path.Dir(t.Rel) && !tagfile.IsAudio(other) && strings.HasPrefix(path.Base(other), oldStem+".") && !besides[other] {
					to := path.Join(path.Dir(f.To), newStem+strings.TrimPrefix(path.Base(other), oldStem))
					if lib.Exists(unmoved(to, src, folder)) && unmoved(to, src, folder) != other {
						continue // it stays: its new name is taken
					}
					besides[other] = true
					f.beside = append(f.beside, taghistory.Move{From: moved(other), To: to})
				}
			}
		}

		cur, err := lib.Read(t.Rel)
		if err != nil {
			pl.conflict("fileUnreadable", t.Rel)
			continue
		}
		f.changes = tagChanges(cur.Tags, t.Tags)
		if len(f.changes) > 0 {
			f.Tags = map[string]tagDiff{}
			for k, v := range f.changes {
				f.Tags[k] = tagDiff{Before: nonNil(cur.Tags[k]), After: v}
			}
		}
		if pl.cover != nil {
			if have, err := lib.Image(t.Rel); err != nil || !bytes.Equal(have, pl.cover) {
				f.Cover = true
			}
		}
		for suffix, text := range t.Lyrics {
			to := path.Join(path.Dir(f.To), newStem+"."+suffix)
			now := to // what is there once the files moved
			for _, b := range f.beside {
				if b.To == to {
					now = b.From
				}
			}
			if have, err := lib.ReadFile(unmoved(now, src, folder)); err == nil && bytes.Equal(have, []byte(text)) {
				continue
			}
			f.lyrics[to] = []byte(text)
			f.Lyrics = append(f.Lyrics, to)
		}
		slices.Sort(f.Lyrics)
		if f.From != f.To || len(f.Tags) > 0 || f.Cover || len(f.Lyrics) > 0 || len(f.beside) > 0 {
			pl.Changes++
		}
		pl.Files = append(pl.Files, f)
	}

	// the pictures go in the album's Scans folder, unless they are there
	scansDir := path.Join(src, "Scans")
	have := map[string]bool{}
	names := map[string]bool{}
	for _, f := range inFolder {
		if d := path.Dir(f); path.Dir(d) == src && strings.EqualFold(path.Base(d), "scans") {
			scansDir = d
		}
	}
	for _, f := range inFolder {
		if path.Dir(f) == scansDir {
			names[strings.ToLower(path.Base(f))] = true
			if data, err := lib.ReadFile(f); err == nil {
				have[sha(data)] = true
			}
		}
	}
	if !shared { // never into a folder other albums share
		for _, im := range p.Images {
			if im.Cut == "" && have[im.SHA256] {
				continue
			}
			data, err := s.imageData(im)
			if err != nil {
				log.Printf("write-back %s: picture %s: %v", id, im.Name, err)
				continue
			}
			sum := im.SHA256
			if im.Cut != "" { // the hash is the original's
				if sum = sha(data); have[sum] {
					continue
				}
			}
			have[sum] = true
			to := path.Join(moved(scansDir), uniqueName(names, im.Name))
			pl.scans[to] = data
			pl.Scans = append(pl.Scans, to)
		}
		if len(pl.Scans) > 0 {
			pl.Changes++
		}
	}
	if pl.Folder.From != pl.Folder.To {
		pl.Changes++
	}
	return pl, nil
}

// unmoved is where a path under the moved folder is before the move.
func unmoved(rel, src, folder string) string {
	if folder != src && (rel == folder || strings.HasPrefix(rel, folder+"/")) {
		return src + strings.TrimPrefix(rel, folder)
	}
	return rel
}

// albumFilesError is an album none of whose files was found in the music folder.
type albumFilesError struct{ paths []string }

func (e albumFilesError) Error() string { return "none of the album's files is in the music folder" }

// code says why: with made-up paths Navidrome's "Report Real Path" is off.
func (e albumFilesError) code() string {
	for _, p := range e.paths {
		if !tagfile.MadeUp(p) {
			return "albumFilesNotFound"
		}
	}
	if len(e.paths) == 0 {
		return "albumFilesNotFound"
	}
	return "navidromeMadeUpPaths"
}

func (s *Server) writebackFail(c *gin.Context, err error) {
	var nf albumFilesError
	if errors.As(err, &nf) {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": nf.Error(), "code": nf.code()})
		return
	}
	fail(c, err)
}

func (s *Server) previewWriteback(c *gin.Context) {
	pl, err := s.planWriteback(c, c.Param("id"))
	if err != nil {
		s.writebackFail(c, err)
		return
	}
	c.JSON(200, pl)
}

// applyWriteback does what the preview showed; it refuses while there are
// conflicts. What was done before a step failed stays in the history and can
// be undone.
func (s *Server) applyWriteback(c *gin.Context) {
	writebackMu.Lock()
	defer writebackMu.Unlock()
	pl, err := s.planWriteback(c, c.Param("id"))
	if err != nil {
		s.writebackFail(c, err)
		return
	}
	if len(pl.Conflicts) > 0 {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "the write-back would overwrite other files", "code": "writebackConflict", "conflicts": pl.Conflicts})
		return
	}
	if pl.Changes == 0 {
		c.JSON(200, gin.H{"files": []tagfile.File{}, "errors": []tagFileError{}, "plan": pl})
		return
	}
	lib := s.tags.lib
	e := &taghistory.Entry{Time: time.Now(), User: session(c).Username, Kind: taghistory.KindWriteback,
		Folder: pl.Folder.To, Note: pl.pack.Detail.Artist + " - " + pl.pack.Detail.Name, NavRoot: pl.navRoot}
	j := s.beginHistory(c, e)
	if j == nil {
		return
	}
	errs := []tagFileError{}
	failed := func(p string, err error) {
		errs = append(errs, tagFileError{p, err.Error(), tagFileCode(err)})
	}
	files := []tagfile.File{}
	err = func() error {
		if pl.Folder.From != pl.Folder.To {
			if err := moveFile(lib, j, pl.Folder.From, pl.Folder.To); err != nil {
				failed(pl.Folder.From, err)
				return err
			}
		}
		if err := s.renameFiles(pl, j, failed); err != nil {
			return err
		}
		for _, f := range pl.Files {
			if len(f.changes) > 0 {
				after, err := s.writeTags(j, tagfile.Change{Path: f.To, Tags: f.changes})
				if err != nil {
					failed(f.To, err)
					return err
				}
				files = append(files, after)
			}
			if f.Cover {
				if err := s.embedCover(j, f.To, pl.cover); err != nil {
					failed(f.To, err)
					return err
				}
			}
			for _, p := range f.Lyrics {
				if err := s.addFile(j, p, f.lyrics[p]); err != nil {
					failed(p, err)
					return err
				}
			}
		}
		for _, p := range pl.Scans {
			if err := s.addFile(j, p, pl.scans[p]); err != nil {
				failed(p, err)
				return err
			}
		}
		return nil
	}()
	if err != nil {
		log.Printf("write-back %s: %v", pl.pack.Album.ID, err)
	}
	var moves []store.FileMove
	if pl.navRoot != "" {
		for _, f := range pl.Files {
			moves = append(moves, store.FileMove{SongID: f.SongID, AlbumID: pl.pack.Album.ID, Path: pl.navRoot + currentPath(e, f.From), CreatedAt: time.Now().UTC()})
		}
	}
	if err := store.PutFileMoves(s.db, moves); err != nil {
		log.Printf("write-back %s: keep the new paths: %v", pl.pack.Album.ID, err)
	}
	s.finishWriteback(c, j, e, files, errs)
}

// moveFile renames a file or a folder as a step of j.
func moveFile(lib *tagfile.Library, j *taghistory.Journal, from, to string) error {
	return j.Do(taghistory.Step{Move: &taghistory.Move{From: from, To: to}}, func() error { return lib.Move(from, to) })
}

// embedCover replaces a file's picture as a step of j; the old one is kept
// before it goes.
func (s *Server) embedCover(j *taghistory.Journal, p string, cover []byte) error {
	lib, hist := s.tags.lib, s.tags.hist
	before, err := lib.Image(p)
	if err != nil {
		return err
	}
	pic := &taghistory.Picture{Path: p}
	if len(before) > 0 {
		if pic.Before, err = hist.PutBlob(before); err != nil {
			return err
		}
	}
	if pic.After, err = hist.PutBlob(cover); err != nil {
		return err
	}
	return j.Do(taghistory.Step{Picture: pic}, func() error {
		_, err := lib.SetImage(p, cover)
		return err
	})
}

// currentPath is where the history's moves took rel.
func currentPath(e *taghistory.Entry, rel string) string {
	for _, m := range e.Moves {
		switch {
		case rel == m.From:
			rel = m.To
		case strings.HasPrefix(rel, m.From+"/"):
			rel = m.To + strings.TrimPrefix(rel, m.From)
		}
	}
	return rel
}

// renameFiles gives the songs, and the files that go with them, their new
// names. A name another song has now is freed first, through a temporary one.
func (s *Server) renameFiles(pl *wbPlan, j *taghistory.Journal, failed func(string, error)) error {
	lib := s.tags.lib
	moved := func(rel string) string {
		return currentPath(&taghistory.Entry{Moves: []taghistory.Move{{From: pl.Folder.From, To: pl.Folder.To}}}, rel)
	}
	var moves []taghistory.Move
	for _, f := range pl.Files {
		if from := moved(f.From); from != f.To {
			moves = append(moves, taghistory.Move{From: from, To: f.To})
		}
		moves = append(moves, f.beside...)
	}
	from := map[string]bool{}
	for _, m := range moves {
		from[m.From] = true
	}
	var later []taghistory.Move
	for _, m := range moves {
		if from[m.To] && m.To != m.From {
			tmp := path.Join(path.Dir(m.From), ".liner-move-"+sha([]byte(m.From))[:12]+path.Ext(m.From))
			if err := moveFile(lib, j, m.From, tmp); err != nil {
				failed(m.From, err)
				return err
			}
			later = append(later, taghistory.Move{From: tmp, To: m.To})
			continue
		}
		later = append(later, m)
	}
	// the direct moves whose target is free first, then those freed
	slices.SortStableFunc(later, func(a, b taghistory.Move) int {
		return boolInt(strings.HasPrefix(path.Base(a.From), ".liner-move-")) - boolInt(strings.HasPrefix(path.Base(b.From), ".liner-move-"))
	})
	for _, m := range later {
		if err := moveFile(lib, j, m.From, m.To); err != nil {
			failed(m.From, err)
			return err
		}
	}
	return nil
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// addFile writes a file beside the music as a step of j, keeping what it
// replaces.
func (s *Server) addFile(j *taghistory.Journal, p string, data []byte) error {
	lib := s.tags.lib
	a := taghistory.Added{Path: p, SHA256: sha(data)}
	if old, err := lib.ReadFile(p); err == nil {
		if a.Before, err = s.tags.hist.PutBlob(old); err != nil {
			return err
		}
	}
	return j.Do(taghistory.Step{Added: &a}, func() error { return lib.Put(p, data) })
}

func (s *Server) finishWriteback(c *gin.Context, j *taghistory.Journal, e *taghistory.Entry, files []tagfile.File, errs []tagFileError) {
	res := gin.H{"files": files, "errors": errs}
	err := j.End()
	if len(e.Files) > 0 || len(e.Moves) > 0 || len(e.Added) > 0 || len(e.Pictures) > 0 {
		if err != nil {
			log.Printf("tag history: %v", err)
			res["historyError"] = err.Error()
		} else {
			res["history"] = e.ID
		}
		res["scan"] = s.creds().User != ""
		go s.rescanNavidrome()
	}
	c.JSON(200, res)
}

// undoWriteback takes a write-back back, last step first: added files go (or
// get back what they replaced), pictures and tags are restored, and the moves
// are undone. Files changed again since are conflicts unless force is set.
func (s *Server) undoWriteback(c *gin.Context, old *taghistory.Entry, force bool) {
	writebackMu.Lock()
	defer writebackMu.Unlock()
	lib, hist := s.tags.lib, s.tags.hist
	conflicts := []string{}
	for _, a := range old.Added {
		if data, err := lib.ReadFile(a.Path); err != nil || sha(data) != a.SHA256 {
			conflicts = append(conflicts, a.Path)
		}
	}
	for _, f := range old.Files {
		if cur, err := lib.Read(f.Path); err != nil || !sameTags(cur.Tags, f.After) {
			conflicts = append(conflicts, f.Path)
		}
	}
	for _, m := range old.Moves {
		if !lib.Exists(currentPath(&taghistory.Entry{Moves: laterMoves(old.Moves, m)}, m.To)) {
			conflicts = append(conflicts, m.To)
		}
	}
	if len(conflicts) > 0 && !force {
		c.AbortWithStatusJSON(http.StatusConflict, gin.H{"error": "files changed again since; undoing overwrites those changes", "code": "undoConflict", "conflicts": conflicts})
		return
	}
	e := &taghistory.Entry{Time: time.Now(), User: session(c).Username, Kind: taghistory.KindWriteback,
		Folder: old.Folder, Note: "undo", UndoOf: old.ID, NavRoot: old.NavRoot}
	j := s.beginHistory(c, e)
	if j == nil {
		return
	}
	errs := []tagFileError{}
	failed := func(p string, err error) {
		errs = append(errs, tagFileError{p, err.Error(), tagFileCode(err)})
	}
	files := []tagfile.File{}

	for i := len(old.Added) - 1; i >= 0; i-- {
		a := old.Added[i]
		var err error
		if a.Before != "" {
			var data []byte
			if data, err = hist.Blob(a.Before); err == nil {
				err = lib.Put(a.Path, data)
			}
		} else if lib.Exists(a.Path) {
			err = lib.Remove(a.Path)
		}
		if err != nil {
			failed(a.Path, err)
		}
	}
	for _, p := range old.Pictures {
		if !lib.Exists(p.Path) {
			continue
		}
		var before []byte
		var err error
		if p.Before != "" {
			before, err = hist.Blob(p.Before)
		}
		if err == nil {
			_, err = lib.SetImage(p.Path, before)
		}
		if err != nil {
			failed(p.Path, err)
		}
	}
	for _, f := range old.Files {
		if !lib.Exists(f.Path) {
			continue
		}
		tags := map[string][]string{}
		for k, v := range f.Before {
			tags[k] = v
		}
		for k := range f.After {
			if _, ok := f.Before[k]; !ok {
				tags[k] = []string{}
			}
		}
		after, err := s.writeTags(j, tagfile.Change{Path: f.Path, Tags: tags})
		if err != nil {
			failed(f.Path, err)
			continue
		}
		files = append(files, after)
	}
	for i := len(old.Moves) - 1; i >= 0; i-- {
		m := old.Moves[i]
		if err := moveFile(lib, j, m.To, m.From); err != nil {
			failed(m.To, err)
		}
	}
	if old.NavRoot != "" && len(e.Moves) > 0 {
		s.keepMoves(e)
	}
	if len(e.Files) > 0 || len(e.Moves) > 0 {
		_ = hist.Update(old.ID, func(o *taghistory.Entry) { o.UndoneBy = e.ID })
	}
	s.finishWriteback(c, j, e, files, errs)
}

// laterMoves are the moves made after m.
func laterMoves(moves []taghistory.Move, m taghistory.Move) []taghistory.Move {
	i := slices.Index(moves, m)
	return moves[i+1:]
}

// keepMoves records where the moves of e took the songs, found by the paths
// Navidrome had them at when the library was last read.
func (s *Server) keepMoves(e *taghistory.Entry) {
	var refs []store.SongRef
	if err := s.db.Select("song_id", "album_id", "path").Where("gone_at IS NULL AND path <> ''").Find(&refs).Error; err != nil {
		log.Printf("write-back: keep the paths: %v", err)
		return
	}
	var moves []store.FileMove
	for _, r := range refs {
		// on Windows, the paths have both kinds of slashes
		rel, ok := strings.CutPrefix(strings.ReplaceAll(r.Path, "\\", "/"), e.NavRoot)
		if !ok {
			continue
		}
		if to := currentPath(e, rel); to != rel {
			moves = append(moves, store.FileMove{SongID: r.SongID, AlbumID: r.AlbumID, Path: e.NavRoot + to, CreatedAt: time.Now().UTC()})
		}
	}
	if err := store.PutFileMoves(s.db, moves); err != nil {
		log.Printf("write-back: keep the paths: %v", err)
	}
}
