package store

import (
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"gorm.io/gorm"
)

// Liner's data hangs on Navidrome's ids, and those change: an album's is
// computed from its tags, a song's is made up when Navidrome first sees the
// file. The refs remember what each id stood for, as Navidrome's own tags say
// it (never Liner's overrides), so data can follow when an id goes away.
//
//	refs.go    the refs and bringing them up to date
//	match.go   finding what an id has become
//	relink.go  moving data to another id, and back

// AlbumRef describes a Navidrome album.
type AlbumRef struct {
	AlbumID       string `gorm:"primaryKey;size:64"`
	MusicBrainzID string `gorm:"type:text"`
	Name          string `gorm:"type:text"`
	Version       string `gorm:"type:text"`
	Artist        string `gorm:"type:text"`
	ArtistID      string `gorm:"size:64"`
	Year          int
	// Since is when the id turned up; nil if it was there from the start.
	Since *time.Time
	// GoneAt is when the id was first missing from Navidrome; nil while it is
	// there. Only ids with Liner data are remembered after that.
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
	// ArtistIDs are the artists who perform it, see JoinIDs.
	ArtistIDs string `gorm:"type:text"`
	MovedAt   *time.Time
	Since     *time.Time // like AlbumRef's
	GoneAt    *time.Time
}

// NameIDPrefix starts the ids Liner itself gives to artists it knows by name
// only. They depend on nothing but the name, so they are never lost.
const NameIDPrefix = "liner-"

// ArtistRef names a Navidrome artist.
type ArtistRef struct {
	ArtistID string `gorm:"primaryKey;size:64"`
	Name     string `gorm:"type:text"`
	// Songs is how many songs the artist performs.
	Songs  int
	Since  *time.Time
	GoneAt *time.Time
}

// JoinIDs puts a space around every id, so that LIKE '% id %' finds one.
func JoinIDs(ids []string) string {
	if len(ids) == 0 {
		return ""
	}
	return " " + strings.Join(ids, " ") + " "
}

// SongsBy are the songs Navidrome has that any of these artists performs.
func SongsBy(db *gorm.DB, artistIDs []string) ([]SongRef, error) {
	var out []SongRef
	seen := map[string]bool{}
	for _, id := range artistIDs {
		var rows []SongRef
		if err := db.Where("gone_at IS NULL AND artist_ids LIKE ?", "% "+id+" %").Order("song_id").Find(&rows).Error; err != nil {
			return nil, err
		}
		for _, r := range rows {
			// LIKE ignores case, and has wildcards
			if !seen[r.SongID] && slices.Contains(strings.Fields(r.ArtistIDs), id) {
				seen[r.SongID] = true
				out = append(out, r)
			}
		}
	}
	return out, nil
}

// Library is everything Navidrome has at one moment.
type Library struct {
	Albums  []AlbumRef
	Songs   []SongRef
	Artists []ArtistRef
}

// Tally counts the ids Liner has data for.
type Tally struct {
	Same    int `json:"same"`    // still there
	Linked  int `json:"linked"`  // moved to another id just now
	Review  int `json:"review"`  // gone; somebody has to pick from the candidates
	Missing int `json:"missing"` // gone, and nothing looks like it
}

// LibrarySync is what SyncLibrary did and found.
type LibrarySync struct {
	Links   []Relink `json:"-"`
	Albums  Tally    `json:"albums"`
	Songs   Tally    `json:"songs"`
	Artists Tally    `json:"artists"`
}

// SyncLibrary brings the refs up to date with lib, which must be complete.
// Data of ids that disappeared moves along where the new id is beyond doubt;
// otherwise it stays where it is, and so do the refs that tell what it
// belonged to. No Liner data is ever deleted.
func SyncLibrary(db *gorm.DB, lib Library, now time.Time) (LibrarySync, error) {
	var res LibrarySync
	err := db.Transaction(func(tx *gorm.DB) (err error) {
		res, err = syncLibrary(tx, lib, now)
		return err
	})
	return res, err
}

// PreviewLibrary tells what SyncLibrary would do, without doing it.
func PreviewLibrary(db *gorm.DB, lib Library, now time.Time) (LibrarySync, error) {
	var res LibrarySync
	rollback := errors.New("preview")
	err := db.Transaction(func(tx *gorm.DB) (err error) {
		if res, err = syncLibrary(tx, lib, now); err != nil {
			return err
		}
		return rollback
	})
	if errors.Is(err, rollback) {
		err = nil
	}
	return res, err
}

func syncLibrary(tx *gorm.DB, lib Library, now time.Time) (res LibrarySync, err error) {
	st, err := loadState(tx, now)
	if err != nil {
		return res, err
	}
	st.merge(lib)
	if err := st.followMoves(); err != nil {
		return res, err
	}
	if err := st.autoLink(); err != nil {
		return res, err
	}
	res = st.tally()
	return res, st.save()
}

