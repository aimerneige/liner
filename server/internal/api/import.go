package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"maps"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/safename"
	"liner/internal/store"
	"liner/internal/subsonic"
	"liner/internal/tagfile"
	"liner/internal/unzip"
)

// Music import stages dropped files and zip archives in a session folder under
// <LINER_DATA_DIR>/import/<id>, groups them into albums for the administrator
// to review, and copies the chosen albums into the music folder without
// overwriting anything already there. An export's liner.json goes with its
// album, see albumimport.go.

const (
	importSessionTTL = 24 * time.Hour
	importTmpPrefix  = ".liner-upload-"
)

var companionExts = map[string]bool{
	".lrc": true, ".txt": true, ".cue": true, ".log": true,
	".m3u": true, ".m3u8": true,
	".jpg": true, ".jpeg": true, ".png": true, ".webp": true, ".gif": true,
	".pdf": true, ".srt": true, ".vtt": true, ".ttml": true,
}

var archiveExts = map[string]bool{
	".rar": true, ".7z": true, ".tar": true, ".gz": true, ".tgz": true, ".zip": true,
}

type importStore struct {
	dir string
	// space is diskSpace, but for tests
	space func(dir string) (free, total uint64, err error)
	mu    sync.Mutex
	s     map[string]*importSession
}

type importSession struct {
	id   string
	dir  string
	mu   sync.RWMutex // uploads share RLock; plan, apply and delete take Lock
	gone atomic.Bool
	used atomic.Int64 // unix nanos
	// ctx ends when the import is given up while its files are looked at
	ctx    context.Context
	cancel context.CancelFunc
	job    atomic.Pointer[importJob]

	unpacked    bool
	zipProblems []importProblem
	// of all zips so far: what was unpacked, and how many files were of no use
	zipBytes   int64
	zipFiles   int
	zipIgnored int
	tagCache   map[string]cachedAudio
	keys       map[string]string
	nextKey    int
	plan       *importPlanState
}

type cachedAudio struct {
	size    int64
	modTime time.Time
	tags    map[string][]string
	length  float64
}

type importPlanState struct {
	albums map[string]*plannedAlbum
	order  []string
}

type plannedAlbum struct {
	view  importAlbum
	files []plannedFile
}

type plannedFile struct {
	rel  string // path inside staging dir
	sub  string // path below the album's target folder
	size int64
}

type importFolder struct {
	Tidy  string `json:"tidy"`
	Plain string `json:"plain"`
}

type importThere struct {
	Tidy  int `json:"tidy"`
	Plain int `json:"plain"`
}

type importAlbum struct {
	Key      string       `json:"key"`
	Title    string       `json:"title"`
	Artist   string       `json:"artist"`
	Year     int          `json:"year"`
	Songs    int          `json:"songs"`
	Files    int          `json:"files"`
	Bytes    int64        `json:"bytes"`
	Folder   importFolder `json:"folder"`
	There    importThere  `json:"there"`
	Known    bool         `json:"known"`
	Untagged bool         `json:"untagged"`
	// Liner: it comes from an export, with a liner.json to take over
	Liner bool `json:"liner"`
}

type importProblem struct {
	Name string `json:"name"`
	Code string `json:"code"`
}

type importPlanResponse struct {
	Albums   []importAlbum   `json:"albums"`
	Ignored  int             `json:"ignored"`
	Problems []importProblem `json:"problems"`
}

func newImportStore(dataDir string) *importStore {
	st := &importStore{space: diskSpace, s: map[string]*importSession{}, dir: filepath.Join(dataDir, "import")}
	if dataDir != "" { // tests may go without
		_ = os.RemoveAll(st.dir)
	}
	return st
}

func (st *importStore) get(id string) (*importSession, bool) {
	st.mu.Lock()
	defer st.mu.Unlock()
	sess, ok := st.s[id]
	return sess, ok
}

func (st *importStore) pruneExpired(now time.Time) {
	var expired []*importSession
	st.mu.Lock()
	for id, sess := range st.s {
		if now.Sub(time.Unix(0, sess.used.Load())) > importSessionTTL {
			delete(st.s, id)
			expired = append(expired, sess)
		}
	}
	st.mu.Unlock()
	for _, sess := range expired {
		sess.mu.Lock()
		sess.gone.Store(true)
		_ = os.RemoveAll(sess.dir)
		sess.mu.Unlock()
	}
}

func (st *importStore) remove(id string) {
	st.mu.Lock()
	delete(st.s, id)
	st.mu.Unlock()
}

func importGone(c *gin.Context) {
	c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"error": "import session not found", "code": "importGone"})
}

func badImport(c *gin.Context, why string) {
	c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": why, "code": "badRequest"})
}

func importFail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, errImportGone):
		importGone(c)
	case diskCode(err) != "":
		c.AbortWithStatusJSON(http.StatusInsufficientStorage, gin.H{"error": "not enough disk space", "code": diskCode(err)})
	default:
		fail(c, err)
	}
}

