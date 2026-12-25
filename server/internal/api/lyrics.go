package api

import (
	"context"
	"errors"
	"fmt"
	"log"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"liner/internal/langtag"
	"liner/internal/lyrics"
	"liner/internal/store"
	"liner/internal/subsonic"
)

type LyricsView struct {
	Found    bool   `json:"found"`
	Stored   bool   `json:"stored"`
	Source   string `json:"source,omitempty"`
	SourceID string `json:"sourceId,omitempty"`
	Format   string `json:"format,omitempty"`
	Content  string `json:"content,omitempty"`
	// Translations: per language one by people and one by AI, in that order,
	// ordered by language tag.
	Translations []TranslationView `json:"translations,omitempty"`
	Romaji       string            `json:"romaji,omitempty"`
	OffsetMs     int               `json:"offsetMs"`
	Credits      string            `json:"credits,omitempty"`
	Instrumental bool              `json:"instrumental"`
	// Kind is set when the song is marked as an accompaniment or instrumental:
	// it then has no lyrics, whatever is stored or embedded.
	Kind string `json:"kind,omitempty"`
	// BorrowedFrom: an accompaniment showing the lyrics of the song it is
	// bound to; OffsetMs then already includes the link's offset.
	BorrowedFrom string `json:"borrowedFrom,omitempty"`
	UpdatedAt    string `json:"updatedAt,omitempty"`
	UpdatedBy    string `json:"updatedBy,omitempty"`
}

type TranslationView struct {
	Lang      string `json:"lang"`
	Content   string `json:"content"`
	AI        bool   `json:"ai,omitempty"`
	UpdatedAt string `json:"updatedAt,omitempty"`
	UpdatedBy string `json:"updatedBy,omitempty"`
}

func lyricView(l store.Lyric, ts []store.LyricTranslation) LyricsView {
	v := LyricsView{
		Found: true, Stored: true, Source: l.Source, SourceID: l.SourceID, Format: l.Format, Content: l.Content,
		Romaji: l.Romaji, OffsetMs: l.OffsetMs, Credits: l.Credits,
		Instrumental: l.Instrumental, UpdatedAt: l.UpdatedAt.Format(time.RFC3339), UpdatedBy: l.UpdatedBy,
	}
	for _, t := range ts {
		v.Translations = append(v.Translations, TranslationView{
			Lang: t.Lang, Content: t.Content, AI: t.AI, UpdatedAt: t.UpdatedAt.Format(time.RFC3339), UpdatedBy: t.UpdatedBy,
		})
	}
	return v
}

// storedLyrics is the song's saved lyric with its translations.
func (s *Server) storedLyrics(id string) (LyricsView, error) {
	var l store.Lyric
	if err := s.db.First(&l, "song_id = ?", id).Error; err != nil {
		return LyricsView{}, err
	}
	var ts []store.LyricTranslation
	if err := s.db.Where("song_id = ?", id).Order("lang, ai").Find(&ts).Error; err != nil {
		return LyricsView{}, err
	}
	return lyricView(l, ts), nil
}

var (
	reYRC  = regexp.MustCompile(`(?m)^\[\d+,\d+\]`)
	reELRC = regexp.MustCompile(`<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>`)
	reLRC  = regexp.MustCompile(`\[\d{1,3}:\d{1,2}`)
)

// DetectFormat guesses a lyric format from its content.
func DetectFormat(src string) string {
	head := strings.TrimSpace(src)
	if len(head) > 400 {
		head = head[:400]
	}
	switch {
	case strings.HasPrefix(head, "<?xml") || strings.HasPrefix(head, "<tt"):
		return "ttml"
	case strings.HasPrefix(head, "WEBVTT"):
		return "vtt"
	case regexp.MustCompile(`^\d+\s*\n\s*\d{1,2}:\d{2}:\d{2}[,.]\d+\s*-->`).MatchString(head):
		return "srt"
	case reYRC.MatchString(src):
		return "yrc"
	case reELRC.MatchString(src):
		return "elrc"
	case reLRC.MatchString(src):
		return "lrc"
	}
	return "text"
}