// linkState is the refs and the ids with data, in memory. The maps hold ids
// that are gone too.
type linkState struct {
	tx  *gorm.DB
	now time.Time

	oldAlbums, albums   map[string]AlbumRef // as in the database / to be saved
	oldSongs, songs     map[string]SongRef
	oldArtists, artists map[string]ArtistRef

	data dataIDs
	// undone: when a link of this id was last taken back, by kind + id
	undone map[string]time.Time
	// dismissed: when somebody said this lost id is deleted for good, by kind + id
	dismissed map[string]time.Time
	links     []Relink // made so far
	linked    map[string]int
}

func loadState(tx *gorm.DB, now time.Time) (*linkState, error) {
	st := &linkState{tx: tx, now: now, undone: map[string]time.Time{}, dismissed: map[string]time.Time{}, linked: map[string]int{}}
	var albums []AlbumRef
	var songs []SongRef
	var artists []ArtistRef
	for _, rows := range []any{&albums, &songs, &artists} {
		if err := tx.Find(rows).Error; err != nil {
			return nil, err
		}
	}
	st.oldAlbums = byID(albums, func(a AlbumRef) string { return a.AlbumID })
	st.oldSongs = byID(songs, func(s SongRef) string { return s.SongID })
	st.oldArtists = byID(artists, func(a ArtistRef) string { return a.ArtistID })
	st.albums, st.songs, st.artists = maps.Clone(st.oldAlbums), maps.Clone(st.oldSongs), maps.Clone(st.oldArtists)
	var undone []Relink
	if err := tx.Select("kind", "from_id", "undone_at").Where("undone_at IS NOT NULL").Find(&undone).Error; err != nil {
		return nil, err
	}
	for _, l := range undone {
		if k := l.Kind + l.FromID; l.UndoneAt.After(st.undone[k]) {
			st.undone[k] = *l.UndoneAt
		}
	}
	var dismissed []Relink
	if err := tx.Select("kind", "from_id", "created_at").Where("to_id = '' AND undone_at IS NULL").Find(&dismissed).Error; err != nil {
		return nil, err
	}
	for _, l := range dismissed {
		if k := l.Kind + l.FromID; l.CreatedAt.After(st.dismissed[k]) {
			st.dismissed[k] = l.CreatedAt
		}
	}
	var err error
	st.data, err = loadDataIDs(tx)
	return st, err
}

// merge updates the refs to what Navidrome has now.
func (st *linkState) merge(lib Library) {
	now := &st.now
	since := func(known bool, since, gone *time.Time) *time.Time {
		if known && gone == nil {
			return since
		}
		return now
	}
	inLib := map[string]bool{}
	for _, a := range lib.Albums {
		old, ok := st.oldAlbums[a.AlbumID]
		a.Since, a.GoneAt = since(ok, old.Since, old.GoneAt), nil
		st.albums[a.AlbumID] = a
		inLib[a.AlbumID] = true
	}
	for _, so := range lib.Songs {
		if so.AlbumID != "" && !inLib[so.AlbumID] { // not listed, but there
			old, ok := st.oldAlbums[so.AlbumID]
			old.AlbumID, old.Since, old.GoneAt = so.AlbumID, since(ok, old.Since, old.GoneAt), nil
			st.albums[so.AlbumID] = old
			inLib[so.AlbumID] = true
		}
	}
	for id, a := range st.albums {
		if !inLib[id] && a.GoneAt == nil {
			a.GoneAt = now
			st.albums[id] = a
		}
	}

	clear(inLib)
	for _, so := range lib.Songs {
		old, ok := st.oldSongs[so.SongID]
		so.Since, so.GoneAt = since(ok, old.Since, old.GoneAt), nil
		if ok {
			so.PrevAlbumID, so.MovedAt = old.PrevAlbumID, old.MovedAt
			if old.AlbumID != so.AlbumID {
				// moved on from an album nobody touched: still look for the
				// one before it, if that has data waiting
				waiting := old.PrevAlbumID != "" && st.hasAlbumData(old.PrevAlbumID) && !st.albumThere(old.PrevAlbumID)
				if st.hasAlbumData(old.AlbumID) || !waiting {
					so.PrevAlbumID, so.MovedAt = old.AlbumID, now
				}
			}
			if so.PrevAlbumID == so.AlbumID {
				so.PrevAlbumID, so.MovedAt = "", nil
			}
		}
		st.songs[so.SongID] = so
		inLib[so.SongID] = true
	}
	for id, so := range st.songs {
		if !inLib[id] && so.GoneAt == nil {
			so.GoneAt = now
			st.songs[id] = so
		}
	}

	clear(inLib)
	for _, a := range lib.Artists {
		old, ok := st.oldArtists[a.ArtistID]
		a.Since, a.GoneAt = since(ok, old.Since, old.GoneAt), nil
		st.artists[a.ArtistID] = a
		inLib[a.ArtistID] = true
	}
	for id, a := range st.artists {
		if !inLib[id] && a.GoneAt == nil {
			a.GoneAt = now
			st.artists[id] = a
		}
	}

	// data from before there were refs, for ids that are no longer there
	for id, d := range st.data.albums {
		if _, ok := st.albums[id]; !ok {
			st.albums[id] = AlbumRef{AlbumID: id, Name: d.title, Artist: d.artist, GoneAt: now}
		}
	}
	for id := range st.data.songs {
		if _, ok := st.songs[id]; !ok {
			st.songs[id] = SongRef{SongID: id, GoneAt: now}
		}
	}
	for id := range st.data.artists {
		if _, ok := st.artists[id]; !ok {
			st.artists[id] = ArtistRef{ArtistID: id, GoneAt: now}
		}
	}
}

