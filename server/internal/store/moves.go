package store

import (
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
)

// FileMove is what Liner did to a song's file itself (the album write-back):
// it is now at Path, as Navidrome names it. Rewritten tags and new paths give
// the song and its album new ids in Navidrome, which the next sync of the
// library follows without guessing. A move is forgotten once followed, or
// after moveTTL.
type FileMove struct {
	SongID    string `gorm:"primaryKey;size:64"`
	AlbumID   string `gorm:"size:64"`
	Path      string `gorm:"type:text"`
	CreatedAt time.Time
}

const moveTTL = 30 * 24 * time.Hour

// PutFileMoves records where songs are now; an older move of a song is
// replaced.
func PutFileMoves(db *gorm.DB, moves []FileMove) error {
	if len(moves) == 0 {
		return nil
	}
	return db.Transaction(func(tx *gorm.DB) error {
		for part := range slices.Chunk(moves, 200) {
			if err := upsert(tx, &part); err != nil {
				return err
			}
			for _, m := range part {
				if err := tx.Model(&SongEdition{}).Where("song_id = ? AND path <> ''", m.SongID).Update("path", movePath(m.Path)).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func movePath(p string) string { return strings.ReplaceAll(p, "\\", "/") }

// followMoves links the data of moved songs, and of their albums, to the ids
// Navidrome gave them at their new paths.
func (st *linkState) followMoves() error {
	var moves []FileMove
	if err := st.tx.Find(&moves).Error; err != nil {
		return err
	}
	if len(moves) == 0 {
		return nil
	}
	at := map[string]string{} // path -> song there
	for id, so := range st.songs {
		if so.GoneAt == nil && so.Path != "" {
			at[movePath(so.Path)] = id
		}
	}
	var done []string
	type pair struct{ from, to, album string }
	var pairs []pair
	albums := map[string]map[string]bool{} // old album -> albums its songs are in now
	for _, m := range moves {
		to, found := at[movePath(m.Path)]
		switch {
		case found && to == m.SongID: // Navidrome kept the id
			done = append(done, m.SongID)
		case found && !st.songThere(m.SongID):
			pairs = append(pairs, pair{m.SongID, to, m.AlbumID})
			if albums[m.AlbumID] == nil {
				albums[m.AlbumID] = map[string]bool{}
			}
			albums[m.AlbumID][st.songs[to].AlbumID] = true
			done = append(done, m.SongID)
		case st.now.Sub(m.CreatedAt) > moveTTL:
			done = append(done, m.SongID)
		}
	}
	benign := func(err error) bool {
		return errors.Is(err, ErrLinkNotLost) || errors.Is(err, ErrLinkOccupied) || errors.Is(err, ErrLinkNoTarget) || errors.Is(err, ErrLinkSelf)
	}
	groups := map[string]uint{}
	for _, old := range slices.Sorted(maps.Keys(albums)) {
		now := albums[old]
		if len(now) != 1 || st.albumThere(old) {
			continue
		}
		to := slices.Collect(maps.Keys(now))[0]
		if to == old {
			continue
		}
		l, err := st.link(KindAlbumLink, old, to, linkOptions{auto: true})
		if err == nil {
			groups[old] = l.GroupID
		} else if !benign(err) {
			return err
		}
	}
	for _, p := range pairs {
		l, err := st.link(KindSongLink, p.from, p.to, linkOptions{auto: true, group: groups[p.album]})
		if err == nil && groups[p.album] == 0 {
			groups[p.album] = l.GroupID
		} else if err != nil && !benign(err) {
			return err
		}
	}
	for part := range slices.Chunk(done, 500) {
		if err := st.tx.Where("song_id IN ?", part).Delete(&FileMove{}).Error; err != nil {
			return err
		}
	}
	return nil
}
