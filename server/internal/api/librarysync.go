package api

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"liner/internal/store"
	"liner/internal/subsonic"
)

const (
	// libraryPoll is how often Navidrome is asked whether it has scanned.
	libraryPoll = time.Minute
	// libraryMaxAge is when the library is read again without a new scan.
	libraryMaxAge = 6 * time.Hour
	libraryPage   = 500
)

// librarySync remembers the last library read, see store.SyncLibrary.
type librarySync struct {
	mu   sync.Mutex
	seen string // connection and scan it was read from
	at   time.Time
	// last problem and loss reported, so that each is logged only once
	problem, lost string
	wake          chan struct{}
	// status is the same for the settings page, readable during a sync
	status atomic.Pointer[libraryStatus]
	// refs is held while the refs or links change, but not while reading from
	// Navidrome, so that a person never waits for that.
	refs sync.Mutex
}

type libraryStatus struct {
	SyncedAt *time.Time `json:"syncedAt"`
	Problem  string     `json:"problem,omitempty"`
}

// WatchLibrary keeps the refs up to date until ctx ends.
func (s *Server) WatchLibrary(ctx context.Context) {
	t := time.NewTicker(libraryPoll)
	defer t.Stop()
	for {
		s.syncLibrary(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		case <-s.library.wake:
		}
	}
}

// wakeLibrary has WatchLibrary look right away.
func (s *Server) wakeLibrary() {
	select {
	case s.library.wake <- struct{}{}:
	default:
	}
}

// syncLibrary reads the library if Navidrome has scanned since last time.
func (s *Server) syncLibrary(ctx context.Context) { s.syncLibraryNow(ctx, false) }

// syncLibraryNow reads it in any case if force is set. It returns false if
// that is being done already.
func (s *Server) syncLibraryNow(ctx context.Context, force bool) bool {
	if !s.library.mu.TryLock() {
		return false // do not wait for a server that may hang
	}
	defer s.library.mu.Unlock()
	if force {
		s.library.seen = ""
	}
	problem := ""
	if err := s.trySyncLibrary(ctx); err != nil && !errors.Is(err, subsonic.ErrNotConnected) && ctx.Err() == nil {
		problem = err.Error()
	}
	if problem != "" && problem != s.library.problem {
		log.Printf("library sync: %s (will retry)", problem)
	}
	s.library.problem = problem
	st := &libraryStatus{Problem: problem}
	if !s.library.at.IsZero() {
		at := s.library.at
		st.SyncedAt = &at
	}
	s.library.status.Store(st)
	return true
}

func (s *Server) trySyncLibrary(ctx context.Context) error {
	cr := s.creds()
	status, err := s.scanStatus(ctx, cr)
	if err != nil {
		return err
	}
	seen := cr.Base + "\n" + cr.User + "\n" + status.LastScan + "\n" + s.sub.Editions().Rev()
	if status.Scanning && s.library.at.IsZero() {
		return errScanning
	}
	if status.Scanning || (seen == s.library.seen && time.Since(s.library.at) < libraryMaxAge) {
		return nil
	}
	lib, err := s.readLibrary(ctx, cr)
	if err != nil {
		return err
	}
	// a scan in the meantime may have moved songs between pages
	if after, err := s.scanStatus(ctx, cr); err != nil {
		return err
	} else if after.Scanning || after.LastScan != status.LastScan {
		return errScanning
	}
	if len(lib.Songs) == 0 {
		return errNoSongs
	}
	s.library.refs.Lock()
	res, err := store.SyncLibrary(s.db, lib, time.Now().UTC().Truncate(time.Millisecond))
	s.library.refs.Unlock()
	if err != nil {
		return err
	}
	s.library.seen, s.library.at = seen, time.Now()
	for _, l := range res.Links {
		if l.Kind == store.KindAlbumLink {
			log.Printf("library sync: %q by %q is now %q by %q, its Liner data moved along (%s -> %s)",
				l.FromName, l.FromDetail, l.ToName, l.ToDetail, l.FromID, l.ToID)
		}
	}
	if res.Songs.Linked+res.Artists.Linked > 0 {
		log.Printf("library sync: the data of %d songs and %d artists moved to their new ids", res.Songs.Linked, res.Artists.Linked)
	}
	lost := ""
	if a, so, ar := res.Albums, res.Songs, res.Artists; a.Review+a.Missing+so.Review+so.Missing+ar.Review+ar.Missing > 0 {
		lost = fmt.Sprintf("%d albums, %d songs and %d artists with Liner data are not in Navidrome; the data is kept, see Settings > Data links",
			a.Review+a.Missing, so.Review+so.Missing, ar.Review+ar.Missing)
	}
	if lost != "" && lost != s.library.lost {
		log.Printf("library sync: %s", lost)
	}
	s.library.lost = lost
	s.applyPacks(ctx, lib.Songs)
	s.settleIncoming()
	return nil
}