func (st *linkState) albumThere(id string) bool {
	a, ok := st.albums[id]
	return ok && a.GoneAt == nil
}

func (st *linkState) songThere(id string) bool {
	so, ok := st.songs[id]
	return ok && so.GoneAt == nil
}

func (st *linkState) artistThere(id string) bool {
	a, ok := st.artists[id]
	return ok && a.GoneAt == nil
}

func (st *linkState) hasAlbumData(id string) bool { _, ok := st.data.albums[id]; return ok }
func (st *linkState) hasSongData(id string) bool  { _, ok := st.data.songs[id]; return ok }

// lostSongs are the songs that are gone, by the album they were last in. With
// data, only those that have some.
func (st *linkState) lostSongs(withData bool) map[string][]SongRef {
	m := map[string][]SongRef{}
	for id, so := range st.songs {
		if so.GoneAt != nil && (!withData || st.hasSongData(id)) {
			m[so.AlbumID] = append(m[so.AlbumID], so)
		}
	}
	for _, list := range m {
		slices.SortFunc(list, bySongOrder)
	}
	return m
}

// songsThere are the songs Navidrome has, by album.
func (st *linkState) songsThere() map[string][]SongRef {
	m := map[string][]SongRef{}
	for _, so := range st.songs {
		if so.GoneAt == nil {
			m[so.AlbumID] = append(m[so.AlbumID], so)
		}
	}
	for _, list := range m {
		slices.SortFunc(list, bySongOrder)
	}
	return m
}

// save drops the refs nothing depends on any more and writes what changed.
func (st *linkState) save() error {
	// albums that are gone but still needed, for their data or their songs'
	waiting := map[string]bool{}
	for id := range st.data.albums {
		waiting[id] = !st.albumThere(id)
	}
	for id := range st.data.songs {
		if so := st.songs[id]; so.GoneAt != nil && !st.albumThere(so.AlbumID) {
			waiting[so.AlbumID] = true
		}
	}
	maps.DeleteFunc(st.albums, func(id string, a AlbumRef) bool { return a.GoneAt != nil && !waiting[id] })
	maps.DeleteFunc(st.songs, func(id string, so SongRef) bool {
		return so.GoneAt != nil && !st.hasSongData(id) && !waiting[so.AlbumID] && !waiting[so.PrevAlbumID]
	})
	maps.DeleteFunc(st.artists, func(id string, a ArtistRef) bool { return a.GoneAt != nil && !st.data.artists[id] })

	if err := saveRefs(st.tx, "album_id", st.oldAlbums, st.albums, func(a, b AlbumRef) bool {
		same := sameTime(a.GoneAt, b.GoneAt) && sameTime(a.Since, b.Since)
		a.GoneAt, b.GoneAt, a.Since, b.Since = nil, nil, nil, nil
		return same && a == b
	}); err != nil {
		return err
	}
	if err := saveRefs(st.tx, "song_id", st.oldSongs, st.songs, func(a, b SongRef) bool {
		same := sameTime(a.MovedAt, b.MovedAt) && sameTime(a.GoneAt, b.GoneAt) && sameTime(a.Since, b.Since)
		a.MovedAt, b.MovedAt, a.GoneAt, b.GoneAt, a.Since, b.Since = nil, nil, nil, nil, nil, nil
		return same && a == b
	}); err != nil {
		return err
	}
	return saveRefs(st.tx, "artist_id", st.oldArtists, st.artists, func(a, b ArtistRef) bool {
		return a.ArtistID == b.ArtistID && a.Name == b.Name && a.Songs == b.Songs && sameTime(a.GoneAt, b.GoneAt) && sameTime(a.Since, b.Since)
	})
}

