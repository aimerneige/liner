package store

import (
	"time"

	"gorm.io/gorm"
)

// Listening history. Both tables only grow: a row is written when a play or a
// look at a case ends, and kept for good. Each copies the names it was about,
// because Navidrome's ids change and albums are retagged; statistics follow an
// id to what it is now where they can (see api/stats.go) and fall back to the
// names.

// Play is one time a song was played, from when it started to when another
// took its place, the page closed or the player stopped.
type Play struct {
	// ID is made by the browser, so a play sent twice (the page closed, then
	// came back from the back-forward cache) is stored once.
	ID        string    `gorm:"primaryKey;size:40" json:"id"`
	UserKey   string    `gorm:"size:191;index:idx_play_user_time,priority:1" json:"-"`
	StartedAt time.Time `gorm:"index:idx_play_user_time,priority:2;index" json:"startedAt"`
	EndedAt   time.Time `json:"endedAt"`
	// Listened is how long the song was heard, without what was skipped by
	// seeking; Duration is the song's length.
	Listened float64 `json:"listened"`
	Duration int     `json:"duration"`
	// Counted: heard long enough to count as a play (PlayCounts);
	// Completed: heard nearly to the end (CompletedShare).
	Counted   bool `json:"counted"`
	Completed bool `json:"completed"`
	// EndReason is how the play ended: PlayEnd*.
	EndReason string `gorm:"size:16" json:"endReason"`
	// Source is where the queue was started: PlaySource*. Shuffle and Repeat
	// are the player's modes then.
	Source  string `gorm:"size:16" json:"source"`
	Shuffle bool   `json:"shuffle"`
	Repeat  string `gorm:"size:8" json:"repeat,omitempty"`
	// Vocals off: the bound accompaniment played instead of the song.
	Karaoke bool `json:"karaoke,omitempty"`

	SongID  string `gorm:"size:64;index" json:"songId"`
	AlbumID string `gorm:"size:64;index" json:"albumId"`
	// what the song was called then, as Liner showed it
	Title       string `gorm:"type:text" json:"title"`
	Artist      string `gorm:"type:text" json:"artist"`
	Artists     string `gorm:"type:text" json:"-"` // JSON list of the credited names
	Album       string `gorm:"type:text" json:"album"`
	AlbumArtist string `gorm:"type:text" json:"albumArtist"`
	Genre       string `gorm:"type:text" json:"genre,omitempty"`
	Year        int    `json:"year,omitempty"`
	DiscNo      int    `json:"discNo"`
	Track       int    `json:"track"`
	// MusicBrainzID is the recording's, when the tags have one.
	MusicBrainzID string `gorm:"size:64" json:"musicBrainzId,omitempty"`
	// Kind is the song's hand-set mark then (SongKind*), empty for a song.
	Kind string `gorm:"size:16" json:"kind,omitempty"`
	// AlbumSongs is how many songs of the album one has to hear for the whole
	// album, as Navidrome had it then: no accompaniments.
	AlbumSongs int       `json:"-"`
	CreatedAt  time.Time `json:"-"`
	UpdatedAt  time.Time `json:"-"`
}

func (Play) TableName() string { return "play_history" }

// How a play ended.
const (
	PlayEndFinished = "finished" // the song played to its end
	PlayEndSkipped  = "skipped"  // another song was picked: next, previous, from the queue
	PlayEndStopped  = "stopped"  // the queue was cleared, or the disc taken out
	PlayEndClosed   = "closed"   // the page went away
	PlayEndError    = "error"    // the file would not play
)

var PlayEnds = []string{PlayEndFinished, PlayEndSkipped, PlayEndStopped, PlayEndClosed, PlayEndError}

// Where a queue was started.
const (
	PlaySourceLibrary   = "library"   // an album card in the library
	PlaySourceAlbum     = "album"     // the album page
	PlaySourceCabinet   = "cabinet"   // a case taken out of the cabinet
	PlaySourceInspector = "inspector" // the 360° view
	PlaySourceArtist    = "artist"
	PlaySourceSearch    = "search"
	PlaySourceRestored  = "restored"
	PlaySourceStats     = "stats" // the statistics page
)

var PlaySources = []string{PlaySourceLibrary, PlaySourceAlbum, PlaySourceCabinet, PlaySourceInspector,
	PlaySourceArtist, PlaySourceSearch, PlaySourceRestored, PlaySourceStats}

// A song counts as played once heard for 30 seconds, or half of it when it is
// shorter than a minute; it is completed at 90%.
const (
	countAfter     = 30.0
	CompletedShare = 0.9
)

// PlayCounts tells whether listening this long to a song of this length is a
// play.
func PlayCounts(listened float64, duration int) bool {
	need := countAfter
	if d := float64(duration) / 2; duration > 0 && d < need {
		need = d
	}
	return listened >= need
}