func (s *Server) importCreate(c *gin.Context) {
	// how much will be uploaded, to refuse it before it is sent; may be left out
	var body struct {
		Bytes int64 `json:"bytes"`
	}
	if c.Request.ContentLength != 0 {
		if err := c.ShouldBindJSON(&body); err != nil {
			badImport(c, "bad request")
			return
		}
	}
	now := time.Now()
	s.imports.pruneExpired(now)

	b := make([]byte, 16)
	_, _ = rand.Read(b)
	id := hex.EncodeToString(b)

	dir := filepath.Join(s.imports.dir, id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		importFail(c, err)
		return
	}
	if err := s.imports.room(dir, body.Bytes); err != nil {
		_ = os.Remove(dir)
		importFail(c, err)
		return
	}

	ctx, cancel := context.WithCancel(context.Background())
	sess := &importSession{
		id:       id,
		dir:      dir,
		ctx:      ctx,
		cancel:   cancel,
		tagCache: map[string]cachedAudio{},
		keys:     map[string]string{},
	}
	sess.used.Store(now.UnixNano())
	s.imports.mu.Lock()
	s.imports.s[id] = sess
	s.imports.mu.Unlock()
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (s *Server) importUpload(c *gin.Context) {
	sess, ok := s.imports.get(c.Param("id"))
	if !ok {
		importGone(c)
		return
	}
	sess.mu.RLock()
	defer sess.mu.RUnlock()
	if sess.gone.Load() {
		importGone(c)
		return
	}
	sess.used.Store(time.Now().UnixNano())

	rel, valid := cleanUploadPath(c.Query("path"))
	if !valid {
		badImport(c, "bad path")
		return
	}
	dst := filepath.Join(sess.dir, filepath.FromSlash(rel))
	dstDir := filepath.Dir(dst)
	if err := s.imports.room(sess.dir, c.Request.ContentLength); err != nil {
		importFail(c, err)
		return
	}

	tmp, err := createUploadTemp(dstDir)
	if err != nil {
		if isDiskFull(err) {
			importFail(c, err)
			return
		}
		if errors.Is(err, syscall.ENOTDIR) || errors.Is(err, fs.ErrExist) {
			badImport(c, "bad path")
			return
		}
		fail(c, err)
		return
	}
	tmpName := tmp.Name()
	done := false
	defer func() {
		if !done {
			_ = tmp.Close()
			_ = os.Remove(tmpName)
			pruneEmptyUnder(sess.dir, dstDir)
		}
	}()

	n, err := io.Copy(&roomWriter{Writer: tmp, room: func(need int64) error { return s.imports.room(sess.dir, need) }}, c.Request.Body)
	if err != nil {
		if diskCode(err) != "" {
			importFail(c, err)
			return
		}
		badImport(c, "upload incomplete")
		return
	}
	if c.Request.Context().Err() != nil || (c.Request.ContentLength >= 0 && n != c.Request.ContentLength) {
		badImport(c, "upload incomplete")
		return
	}
	if err := tmp.Close(); err != nil {
		importFail(c, err)
		return
	}
	if err := os.Rename(tmpName, dst); err != nil {
		if isDiskFull(err) {
			importFail(c, err)
			return
		}
		badImport(c, "bad path")
		return
	}
	done = true
	c.Status(http.StatusNoContent)
}

func createUploadTemp(dir string) (*os.File, error) {
	for range 2 {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, err
		}
		f, err := os.CreateTemp(dir, importTmpPrefix+"*")
		if err == nil {
			return f, nil
		}
		// a parallel failed upload may have just pruned the empty folder
		if !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		}
	}
	return os.CreateTemp(dir, importTmpPrefix+"*")
}

func cleanUploadPath(raw string) (string, bool) {
	if raw == "" || strings.ContainsRune(raw, 0) {
		return "", false
	}
	p := strings.ReplaceAll(raw, "\\", "/")
	if strings.HasPrefix(p, "/") || strings.HasSuffix(p, "/") {
		return "", false
	}
	if len(p) >= 2 && isASCIIAlpha(p[0]) && p[1] == ':' {
		return "", false
	}
	parts := strings.Split(p, "/")
	for i, part := range parts {
		if part == "" || part == "." || part == ".." {
			return "", false
		}
		if strings.HasPrefix(part, importTmpPrefix) {
			return "", false
		}
		parts[i] = safename.Existing(part)
	}
	return strings.Join(parts, "/"), true
}

