package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"gorm.io/gorm"
)

// What a link moves the data of.
const (
	KindAlbumLink  = "album"
	KindSongLink   = "song"
	KindArtistLink = "artist"
)

// Relink records that data was moved from an id that is gone to another one.
// Without a ToID it records that somebody said the id is deleted for good: its
// data stays, out of the list of what is waiting for a home, until undone.
type Relink struct {
	ID uint `gorm:"primaryKey"`
	// GroupID is the first link made together with this one: an album's songs
	// go with it, and are taken back with it.
	GroupID uint   `gorm:"index"`
	Kind    string `gorm:"size:16"`
	FromID  string `gorm:"size:64;index"`
	ToID    string `gorm:"size:64;index"`
	// The names at that time, with the artist of an album or album of a song.
	FromName   string `gorm:"type:text"`
	FromDetail string `gorm:"type:text"`
	ToName     string `gorm:"type:text"`
	ToDetail   string `gorm:"type:text"`
	Undo       string // linkUndo as JSON
	CreatedAt  time.Time
	CreatedBy  string `gorm:"size:191"` // empty: made without asking
	UndoneAt   *time.Time
	UndoneBy   string `gorm:"size:191"`
}

var (
	ErrLinkKind     = errors.New("kind must be album, song or artist")
	ErrLinkNotLost  = errors.New("there is no data to link, or it is in use again")
	ErrLinkNoTarget = errors.New("Navidrome does not have the chosen target")
	ErrLinkOccupied = errors.New("the target has data of its own")
	ErrLinkSelf     = errors.New("a song cannot be its own accompaniment")
	ErrLinkLater    = errors.New("the data was linked again since; undo that first")
)

// linkUndo is what taking a link back needs: where things were, and what the
// link replaced. Replaced artwork, booklet pages and extras stay in their tables under
// keptPrefix + the link's id.
type linkUndo struct {
	Album  *AlbumRef  `json:",omitempty"`
	Song   *SongRef   `json:",omitempty"`
	Artist *ArtistRef `json:",omitempty"`

	// Took: the target took over the source's data. Otherwise there was only a
	// place in the cabinet, or other things pointing at the id.
	Took bool

	// albums: both rows as they were, and the songs that counted as its own
	From, To    *AlbumMeta `json:",omitempty"`
	Lost, Moved []string   `json:",omitempty"`
	// Boxed: the target took the source's place in a box set
	Boxed bool `json:",omitempty"`

	// songs: the target's replaced rows, and what pointed at the source
	Lyric         *Lyric             `json:",omitempty"`
	Translations  []LyricTranslation `json:",omitempty"`
	Names         []SongName         `json:",omitempty"`
	Title         *SongTitle         `json:",omitempty"` // in links made before there were Names
	Mark          *SongMark          `json:",omitempty"`
	Accompaniment *SongAccompaniment `json:",omitempty"`
	Pages         []uint             `json:",omitempty"`
	Accompanies   []string           `json:",omitempty"`
}

type linkOptions struct {
	auto    bool
	by      string
	group   uint
	replace bool // even if the target has data; it is kept for undoing
}

// Link gives the data of a lost id to one that is there. For an album, its
// lost songs are linked as well where that is beyond doubt.
func Link(db *gorm.DB, kind, from, to, by string, replace bool) error {
	return db.Transaction(func(tx *gorm.DB) error {
		st, err := loadState(tx, time.Now().UTC().Truncate(time.Millisecond))
		if err != nil {
			return err
		}
		l, err := st.link(kind, from, to, linkOptions{by: by, replace: replace})
		if err != nil {
			return err
		}
		if kind == KindAlbumLink {
			if err := st.autoLinkSongs(to, l.GroupID, by); err != nil {
				return err
			}
		}
		return st.save()
	})
}

