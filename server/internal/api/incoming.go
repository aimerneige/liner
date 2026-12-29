package api

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/musicbrainz"
	"liner/internal/store"
	"liner/internal/subsonic"
	"liner/internal/tagfile"
)

// An album can be looked up at MusicBrainz before there is any music of it. It
// is kept as a store.Wish and is no album of the library, since those are
// Navidrome's. Its files are uploaded like an import, each is matched with a
// track of the release, and the uploaded copies get its tags before they go
// into the music folder. Once the library has the album, it is linked to the
// release and the wish is gone.

func (s *Server) listIncoming(c *gin.Context) {
	list := []store.Wish{}
	if err := s.db.Where("awaiting = ?", true).Order("id DESC").Find(&list).Error; err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"albums": list})
}

// createIncoming answers with the one there is when the release is on a list already.
func (s *Server) createIncoming(c *gin.Context) {
	var body struct {
		ReleaseID string `json:"releaseId"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, err.Error())
		return
	}
	w, ok := s.releaseWish(c, body.ReleaseID)
	if !ok {
		return
	}
	w.Awaiting, w.CreatedBy = true, session(c).Username
	old, err := s.addWish(&w)
	if err != nil {
		fail(c, err)
		return
	}
	if old != nil {
		c.JSON(200, old)
		return
	}
	c.JSON(201, w)
}

// incoming finds a wish with its release, or answers. One of those wanted will do.
func (s *Server) incoming(c *gin.Context, id uint) (w store.Wish, r *musicbrainz.Release, ok bool) {
	if err := s.db.First(&w, "id = ? AND release_id <> ''", id).Error; err != nil {
		fail(c, err)
		return w, nil, false
	}
	if !s.releasesOn(c) {
		return w, nil, false
	}
	r, err := s.release(work(c), w.ReleaseID)
	if err != nil {
		releaseFailed(c, err)
		return w, nil, false
	}
	return w, r, true
}

func (s *Server) getIncoming(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		bad(c, "bad id")
		return
	}
	if w, r, ok := s.incoming(c, uint(id)); ok {
		c.JSON(200, gin.H{"album": w, "release": r})
	}
}

func (s *Server) deleteIncoming(c *gin.Context) {
	w, ok := s.wish(c)
	if !ok {
		return
	}
	if !w.Awaiting {
		bad(c, "this one is on the list of those wanted")
		return
	}
	if err := s.db.Delete(&w).Error; err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

// settleIncoming ends the wait of the albums that are in the library now. The
// files name their release, so their paths need not be known.
func (s *Server) settleIncoming() {
	var waiting []store.Wish
	if err := s.db.Where("uploaded_at IS NOT NULL").Find(&waiting).Error; err != nil {
		log.Printf("uploaded albums: %v", err)
		return
	}
	if len(waiting) == 0 {
		return
	}
	var albums []store.AlbumRef
	if err := s.db.Where("gone_at IS NULL AND music_brainz_id <> ''").Order("album_id").Find(&albums).Error; err != nil {
		log.Printf("uploaded albums: %v", err)
		return
	}
	byRelease := map[string]store.AlbumRef{}
	for _, a := range albums {
		id := taggedRelease(a)
		// the latest, should there be more than one
		if b, ok := byRelease[id]; !ok || a.Since != nil && (b.Since == nil || a.Since.After(*b.Since)) {
			byRelease[id] = a
		}
	}
	for _, w := range waiting {
		a, ok := byRelease[strings.ToLower(w.ReleaseID)]
		if !ok {
			continue
		}
		var copy *store.OwnedCopy
		if w.Owned {
			copy = &store.OwnedCopy{}
		}
		if err := s.fulfil(&w, a.AlbumID, w.CreatedBy, copy); err != nil {
			log.Printf("uploaded album %q: %v", w.Title, err)
		}
	}
}

// --- matching files and tracks -------------------------------------------------

// trackRef names a track of a release: "medium-track".
func trackRef(medium, no int) string { return fmt.Sprintf("%d-%d", medium, no) }

type incomingTrack struct {
	medium int
	musicbrainz.Track
}

func releaseTracks(r *musicbrainz.Release) (out []incomingTrack) {
	for _, m := range r.Media {
		for _, t := range m.Tracks {
			out = append(out, incomingTrack{m.No, t})
		}
	}
	return out
}

var (
	reTrackName  = regexp.MustCompile(`^\s*(?:(\d{1,2})\s*[-.]\s*)?(\d{1,3})(?:\s*[-._]\s*|\s+|$)`)
	reDiscFolder = regexp.MustCompile(`(?i)(?:cd|dis[ck]|碟)\s*[-_]?\s*0*(\d{1,2})`)
)

// songPlace is the disc and track number a file goes by, 0 where not known.
func songPlace(so stageSong) (disc, no int, title string) {
	atoi := func(s string) int { n, _ := strconv.Atoi(s); return n }
	stem := strings.TrimSuffix(so.name, path.Ext(so.name))
	title = stem
	if m := reTrackName.FindStringSubmatch(stem); m != nil {
		disc, no, title = atoi(m[1]), atoi(m[2]), stem[len(m[0]):]
	}
	if m := reDiscFolder.FindStringSubmatch(path.Base(so.dir)); m != nil && disc == 0 {
		disc = atoi(m[1])
	}
	if n := atoi(numberTag(so.tags, "TRACKNUMBER")); n > 0 {
		no = n
	}
	if n := atoi(numberTag(so.tags, "DISCNUMBER")); n > 0 {
		disc = n
	}
	return disc, no, title
}

const lengthSlack = 3 // seconds; masterings differ

// matchTracks finds the track each file is, "" where it cannot tell.
func matchTracks(songs []stageSong, r *musicbrainz.Release) []string {
	tracks := releaseTracks(r)
	type pair struct{ song, track, score int }
	var pairs []pair
	off := func(so stageSong, t incomingTrack) float64 {
		if so.length <= 0 || t.Length <= 0 {
			return -1
		}
		return max(so.length-t.Length, t.Length-so.length)
	}
	for i, so := range songs {
		disc, no, named := songPlace(so)
		if len(r.Media) == 1 {
			disc = r.Media[0].No
		}
		title := strings.TrimSpace(firstTag(so.tags, "TITLE"))
		for j, t := range tracks {
			score := 0
			switch {
			case title != "" && musicbrainz.SameTitle(title, t.Title):
				score = 5
				if strings.EqualFold(title, strings.TrimSpace(t.Title)) {
					score++
				}
			case named != "" && musicbrainz.SameTitle(named, t.Title):
				score = 4
				if strings.EqualFold(named, strings.TrimSpace(t.Title)) {
					score++
				}
			}
			if no == t.No && no > 0 {
				switch disc {
				case t.medium:
					score += 3
				case 0:
					score += 2
				}
			}
			if score == 0 {
				continue
			}
			switch d := off(so, t); {
			case d < 0:
			case d <= lengthSlack:
				score += 3
			case d > 15:
				score -= 2
			}
			if score >= 3 {
				pairs = append(pairs, pair{i, j, score})
			}
		}
	}
	slices.SortStableFunc(pairs, func(a, b pair) int { return cmp.Compare(b.score, a.score) })
	out := make([]string, len(songs))
	taken := make([]bool, len(tracks))
	give := func(i, j int) {
		out[i], taken[j] = trackRef(tracks[j].medium, tracks[j].No), true
	}
	for _, p := range pairs {
		if out[p.song] == "" && !taken[p.track] {
			give(p.song, p.track)
		}
	}
	// what is left goes by its length, where that leaves no choice
	left := map[int][]int{}
	wanted := map[int]int{}
	for i, so := range songs {
		if out[i] != "" {
			continue
		}
		for j, t := range tracks {
			if d := off(so, t); !taken[j] && d >= 0 && d <= lengthSlack {
				left[i] = append(left[i], j)
				wanted[j]++
			}
		}
	}
	for i, js := range left {
		if len(js) == 1 && wanted[js[0]] == 1 {
			give(i, js[0])
		}
	}
	return out
}

// --- tags ------------------------------------------------------------------------

// askedTags are those a file may keep although MusicBrainz says otherwise. The
// numbers are not among them: they follow from the track the file was matched with.
var askedTags = []string{"TITLE", "ARTIST", "ALBUM", "ALBUMARTIST", "ORIGINALDATE", "DATE"}

func incomingTags(r *musicbrainz.Release, t musicbrainz.Track) map[string]string {
	out := map[string]string{
		"TITLE": t.Title, "ARTIST": cmp.Or(t.Artist, r.Artist), "ALBUM": r.Title, "ALBUMARTIST": r.Artist, "DATE": r.Date,
	}
	if r.FirstYear > 0 {
		out["ORIGINALDATE"] = fmt.Sprintf("%04d", r.FirstYear)
	}
	for k, v := range out {
		if out[k] = strings.TrimSpace(v); out[k] == "" {
			delete(out, k)
		}
	}
	return out
}

// askedOf is what a file has of askedTags.
func askedOf(tags map[string][]string) map[string]string {
	out := map[string]string{}
	for _, k := range askedTags {
		vals := tags[k]
		if k == "ORIGINALDATE" && firstTag(tags, k) == "" {
			vals = tags["ORIGINALYEAR"]
		}
		var some []string
		for _, v := range vals {
			if v = strings.TrimSpace(v); v != "" {
				some = append(some, v)
			}
		}
		if len(some) > 0 {
			out[k] = strings.Join(some, "; ")
		}
	}
	return out
}

// incomingChanges are the tags to write into a file: what it lacks, and those
// of replace. It also returns what the file has of askedTags afterwards.
func incomingChanges(have map[string][]string, r *musicbrainz.Release, t incomingTrack, replace []string) (change map[string][]string, after map[string]string) {
	change, after = map[string][]string{}, askedOf(have)
	for k, want := range incomingTags(r, t.Track) {
		old := after[k]
		date := k == "DATE" || k == "ORIGINALDATE"
		// "2001" of "2001-05-01" only lacks the rest
		fill := old == "" || date && old != want && strings.HasPrefix(want, old)
		if !fill && (old == want || date && strings.HasPrefix(old, want) || !slices.Contains(replace, k)) {
			continue
		}
		change[k], after[k] = []string{want}, want
		switch k {
		case "ARTIST", "ALBUMARTIST":
			// they name the artists there were
			for _, x := range []string{k + "S", "MUSICBRAINZ_" + k + "ID"} {
				if old != "" && have[x] != nil {
					change[x] = nil
				}
			}
		case "DATE":
			change["RELEASEDATE"] = []string{want}
		case "ORIGINALDATE":
			if have["ORIGINALYEAR"] != nil {
				change["ORIGINALYEAR"] = []string{want[:4]}
			}
		}
	}
	change["TRACKNUMBER"] = []string{strconv.Itoa(t.No)}
	change["DISCNUMBER"] = []string{strconv.Itoa(max(t.medium, 1))}
	change["MUSICBRAINZ_ALBUMID"] = []string{r.ID}
	return change, after
}

// --- the two steps ---------------------------------------------------------------

type incomingFile struct {
	Path   string  `json:"path"`
	Length float64 `json:"length"`
	// Track is the trackRef it was matched with, "" for none.
	Track string            `json:"track"`
	Tags  map[string]string `json:"tags"`
}

func (s *Server) matchIncoming(c *gin.Context) {
	var body struct {
		Album uint `json:"album"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		badImport(c, "bad request")
		return
	}
	_, r, ok := s.incoming(c, body.Album)
	if !ok {
		return
	}
	s.startImportJob(c, func(sess *importSession, _ *importJob) (any, error) {
		st, err := s.stagedFiles(sess.ctx, sess)
		if err != nil {
			return nil, err
		}
		songs, err := readStagedAudio(sess.ctx, sess, st.audio)
		if err != nil {
			return nil, err
		}
		files := make([]incomingFile, len(songs))
		for i, ref := range matchTracks(songs, r) {
			files[i] = incomingFile{Path: songs[i].rel, Length: songs[i].length, Track: ref, Tags: askedOf(songs[i].tags)}
		}
		tracks := map[string]map[string]string{}
		for _, t := range releaseTracks(r) {
			tracks[trackRef(t.medium, t.No)] = incomingTags(r, t.Track)
		}
		return gin.H{"files": files, "tracks": tracks, "cue": hasCue(st.companions), "ignored": st.ignored, "problems": st.problems}, nil
	})
}