func structuredToLRC(sl subsonic.StructuredLyrics) string {
	var b strings.Builder
	for _, l := range sl.Line {
		if sl.Synced && l.Start != nil {
			ms := *l.Start
			fmt.Fprintf(&b, "[%02d:%02d.%02d]", ms/60000, (ms/1000)%60, (ms%1000)/10)
		}
		b.WriteString(l.Value)
		b.WriteByte('\n')
	}
	return strings.TrimSpace(b.String())
}

func (s *Server) getLyrics(c *gin.Context) {
	c.JSON(200, s.shownLyrics(work(c), c.Param("id")))
}

// shownLyrics are those shown while the song plays.
func (s *Server) shownLyrics(ctx context.Context, id string) LyricsView {
	// an accompaniment set to show the lyrics of the song it is bound to
	if link, ok := s.vocalLink(id); ok && link.ShowLyrics {
		if v := s.songLyrics(ctx, link.SongID); v.Found {
			// accompaniment time = song time + link offset
			v.OffsetMs -= link.OffsetMs
			v.Stored = false
			v.BorrowedFrom = link.SongID
			v.Kind = s.songKind(id)
			return v
		}
	}
	if kind := s.songKind(id); kind != "" {
		return LyricsView{Found: false, Instrumental: true, Kind: kind}
	}
	return s.songLyrics(ctx, id)
}

// songLyrics is the song's saved lyric, else the one Navidrome has.
func (s *Server) songLyrics(ctx context.Context, id string) LyricsView {
	if v, err := s.storedLyrics(id); err == nil {
		return v
	}
	v, _ := s.embeddedLyrics(ctx, id)
	return v
}