func (st *linkState) link(kind, from, to string, o linkOptions) (Relink, error) {
	l := Relink{GroupID: o.group, Kind: kind, FromID: from, ToID: to, CreatedAt: st.now, CreatedBy: o.by}
	u := linkUndo{}
	lost, there, occupied := false, false, false
	switch kind {
	case KindAlbumLink:
		a, b := st.albums[from], st.albums[to]
		l.FromName, l.FromDetail, l.ToName, l.ToDetail = a.Name, a.Artist, b.Name, b.Artist
		u.Album, u.Took = &a, st.data.albums[from].edited()
		lost, there = slices.Contains(st.waitingAlbums(), from), st.albumThere(to)
		occupied = u.Took && st.data.albums[to].edited()
	case KindSongLink:
		a, b := st.songs[from], st.songs[to]
		l.FromName, l.FromDetail, l.ToName, l.ToDetail = a.Title, st.albums[a.AlbumID].Name, b.Title, st.albums[b.AlbumID].Name
		u.Song, u.Took = &a, st.data.songs[from].own
		lost, there = st.hasSongData(from) && !st.songThere(from), st.songThere(to)
		occupied = u.Took && st.data.songs[to].own
	case KindArtistLink:
		a, b := st.artists[from], st.artists[to]
		l.FromName, l.ToName = a.Name, b.Name
		u.Artist, u.Took = &a, true
		lost, there = st.data.artists[from] && !st.artistThere(from), st.artistThere(to)
		occupied = st.data.artists[to]
	default:
		return l, ErrLinkKind
	}
	switch {
	case !lost:
		return l, ErrLinkNotLost
	case !there:
		return l, ErrLinkNoTarget
	case occupied && !o.replace:
		return l, ErrLinkOccupied
	}
	if kind == KindSongLink {
		var n int64
		if err := st.tx.Model(&SongAccompaniment{}).Where("(song_id = ? AND accompaniment_song_id = ?) OR (song_id = ? AND accompaniment_song_id = ?)", from, to, to, from).
			Count(&n).Error; err != nil {
			return l, err
		} else if n > 0 {
			return l, ErrLinkSelf
		}
	}
	if err := st.tx.Create(&l).Error; err != nil {
		return l, err
	}
	if l.GroupID == 0 {
		l.GroupID = l.ID
	}

	var err error
	switch kind {
	case KindAlbumLink:
		err = st.moveAlbum(&l, &u)
	case KindSongLink:
		err = st.moveSong(&l, &u)
	case KindArtistLink:
		err = st.moveArtist(&l)
	}
	if err != nil {
		return l, err
	}
	raw, err := json.Marshal(u)
	if err != nil {
		return l, err
	}
	l.Undo = string(raw)
	if err := st.tx.Model(&Relink{}).Where("id = ?", l.ID).UpdateColumns(map[string]any{"group_id": l.GroupID, "undo": l.Undo}).Error; err != nil {
		return l, err
	}
	st.links = append(st.links, l)
	if u.Took || kind == KindSongLink {
		st.linked[kind]++
	}
	return l, nil
}

func (l *Relink) keptID() string { return fmt.Sprint(keptPrefix, l.ID) }

