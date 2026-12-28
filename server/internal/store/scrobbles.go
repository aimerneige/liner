package store

import (
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// The services plays are sent to.
const (
	ServiceListenBrainz = "listenbrainz"
	ServiceLastFM       = "lastfm"
)

// ScrobbleAccount is a user's account at a service their plays are sent to.
type ScrobbleAccount struct {
	UserKey string `gorm:"primaryKey;size:191"` // User.Key
	Service string `gorm:"primaryKey;size:16"`
	// Name is what the service calls the account.
	Name string `gorm:"size:191"`
	// Token lets Liner send plays; it never leaves the server otherwise.
	Token string `gorm:"size:191"`
	// App is the API key the token was given to, at Last.fm: with another key
	// it is worth nothing.
	App string `gorm:"size:191"`
	// Refused: the service no longer takes the token. Plays wait for a new one.
	Refused bool `gorm:"not null;default:false"`
	// LinkedAt: only what is played after it is sent.
	LinkedAt time.Time
}

// Scrobble is a play to be sent, or one that was: that row stays for as long
// as a browser may report the play again.
type Scrobble struct {
	PlayID  string `gorm:"primaryKey;size:40"` // Play.ID
	Service string `gorm:"primaryKey;size:16"`
	UserKey string `gorm:"size:191;index"`
	// Listen is what to send, as JSON, with the names of the time it was played.
	Listen    string    `gorm:"type:text"`
	StartedAt time.Time `gorm:"index"`
	// DoneAt is when it was sent, or refused for good; nil while it waits.
	DoneAt *time.Time `gorm:"index"`
}

// QueueScrobble has a play sent, once however often it is reported.
func QueueScrobble(db *gorm.DB, s *Scrobble) error {
	return db.Clauses(clause.OnConflict{DoNothing: true}).Create(s).Error
}

// UnlinkScrobbles forgets a user's account at a service, or with service "" at all of
// them, and what still waited to be sent there.
func UnlinkScrobbles(db *gorm.DB, userKey, service string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		for _, row := range []any{&ScrobbleAccount{}, &Scrobble{}} {
			q := tx.Where("user_key = ?", userKey)
			if service != "" {
				q = q.Where("service = ?", service)
			}
			if err := q.Delete(row).Error; err != nil {
				return err
			}
		}
		return nil
	})
}
