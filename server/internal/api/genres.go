package api

import (
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// foldGenre is what the spellings of one genre have in common, as J-Pop, JPOP
// and j pop: width, case, spaces and hyphens do not count. Words that mean the
// same are not guessed at. foldGenre in web/src/lib/genre.ts does the same.
//
// It only groups: a genre is stored and sent as it is spelled.
func foldGenre(genre string) string {
	g := strings.TrimSpace(strings.ToLower(norm.NFKC.String(genre)))
	folded := strings.Map(func(r rune) rune {
		if r == '_' || r == '\u2212' || unicode.IsSpace(r) || unicode.Is(unicode.Pd, r) {
			return -1
		}
		return r
	}, g)
	if folded == "" {
		return g
	}
	return folded
}

// genreNames counts the spellings of each genre, by foldGenre.
type genreNames map[string]map[string]int

func (g genreNames) add(genre string) {
	name, key := strings.TrimSpace(genre), foldGenre(genre)
	if key == "" {
		return
	}
	if g[key] == nil {
		g[key] = map[string]int{}
	}
	g[key][name]++
}

// name is the most common spelling of a genre, empty for one not added.
func (g genreNames) name(key string) string {
	best, most := "", 0
	for name, n := range g[key] {
		if n > most || n == most && name < best {
			best, most = name, n
		}
	}
	return best
}