var (
	errScanning = errors.New("Navidrome is scanning")
	errNoSongs  = errors.New("Navidrome has no songs; keeping what is known")
)

// scanStatus fails fast: it also runs while someone waits to replace a
// connection that may be dead.
func (s *Server) scanStatus(ctx context.Context, cr subsonic.Creds) (*subsonic.ScanStatus, error) {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	return s.sub.ScanStatus(ctx, cr)
}

// readLibrary lists everything in Navidrome, or fails: an incomplete list
// would make albums look gone.
func (s *Server) readLibrary(ctx context.Context, cr subsonic.Creds) (store.Library, error) {
	var lib store.Library
	albums, err := allPages(func(offset int) ([]subsonic.Album, error) {
		return s.sub.AlbumList(ctx, cr, "alphabeticalByName", libraryPage, offset, nil)
	}, func(a subsonic.Album) string { return a.ID })
	if err != nil {
		return lib, err
	}
	songs, err := allPages(func(offset int) ([]subsonic.Song, error) {
		return s.sub.AllSongs(ctx, cr, libraryPage, offset)
	}, func(so subsonic.Song) string { return so.ID })
	if err != nil {
		return lib, err
	}
	// not for a server that is only looked at
	if cr == s.creds() {
		if err := s.followEditions(albums, songs); err != nil {
			return lib, err
		}
	}
	if albums, err = s.sub.Expand(ctx, cr, albums); err != nil {
		return lib, err
	}
	artists, err := s.sub.Artists(ctx, cr)
	if err != nil {
		return lib, err
	}
	for _, a := range albums {
		lib.Albums = append(lib.Albums, store.AlbumRef{
			AlbumID: a.ID, MusicBrainzID: noNUL(a.MusicBrainzID), Name: noNUL(a.Name), Version: noNUL(a.Version),
			Artist: noNUL(a.Artist), ArtistID: a.ArtistID, Year: a.Year,
		})
	}
	performs := map[string]int{}
	for _, so := range songs {
		disc, _ := so.Disc()
		by := performers(so)
		if strings.TrimSpace(so.Album) != unknownAlbum { // those are not shown
			for _, id := range by {
				performs[id]++
			}
		}
		lib.Songs = append(lib.Songs, store.SongRef{
			SongID: so.ID, AlbumID: so.AlbumID, MusicBrainzID: noNUL(so.MusicBrainzID), Title: noNUL(so.Title),
			Artist: noNUL(so.Artist), DiscNo: disc, Track: so.Track, Duration: so.Duration, Path: noNUL(so.Path),
			ArtistIDs: store.JoinIDs(by),
		})
	}
	// the list of artists has only those of albums, but others have a page too
	known := map[string]bool{}
	add := func(id, name string) {
		if id != "" && !known[id] {
			known[id] = true
			lib.Artists = append(lib.Artists, store.ArtistRef{ArtistID: id, Name: noNUL(name), Songs: performs[id]})
		}
	}
	for _, a := range artists {
		add(a.ID, a.Name)
	}
	for _, so := range songs {
		for _, a := range slices.Concat(so.Artists, so.AlbumArtists) {
			add(a.ID, a.Name)
		}
		for _, c := range so.Contributors {
			add(c.Artist.ID, c.Artist.Name)
		}
		add(so.ArtistID, so.Artist)
	}
	return lib, nil
}

// performers are the ids of the artists a song is by, as its tags say.
func performers(so subsonic.Song) []string {
	var ids []string
	for _, a := range so.Artists {
		if a.ID != "" && !slices.Contains(ids, a.ID) {
			ids = append(ids, a.ID)
		}
	}
	if len(ids) == 0 && so.ArtistID != "" {
		ids = []string{so.ArtistID}
	}
	return ids
}

// allPages reads until an empty page. An id seen twice means the order changed
// in between, so something else may have been skipped.
func allPages[T any](page func(offset int) ([]T, error), id func(T) string) ([]T, error) {
	var all []T
	seen := map[string]bool{}
	for {
		items, err := page(len(all))
		if err != nil {
			return nil, err
		}
		if len(items) == 0 {
			return all, nil
		}
		for _, it := range items {
			if id(it) == "" || seen[id(it)] {
				return nil, errors.New("Navidrome's library changed while it was read")
			}
			seen[id(it)] = true
		}
		all = append(all, items...)
	}
}

// noNUL drops what PostgreSQL refuses to store; broken tags do contain it.
func noNUL(s string) string { return strings.ReplaceAll(s, "\x00", "") }