type incomingChoice struct {
	Album uint `json:"album"`
	// Tracks are the files to take, by path, and the trackRef of each.
	Tracks map[string]string `json:"tracks"`
	// Replace names, by path, the tags to take from MusicBrainz although the
	// file has others.
	Replace map[string][]string `json:"replace"`
	Owned   bool                `json:"owned"`
}

func (s *Server) fillIncoming(c *gin.Context) {
	var body incomingChoice
	if err := c.ShouldBindJSON(&body); err != nil {
		badImport(c, "bad request")
		return
	}
	w, r, ok := s.incoming(c, body.Album)
	if !ok {
		return
	}
	known := map[string]incomingTrack{}
	for _, t := range releaseTracks(r) {
		known[trackRef(t.medium, t.No)] = t
	}
	of := map[string]incomingTrack{}
	used := map[string]bool{}
	for file, ref := range body.Tracks {
		t, there := known[ref]
		if !there || used[ref] {
			badImport(c, "every file needs a track of its own")
			return
		}
		of[file], used[ref] = t, true
	}
	if len(of) == 0 {
		badImport(c, "no files chosen")
		return
	}
	w.Owned = body.Owned && s.settingOn(setCollection)
	s.startImportJob(c, func(sess *importSession, j *importJob) (any, error) {
		return s.placeIncoming(sess.ctx, sess, j, w, r, of, body.Replace)
	})
}