// PlayCompleted tells whether the song was heard nearly to its end.
func PlayCompleted(listened float64, duration int) bool {
	return duration > 0 && listened >= CompletedShare*float64(duration)
}

// SavePlay stores a play, or brings one sent before up to date: the browser
// may send a play again when it heard more of it. A play of another user's id
// is ignored.
func SavePlay(db *gorm.DB, p *Play) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var old Play
		found := tx.Where("id = ?", p.ID).Limit(1).Find(&old)
		if found.Error != nil {
			return found.Error
		}
		if found.RowsAffected == 0 {
			return tx.Create(p).Error
		}
		if old.UserKey != p.UserKey || p.Listened < old.Listened {
			return nil
		}
		return tx.Model(&old).Select("ended_at", "listened", "counted", "completed", "end_reason", "karaoke").
			Updates(Play{EndedAt: p.EndedAt, Listened: p.Listened, Counted: p.Counted, Completed: p.Completed,
				EndReason: p.EndReason, Karaoke: p.Karaoke || old.Karaoke}).Error
	})
}

// CaseLook is one look at an album's case or booklet: taking it out of the
// cabinet, opening it, reading the booklet, turning it round in 360°.
type CaseLook struct {
	ID      string    `gorm:"primaryKey;size:40" json:"id"` // made by the browser
	UserKey string    `gorm:"size:191;index:idx_look_user_time,priority:1" json:"-"`
	At      time.Time `gorm:"index:idx_look_user_time,priority:2" json:"at"`
	AlbumID string    `gorm:"size:64;index" json:"albumId"`
	// Kind is what was done: Look*.
	Kind string `gorm:"size:16" json:"kind"`
	// Where it was done from: LookFrom*.
	From string `gorm:"size:16" json:"from"`
	// Seconds the booklet or the 360° view was open; Pages the booklet
	// pages turned.
	Seconds float64 `json:"seconds"`
	Pages   int     `json:"pages"`
	Album   string  `gorm:"type:text" json:"album"`
	Artist  string  `gorm:"type:text" json:"artist"`
}

func (CaseLook) TableName() string { return "case_looks" }

const (
	LookPull     = "pull"     // the case taken out of the cabinet
	LookOpen     = "open"     // the case opened to the disc
	LookBooklet  = "booklet"  // the booklet read
	LookInspect  = "inspect"  // the 360° view
	LookObi      = "obi"      // the obi strip slid off
	LookSlipcase = "slipcase" // the case slid out of its slipcase
)

var LookKinds = []string{LookPull, LookOpen, LookBooklet, LookInspect, LookObi, LookSlipcase}

const (
	LookFromCabinet    = "cabinet"
	LookFromInspector  = "inspector"
	LookFromAlbum      = "album"
	LookFromNowPlaying = "nowplaying"
)

var LookFroms = []string{LookFromCabinet, LookFromInspector, LookFromAlbum, LookFromNowPlaying}

// SaveLooks stores looks; one sent twice is stored once.
func SaveLooks(db *gorm.DB, looks []CaseLook) error {
	if len(looks) == 0 {
		return nil
	}
	return db.Transaction(func(tx *gorm.DB) error {
		ids := make([]string, len(looks))
		for i, l := range looks {
			ids[i] = l.ID
		}
		var have []string
		if err := tx.Model(&CaseLook{}).Where("id IN ?", ids).Pluck("id", &have).Error; err != nil {
			return err
		}
		seen := map[string]bool{}
		for _, id := range have {
			seen[id] = true
		}
		var add []CaseLook
		for _, l := range looks {
			if !seen[l.ID] {
				seen[l.ID] = true
				add = append(add, l)
			}
		}
		if len(add) == 0 {
			return nil
		}
		return tx.Create(&add).Error
	})
}

// Digest is what AI wrote about a month or a year of one person's listening.
// Writing it again replaces it.
type Digest struct {
	UserKey string `gorm:"primaryKey;size:191"`
	Period  string `gorm:"primaryKey;size:7"` // 2026-12 or 2026
	Text    string `gorm:"type:text"`
	Picks   string `gorm:"type:text"` // JSON of []DigestPick
	Model   string `gorm:"size:200"`  // empty when the reply was pasted
	// Partial: the period was not over yet
	Partial   bool `gorm:"not null;default:false"`
	CreatedAt time.Time
}

func (Digest) TableName() string { return "listening_digests" }

// DigestPick is an album the digest suggests to play. The names find it again
// when Navidrome gives it a new id.
type DigestPick struct {
	AlbumID string `json:"albumId"`
	Album   string `json:"album"`
	Artist  string `json:"artist"`
	Reason  string `json:"reason"`
}