// embeddedLyrics are those Navidrome knows about (embedded tags / .lrc sidecars).
func (s *Server) embeddedLyrics(ctx context.Context, id string) (LyricsView, error) {
	if s.sub == nil {
		return LyricsView{Found: false}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	list, err := s.sub.LyricsBySongID(ctx, s.creds(), id)
	if err != nil {
		return LyricsView{Found: false}, err
	}
	if len(list) > 0 {
		best := list[0]
		for _, sl := range list {
			if sl.Synced && !best.Synced {
				best = sl
			}
		}
		content := structuredToLRC(best)
		if content != "" {
			format := "text"
			if best.Synced {
				format = "lrc"
			}
			return LyricsView{Found: true, Source: "navidrome", Format: format, Content: content, OffsetMs: best.Offset}, nil
		}
	}
	return LyricsView{Found: false}, nil
}

type translationInput struct {
	Lang    string `json:"lang"`
	Content string `json:"content"`
	AI      bool   `json:"ai"`
}

// translationKey tells a song's translations apart.
type translationKey struct {
	Lang string
	AI   bool
}

func (t translationInput) key() translationKey { return translationKey{t.Lang, t.AI} }

type lyricsInput struct {
	Format  string `json:"format"`
	Content string `json:"content"`
	// Translations replace all of the song's translations: per language at most
	// one by people and one by AI.
	Translations []translationInput `json:"translations"`
	// Translation (with TranslationLang) is a single translation, as search
	// candidates and older clients give it; without a language it is guessed.
	Translation     string `json:"translation"`
	TranslationLang string `json:"translationLang"`
	Romaji          string `json:"romaji"`
	OffsetMs        int    `json:"offsetMs"`
	Source          string `json:"source"`
	SourceID        string `json:"sourceId"`
	Credits         string `json:"credits"`
	Instrumental    bool   `json:"instrumental"`
}

var lyricFormats = map[string]bool{"lrc": true, "elrc": true, "ttml": true, "yrc": true, "srt": true, "vtt": true, "text": true}

// maxTranslations per song, which is more languages than anyone keeps.
const maxTranslations = 64

var errTranslations = fmt.Errorf("each translation needs a language tag, used at most once by people and once by AI, and %d in all", maxTranslations)

// translations validates the input's translations; empty ones are dropped.
func (in lyricsInput) translations() ([]translationInput, error) {
	list := in.Translations
	if t := strings.TrimSpace(in.Translation); t != "" {
		lang := in.TranslationLang
		if lang == "" {
			lang = langtag.Guess(t)
		}
		list = append(list, translationInput{Lang: lang, Content: t})
	}
	var out []translationInput
	seen := map[translationKey]bool{}
	for _, t := range list {
		t.Content = strings.TrimSpace(t.Content)
		if t.Content == "" {
			continue
		}
		t.Lang = langtag.Normalize(t.Lang)
		if t.Lang == "" || seen[t.key()] {
			return nil, errTranslations
		}
		seen[t.key()] = true
		out = append(out, t)
	}
	if len(out) > maxTranslations {
		return nil, errTranslations
	}
	return out, nil
}

func (in lyricsInput) size() int {
	n := len(in.Content) + len(in.Translation) + len(in.Romaji)
	for _, t := range in.Translations {
		n += len(t.Content)
	}
	return n
}

// saveLyric replaces the song's lyric and all of its translations. A
// translation saved again as it was keeps who last changed it and when.
func (s *Server) saveLyric(songID, user string, in lyricsInput) (LyricsView, error) {
	return s.writeLyric(songID, user, in, true)
}

var errLyricExists = errors.New("the song already has lyrics")

// writeLyric fails with errLyricExists rather than replace a saved lyric,
// unless overwrite is set.
func (s *Server) writeLyric(songID, user string, in lyricsInput, overwrite bool) (LyricsView, error) {
	if err := writeLyricIn(s.db, songID, user, in, overwrite); err != nil {
		return LyricsView{}, err
	}
	return s.storedLyrics(songID)
}

// writeLyricIn is writeLyric for a transaction that saves other things too.
func writeLyricIn(db *gorm.DB, songID, user string, in lyricsInput, overwrite bool) error {
	in.Content = strings.TrimSpace(in.Content)
	translations, err := in.translations()
	if err != nil {
		return err
	}
	if in.Format == "" || !lyricFormats[in.Format] {
		in.Format = DetectFormat(in.Content)
	}
	if in.Source == "" {
		in.Source = "manual"
	}
	l := store.Lyric{
		SongID: songID, Format: in.Format, Content: in.Content,
		Romaji: strings.TrimSpace(in.Romaji), OffsetMs: in.OffsetMs, Source: in.Source, SourceID: in.SourceID,
		Credits: in.Credits, Instrumental: in.Instrumental, UpdatedBy: user,
	}
	return db.Transaction(func(tx *gorm.DB) error {
		res := tx.Clauses(clause.OnConflict{UpdateAll: overwrite, DoNothing: !overwrite}).Create(&l)
		if res.Error != nil {
			return res.Error
		}
		if !overwrite && res.RowsAffected == 0 {
			return errLyricExists
		}
		var old []store.LyricTranslation
		if err := tx.Where("song_id = ?", songID).Find(&old).Error; err != nil {
			return err
		}
		kept := map[translationKey]store.LyricTranslation{}
		for _, t := range old {
			kept[translationKey{t.Lang, t.AI}] = t
		}
		if err := tx.Where("song_id = ?", songID).Delete(&store.LyricTranslation{}).Error; err != nil {
			return err
		}
		for _, t := range translations {
			row := store.LyricTranslation{SongID: songID, Lang: t.Lang, Content: t.Content, AI: t.AI, UpdatedBy: user}
			if o, ok := kept[t.key()]; ok && o.Content == t.Content {
				row = o
			}
			if err := tx.Create(&row).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Server) putLyrics(c *gin.Context) {
	var in lyricsInput
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	if kind := s.songKind(c.Param("id")); kind != "" {
		c.AbortWithStatusJSON(409, gin.H{"error": "song is marked as " + kind + "; remove the mark to add lyrics", "code": "songMarked"})
		return
	}
	if strings.TrimSpace(in.Content) == "" && !in.Instrumental {
		bad(c, "content required (or mark as instrumental)")
		return
	}
	if in.size() > 4<<20 {
		bad(c, "lyrics too large")
		return
	}
	if _, err := in.translations(); err != nil {
		bad(c, err.Error())
		return
	}
	v, err := s.saveLyric(c.Param("id"), session(c).Username, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, v)
}

// addAITranslation adds an AI translation in a language the song has none by AI
// in; one people wrote stays beside it. A slow model must never replace edits
// made while it was translating, nor an AI translation saved meanwhile. One the
// user agreed to overwrite is given in "replaces", and must still be there.
func (s *Server) addAITranslation(c *gin.Context) {
	var in struct {
		Content     string `json:"content"`
		Stored      bool   `json:"stored"`
		Translation string `json:"translation"`
		Replaces    string `json:"replaces"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || strings.TrimSpace(in.Content) == "" || strings.TrimSpace(in.Translation) == "" {
		bad(c, "content and translation required")
		return
	}
	id, lang := c.Param("id"), langtag.Normalize(c.Param("lang"))
	if lang == "" || lang == langtag.Unknown {
		bad(c, "language tag required")
		return
	}
	conflict := func() {
		c.AbortWithStatusJSON(409, gin.H{"error": "lyrics changed or already translated by AI", "code": "lyricsChanged"})
	}
	if s.songKind(id) != "" {
		conflict()
		return
	}
	v := s.songLyrics(work(c), id)
	if !v.Found || v.Instrumental || v.Stored != in.Stored || v.Content != in.Content {
		conflict()
		return
	}
	size := len(v.Content) + len(in.Translation) + len(v.Romaji)
	existing := ""
	for _, t := range v.Translations {
		if t.AI && t.Lang == lang {
			existing = t.Content
			continue
		}
		size += len(t.Content)
	}
	if existing != in.Replaces {
		conflict()
		return
	}
	if size > 4<<20 {
		bad(c, "lyrics too large")
		return
	}
	if existing == "" && len(v.Translations) >= maxTranslations {
		bad(c, errTranslations.Error())
		return
	}
	user, translation := session(c).Username, strings.TrimSpace(in.Translation)
	changed := errors.New("changed")
	err := s.db.Transaction(func(tx *gorm.DB) error {
		var res *gorm.DB
		if v.Stored {
			// the lyric must still be the one that was translated
			res = tx.Model(&store.Lyric{}).
				Where("song_id = ? AND content = ? AND instrumental = ?", id, v.Content, false).
				Update("updated_by", user)
		} else {
			// Save the embedded original with its format and offset. If someone
			// just saved a lyric of their own, keep it.
			res = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&store.Lyric{
				SongID: id, Format: v.Format, Content: v.Content, Source: v.Source, OffsetMs: v.OffsetMs, UpdatedBy: user,
			})
		}
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return changed
		}
		if existing != "" {
			res = tx.Model(&store.LyricTranslation{}).
				Where("song_id = ? AND lang = ? AND ai = ? AND content = ?", id, lang, true, existing).
				Updates(map[string]any{"content": translation, "updated_by": user})
		} else {
			res = tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&store.LyricTranslation{
				SongID: id, Lang: lang, Content: translation, AI: true, UpdatedBy: user,
			})
		}
		if res.Error == nil && res.RowsAffected == 0 {
			return changed
		}
		return res.Error
	})
	if errors.Is(err, changed) {
		conflict()
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, s.songLyrics(work(c), id))
}

// addAIRomaji adds romanization by AI to a lyric that has none, or in place of
// the one in "replaces". Like an AI translation, it never replaces what was
// saved while the model worked.
func (s *Server) addAIRomaji(c *gin.Context) {
	var in struct {
		Content  string `json:"content"`
		Stored   bool   `json:"stored"`
		Romaji   string `json:"romaji"`
		Replaces string `json:"replaces"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || strings.TrimSpace(in.Content) == "" || strings.TrimSpace(in.Romaji) == "" {
		bad(c, "content and romaji required")
		return
	}
	conflict := func() {
		c.AbortWithStatusJSON(409, gin.H{"error": "lyrics changed or already romanized", "code": "lyricsChanged"})
	}
	id := c.Param("id")
	if s.songKind(id) != "" {
		conflict()
		return
	}
	v := s.songLyrics(work(c), id)
	if !v.Found || v.Instrumental || v.Stored != in.Stored || v.Content != in.Content || v.Romaji != in.Replaces {
		conflict()
		return
	}
	size := len(v.Content) + len(in.Romaji)
	for _, t := range v.Translations {
		size += len(t.Content)
	}
	if size > 4<<20 {
		bad(c, "lyrics too large")
		return
	}
	user, romaji := session(c).Username, strings.TrimSpace(in.Romaji)
	var res *gorm.DB
	if v.Stored {
		// the lyric must still be the one that was romanized
		res = s.db.Model(&store.Lyric{}).
			Where("song_id = ? AND content = ? AND instrumental = ? AND COALESCE(romaji, '') = ?", id, v.Content, false, in.Replaces).
			Updates(map[string]any{"romaji": romaji, "updated_by": user})
	} else {
		// save the embedded original too, unless someone just saved a lyric
		res = s.db.Clauses(clause.OnConflict{DoNothing: true}).Create(&store.Lyric{
			SongID: id, Format: v.Format, Content: v.Content, Romaji: romaji, Source: v.Source, OffsetMs: v.OffsetMs, UpdatedBy: user,
		})
	}
	if res.Error != nil {
		fail(c, res.Error)
		return
	}
	if res.RowsAffected == 0 {
		conflict()
		return
	}
	c.JSON(200, s.songLyrics(work(c), id))
}

func (s *Server) deleteLyrics(c *gin.Context) {
	err := s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Delete(&store.LyricTranslation{}, "song_id = ?", c.Param("id")).Error; err != nil {
			return err
		}
		return tx.Delete(&store.Lyric{}, "song_id = ?", c.Param("id")).Error
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}

func (s *Server) searchLyrics(c *gin.Context) {
	var q lyrics.Query
	if err := c.ShouldBindQuery(&q); err != nil || strings.TrimSpace(q.Title) == "" {
		bad(c, "title required")
		return
	}
	first, ok := lyricsFirstQuery(c)
	if !ok {
		return
	}
	if first == nil {
		c.JSON(200, s.lyrics.Search(work(c), q))
		return
	}
	c.JSON(200, s.lyrics.SearchFirst(work(c), q, *first))
}

// lyricsFirstQuery reads the source to prefer this time only: "" is by score,
// nil what the settings say. It answers the request itself when not ok.
func lyricsFirstQuery(c *gin.Context) (first *string, ok bool) {
	v, chosen := c.GetQuery("first")
	if !chosen {
		return nil, true
	}
	if v == "score" {
		v = ""
	}
	if !lyrics.ValidSource(v) {
		bad(c, "unknown lyric source")
		return nil, false
	}
	return &v, true
}

func candidateInput(cand lyrics.Candidate) lyricsInput {
	content, format := cand.Synced, ""
	if content == "" {
		content, format = cand.Plain, "text"
	}
	return lyricsInput{
		Format: format, Content: content, Translation: cand.Translation, TranslationLang: cand.TranslationLang, Romaji: cand.Romaji,
		Source: cand.Provider, SourceID: cand.ID, Credits: cand.Credits, Instrumental: cand.Instrumental,
	}
}

type autoResult struct {
	SongID string  `json:"songId"`
	Title  string  `json:"title"`
	Status string  `json:"status"` // saved | exists | skipped | nomatch | error
	Source string  `json:"source,omitempty"`
	Score  float64 `json:"score,omitempty"`
	Error  string  `json:"error,omitempty"`
	// incomplete: a source did not answer, so it may have what was not found.
	incomplete bool
}

// autoOne finds and saves one song's lyrics. first is the source to prefer this
// time, nil the setting's. Overwriting with a source chosen is for changing to
// it: lyrics already from there stay, and so do all when it has no reliable
// match, or only one without times for lyrics that have them.
func (s *Server) autoOne(ctx context.Context, so subsonic.Song, user string, overwrite bool, first *string) autoResult {
	r := autoResult{SongID: so.ID, Title: so.Title}
	if s.songKind(so.ID) != "" {
		r.Status = "skipped"
		return r
	}
	var old store.Lyric
	res := s.db.Where("song_id = ?", so.ID).Limit(1).Find(&old)
	if res.Error != nil {
		log.Printf("read lyrics of song %s: %v", so.ID, res.Error)
		r.Status, r.Error = "error", "the saved lyrics could not be read"
		return r
	}
	saved := res.RowsAffected > 0
	rematch := saved && overwrite && first != nil
	if saved && !overwrite || rematch && *first != "" && old.Source == *first {
		r.Status = "exists"
		return r
	}
	oldSynced := !old.Instrumental && old.Format != "text"
	errs := map[string]string{}
	found := false
	for _, title := range s.lyricTitles(ctx, so) {
		q := lyrics.Query{Title: title, Artist: so.Artist, Album: so.Album, Duration: float64(so.Duration)}
		var res lyrics.SearchResult
		if first == nil {
			res = s.lyrics.Search(ctx, q)
		} else {
			res = s.lyrics.SearchFirst(ctx, q, *first)
		}
		found = found || len(res.Candidates) > 0
		for k, v := range res.Errors {
			errs[k] = v
		}
		for _, cand := range res.Candidates {
			if cand.Score < lyrics.Reliable {
				break
			}
			if cand.Synced == "" && cand.Plain == "" && !cand.Instrumental {
				continue
			}
			if rematch {
				if *first != "" && cand.Provider != *first || oldSynced && cand.Synced == "" {
					continue
				}
				if cand.Provider == old.Source && cand.ID == old.SourceID { // may have been edited or translated since
					r.Status = "exists"
					return r
				}
			}
			_, err := s.writeLyric(so.ID, user, candidateInput(cand), overwrite)
			if errors.Is(err, errLyricExists) { // saved by someone during the search
				r.Status = "exists"
				return r
			}
			if err != nil {
				log.Printf("save lyrics of song %s: %v", so.ID, err)
				r.Status, r.Error = "error", "the lyrics could not be saved"
				return r
			}
			r.Status, r.Source, r.Score = "saved", cand.Provider, cand.Score
			return r
		}
	}
	r.Status, r.incomplete = "nomatch", len(errs) > 0
	if rematch && errs[*first] != "" { // the source asked for did not answer
		r.Status, r.Error = "error", *first+": "+errs[*first]
	} else if !found && len(errs) > 0 {
		r.Status = "error"
		for k, v := range errs {
			r.Error = k + ": " + v
		}
	}
	return r
}

// autoLyrics finds and saves one song's lyrics. With missing=true, which Now
// Playing asks for by itself, only if the song shows none at all: lyrics in
// the file count, and so does being bound to a song as its accompaniment.
func (s *Server) autoLyrics(c *gin.Context) {
	first, ok := lyricsFirstQuery(c)
	if !ok {
		return
	}
	if c.Query("missing") == "true" {
		id, status := c.Param("id"), ""
		if _, bound := s.vocalLink(id); bound {
			status = "skipped"
		} else if v, err := s.embeddedLyrics(work(c), id); err != nil {
			fail(c, err) // it may have lyrics
			return
		} else if v.Found {
			status = "exists"
		}
		if status != "" {
			c.JSON(200, gin.H{"result": autoResult{SongID: id, Status: status}})
			return
		}
	}
	so, err := s.sub.Song(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	r := s.autoOne(work(c), *so, session(c).Username, c.Query("overwrite") == "true", first)
	if r.Status == "saved" {
		if v, err := s.storedLyrics(so.ID); err == nil {
			c.JSON(200, gin.H{"result": r, "lyrics": v})
			return
		}
	}
	c.JSON(200, gin.H{"result": r})
}

func (s *Server) autoAlbumLyrics(c *gin.Context) {
	first, ok := lyricsFirstQuery(c)
	if !ok {
		return
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return
	}
	overwrite := c.Query("overwrite") == "true"
	user := session(c).Username
	results := make([]autoResult, len(a.Song))
	sem := make(chan struct{}, 3) // be polite to upstream services
	var wg sync.WaitGroup
	for i, so := range a.Song {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			results[i] = s.autoOne(work(c), so, user, overwrite, first)
		}()
	}
	wg.Wait()
	c.JSON(200, gin.H{"results": results})
}
