package lyrics

import (
	"math"
	"regexp"
	"sort"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

var (
	reBrackets = regexp.MustCompile(`[(\[{【「『（].*?[)\]}】」』）]`)
	reFeat     = regexp.MustCompile(`\b(feat|ft|featuring)\.?\s.*$`)
)

// Normalize lowercases, strips bracketed suffixes ("(feat. …)", "[Remastered]")
// and removes spaces, punctuation and symbols for fuzzy comparison.
func Normalize(s string) string {
	s = strings.ToLower(norm.NFKC.String(s))
	s = reBrackets.ReplaceAllString(s, " ")
	s = reFeat.ReplaceAllString(s, " ")
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) || unicode.IsSymbol(r) {
			return -1
		}
		return r
	}, s)
}

func bigrams(s []rune) map[string]int {
	m := map[string]int{}
	if len(s) < 2 {
		if len(s) == 1 {
			m[string(s)] = 1
		}
		return m
	}
	for i := 0; i < len(s)-1; i++ {
		m[string(s[i:i+2])]++
	}
	return m
}

// Similarity is a Sørensen–Dice coefficient over normalized bigrams, in [0,1].
func Similarity(a, b string) float64 {
	return normalizedSimilarity(Normalize(a), Normalize(b))
}

func normalizedSimilarity(x, y string) float64 {
	if x == "" && y == "" {
		return 1
	}
	if x == "" || y == "" {
		return 0
	}
	if x == y {
		return 1
	}
	rx, ry := []rune(x), []rune(y)
	if strings.Contains(x, y) || strings.Contains(y, x) {
		mn, mx := float64(min(len(rx), len(ry))), float64(max(len(rx), len(ry)))
		return 0.85*(mn/mx) + 0.15
	}
	A, B := bigrams(rx), bigrams(ry)
	inter, total := 0, 0
	for _, n := range A {
		total += n
	}
	for g, n := range B {
		total += n
		inter += min(n, A[g])
	}
	return 2 * float64(inter) / float64(total)
}

// Rank scores candidates against the query, best first.
func Rank(cs []Candidate, q Query) []Candidate {
	for i := range cs {
		c := &cs[i]
		title := Similarity(q.Title, c.Title)
		artist, album := 0.5, 0.5
		if q.Artist != "" {
			artist = Similarity(q.Artist, c.Artist)
		}
		if q.Album != "" {
			album = Similarity(q.Album, c.Album)
		}
		dur := 0.5
		c.DurationDiff = nil
		if q.Duration > 0 && c.Duration > 0 {
			delta := c.Duration - q.Duration
			c.DurationDiff = &delta
			d := math.Abs(delta)
			switch {
			case d <= 2:
				dur = 1
			case d >= 20:
				dur = 0
			default:
				dur = 1 - (d-2)/18
			}
		}
		score := title*40 + artist*25 + album*7 + dur*20
		if c.Synced != "" {
			score += 6
		}
		if c.WordSynced {
			score += 2
		}
		if c.Translation != "" {
			score += 1
		}
		if c.Synced == "" && c.Plain == "" && !c.Instrumental {
			score -= 30
		}
		c.Score = math.Round(score*10) / 10
	}
	sort.SliceStable(cs, func(i, j int) bool { return cs[i].Score > cs[j].Score })
	return cs
}

// Reliable is the score from which a candidate can be taken for the song
// without a human picking it: title, artist and duration must all match well.
const Reliable = 75

// prefer moves the reliable candidates of one source to the front of a ranked
// list. Lyrics without times never go before reliable ones with times,
// whatever their source.
func prefer(cs []Candidate, source string) []Candidate {
	if source == "" {
		return cs
	}
	class := func(c Candidate) int {
		switch {
		case c.Score < Reliable || (c.Synced == "" && c.Plain == "" && !c.Instrumental):
			return 4
		case c.Synced != "" && c.Provider == source:
			return 0
		case c.Synced != "":
			return 1
		case c.Provider == source:
			return 2
		}
		return 3
	}
	sort.SliceStable(cs, func(i, j int) bool { return class(cs[i]) < class(cs[j]) })
	return cs
}