func isASCIIAlpha(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

func pruneEmptyUnder(root, dir string) {
	for dir != root && strings.HasPrefix(dir, root+string(filepath.Separator)) {
		if os.Remove(dir) != nil {
			return
		}
		dir = filepath.Dir(dir)
	}
}

func (s *Server) importDelete(c *gin.Context) {
	sess, ok := s.imports.get(c.Param("id"))
	if !ok {
		importGone(c)
		return
	}
	sess.cancel()
	sess.mu.Lock()
	defer sess.mu.Unlock()
	s.imports.remove(sess.id)
	if sess.gone.Load() {
		importGone(c)
		return
	}
	sess.gone.Store(true)
	_ = os.RemoveAll(sess.dir)
	c.Status(http.StatusNoContent)
}

// importJob is work on the files that may take minutes. It goes on in the
// background and the client asks again and again, since a proxy in front of
// Liner would not wait for one answer that long.
type importJob struct {
	done   chan struct{} // closed when answer and err are there
	answer any
	err    error
	// how far it is, when that is known
	files, total atomic.Int64
}

var (
	errImportGone = errors.New("import session not found")
	// importPatience is how long one request waits for the job to end
	importPatience = time.Second
)

func (s *Server) startImportJob(c *gin.Context, do func(*importSession, *importJob) (any, error)) {
	sess, ok := s.imports.get(c.Param("id"))
	if !ok || sess.gone.Load() {
		importGone(c)
		return
	}
	j := &importJob{done: make(chan struct{})}
	sess.job.Store(j)
	go func() {
		defer close(j.done)
		sess.mu.Lock()
		defer sess.mu.Unlock()
		if sess.gone.Load() {
			j.err = errImportGone
			return
		}
		sess.used.Store(time.Now().UnixNano())
		j.answer, j.err = do(sess, j)
	}()
	answerImportJob(c, j)
}

func answerImportJob(c *gin.Context, j *importJob) {
	select {
	case <-j.done:
		if j.err != nil {
			importFail(c, j.err)
			return
		}
		c.JSON(http.StatusOK, j.answer)
	case <-time.After(importPatience):
		c.JSON(http.StatusOK, gin.H{"running": true, "done": j.files.Load(), "total": j.total.Load()})
	case <-c.Request.Context().Done():
	}
}

// importJobState answers for the job started last, also after the import is over.
func (s *Server) importJobState(c *gin.Context) {
	sess, ok := s.imports.get(c.Param("id"))
	if !ok || sess.job.Load() == nil {
		importGone(c)
		return
	}
	answerImportJob(c, sess.job.Load())
}

func (s *Server) importPlan(c *gin.Context) {
	s.startImportJob(c, func(sess *importSession, _ *importJob) (any, error) {
		return s.buildImportPlan(sess.ctx, sess)
	})
}

func (s *Server) importApply(c *gin.Context) {
	var body importChoice
	if err := c.ShouldBindJSON(&body); err != nil {
		badImport(c, "bad request")
		return
	}
	user := session(c).Username
	s.startImportJob(c, func(sess *importSession, j *importJob) (any, error) {
		return s.applyImport(sess, j, body, user)
	})
}

type importChoice struct {
	Tidy   bool     `json:"tidy"`
	Albums []string `json:"albums"`
}

func (s *Server) applyImport(sess *importSession, j *importJob, body importChoice, user string) (any, error) {
	if sess.plan == nil {
		if _, err := s.buildImportPlan(sess.ctx, sess); err != nil {
			return nil, err
		}
	}

	selected := map[string]bool{}
	for _, k := range body.Albums {
		selected[k] = true
		if al := sess.plan.albums[k]; al != nil {
			j.total.Add(int64(len(al.files)))
		}
	}

	copiedAlbums, copiedFiles, skipped := 0, 0, 0
	taken := false // an export's liner.json waits for the scan
	errs := []tagFileError{}
	stopped := false

	for _, key := range sess.plan.order {
		if !selected[key] || stopped {
			continue
		}
		al := sess.plan.albums[key]
		targetDir := al.view.Folder.Plain
		if body.Tidy {
			targetDir = al.view.Folder.Tidy
		}
		albumCopied := 0
		var packs []string
		for _, f := range al.files {
			dst := path.Join(targetDir, f.sub)
			src := filepath.Join(sess.dir, filepath.FromSlash(f.rel))
			pack := isPackDoc(path.Base(f.rel)) && readPackFile(src) != nil
			err := s.addMusic(dst, src, f.size)
			j.files.Add(1)
			if err == nil {
				// with both folders on one disk there may not be room for everything twice
				_ = os.Remove(src)
				copiedFiles++
				albumCopied++
				if pack {
					packs = append(packs, dst)
				}
				continue
			}
			if errors.Is(err, tagfile.ErrExists) {
				skipped++
				continue
			}
			if code := diskCode(err); code != "" {
				errs = append(errs, tagFileError{Path: dst, Error: err.Error(), Code: code})
				stopped = true
				break
			}
			errs = append(errs, tagFileError{Path: dst, Error: err.Error(), Code: tagFileCode(err)})
		}
		// only now that its songs and pictures are there
		for _, p := range packs {
			if err := s.db.Create(&store.PendingPack{Path: p, CreatedBy: user}).Error; err != nil {
				log.Printf("import %s: %v", p, err)
				errs = append(errs, tagFileError{Path: p, Error: err.Error()})
			}
			taken = true
		}
		if albumCopied > 0 {
			copiedAlbums++
		}
	}

	sess.finish()

	if copiedFiles > 0 {
		go s.scanImported(taken)
	}
	return gin.H{
		"albums":  copiedAlbums,
		"files":   copiedFiles,
		"skipped": skipped,
		"errors":  errs,
	}, nil
}

// finish clears the files away. The session stays in the list, for the client
// to ask how it went.
func (sess *importSession) finish() {
	sess.gone.Store(true)
	sess.plan, sess.tagCache = nil, nil
	_ = os.RemoveAll(sess.dir)
}

// scanImported has Navidrome read what was imported. With follow, the library is
// read as soon as that is done, not when WatchLibrary looks next, so that
// Liner's data comes back soon after the album shows.
func (s *Server) scanImported(follow bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	cr := s.creds()
	var before *subsonic.ScanStatus
	if follow && cr.User != "" {
		before, _ = s.scanStatus(ctx, cr)
	}
	s.rescanNavidrome()
	if before == nil {
		return
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(2 * time.Second):
		}
		if now, err := s.scanStatus(ctx, cr); err == nil && !now.Scanning && now.LastScan != before.LastScan {
			s.wakeLibrary()
			return
		}
	}
}

