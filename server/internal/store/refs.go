package store

import (
	"time"

	"gorm.io/gorm"
)

// Liner's data hangs on Navidrome's ids, and those change: an album's is
// computed from its tags, a song's is made up when Navidrome first sees the
// file. The refs remember what each id stood for, as Navidrome's own tags say
// it (never Liner's overrides), so data can follow when an id goes away.

// AlbumRef describes a Navidrome album.
type AlbumRef struct {
	AlbumID       string `gorm:"primaryKey;size:64"`
	MusicBrainzID string `gorm:"type:text"`
	Name          string `gorm:"type:text"`
	Version       string `gorm:"type:text"`
	Artist        string `gorm:"type:text"`
	ArtistID      string `gorm:"size:64"`
	Year          int
	// GoneAt is when the album was first missing from Navidrome; nil while it
	// is there. Only albums with Liner data are remembered after that.
	GoneAt *time.Time
}

// SongRef describes a Navidrome song.
type SongRef struct {
	SongID        string `gorm:"primaryKey;size:64"`
	AlbumID       string `gorm:"size:64;index"`
	MusicBrainzID string `gorm:"type:text"`
	Title         string `gorm:"type:text"`
	Artist        string `gorm:"type:text"`
	DiscNo        int
	Track         int
	Duration      int    // seconds
	Path          string `gorm:"type:text"`
	// PrevAlbumID is the album the song was in until MovedAt. Files are often
	// retagged one by one, with scans in between.
	PrevAlbumID string `gorm:"size:64"`
	MovedAt     *time.Time
}

// ArtistRef names a Navidrome artist.
type ArtistRef struct {
	ArtistID string `gorm:"primaryKey;size:64"`
	Name     string `gorm:"type:text"`
}

// AlbumRelink records that an album's data was moved to another id.
type AlbumRelink struct {
	ID         uint   `gorm:"primaryKey"`
	FromID     string `gorm:"size:64;index"`
	FromName   string `gorm:"type:text"`
	FromArtist string `gorm:"type:text"`
	ToID       string `gorm:"size:64;index"`
	ToName     string `gorm:"type:text"`
	ToArtist   string `gorm:"type:text"`
	CreatedAt  time.Time
}

// Library is everything Navidrome has at one moment.
type Library struct {
	Albums  []AlbumRef
	Songs   []SongRef
	Artists []ArtistRef
}

// LibrarySync is what SyncLibrary did and found.
type LibrarySync struct {
	Relinked []AlbumRelink
	// Albums and songs with Liner data whose id Navidrome does not have.
	LostAlbums, LostSongs int
}

// retagWindow is how long before an album disappeared a song may have left it
// and still count as part of the same change.
const retagWindow = 24 * time.Hour

// SyncLibrary brings the refs up to date with lib, which must be complete.
// The data of an album that disappeared moves along when its songs show beyond
// doubt which album it became; otherwise it stays where it is, and so do the
// refs that tell what it belonged to. No Liner data is ever deleted.
func SyncLibrary(db *gorm.DB, lib Library, now time.Time) (LibrarySync, error) {
	var res LibrarySync
	err := db.Transaction(func(tx *gorm.DB) error {
		res = LibrarySync{}
		return syncLibrary(tx, lib, now, &res)
	})
	return res, err
}

