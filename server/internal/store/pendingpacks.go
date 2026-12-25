package store

import "time"

// PendingPack is an album exported by Liner that was imported again. What its
// liner.json, now at Path in the music folder, knows of the album is put back
// once Navidrome has given the songs their ids.
type PendingPack struct {
	ID        uint   `gorm:"primaryKey"`
	Path      string `gorm:"type:text"`
	CreatedBy string `gorm:"size:191"`
	CreatedAt time.Time
}