func (st *linkState) moveAlbum(l *Relink, u *linkUndo) error {
	var err error
	if u.From, err = one[AlbumMeta](st.tx, "album_id", l.FromID); err != nil {
		return err
	}
	if u.To, err = one[AlbumMeta](st.tx, "album_id", l.ToID); err != nil {
		return err
	}
	// the target's row: the source's content, in the target's place if it has one
	var row *AlbumMeta
	if keep := map[bool]*AlbumMeta{true: u.From, false: u.To}[u.Took]; keep != nil {
		c := *keep
		row = &c
	}
	for _, m := range []*AlbumMeta{u.To, u.From} {
		if m != nil && m.ShelfOrder != nil {
			if row == nil {
				row = &AlbumMeta{UpdatedAt: m.UpdatedAt, UpdatedBy: m.UpdatedBy}
			}
			row.ShelfOrder, row.ShelfFlat = m.ShelfOrder, m.ShelfFlat
			break
		}
	}
	if err := st.setMeta(l.FromID, nil); err != nil {
		return err
	}
	if err := st.setMeta(l.ToID, row); err != nil {
		return err
	}
	if u.Boxed, err = renameInBoxes(st.tx, l.FromID, l.ToID); err != nil {
		return err
	}
	if u.Took {
		for _, model := range []any{&Asset{}, &BookletPage{}, &Extra{}} {
			if err := reassign(st.tx, model, "album_id", l.ToID, l.keptID()); err != nil {
				return err
			}
			if err := reassign(st.tx, model, "album_id", l.FromID, l.ToID); err != nil {
				return err
			}
		}
	}

	from, to := st.data.albums[l.FromID], st.data.albums[l.ToID]
	if u.Took {
		from.Shelf = from.Shelf || to.Shelf
		to = from
	} else {
		to.Shelf = to.Shelf || from.Shelf
	}
	delete(st.data.albums, l.FromID)
	if to.edited() || to.Shelf {
		st.data.albums[l.ToID] = to
	}
	for id, so := range st.songs {
		if so.GoneAt != nil && so.AlbumID == l.FromID {
			so.AlbumID = l.ToID
			u.Lost = append(u.Lost, id)
		} else if so.GoneAt == nil && so.PrevAlbumID == l.FromID {
			so.PrevAlbumID, so.MovedAt = "", nil
			u.Moved = append(u.Moved, id)
		} else {
			continue
		}
		st.songs[id] = so
	}
	return nil
}

// setMeta replaces an album's row; nil removes it.
func (st *linkState) setMeta(album string, m *AlbumMeta) error {
	if err := st.tx.Delete(&AlbumMeta{}, "album_id = ?", album).Error; err != nil || m == nil {
		return err
	}
	row := *m
	row.AlbumID = album
	return st.tx.Create(&row).Error
}

func songTables() []any {
	return []any{&Lyric{}, &LyricTranslation{}, &SongName{}, &SongMark{}, &SongAccompaniment{}}
}

func (st *linkState) moveSong(l *Relink, u *linkUndo) error {
	if u.Took {
		var errs [5]error
		u.Lyric, errs[0] = one[Lyric](st.tx, "song_id", l.ToID)
		errs[4] = st.tx.Where("song_id = ?", l.ToID).Find(&u.Translations).Error
		errs[1] = st.tx.Where("song_id = ?", l.ToID).Find(&u.Names).Error
		u.Mark, errs[2] = one[SongMark](st.tx, "song_id", l.ToID)
		u.Accompaniment, errs[3] = one[SongAccompaniment](st.tx, "song_id", l.ToID)
		if err := errors.Join(errs[:]...); err != nil {
			return err
		}
		for _, model := range songTables() {
			if err := st.tx.Where("song_id = ?", l.ToID).Delete(model).Error; err != nil {
				return err
			}
			if err := reassign(st.tx, model, "song_id", l.FromID, l.ToID); err != nil {
				return err
			}
		}
	}
	if err := st.tx.Model(&BookletPage{}).Where("song_id = ? AND album_id"+notKept, l.FromID).Pluck("id", &u.Pages).Error; err != nil {
		return err
	}
	if err := st.tx.Model(&SongAccompaniment{}).Where("accompaniment_song_id = ?", l.FromID).Pluck("song_id", &u.Accompanies).Error; err != nil {
		return err
	}
	if err := st.point(u, l.FromID, l.ToID); err != nil {
		return err
	}
	from, to := st.data.songs[l.FromID], st.data.songs[l.ToID]
	if u.Took {
		from.Booklet = from.Booklet || to.Booklet
		to = from
	} else {
		to.Booklet = to.Booklet || from.Booklet
		to.Accompaniment = to.Accompaniment || from.Accompaniment
	}
	delete(st.data.songs, l.FromID)
	st.data.songs[l.ToID] = to
	return nil
}

