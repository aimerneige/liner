package api

import (
	"cmp"
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"liner/internal/store"
	"liner/internal/subsonic"
)

// An album's release date is YYYY, YYYY-MM or YYYY-MM-DD, as much of it as is
// known. The one set in Liner goes before the file's. Its year is the album's.

var reDate = regexp.MustCompile(`^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?$`)

// parseReleaseDate tidies a date somebody typed ("2019.6.19"); false if there
// is no such day.
func parseReleaseDate(s string) (string, bool) {
	m := reDate.FindStringSubmatch(strings.TrimSpace(s))
	if m == nil || m[1] < "1000" {
		return "", false
	}
	full := m[1]
	for _, part := range m[2:] {
		if len(part) < 2 {
			part = "01"[:2-len(part)] + part // "6" is 06, and nothing is 01
		}
		full += "-" + part
	}
	if _, err := time.Parse(time.DateOnly, full); err != nil {
		return "", false
	}
	switch {
	case m[2] == "":
		return full[:4], true
	case m[3] == "":
		return full[:7], true
	}
	return full, true
}

// releaseYear is 0 for an unknown date.
func releaseYear(date string) int {
	year := 0
	if len(date) >= 4 {
		_, _ = fmt.Sscanf(date[:4], "%d", &year)
	}
	return year
}

// sourceReleaseDate is the date Navidrome knows: it reports a day only for
// files with a release date tag, else the year alone.
func sourceReleaseDate(a *subsonic.Album) string {
	if d := a.ReleaseDate; d != nil && d.Year > 0 {
		s := fmt.Sprintf("%04d", d.Year)
		if d.Month > 0 {
			s += fmt.Sprintf("-%02d", d.Month)
			if d.Day > 0 {
				s += fmt.Sprintf("-%02d", d.Day)
			}
		}
		if s, ok := parseReleaseDate(s); ok {
			return s
		}
	}
	return yearDate(a.Year)
}

func yearDate(year int) string {
	if year <= 0 {
		return ""
	}
	return fmt.Sprintf("%04d", year)
}

// albumReleaseDate is the date shown: Liner's, or else the file's.
func albumReleaseDate(a *subsonic.Album, m store.AlbumMeta) string {
	// rows from before there were dates have only a year
	return cmp.Or(m.ReleaseDate, yearDate(m.Year), sourceReleaseDate(a))
}

// compareReleaseDates puts an album without a date last in either direction. A
// year by itself comes before the days in it.
func compareReleaseDates(a, b string, desc bool) int {
	if a == "" || b == "" {
		return cmp.Compare(b, a) // at most one of them has a date
	}
	if desc {
		return cmp.Compare(b, a)
	}
	return cmp.Compare(a, b)
}

// albumsByReleaseDate is a page of all albums by release date. Navidrome can
// sort by year at most and knows nothing of Liner's dates.
func (s *Server) albumsByReleaseDate(ctx context.Context, order string, size, offset int) ([]subsonic.Album, error) {
	return s.wholeList(byReleaseDate+"\x00"+order, size, offset, func() ([]subsonic.Album, error) {
		all, err := s.allAlbums(ctx, "alphabeticalByName", nil)
		if err != nil {
			return nil, err
		}
		var metas []store.AlbumMeta
		if err := s.db.Select("album_id", "release_date", "year").Where("release_date <> '' OR year <> 0").Find(&metas).Error; err != nil {
			return nil, err
		}
		byAlbum := make(map[string]store.AlbumMeta, len(metas))
		for _, m := range metas {
			byAlbum[m.AlbumID] = m
		}
		dates := make(map[string]string, len(all))
		for i := range all {
			dates[all[i].ID] = albumReleaseDate(&all[i], byAlbum[all[i].ID])
		}
		// albums of the same date stay sorted by name
		slices.SortStableFunc(all, func(a, b subsonic.Album) int {
			return compareReleaseDates(dates[a.ID], dates[b.ID], order == "desc")
		})
		return all, nil
	})
}
