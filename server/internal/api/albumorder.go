package api

import (
	"context"
	"net/url"
	"slices"
	"sync"
	"time"

	"liner/internal/subsonic"
)

// The list types sorted here, with the dates set in Liner. Navidrome has none
// by release date, and sorts by year for a range of years only.
const (
	byReleaseDate = "byReleaseDate"
	byYear        = "byYear"
)

// listOrder is the direction Navidrome itself lists this type in: names and
// years going up, dates and numbers of plays going down.
func listOrder(typ string) string {
	switch typ {
	case "alphabeticalByName", "alphabeticalByArtist", byYear, "byGenre":
		return "asc"
	}
	return "desc"
}

// wholeLists keeps the lists that were read whole while they are paged through.
type wholeLists struct {
	mu    sync.Mutex
	lists map[string]wholeList
}

type wholeList struct {
	at     time.Time
	albums []subsonic.Album
}

const wholeListAge = 10 * time.Minute

// wholeList is a page of a list Navidrome cannot page through itself. It is
// read for the first page; the later ones come from what was read then.
func (s *Server) wholeList(name string, size, offset int, read func() ([]subsonic.Album, error)) ([]subsonic.Album, error) {
	cr := s.creds()
	key := cr.Base + "\x00" + cr.User + "\x00" + name
	r := &s.wholeLists
	r.mu.Lock()
	l, ok := r.lists[key]
	r.mu.Unlock()
	if offset == 0 || !ok || time.Since(l.at) > wholeListAge {
		all, err := read()
		if err != nil {
			return nil, err
		}
		l = wholeList{time.Now(), all}
		r.mu.Lock()
		if r.lists == nil {
			r.lists = map[string]wholeList{}
		}
		for k, x := range r.lists {
			if time.Since(x.at) > wholeListAge {
				delete(r.lists, k)
			}
		}
		r.lists[key] = l
		r.mu.Unlock()
	}
	n := len(l.albums)
	return l.albums[min(offset, n):min(offset+size, n)], nil
}

// allAlbums reads one of Navidrome's lists to its end.
func (s *Server) allAlbums(ctx context.Context, typ string, extra url.Values) ([]subsonic.Album, error) {
	cr := s.creds()
	var all []subsonic.Album
	seen := map[string]bool{}
	for at := 0; ; at += libraryPage {
		page, err := s.sub.AlbumList(ctx, cr, typ, libraryPage, at, extra)
		if err != nil {
			return nil, err
		}
		for _, a := range page {
			if !seen[a.ID] { // moved while it was read
				seen[a.ID] = true
				all = append(all, a)
			}
		}
		if len(page) < libraryPage {
			return s.sub.Expand(ctx, cr, all)
		}
	}
}

// albumPage is a page of one of Navidrome's lists. With albums split into
// editions, its own pages no longer say how far one has come.
func (s *Server) albumPage(ctx context.Context, typ string, size, offset int, extra url.Values) ([]subsonic.Album, error) {
	if !s.sub.Editions().Any() {
		return s.sub.AlbumList(ctx, s.creds(), typ, size, offset, extra)
	}
	return s.wholeList("editions\x00"+typ+"\x00"+extra.Encode(), size, offset, func() ([]subsonic.Album, error) {
		return s.allAlbums(ctx, typ, extra)
	})
}

// reversedAlbums is a page of Navidrome's list from the end. Navidrome can
// neither turn a list around nor say how long it is.
func (s *Server) reversedAlbums(ctx context.Context, typ string, size, offset int, extra url.Values) ([]subsonic.Album, error) {
	return s.wholeList(typ+"\x00"+extra.Encode(), size, offset, func() ([]subsonic.Album, error) {
		all, err := s.allAlbums(ctx, typ, extra)
		slices.Reverse(all)
		return all, err
	})
}
