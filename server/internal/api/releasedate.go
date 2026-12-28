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

// An album has a year, when it first came out, and a release date, when this
// edition did: for a reissue they are far apart. The date is YYYY, YYYY-MM or
// YYYY-MM-DD, as much of it as is known. What is set in Liner goes before the
// file's.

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

// sourceReleaseDate is the date Navidrome knows: only that of files with a
// release date tag.
func sourceReleaseDate(a *subsonic.Album) string {
	d := a.ReleaseDate
	if d == nil || d.Year <= 0 {
		return ""
	}
	s := fmt.Sprintf("%04d", d.Year)
	if d.Month > 0 {
		s += fmt.Sprintf("-%02d", d.Month)
		if d.Day > 0 {
			s += fmt.Sprintf("-%02d", d.Day)
		}
	}
	s, _ = parseReleaseDate(s)
	return s
}

type albumDates struct {
	Year int
	Date string
}

// datesOf are the year and date shown. An album whose first year nobody knows
// is as old as its edition. Navidrome's own year is the original one, if the
// files have it.
func datesOf(a *subsonic.Album, m store.AlbumMeta) albumDates {
	date := cmp.Or(m.ReleaseDate, sourceReleaseDate(a))
	return albumDates{cmp.Or(m.Year, max(a.Year, 0), releaseYear(date)), date}
}

// compareDates is by release date, or the year where there is none.
func compareDates(a, b albumDates, desc bool) int {
	return compareReleaseDates(cmp.Or(a.Date, yearDate(a.Year)), cmp.Or(b.Date, yearDate(b.Year)), desc)
}

// compareYears is by the first year, and by release date within one.
func compareYears(a, b albumDates, desc bool) int {
	return cmp.Or(compareReleaseDates(yearDate(a.Year), yearDate(b.Year), desc), compareDates(a, b, desc))
}

func yearDate(year int) string {
	if year <= 0 {
		return ""
	}
	return fmt.Sprintf("%04d", year)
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

// albumsByDate is a page of all albums by release date, year or purchase (typ).
// Navidrome knows nothing of those set in Liner.
func (s *Server) albumsByDate(ctx context.Context, typ, order string, size, offset int) ([]subsonic.Album, error) {
	return s.wholeList(typ+"\x00"+order, size, offset, func() ([]subsonic.Album, error) {
		if typ == byPurchase {
			return s.albumsByPurchase(ctx, order)
		}
		return s.allByDate(ctx, typ, order)
	})
}

func (s *Server) allByDate(ctx context.Context, typ, order string) ([]subsonic.Album, error) {
	compare := compareDates
	if typ == byYear {
		compare = compareYears
	}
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
	dates := make(map[string]albumDates, len(all))
	for i := range all {
		dates[all[i].ID] = datesOf(&all[i], byAlbum[all[i].ID])
	}
	// albums of the same date stay sorted by name
	slices.SortStableFunc(all, func(a, b subsonic.Album) int {
		return compare(dates[a.ID], dates[b.ID], order == "desc")
	})
	return all, nil
}
