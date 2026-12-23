// Package encfix repairs mojibake: text that was stored in a legacy
// encoding (CP949, Shift_JIS, GBK, ...) and then read as Latin-1, so that
// for example のぶなが shows up as "ªÎªÖªÊª¬". Each character of such text
// is still one original byte, so the bytes can be recovered and decoded
// again with the right encoding.
package encfix

import (
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/korean"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/traditionalchinese"
	xunicode "golang.org/x/text/encoding/unicode"
)

// Encoding is a legacy encoding; the web client names it by its ID.
type Encoding struct {
	ID  string `json:"id"`
	enc encoding.Encoding
}

// Encodings are the source encodings tried, most common first.
var Encodings = []Encoding{
	{"utf8", xunicode.UTF8},
	{"shift_jis", japanese.ShiftJIS},
	{"euc-jp", japanese.EUCJP},
	{"cp949", korean.EUCKR},
	{"gbk", simplifiedchinese.GB18030},
	{"big5", traditionalchinese.Big5},
	{"cp1251", charmap.Windows1251},
}

// Bytes recovers the original bytes of a string read as Latin-1 (or
// Windows-1252). ok is false when the string cannot have come from a
// single-byte reading or has nothing outside ASCII to repair.
func Bytes(s string) (b []byte, ok bool) {
	hi := false
	for _, r := range s {
		if r >= 0x80 {
			hi = true
			break
		}
	}
	if !hi {
		return nil, false
	}
	if b, err := charmap.ISO8859_1.NewEncoder().Bytes([]byte(s)); err == nil {
		return b, true
	}
	if b, err := charmap.Windows1252.NewEncoder().Bytes([]byte(s)); err == nil {
		return b, true
	}
	return nil, false
}

// Decode re-reads s with the given encoding. ok is false when s is not
// mojibake-shaped or its bytes are not valid in that encoding.
func Decode(s, id string) (string, bool) {
	b, ok := Bytes(s)
	if !ok {
		return s, false
	}
	var enc encoding.Encoding
	for _, e := range Encodings {
		if e.ID == id {
			enc = e.enc
		}
	}
	if enc == nil {
		return s, false
	}
	if id == "utf8" {
		if !utf8.Valid(b) {
			return s, false
		}
		return string(b), true
	}
	out, err := enc.NewDecoder().Bytes(b)
	if err != nil || strings.ContainsRune(string(out), utf8.RuneError) {
		return s, false
	}
	return string(out), true
}

// Score rates how much a string looks like real text, per character:
// letters and CJK score high; stray Latin-1 symbols, half-width katakana,
// private-use and control characters (typical of a wrong decoding) score
// low.
func Score(s string) float64 {
	n, total := 0, 0.0
	for _, r := range s {
		n++
		total += runeScore(r)
	}
	if n == 0 {
		return 0
	}
	return total / float64(n)
}

func runeScore(r rune) float64 {
	switch {
	case r == utf8.RuneError:
		return -10
	case r < 0x80:
		if r < 0x20 && r != '\t' {
			return -5
		}
		return 1
	case r >= 0x80 && r < 0xA0:
		return -5
	case r >= 0xA0 && r <= 0xFF:
		if unicode.IsLetter(r) {
			return -0.5 // é, ü: fine in real text, but rare next to each other
		}
		return -2
	case r >= 0x3040 && r <= 0x30FF, // kana
		r >= 0x4E00 && r <= 0x9FFF, // CJK
		r >= 0xAC00 && r <= 0xD7A3, // Hangul
		r >= 0x3000 && r <= 0x303F, // CJK punctuation
		r >= 0xFF01 && r <= 0xFF5E: // full-width forms
		return 2
	case r >= 0x3400 && r <= 0x4DBF: // rare CJK extension A
		return 0
	case r >= 0xFF61 && r <= 0xFF9F: // half-width katakana
		return -3
	case r >= 0xE000 && r <= 0xF8FF: // private use
		return -8
	case unicode.Is(unicode.Cyrillic, r), unicode.Is(unicode.Greek, r):
		return 1
	case unicode.IsLetter(r):
		return 0.5
	case unicode.IsControl(r):
		return -5
	}
	return -1
}

// Result is one encoding tried over a set of strings.
type Result struct {
	Encoding
	Valid   int      `json:"valid"`   // strings it decodes
	Invalid int      `json:"invalid"` // strings whose bytes are invalid in it
	Score   float64  `json:"score"`   // mean score of the decoded strings
	Gain    float64  `json:"gain"`    // Score minus the mean score of the originals
	Texts   []string `json:"texts"`   // decoded strings, the original where not decodable
	Lossy   bool     `json:"lossy"`   // decoded text has "?" next to non-ASCII: characters lost before the tag was written
	common  float64  // how much of it are everyday characters
}