// point turns the recorded booklet pages and accompaniment links from one song
// to another.
func (st *linkState) point(u *linkUndo, from, to string) error {
	if len(u.Pages) > 0 {
		if err := st.tx.Model(&BookletPage{}).Where("id IN ? AND song_id = ?", u.Pages, from).UpdateColumn("song_id", to).Error; err != nil {
			return err
		}
	}
	if len(u.Accompanies) > 0 {
		return st.tx.Model(&SongAccompaniment{}).Where("song_id IN ? AND accompaniment_song_id = ?", u.Accompanies, from).
			UpdateColumn("accompaniment_song_id", to).Error
	}
	return nil
}

func (st *linkState) moveArtist(l *Relink) error {
	if err := reassign(st.tx, &Asset{}, "artist_id", l.ToID, l.keptID()); err != nil {
		return err
	}
	delete(st.data.artists, l.FromID)
	st.data.artists[l.ToID] = true
	return reassign(st.tx, &Asset{}, "artist_id", l.FromID, l.ToID)
}

// Dismiss records that lost data belongs to something deleted on purpose, so
// it is no longer shown as waiting. An album takes its lost songs with it.
// Nothing is removed: the data comes back if Navidrome has the id again, and
// undoing the dismissal shows it again.
func Dismiss(db *gorm.DB, kind, id, by string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		st, err := loadState(tx, time.Now().UTC().Truncate(time.Millisecond))
		if err != nil {
			return err
		}
		lost := st.lost()
		var links []Relink
		switch kind {
		case KindAlbumLink:
			i := slices.IndexFunc(lost.Albums, func(a LostAlbum) bool { return a.ID == id })
			if i < 0 {
				return ErrLinkNotLost
			}
			a := lost.Albums[i]
			if a.Gone {
				links = append(links, Relink{Kind: kind, FromID: id, FromName: a.Name, FromDetail: a.Artist})
			}
			for _, so := range a.Songs {
				links = append(links, Relink{Kind: KindSongLink, FromID: so.ID, FromName: so.Name, FromDetail: a.Name})
			}
		case KindSongLink:
			for _, a := range lost.Albums {
				for _, so := range a.Songs {
					if so.ID == id {
						links = append(links, Relink{Kind: kind, FromID: id, FromName: so.Name, FromDetail: a.Name})
					}
				}
			}
		case KindArtistLink:
			for _, a := range lost.Artists {
				if a.ID == id {
					links = append(links, Relink{Kind: kind, FromID: id, FromName: a.Name})
				}
			}
		default:
			return ErrLinkKind
		}
		if len(links) == 0 {
			return ErrLinkNotLost
		}
		var group uint
		for _, l := range links {
			l.GroupID, l.CreatedAt, l.CreatedBy, l.Undo = group, st.now, by, "{}"
			if err := tx.Create(&l).Error; err != nil {
				return err
			}
			if group == 0 {
				group = l.ID
			}
			if err := tx.Model(&Relink{}).Where("id = ?", l.ID).UpdateColumn("group_id", group).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// isDismissed: somebody said the id is deleted since it last disappeared.
func (st *linkState) isDismissed(kind, id string, gone *time.Time) bool {
	at, ok := st.dismissed[kind+id]
	return ok && (gone == nil || !at.Before(*gone))
}

// Unlink takes back the links of a group: the data returns to the ids it came
// from, with what was changed since, and what the links replaced comes back.
func Unlink(db *gorm.DB, group uint, by string) error {
	return db.Transaction(func(tx *gorm.DB) error {
		var links []Relink
		if err := tx.Where("group_id = ? AND undone_at IS NULL", group).Order("id DESC").Find(&links).Error; err != nil {
			return err
		}
		if len(links) == 0 {
			return gorm.ErrRecordNotFound
		}
		st, err := loadState(tx, time.Now().UTC().Truncate(time.Millisecond))
		if err != nil {
			return err
		}
		for _, l := range links {
			var later int64
			ids := []string{l.FromID}
			if l.ToID != "" {
				ids = append(ids, l.ToID)
			}
			if err := tx.Model(&Relink{}).Where("id > ? AND group_id <> ? AND kind = ? AND undone_at IS NULL AND (from_id IN ? OR to_id IN ?)", l.ID, group, l.Kind, ids, ids).
				Count(&later).Error; err != nil {
				return err
			} else if later > 0 {
				return ErrLinkLater
			}
			if l.ToID == "" {
				// a dismissal moved nothing
			} else if err := st.unlink(&l); err != nil {
				return err
			}
			if err := tx.Model(&Relink{}).Where("id = ?", l.ID).UpdateColumns(map[string]any{"undone_at": st.now, "undone_by": by}).Error; err != nil {
				return err
			}
		}
		if st.data, err = loadDataIDs(tx); err != nil {
			return err
		}
		return st.save()
	})
}

func (st *linkState) unlink(l *Relink) error {
	var u linkUndo
	if err := json.Unmarshal([]byte(l.Undo), &u); err != nil {
		return err
	}
	switch l.Kind {
	case KindAlbumLink:
		if st.data.albums[l.FromID].edited() {
			return ErrLinkOccupied // Navidrome has the old id again, and it was edited
		}
		return st.unlinkAlbum(l, &u)
	case KindSongLink:
		if st.data.songs[l.FromID].own {
			return ErrLinkOccupied
		}
		return st.unlinkSong(l, &u)
	case KindArtistLink:
		if st.data.artists[l.FromID] {
			return ErrLinkOccupied
		}
		if _, ok := st.artists[l.FromID]; !ok && u.Artist != nil {
			st.artists[l.FromID] = *u.Artist
		}
		if err := reassign(st.tx, &Asset{}, "artist_id", l.ToID, l.FromID); err != nil {
			return err
		}
		return reassign(st.tx, &Asset{}, "artist_id", l.keptID(), l.ToID)
	}
	return ErrLinkKind
}

func (st *linkState) unlinkAlbum(l *Relink, u *linkUndo) error {
	cur, err := one[AlbumMeta](st.tx, "album_id", l.ToID)
	if err != nil {
		return err
	}
	from, to := u.From, cur
	if u.Took {
		from, to = cur, u.To
		if from != nil {
			c := *from
			c.ShelfOrder, c.ShelfFlat = nil, false
			if u.From != nil {
				c.ShelfOrder, c.ShelfFlat = u.From.ShelfOrder, u.From.ShelfFlat
			}
			from = &c
		}
		if to != nil && cur != nil {
			to.ShelfOrder, to.ShelfFlat = cur.ShelfOrder, cur.ShelfFlat // the cabinet may have been arranged since
		}
	} else if u.To == nil && cur != nil && !metaEdited(*cur) {
		to = nil
	}
	if err := st.setMeta(l.FromID, from); err != nil {
		return err
	}
	if err := st.setMeta(l.ToID, to); err != nil {
		return err
	}
	if u.Boxed {
		if _, err := renameInBoxes(st.tx, l.ToID, l.FromID); err != nil {
			return err
		}
	}
	if u.Took {
		for _, model := range []any{&Asset{}, &BookletPage{}, &Extra{}} {
			if err := reassign(st.tx, model, "album_id", l.ToID, l.FromID); err != nil {
				return err
			}
			if err := reassign(st.tx, model, "album_id", l.keptID(), l.ToID); err != nil {
				return err
			}
		}
	}
	if _, ok := st.albums[l.FromID]; !ok && u.Album != nil {
		st.albums[l.FromID] = *u.Album
	}
	for _, id := range u.Lost {
		if so, ok := st.songs[id]; ok && so.GoneAt != nil && so.AlbumID == l.ToID {
			so.AlbumID = l.FromID
			st.songs[id] = so
		}
	}
	for _, id := range u.Moved {
		if so, ok := st.songs[id]; ok && so.GoneAt == nil && so.PrevAlbumID == "" {
			so.PrevAlbumID, so.MovedAt = l.FromID, &st.now
			st.songs[id] = so
		}
	}
	return nil
}

func (st *linkState) unlinkSong(l *Relink, u *linkUndo) error {
	if _, ok := st.songs[l.FromID]; !ok && u.Song != nil {
		st.songs[l.FromID] = *u.Song
	}
	if err := st.point(u, l.ToID, l.FromID); err != nil {
		return err
	}
	if !u.Took {
		return nil
	}
	for _, model := range songTables() {
		if err := reassign(st.tx, model, "song_id", l.ToID, l.FromID); err != nil {
			return err
		}
	}
	err := errors.Join(restore(st.tx, u.Lyric), restore(st.tx, u.Mark), restore(st.tx, u.Accompaniment))
	if err == nil && len(u.Translations) > 0 {
		err = st.tx.Create(&u.Translations).Error
	}
	if u.Title != nil {
		u.Names = append(u.Names, u.Title.name())
	}
	if err == nil && len(u.Names) > 0 {
		err = st.tx.Create(&u.Names).Error
	}
	return err
}

// LinkHistory is the latest groups of links, newest first, each in the order
// it was made.
func LinkHistory(db *gorm.DB, groups int) ([][]Relink, error) {
	var ids []uint
	if err := db.Model(&Relink{}).Where("group_id = id").Order("id DESC").Limit(groups).Pluck("id", &ids).Error; err != nil || len(ids) == 0 {
		return nil, err
	}
	var rows []Relink
	if err := db.Omit("undo").Where("group_id IN ?", ids).Order("id").Find(&rows).Error; err != nil {
		return nil, err
	}
	by := map[uint][]Relink{}
	for _, r := range rows {
		by[r.GroupID] = append(by[r.GroupID], r)
	}
	out := make([][]Relink, len(ids))
	for i, id := range ids {
		out[i] = by[id]
	}
	return out, nil
}

// migrateAlbumRelinks takes over the first version's record, which could not
// be undone and knew only albums.
func migrateAlbumRelinks(db *gorm.DB) error {
	if !db.Migrator().HasTable("album_relinks") {
		return nil
	}
	err := db.Transaction(func(tx *gorm.DB) error {
		var old []struct {
			FromID, FromName, FromArtist, ToID, ToName, ToArtist string
			CreatedAt                                            time.Time
		}
		if err := tx.Table("album_relinks").Order("id").Find(&old).Error; err != nil {
			return err
		}
		for _, o := range old {
			l := Relink{Kind: KindAlbumLink, FromID: o.FromID, FromName: o.FromName, FromDetail: o.FromArtist,
				ToID: o.ToID, ToName: o.ToName, ToDetail: o.ToArtist, CreatedAt: o.CreatedAt,
				Undo: `{"Took":true}`}
			if err := tx.Create(&l).Error; err != nil {
				return err
			}
			if err := tx.Model(&l).UpdateColumn("group_id", l.ID).Error; err != nil {
				return err
			}
		}
		return tx.Exec("DELETE FROM album_relinks").Error
	})
	if err != nil {
		return err
	}
	// not in the transaction: on MySQL this uses another connection, which
	// would wait for it forever
	return db.Migrator().DropTable("album_relinks")
}

// one is the row with that key, or nil.
func one[T any](tx *gorm.DB, column, id string) (*T, error) {
	var rows []T
	if err := tx.Where(column+" = ?", id).Limit(1).Find(&rows).Error; err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

func restore[T any](tx *gorm.DB, row *T) error {
	if row == nil {
		return nil
	}
	return tx.Create(row).Error
}

// reassign changes an id without touching the rows' dates.
func reassign(tx *gorm.DB, model any, column, from, to string) error {
	return tx.Model(model).Where(column+" = ?", from).UpdateColumn(column, to).Error
}