func syncLibrary(tx *gorm.DB, lib Library, now time.Time, res *LibrarySync) error {
	var albumRows []AlbumRef
	var songRows []SongRef
	var artistRows []ArtistRef
	for _, rows := range []any{&albumRows, &songRows, &artistRows} {
		if err := tx.Find(rows).Error; err != nil {
			return err
		}
	}
	data, err := loadDataIDs(tx)
	if err != nil {
		return err
	}
	oldAlbums := byID(albumRows, func(a AlbumRef) string { return a.AlbumID })
	oldSongs := byID(songRows, func(s SongRef) string { return s.SongID })
	albums := byID(lib.Albums, func(a AlbumRef) string { return a.AlbumID })
	for _, so := range lib.Songs {
		if _, ok := albums[so.AlbumID]; !ok && so.AlbumID != "" {
			albums[so.AlbumID] = AlbumRef{AlbumID: so.AlbumID} // not listed, but there
		}
	}
	gone := func(id string) bool { _, ok := albums[id]; return !ok }

	// where the songs are now, and where they came from
	songs := make(map[string]SongRef, len(lib.Songs))
	inAlbum := map[string][]string{}
	cameFrom := map[string][]string{}
	for _, so := range lib.Songs {
		if old, ok := oldSongs[so.SongID]; ok {
			so.PrevAlbumID, so.MovedAt = old.PrevAlbumID, old.MovedAt
			if old.AlbumID != so.AlbumID {
				// moved on from an album nobody touched: still look for the
				// one before it, if that has data waiting
				waiting := old.PrevAlbumID != "" && data.albums[old.PrevAlbumID] && gone(old.PrevAlbumID)
				if data.albums[old.AlbumID] || !waiting {
					so.PrevAlbumID, so.MovedAt = old.AlbumID, &now
				}
			}
			if so.PrevAlbumID == so.AlbumID {
				so.PrevAlbumID, so.MovedAt = "", nil
			}
		}
		songs[so.SongID] = so
		inAlbum[so.AlbumID] = append(inAlbum[so.AlbumID], so.SongID)
		if so.PrevAlbumID != "" {
			cameFrom[so.PrevAlbumID] = append(cameFrom[so.PrevAlbumID], so.SongID)
		}
	}
	lostSongs := map[string]int{} // by the album they were last in
	for id, old := range oldSongs {
		if _, ok := songs[id]; !ok {
			lostSongs[old.AlbumID]++
		}
	}

	// renamedTo is the album that old became, or "". It must hold most of
	// old's songs, consist mostly of them, and contain no song that was
	// already somewhere else: splits and merges are for a person to decide.
	renamedTo := func(old AlbumRef) string {
		since := old.GoneAt.Add(-retagWindow)
		to, moved := "", map[string]bool{}
		for _, id := range cameFrom[old.AlbumID] {
			so := songs[id]
			if so.MovedAt == nil || so.MovedAt.Before(since) {
				continue
			}
			if to != "" && so.AlbumID != to {
				return ""
			}
			to = so.AlbumID
			moved[id] = true
		}
		if to == "" || len(moved) <= lostSongs[old.AlbumID] || 2*len(moved) <= len(inAlbum[to]) {
			return ""
		}
		for _, id := range inAlbum[to] {
			if _, known := oldSongs[id]; known && !moved[id] {
				return ""
			}
		}
		return to
	}

	forwarded := map[string]SongRef{} // lost songs of albums that were renamed
	keepAlbum := map[string]bool{}    // gone, but with data still waiting
	for id, old := range oldAlbums {
		if !gone(id) || !data.albums[id] {
			continue
		}
		if old.GoneAt == nil {
			old.GoneAt = &now
		}
		to := renamedTo(old)
		if to == "" || data.edited[to] {
			keepAlbum[id] = true
			albums[id] = old // written below; gone() is not used past here for it
			continue
		}
		link := AlbumRelink{
			FromID: id, FromName: old.Name, FromArtist: old.Artist,
			ToID: to, ToName: albums[to].Name, ToArtist: albums[to].Artist, CreatedAt: now,
		}
		if err := moveAlbumData(tx, id, to); err != nil {
			return err
		}
		if err := tx.Create(&link).Error; err != nil {
			return err
		}
		res.Relinked = append(res.Relinked, link)
		data.edited[to] = data.edited[to] || data.edited[id]
		delete(data.edited, id)
		for _, sid := range cameFrom[id] {
			so := songs[sid]
			so.PrevAlbumID, so.MovedAt = "", nil
			songs[sid] = so
		}
		for sid, so := range oldSongs {
			if _, ok := songs[sid]; !ok && so.AlbumID == id {
				so.AlbumID = to
				forwarded[sid] = so
			}
		}
	}

	for id := range data.edited {
		if _, ok := albums[id]; !ok || keepAlbum[id] {
			res.LostAlbums++
		}
	}
	for id := range data.songs {
		if _, ok := songs[id]; !ok {
			res.LostSongs++
		}
	}
	// a lost song is remembered for its own data or as part of its album
	for id, old := range oldSongs {
		if _, ok := songs[id]; !ok && (data.songs[id] || keepAlbum[old.AlbumID] || keepAlbum[old.PrevAlbumID]) {
			if f, ok := forwarded[id]; ok {
				old = f
			}
			songs[id] = old
		}
	}
	artists := byID(lib.Artists, func(a ArtistRef) string { return a.ArtistID })
	for _, old := range artistRows {
		if _, ok := artists[old.ArtistID]; !ok && data.artists[old.ArtistID] {
			artists[old.ArtistID] = old
		}
	}

	if err := saveRefs(tx, "album_id", oldAlbums, albums, func(a, b AlbumRef) bool {
		same := sameTime(a.GoneAt, b.GoneAt)
		a.GoneAt, b.GoneAt = nil, nil
		return same && a == b
	}); err != nil {
		return err
	}
	if err := saveRefs(tx, "song_id", oldSongs, songs, func(a, b SongRef) bool {
		same := sameTime(a.MovedAt, b.MovedAt)
		a.MovedAt, b.MovedAt = nil, nil
		return same && a == b
	}); err != nil {
		return err
	}
	return saveRefs(tx, "artist_id", byID(artistRows, func(a ArtistRef) string { return a.ArtistID }), artists,
		func(a, b ArtistRef) bool { return a == b })
}

