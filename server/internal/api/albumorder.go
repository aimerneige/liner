package api

import (
	"context"
	"net/url"
	"slices"
	"sync"
	"time"

	"liner/internal/subsonic"
)

// listOrder is the direction Navidrome itself lists this type in: names and
// years going up, dates and numbers of plays going down.
func listOrder(typ string) string {
	switch typ {
	case "alphabeticalByName", "alphabeticalByArtist", "byYear", "byGenre":
		return "asc"
	}
	return "desc"
}

// reversedLists keeps the lists turned around while they are paged through.
type reversedLists struct {
	mu    sync.Mutex
	lists map[string]reversedList
}

type reversedList struct {
	at     time.Time
	albums []subsonic.Album
}

const reversedAge = 10 * time.Minute

// reversedAlbums is a page of Navidrome's list from the end. Navidrome can
// neither turn a list around nor say how long it is, so it is read whole for
// the first page; the later ones come from what was read then.
func (s *Server) reversedAlbums(ctx context.Context, typ string, size, offset int, extra url.Values) ([]subsonic.Album, error) {
	cr := s.creds()
	key := cr.Base + "\x00" + cr.User + "\x00" + typ + "\x00" + extra.Encode()
	r := &s.reversed
	r.mu.Lock()
	l, ok := r.lists[key]
	r.mu.Unlock()
	if offset == 0 || !ok || time.Since(l.at) > reversedAge {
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
				break
			}
		}
		slices.Reverse(all)
		l = reversedList{time.Now(), all}
		r.mu.Lock()
		if r.lists == nil {
			r.lists = map[string]reversedList{}
		}
		for k, x := range r.lists {
			if time.Since(x.at) > reversedAge {
				delete(r.lists, k)
			}
		}
		r.lists[key] = l
		r.mu.Unlock()
	}
	n := len(l.albums)
	return l.albums[min(offset, n):min(offset+size, n)], nil
}