// --- planning ---

type stageFile struct {
	rel     string
	dir     string
	name    string
	size    int64
	modTime time.Time
}

type stageSong struct {
	stageFile
	tags   map[string][]string
	length float64 // seconds; 0 = unknown
}

type albumGroup struct {
	sig       string
	untagged  bool
	commonDir string
	songs     []stageSong
	files     []plannedFile
	title     string
	artist    string
	year      int
	tidy      string
	plain     string
}

// staged is what was uploaded, zips unpacked.
type staged struct {
	audio, companions []stageFile
	problems          []importProblem
	ignored           int
}

type fileKind int

const (
	kindOther fileKind = iota
	kindAudio
	kindCompanion
	kindArchive
)

// kindOf says from its name what a file is to an import.
func kindOf(name string) fileKind {
	ext := strings.ToLower(path.Ext(name))
	switch {
	case tagfile.IsAudio(name):
		return kindAudio
	case archiveExts[ext]:
		return kindArchive
	case !strings.HasPrefix(name, ".") && companionExts[ext], isPackDoc(name):
		return kindCompanion
	}
	return kindOther
}

func (s *Server) stagedFiles(ctx context.Context, sess *importSession) (st staged, err error) {
	if !sess.unpacked {
		if err := s.unpackSessionZips(ctx, sess); err != nil {
			return st, err
		}
		sess.unpacked = true
	}

	st.problems = append([]importProblem{}, sess.zipProblems...)
	st.ignored = sess.zipIgnored

	err = filepath.WalkDir(sess.dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if p == sess.dir {
			return nil
		}
		if strings.HasPrefix(d.Name(), importTmpPrefix) {
			return nil
		}
		if d.IsDir() {
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		relPath, err := filepath.Rel(sess.dir, p)
		if err != nil {
			return nil
		}
		rel := filepath.ToSlash(relPath)
		dir := path.Dir(rel)
		if dir == "." {
			dir = ""
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		name := d.Name()
		sf := stageFile{rel: rel, dir: dir, name: name, size: info.Size(), modTime: info.ModTime()}

		switch kindOf(name) {
		case kindAudio:
			st.audio = append(st.audio, sf)
		case kindArchive:
			st.problems = append(st.problems, importProblem{Name: rel, Code: "archive"})
		case kindCompanion:
			st.companions = append(st.companions, sf)
		default:
			st.ignored++
		}
		return nil
	})
	if err != nil {
		return st, err
	}

	sort.Slice(st.audio, func(i, j int) bool { return st.audio[i].rel < st.audio[j].rel })
	sort.Slice(st.companions, func(i, j int) bool { return st.companions[i].rel < st.companions[j].rel })
	sort.Slice(st.problems, func(i, j int) bool { return st.problems[i].Name < st.problems[j].Name })
	return st, nil
}

func (s *Server) buildImportPlan(ctx context.Context, sess *importSession) (*importPlanResponse, error) {
	st, err := s.stagedFiles(ctx, sess)
	if err != nil {
		return nil, err
	}
	ignored, problems := st.ignored, st.problems

	songs, err := readStagedAudio(ctx, sess, st.audio)
	if err != nil {
		return nil, err
	}

	groups := groupSongs(songs)
	for _, g := range groups {
		fillGroupMeta(g)
	}

	sort.Slice(groups, func(i, j int) bool {
		a, b := groups[i], groups[j]
		if la, lb := strings.ToLower(a.artist), strings.ToLower(b.artist); la != lb {
			return la < lb
		}
		if a.year != b.year {
			return a.year < b.year
		}
		if la, lb := strings.ToLower(a.title), strings.ToLower(b.title); la != lb {
			return la < lb
		}
		if a.commonDir != b.commonDir {
			return a.commonDir < b.commonDir
		}
		return a.songs[0].rel < b.songs[0].rel
	})

	takenTidy := map[string]bool{}
	for _, g := range groups {
		tidy := albumFolderName(g.title, g.year)
		if a := strings.TrimSpace(g.artist); a != "" {
			tidy = fileNamePart(a) + "/" + tidy
		}
		base := tidy
		for n := 2; takenTidy[strings.ToLower(tidy)]; n++ {
			tidy = fmt.Sprintf("%s (%d)", base, n)
		}
		takenTidy[strings.ToLower(tidy)] = true
		g.tidy = tidy

		if g.commonDir != "" {
			g.plain = g.commonDir
		} else {
			g.plain = fileNamePart(g.title)
		}
	}

	ignored += attachCompanions(groups, st.companions)

	known := s.knownAlbums(ctx)

	state := &importPlanState{
		albums: make(map[string]*plannedAlbum, len(groups)),
		order:  make([]string, 0, len(groups)),
	}
	out := &importPlanResponse{
		Albums:   make([]importAlbum, 0, len(groups)),
		Ignored:  ignored,
		Problems: problems,
	}

	for _, g := range groups {
		key, ok := sess.keys[g.sig]
		if !ok {
			key = strconv.Itoa(sess.nextKey)
			sess.nextKey++
			sess.keys[g.sig] = key
		}
		var totalBytes int64
		var there importThere
		liner := false
		for _, f := range g.files {
			liner = liner || isPackDoc(path.Base(f.rel)) && readPackFile(filepath.Join(sess.dir, filepath.FromSlash(f.rel))) != nil
			totalBytes += f.size
			if s.tags.lib.Exists(path.Join(g.tidy, f.sub)) {
				there.Tidy++
			}
			if s.tags.lib.Exists(path.Join(g.plain, f.sub)) {
				there.Plain++
			}
		}
		view := importAlbum{
			Key:      key,
			Title:    g.title,
			Artist:   g.artist,
			Year:     g.year,
			Songs:    len(g.songs),
			Files:    len(g.files),
			Bytes:    totalBytes,
			Folder:   importFolder{Tidy: g.tidy, Plain: g.plain},
			There:    there,
			Known:    known[knownAlbumKey{normKey(g.title), normKey(g.artist)}],
			Untagged: g.untagged,
			Liner:    liner,
		}
		out.Albums = append(out.Albums, view)
		state.order = append(state.order, key)
		state.albums[key] = &plannedAlbum{view: view, files: g.files}
	}
	sess.plan = state
	return out, nil
}

func (s *Server) unpackSessionZips(ctx context.Context, sess *importSession) error {
	var zips []string
	err := filepath.WalkDir(sess.dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if strings.HasPrefix(d.Name(), importTmpPrefix) {
			return nil
		}
		if strings.EqualFold(path.Ext(d.Name()), ".zip") {
			rel, err := filepath.Rel(sess.dir, p)
			if err == nil {
				zips = append(zips, filepath.ToSlash(rel))
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	sort.Strings(zips)

	for _, rel := range zips {
		if err := ctx.Err(); err != nil {
			return err
		}
		full := filepath.Join(sess.dir, filepath.FromSlash(rel))
		base := strings.TrimSuffix(rel, path.Ext(rel))
		if path.Base(base) == "" || path.Base(base) == "." {
			dir := path.Dir(rel)
			if dir == "." {
				base = "archive"
			} else {
				base = dir + "/archive"
			}
		}
		target := filepath.Join(sess.dir, filepath.FromSlash(base))
		for n := 2; ; n++ {
			if _, err := os.Lstat(target); errors.Is(err, fs.ErrNotExist) {
				break
			}
			target = filepath.Join(sess.dir, filepath.FromSlash(fmt.Sprintf("%s (%d)", base, n)))
		}
		got, err := unzip.Extract(ctx, full, target, unzip.Limits{
			Files: maxUnpackedFiles - sess.zipFiles,
			Bytes: maxUnpacked - sess.zipBytes,
			Keep: func(name string) bool {
				k := kindOf(name)
				return k == kindAudio || k == kindCompanion
			},
			Room: func(need int64) error { return s.imports.room(sess.dir, need) },
		})
		if err == nil {
			_ = os.Remove(full)
			sess.zipBytes += got.Bytes
			sess.zipFiles += got.Files
			for _, name := range got.Left {
				if kindOf(path.Base(name)) == kindArchive {
					sess.zipProblems = append(sess.zipProblems, importProblem{Name: base + "/" + name, Code: "archive"})
				} else {
					sess.zipIgnored++
				}
			}
			unwrap(target)
			continue
		}
		switch {
		case errors.Is(err, unzip.ErrEncrypted):
			sess.zipProblems = append(sess.zipProblems, importProblem{Name: rel, Code: "encrypted"})
			_ = os.Remove(full)
		case errors.Is(err, unzip.ErrTooLarge):
			sess.zipProblems = append(sess.zipProblems, importProblem{Name: rel, Code: "tooLarge"})
			_ = os.Remove(full)
		case errors.Is(err, unzip.ErrBroken):
			sess.zipProblems = append(sess.zipProblems, importProblem{Name: rel, Code: "broken"})
			_ = os.Remove(full)
		default:
			return err
		}
	}
	return nil
}

// unwrap leaves out the folder made for a zip when all of it is in one folder already.
func unwrap(dir string) {
	in, err := os.ReadDir(dir)
	if err != nil || len(in) != 1 || !in[0].IsDir() {
		return
	}
	tmp := filepath.Join(filepath.Dir(dir), importTmpPrefix+filepath.Base(dir))
	if os.Rename(dir, tmp) != nil {
		return
	}
	to := filepath.Join(filepath.Dir(dir), in[0].Name())
	if _, err := os.Lstat(to); err == nil {
		_ = os.Rename(tmp, dir)
		return
	}
	if os.Rename(filepath.Join(tmp, in[0].Name()), to) == nil {
		_ = os.Remove(tmp)
	}
}

func readStagedAudio(ctx context.Context, sess *importSession, files []stageFile) ([]stageSong, error) {
	if len(files) == 0 {
		return nil, nil
	}
	lib, err := tagfile.New(sess.dir)
	if err != nil {
		return nil, err
	}
	songs := make([]stageSong, len(files))
	var toRead []int
	for i, f := range files {
		songs[i].stageFile = f
		if c, ok := sess.tagCache[f.rel]; ok && c.size == f.size && c.modTime.Equal(f.modTime) {
			songs[i].tags, songs[i].length = c.tags, c.length
		} else {
			toRead = append(toRead, i)
		}
	}

	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
loop:
	for _, idx := range toRead {
		select {
		case <-ctx.Done():
			break loop
		case sem <- struct{}{}:
		}
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			defer func() { <-sem }()
			if ctx.Err() != nil {
				return
			}
			tf, _ := lib.Read(files[i].rel)
			songs[i].tags, songs[i].length = tf.Tags, tf.Duration
		}(idx)
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	for _, idx := range toRead {
		f := files[idx]
		sess.tagCache[f.rel] = cachedAudio{size: f.size, modTime: f.modTime, tags: songs[idx].tags, length: songs[idx].length}
	}
	return songs, nil
}

// groupSongs clusters audio files into albums in near-linear time.
func groupSongs(songs []stageSong) []*albumGroup {
	type tagKey struct{ album, albumArtist string }
	tagged := map[tagKey][]stageSong{}
	var taggedKeys []tagKey
	untagged := map[string][]stageSong{}
	var untaggedDirs []string

	for _, so := range songs {
		al := strings.TrimSpace(firstTag(so.tags, "ALBUM"))
		if al == "" {
			if _, ok := untagged[so.dir]; !ok {
				untaggedDirs = append(untaggedDirs, so.dir)
			}
			untagged[so.dir] = append(untagged[so.dir], so)
			continue
		}
		aa := strings.TrimSpace(firstTag(so.tags, "ALBUMARTIST"))
		k := tagKey{strings.ToLower(al), strings.ToLower(aa)}
		if _, ok := tagged[k]; !ok {
			taggedKeys = append(taggedKeys, k)
		}
		tagged[k] = append(tagged[k], so)
	}

	var groups []*albumGroup
	for _, k := range taggedKeys {
		for _, comp := range splitTaggedByFolder(tagged[k]) {
			common := commonFolder(comp)
			groups = append(groups, &albumGroup{
				sig:       "t\x00" + common + "\x00" + k.album + "\x00" + k.albumArtist,
				commonDir: common,
				songs:     comp,
			})
		}
	}
	for _, dir := range untaggedDirs {
		comp := untagged[dir]
		groups = append(groups, &albumGroup{
			sig:       "u\x00" + dir,
			untagged:  true,
			commonDir: dir,
			songs:     comp,
		})
	}
	return groups
}

// splitTaggedByFolder keeps songs with equal album tags together when their
// folders are the same or one contains the other, and discs beside each other.
// It uses union-find, so that 20000 files stay O(N * depth).
func splitTaggedByFolder(songs []stageSong) [][]stageSong {
	dirIdx := map[string]int{}
	var dirs []string
	for _, so := range songs {
		if _, ok := dirIdx[so.dir]; !ok {
			dirIdx[so.dir] = len(dirs)
			dirs = append(dirs, so.dir)
		}
	}
	if len(dirs) == 1 {
		return [][]stageSong{songs}
	}

	parent := make([]int, len(dirs))
	for i := range parent {
		parent[i] = i
	}
	var find func(int) int
	find = func(x int) int {
		for parent[x] != x {
			parent[x] = parent[parent[x]]
			x = parent[x]
		}
		return x
	}
	union := func(a, b int) {
		ra, rb := find(a), find(b)
		if ra != rb {
			parent[rb] = ra
		}
	}

	for i, d := range dirs {
		if d == "" {
			continue
		}
		for anc := parentDir(d); anc != ""; anc = parentDir(anc) {
			if j, ok := dirIdx[anc]; ok {
				union(i, j)
				break
			}
		}
	}

	byRoot := map[int][]stageSong{}
	var roots []int
	for _, so := range songs {
		r := find(dirIdx[so.dir])
		if _, ok := byRoot[r]; !ok {
			roots = append(roots, r)
		}
		byRoot[r] = append(byRoot[r], so)
	}
	parts := make([][]stageSong, 0, len(roots))
	for _, r := range roots {
		parts = append(parts, byRoot[r])
	}
	return joinDiscs(parts)
}

// joinDiscs puts folders beside each other together when no track is in both:
// they are the discs of one album. The same tracks twice are two copies of it,
// say one in FLAC and one in MP3.
func joinDiscs(parts [][]stageSong) [][]stageSong {
	type half struct {
		songs  []stageSong
		tracks map[string]bool
	}
	beside := map[string][]*half{}
	var order []*half
next:
	for _, songs := range parts {
		tracks := make(map[string]bool, len(songs))
		for _, so := range songs {
			tracks[trackKey(so)] = true
		}
		up := parentDir(commonFolder(songs))
		for _, h := range beside[up] {
			if disjoint(h.tracks, tracks) {
				h.songs = append(h.songs, songs...)
				maps.Copy(h.tracks, tracks)
				continue next
			}
		}
		h := &half{songs, tracks}
		order = append(order, h)
		// an album has only so many copies; nobody waits for thousands to be compared
		if len(beside[up]) < 20 {
			beside[up] = append(beside[up], h)
		}
	}
	out := make([][]stageSong, len(order))
	for i, h := range order {
		out[i] = h.songs
	}
	return out
}

func disjoint(a, b map[string]bool) bool {
	for k := range b {
		if a[k] {
			return false
		}
	}
	return true
}

// trackKey tells the songs of an album apart: by disc, from the tag or the
// folder's name, and track, or by the file's name without one.
func trackKey(so stageSong) string {
	disc := numberTag(so.tags, "DISCNUMBER")
	if disc == "" {
		if n, _ := subsonic.FolderDisc("/import/" + so.rel); n > 0 {
			disc = strconv.Itoa(n)
		}
	}
	track := numberTag(so.tags, "TRACKNUMBER")
	if track == "" {
		track = strings.ToLower(strings.TrimSuffix(so.name, path.Ext(so.name)))
	}
	return disc + "/" + track
}

// numberTag is 3 for "03" and "3/12".
func numberTag(tags map[string][]string, key string) string {
	v, _, _ := strings.Cut(firstTag(tags, key), "/")
	n, err := strconv.Atoi(strings.TrimSpace(v))
	if err != nil {
		return ""
	}
	return strconv.Itoa(n)
}

func parentDir(d string) string {
	if d == "" {
		return ""
	}
	p := path.Dir(d)
	if p == "." {
		return ""
	}
	return p
}

func commonFolder(songs []stageSong) string {
	var common []string
	for i, so := range songs {
		var parts []string
		if so.dir != "" {
			parts = strings.Split(so.dir, "/")
		}
		if i == 0 {
			common = parts
			continue
		}
		n := 0
		for n < len(common) && n < len(parts) && common[n] == parts[n] {
			n++
		}
		common = common[:n]
	}
	return strings.Join(common, "/")
}

func fillGroupMeta(g *albumGroup) {
	if g.untagged {
		if g.commonDir != "" {
			g.title = path.Base(g.commonDir)
		} else {
			g.title = "Untitled"
		}
	} else {
		g.title = strings.TrimSpace(firstTag(g.songs[0].tags, "ALBUM"))
	}

	g.artist = groupArtist(g.songs)
	g.year = groupYear(g.songs)

	g.files = make([]plannedFile, 0, len(g.songs))
	for _, so := range g.songs {
		g.files = append(g.files, plannedFile{
			rel:  so.rel,
			sub:  relBelow(so.rel, g.commonDir),
			size: so.size,
		})
	}
}

func groupArtist(songs []stageSong) string {
	if aa := sharedTag(songs, "ALBUMARTIST"); aa != "" {
		return aa
	}
	if a := sharedTag(songs, "ARTIST"); a != "" {
		return a
	}
	return "Various Artists"
}

func sharedTag(songs []stageSong, key string) string {
	want := ""
	wantLow := ""
	for i, so := range songs {
		v := strings.TrimSpace(firstTag(so.tags, key))
		if v == "" {
			return ""
		}
		low := strings.ToLower(v)
		if i == 0 {
			want, wantLow = v, low
			continue
		}
		if low != wantLow {
			return ""
		}
	}
	return want
}

func groupYear(songs []stageSong) int {
	if y := frequentYear(songs, "ORIGINALDATE", "ORIGINALYEAR"); y > 0 {
		return y
	}
	return frequentYear(songs, "DATE", "YEAR")
}

func frequentYear(songs []stageSong, keys ...string) int {
	counts := map[int]int{}
	bestY, bestN := 0, 0
	for _, so := range songs {
		y := parseYear(firstTag(so.tags, keys...))
		if y == 0 {
			continue
		}
		counts[y]++
		if n := counts[y]; n > bestN || (n == bestN && y < bestY) {
			bestY, bestN = y, n
		}
	}
	return bestY
}

func parseYear(s string) int {
	s = strings.TrimSpace(s)
	if len(s) < 4 {
		return 0
	}
	for i := range 4 {
		if s[i] < '0' || s[i] > '9' {
			return 0
		}
	}
	y, _ := strconv.Atoi(s[:4])
	return y
}

func firstTag(tags map[string][]string, keys ...string) string {
	for _, k := range keys {
		for _, v := range tags[k] {
			if strings.TrimSpace(v) != "" {
				return v
			}
		}
	}
	return ""
}

func relBelow(rel, base string) string {
	if base == "" {
		return rel
	}
	return strings.TrimPrefix(rel, base+"/")
}

// attachCompanions assigns each companion file to the album whose common
// folder is nearest above it; returns the count of unattached companions.
func attachCompanions(groups []*albumGroup, companions []stageFile) int {
	byDir := map[string][]*albumGroup{}
	songByStem := map[string]*albumGroup{}
	for _, g := range groups {
		byDir[g.commonDir] = append(byDir[g.commonDir], g)
		for _, so := range g.songs {
			stem := strings.TrimSuffix(so.name, path.Ext(so.name))
			k := so.dir + "\x00" + strings.ToLower(stem)
			if _, exists := songByStem[k]; !exists {
				songByStem[k] = g
			}
		}
	}

	ignored := 0
	for _, cf := range companions {
		nearDir, cands := nearestAlbums(byDir, cf.dir)
		if len(cands) == 0 {
			ignored++
			continue
		}
		target := cands[0]
		if len(cands) > 1 {
			if matched := matchSongCompanion(songByStem, cf); matched != nil && matched.commonDir == nearDir {
				target = matched
			}
		}
		target.files = append(target.files, plannedFile{
			rel:  cf.rel,
			sub:  relBelow(cf.rel, target.commonDir),
			size: cf.size,
		})
	}
	return ignored
}

func nearestAlbums(byDir map[string][]*albumGroup, dir string) (string, []*albumGroup) {
	if dir == "" {
		return "", byDir[""]
	}
	for d := dir; d != ""; d = parentDir(d) {
		if cands := byDir[d]; len(cands) > 0 {
			return d, cands
		}
	}
	return "", nil
}

func matchSongCompanion(songByStem map[string]*albumGroup, cf stageFile) *albumGroup {
	low := strings.ToLower(cf.name)
	ext := path.Ext(low)
	stem := strings.TrimSuffix(low, ext)
	if g := songByStem[cf.dir+"\x00"+stem]; g != nil {
		return g
	}
	if ext == ".lrc" {
		if dot := strings.LastIndexByte(stem, '.'); dot > 0 {
			if g := songByStem[cf.dir+"\x00"+stem[:dot]]; g != nil {
				return g
			}
			// Liner's own export names AI translations "<song>.<lang>.ai.lrc"
			if strings.HasSuffix(stem, ".ai") {
				s2 := strings.TrimSuffix(stem, ".ai")
				if dot2 := strings.LastIndexByte(s2, '.'); dot2 > 0 {
					if g := songByStem[cf.dir+"\x00"+s2[:dot2]]; g != nil {
						return g
					}
				}
			}
		}
	}
	return nil
}

type knownAlbumKey struct{ title, artist string }

func (s *Server) knownAlbums(ctx context.Context) map[knownAlbumKey]bool {
	out := map[knownAlbumKey]bool{}
	if s.creds().User == "" {
		return out
	}
	kctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	list, _, _, err := s.libraryAlbums(kctx)
	if err != nil {
		if ctx.Err() == nil {
			log.Printf("import known albums: %v", err)
		}
		return out
	}
	for _, a := range list {
		out[knownAlbumKey{normKey(a.Name), normKey(a.Artist)}] = true
	}
	return out
}

func normKey(s string) string {
	return strings.ToLower(strings.TrimSpace(s))
}