// moveAlbumData gives everything stored for one album to another, which must
// have nothing of its own but perhaps a place in the cabinet (then it keeps it).
func moveAlbumData(tx *gorm.DB, from, to string) error {
	var target AlbumMeta
	if err := tx.Where("album_id = ?", to).Limit(1).Find(&target).Error; err != nil {
		return err
	}
	set := map[string]any{"album_id": to}
	if target.ShelfOrder != nil {
		set["shelf_order"] = *target.ShelfOrder
	}
	var n int64
	if err := tx.Model(&AlbumMeta{}).Where("album_id = ?", from).Count(&n).Error; err != nil {
		return err
	}
	if n > 0 {
		if err := tx.Delete(&AlbumMeta{}, "album_id = ?", to).Error; err != nil {
			return err
		}
		if err := tx.Model(&AlbumMeta{}).Where("album_id = ?", from).UpdateColumns(set).Error; err != nil {
			return err
		}
	}
	for _, model := range []any{&Asset{}, &BookletPage{}} {
		if err := tx.Model(model).Where("album_id = ?", from).UpdateColumn("album_id", to).Error; err != nil {
			return err
		}
	}
	return nil
}

// dataIDs are the ids Liner stores something for.
type dataIDs struct {
	albums map[string]bool
	// edited leaves out albums that only have a place in the cabinet: arranging
	// it gives every album one.
	edited  map[string]bool
	songs   map[string]bool
	artists map[string]bool
}

func loadDataIDs(tx *gorm.DB) (dataIDs, error) {
	d := dataIDs{albums: map[string]bool{}, edited: map[string]bool{}, songs: map[string]bool{}, artists: map[string]bool{}}
	const edited = "title <> '' OR artist <> '' OR year <> 0 OR genre <> '' OR color <> '' OR ink <> '' OR notes <> '' OR obi_text <> '' OR packaging <> ''"
	for _, q := range []struct {
		model  any
		column string
		where  string
		into   []map[string]bool
	}{
		{&AlbumMeta{}, "album_id", "shelf_order IS NOT NULL", []map[string]bool{d.albums}},
		{&AlbumMeta{}, "album_id", edited, []map[string]bool{d.albums, d.edited}},
		{&Asset{}, "album_id", "album_id <> ''", []map[string]bool{d.albums, d.edited}},
		{&BookletPage{}, "album_id", "album_id <> ''", []map[string]bool{d.albums, d.edited}},
		{&Asset{}, "artist_id", "artist_id <> ''", []map[string]bool{d.artists}},
		{&BookletPage{}, "song_id", "song_id <> ''", []map[string]bool{d.songs}},
		{&Lyric{}, "song_id", "", []map[string]bool{d.songs}},
		{&SongAccompaniment{}, "song_id", "", []map[string]bool{d.songs}},
		{&SongAccompaniment{}, "accompaniment_song_id", "", []map[string]bool{d.songs}},
		{&SongMark{}, "song_id", "", []map[string]bool{d.songs}},
		{&SongTitle{}, "song_id", "", []map[string]bool{d.songs}},
	} {
		var ids []string
		db := tx.Model(q.model)
		if q.where != "" {
			db = db.Where(q.where)
		}
		if err := db.Distinct().Pluck(q.column, &ids).Error; err != nil {
			return d, err
		}
		for _, id := range ids {
			for _, m := range q.into {
				m[id] = true
			}
		}
	}
	return d, nil
}

// saveRefs writes only what changed; most syncs change next to nothing.
func saveRefs[T any](tx *gorm.DB, key string, old, want map[string]T, same func(a, b T) bool) error {
	var changed []T
	for id, v := range want {
		if o, ok := old[id]; !ok || !same(o, v) {
			changed = append(changed, v)
		}
	}
	var drop []string
	for id := range old {
		if _, ok := want[id]; !ok {
			drop = append(drop, id)
		}
	}
	const batch = 500
	for len(changed) > 0 {
		n := min(batch, len(changed))
		part := changed[:n]
		if err := upsert(tx, &part); err != nil {
			return err
		}
		changed = changed[n:]
	}
	for len(drop) > 0 {
		n := min(batch, len(drop))
		if err := tx.Where(key+" IN ?", drop[:n]).Delete(new(T)).Error; err != nil {
			return err
		}
		drop = drop[n:]
	}
	return nil
}

func byID[T any](rows []T, id func(T) string) map[string]T {
	m := make(map[string]T, len(rows))
	for _, r := range rows {
		m[id(r)] = r
	}
	return m
}

func sameTime(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Equal(*b)
}