// Analysis ranks the encodings for a set of strings (e.g. every tag of an
// album, which was tagged in one go and so shares one encoding).
type Analysis struct {
	Suspects []bool   `json:"suspects"` // per string: mojibake-shaped
	Results  []Result `json:"results"`  // best first
}

func Analyze(texts []string) Analysis {
	a := Analysis{Suspects: make([]bool, len(texts)), Results: []Result{}}
	orig, cnt := 0.0, 0
	for i, s := range texts {
		_, ok := Bytes(s)
		a.Suspects[i] = ok
		if ok {
			orig += Score(s)
			cnt++
		}
	}
	if cnt == 0 {
		return a
	}
	orig /= float64(cnt)
	for _, e := range Encodings {
		r := Result{Encoding: e, Texts: make([]string, len(texts))}
		sum := 0.0
		for i, s := range texts {
			r.Texts[i] = s
			if !a.Suspects[i] {
				continue
			}
			if out, ok := Decode(s, e.ID); ok {
				r.Texts[i] = out
				r.Valid++
				sum += Score(out)
				r.common += commonShare(s, e.ID)
				if lossy(out) {
					r.Lossy = true
				}
			} else {
				r.Invalid++
			}
		}
		if r.Valid > 0 {
			r.Score = sum / float64(r.Valid)
			r.common /= float64(r.Valid)
			// kanji alone are more likely Chinese or Korean in an encoding of
			// the same layout: Japanese has kana somewhere on an album
			if e.ID == "euc-jp" && !strings.ContainsFunc(strings.Join(r.Texts, ""), isKana) {
				r.common = 0
			}
		}
		r.Gain = r.Score - orig
		a.Results = append(a.Results, r)
	}
	sort.SliceStable(a.Results, func(i, j int) bool {
		x, y := a.Results[i], a.Results[j]
		// Prefer the encoding that decodes everything; then the best text.
		if x.Invalid != y.Invalid {
			return x.Invalid < y.Invalid
		}
		return rank(x) > rank(y)
	})
	return a
}

// rank orders encodings that decode every string. Multi-byte UTF-8 is
// self-checking (random bytes are almost never valid UTF-8), so when it
// decodes everything it beats encodings that accept nearly any byte pair.
func rank(r Result) float64 {
	if r.ID == "utf8" && r.Valid > 0 {
		return r.Score + 2
	}
	return r.Score + r.common
}

// everyday is where the East Asian encodings keep the characters in daily use:
// the ranges of the first byte. The rare ones come after them, and that is
// where text of another encoding ends up: "周杰伦" in GBK is as valid in Big5,
// but made of characters nobody writes.
var everyday = map[string][][2]byte{
	"cp949":     {{0xA1, 0xA3}, {0xAA, 0xAB}, {0xB0, 0xC8}},
	"shift_jis": {{0x81, 0x83}, {0x88, 0x97}},
	"euc-jp":    {{0xA1, 0xA5}, {0xB0, 0xCF}},
	"gbk":       {{0xA1, 0xA3}, {0xB0, 0xD7}},
	"big5":      {{0xA1, 0xA1}, {0xA4, 0xC6}},
}

func isKana(r rune) bool { return r >= 0x3041 && r <= 0x30FA }

// commonShare is how many of a string's two-byte characters are everyday ones, 0 to 1.
func commonShare(s, id string) float64 {
	zones := everyday[id]
	b, ok := Bytes(s)
	if zones == nil || !ok {
		return 0
	}
	common, all := 0, 0
	for i := 0; i < len(b); i++ {
		if b[i] < 0x80 || i+1 == len(b) || (id == "shift_jis" && b[i] >= 0xA1 && b[i] <= 0xDF) {
			continue
		}
		all++
		// GBK and CP949 put what they added later at second bytes below A1
		if id == "big5" || id == "shift_jis" || b[i+1] >= 0xA1 {
			for _, z := range zones {
				if b[i] >= z[0] && b[i] <= z[1] {
					common++
				}
			}
		}
		i++
	}
	if all == 0 {
		return 0
	}
	return float64(common) / float64(all)
}

// lossy reports a "?" touching a non-ASCII character: the tagging program
// could not represent a character in the target encoding and wrote "?".
func lossy(s string) bool {
	rs := []rune(s)
	for i, r := range rs {
		if r != '?' {
			continue
		}
		if (i > 0 && rs[i-1] >= 0x80) || (i+1 < len(rs) && rs[i+1] >= 0x80) {
			return true
		}
	}
	return false
}