// AlbumData says what Liner stores for an album.
type AlbumData struct {
	Details bool `json:"details,omitempty"` // text, colours, packaging, extras
	Images  int  `json:"images,omitempty"`
	Pages   int  `json:"pages,omitempty"` // of the booklet and the extras
	Shelf   bool `json:"-"`               // has a place in the cabinet

	title, artist string // Liner's own, if set
}

// edited leaves out albums that only have a place in the cabinet: arranging it
// gives every album one.
func (d AlbumData) edited() bool { return d.Details || d.Images > 0 || d.Pages > 0 }

// SongData says what Liner stores for a song.
type SongData struct {
	Lyrics        bool `json:"lyrics,omitempty"`
	Title         bool `json:"title,omitempty"`
	Kind          bool `json:"kind,omitempty"`
	Accompaniment bool `json:"accompaniment,omitempty"` // has one, or is one
	Booklet       bool `json:"booklet,omitempty"`       // a page belongs to it
	// own: stored under the song's id, not merely pointing at it
	own bool
}

// dataIDs are the ids Liner stores something for.
type dataIDs struct {
	albums  map[string]AlbumData
	songs   map[string]SongData
	artists map[string]bool
}

// keptPrefix marks the owner of artwork, booklet pages and extras that a link
// replaced: "~" and the link's number, which is never an id of Navidrome's.
const (
	keptPrefix = "~"
	notKept    = " NOT LIKE '~%'"
)

func metaEdited(m AlbumMeta) bool {
	return m.Title != "" || m.Artist != "" || m.Year != 0 || m.ReleaseDate != "" || m.Digital || m.Genre != "" || m.Color != "" || m.Ink != "" ||
		m.Notes != "" || m.ObiText != "" || m.Language != "" || m.Packaging != "" || m.ReleaseID != "" || m.Copy != nil
}

func loadDataIDs(tx *gorm.DB) (dataIDs, error) {
	d := dataIDs{albums: map[string]AlbumData{}, songs: map[string]SongData{}, artists: map[string]bool{}}
	var metas []AlbumMeta
	if err := tx.Find(&metas).Error; err != nil {
		return d, err
	}
	for _, m := range metas {
		if a := (AlbumData{Details: metaEdited(m), Shelf: m.ShelfOrder != nil, title: m.Title, artist: m.Artist}); a.Details || a.Shelf {
			d.albums[m.AlbumID] = a
		}
	}
	for _, q := range []struct {
		model  any
		column string
		where  string
		add    func(id string)
	}{
		{&Asset{}, "album_id", "album_id <> '' AND album_id" + notKept, func(id string) { a := d.albums[id]; a.Images++; d.albums[id] = a }},
		{&BookletPage{}, "album_id", "album_id <> '' AND album_id" + notKept, func(id string) { a := d.albums[id]; a.Pages++; d.albums[id] = a }},
		{&Extra{}, "album_id", "album_id <> '' AND album_id" + notKept, func(id string) { a := d.albums[id]; a.Details = true; d.albums[id] = a }},
		{&Asset{}, "artist_id", "artist_id <> '' AND artist_id NOT LIKE '" + NameIDPrefix + "%' AND artist_id" + notKept, func(id string) { d.artists[id] = true }},
		{&BookletPage{}, "song_id", "song_id <> '' AND album_id" + notKept, func(id string) { s := d.songs[id]; s.Booklet = true; d.songs[id] = s }},
		{&Lyric{}, "song_id", "1 = 1", func(id string) { s := d.songs[id]; s.Lyrics, s.own = true, true; d.songs[id] = s }},
		{&SongName{}, "song_id", "1 = 1", func(id string) { s := d.songs[id]; s.Title, s.own = true, true; d.songs[id] = s }},
		{&SongMark{}, "song_id", "1 = 1", func(id string) { s := d.songs[id]; s.Kind, s.own = true, true; d.songs[id] = s }},
		{&SongAccompaniment{}, "song_id", "1 = 1", func(id string) { s := d.songs[id]; s.Accompaniment, s.own = true, true; d.songs[id] = s }},
		{&SongAccompaniment{}, "accompaniment_song_id", "1 = 1", func(id string) { s := d.songs[id]; s.Accompaniment = true; d.songs[id] = s }},
	} {
		var ids []string
		if err := tx.Model(q.model).Where(q.where).Pluck(q.column, &ids).Error; err != nil {
			return d, err
		}
		for _, id := range ids {
			q.add(id)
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
	for part := range slices.Chunk(changed, batch) {
		if err := upsert(tx, &part); err != nil {
			return err
		}
	}
	for part := range slices.Chunk(drop, batch) {
		if err := tx.Where(key+" IN ?", part).Delete(new(T)).Error; err != nil {
			return err
		}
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