func hasCue(files []stageFile) bool {
	return slices.ContainsFunc(files, func(f stageFile) bool { return strings.EqualFold(path.Ext(f.name), ".cue") })
}

func (s *Server) placeIncoming(ctx context.Context, sess *importSession, j *importJob, w store.Wish, r *musicbrainz.Release, of map[string]incomingTrack, replace map[string][]string) (any, error) {
	st, err := s.stagedFiles(ctx, sess)
	if err != nil {
		return nil, err
	}
	songs, err := readStagedAudio(ctx, sess, st.audio)
	if err != nil {
		return nil, err
	}
	lib, err := tagfile.New(sess.dir)
	if err != nil {
		return nil, err
	}
	found := 0
	for _, so := range songs {
		if _, ok := of[so.rel]; ok {
			found++
		}
	}
	if found != len(of) {
		return nil, errImportGone
	}
	j.total.Store(int64(2 * found))

	// the tags come first: until all are written nothing is in the music folder
	after := map[string]map[string]string{}
	var first map[string]string
	for _, so := range songs {
		t, ok := of[so.rel]
		if !ok {
			continue
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		change, tags := incomingChanges(so.tags, r, t, replace[so.rel])
		if _, _, err := lib.Write(tagfile.Change{Path: so.rel, Tags: change}); err != nil {
			return nil, fmt.Errorf("%s: %w", so.name, err)
		}
		if after[so.rel] = tags; first == nil {
			first = tags
		}
		j.files.Add(1)
	}

	// named after what the files say now, as the write-back would name them
	folder := albumFolderName(cmp.Or(first["ALBUM"], r.Title), cmp.Or(parseYear(first["ORIGINALDATE"]), parseYear(first["DATE"])))
	if a := cmp.Or(first["ALBUMARTIST"], first["ARTIST"]); a != "" {
		folder = fileNamePart(a) + "/" + folder
	}

	copied, skipped := 0, 0
	errs := []tagFileError{}
	for _, f := range incomingNames(songs, st.companions, r, of, after) {
		dst := path.Join(folder, f.sub)
		err := s.addMusic(dst, filepath.Join(sess.dir, filepath.FromSlash(f.rel)), f.size)
		_, song := of[f.rel]
		if song {
			j.files.Add(1)
		}
		switch {
		case err == nil:
			if song {
				copied++
			}
		case errors.Is(err, tagfile.ErrExists):
			skipped++
		case diskCode(err) != "":
			errs = append(errs, tagFileError{Path: dst, Error: err.Error(), Code: diskCode(err)})
		default:
			errs = append(errs, tagFileError{Path: dst, Error: err.Error(), Code: tagFileCode(err)})
		}
		if diskCode(err) != "" {
			break
		}
	}
	sess.finish()
	if copied > 0 {
		now := time.Now()
		if err := s.db.Model(&w).Select("uploaded_at", "owned").Updates(store.Wish{UploadedAt: &now, Owned: w.Owned}).Error; err != nil {
			log.Printf("uploaded album %q: %v", w.Title, err)
		}
		go s.scanImported(true)
	}
	return gin.H{"files": copied, "skipped": skipped, "errors": errs}, nil
}

// lyricExts are the companions that are named after their song.
var lyricExts = map[string]bool{".lrc": true, ".txt": true, ".srt": true, ".vtt": true, ".ttml": true}

// incomingNames says where in the album's folder the files go, the songs
// first. A CUE sheet names the files as they are, so with one they keep their
// names.
func incomingNames(songs []stageSong, companions []stageFile, r *musicbrainz.Release, of map[string]incomingTrack, after map[string]map[string]string) (out []plannedFile) {
	var all []stageSong
	digits := 2
	for _, so := range songs {
		if t, ok := of[so.rel]; ok {
			all = append(all, so)
			digits = max(digits, len(strconv.Itoa(t.No)))
		}
	}
	for _, f := range companions {
		all = append(all, stageSong{stageFile: f})
	}
	base := commonFolder(all)
	keep := hasCue(companions)

	stems := map[string]string{} // path without extension -> its name in the folder, "" for a song not taken
	for _, so := range songs {
		stem := strings.TrimSuffix(so.rel, path.Ext(so.rel))
		t, ok := of[so.rel]
		if !ok {
			if _, there := stems[stem]; !there {
				stems[stem] = ""
			}
			continue
		}
		sub := relBelow(so.rel, base)
		if !keep {
			sub = trackFileName(&packTrack{Rel: so.rel, Song: subsonic.Song{Title: after[so.rel]["TITLE"], Track: t.No, DiscNumber: t.medium}}, len(r.Media) > 1, digits)
		}
		stems[stem] = strings.TrimSuffix(sub, path.Ext(sub))
		out = append(out, plannedFile{rel: so.rel, sub: sub, size: so.size})
	}
	for _, f := range companions {
		// Liner's own document names the files as they were exported
		if isPackDoc(f.name) {
			continue
		}
		sub := relBelow(f.rel, base)
		if lyricExts[strings.ToLower(path.Ext(f.name))] {
			// "song.lrc", "song.zh-CN.lrc", "song.zh-CN.ai.lrc"
			for stem := strings.TrimSuffix(f.rel, path.Ext(f.rel)); ; {
				if to, ok := stems[stem]; ok {
					if sub = ""; to != "" {
						sub = to + f.rel[len(stem):]
					}
					break
				}
				ext := path.Ext(stem)
				if ext == "" {
					break
				}
				stem = strings.TrimSuffix(stem, ext)
			}
		}
		if sub != "" {
			out = append(out, plannedFile{rel: f.rel, sub: sub, size: f.size})
		}
	}
	return out
}
