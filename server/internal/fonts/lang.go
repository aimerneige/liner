package fonts

import (
	"encoding/binary"
	"regexp"
	"sort"
	"unicode"
)

// The languages a font can be filed under. A font that covers several (a
// Pan-CJK one, or a Chinese font with kana) goes under the one it is made
// for.
const (
	LangHans  = "zh-Hans" // simplified Chinese
	LangHant  = "zh-Hant" // traditional Chinese
	LangJa    = "ja"
	LangKo    = "ko"
	LangLatin = "latin" // Latin script, no CJK
	LangOther = "other" // anything else, or unknown
)

// Characters that tell the scripts apart. The Chinese sets are ones
// Japanese fonts lack: simplified forms, and traditional ones from Big5 that
// JIS leaves out. Chinese and Korean character sets carry kana, so kana come
// last.
var (
	hansSample   = []rune("们这说时让么东车门间")
	hantSample   = []rune("們妳嗎啦喔")
	kanaSample   = []rune("あいうえおかきくけこアイウエオ")
	hangulSample = []rune("가나다라마바사아자차한글")
	hanSample    = []rune("一人大中日月水火山天")
	latinSample  = []rune("AEIOUaeiou")
)

type langHints struct {
	// names is every family name of the font, English and local.
	names string
	// nameLangs is the CJK languages the name table has names in.
	nameLangs []string
	// codePages is the CJK languages OS/2 claims.
	codePages []string
	// has says whether the font maps a character; nil when unknown.
	has func(rune) bool
}

// detectLang files a font under one language: what its name says first,
// then the language of its local names, the code pages it claims, and last
// the characters it has.
func detectLang(h langHints) string {
	if l := langFromName(h.names); l != "" {
		return l
	}
	if len(h.nameLangs) == 1 {
		return h.nameLangs[0]
	}
	if len(h.codePages) == 1 {
		return h.codePages[0]
	}
	if h.has == nil {
		if l := langFromScript(h.names); l != "" {
			return l
		}
		return LangOther
	}
	all := func(s []rune) bool {
		n := 0
		for _, r := range s {
			if h.has(r) {
				n++
			}
		}
		return n >= len(s)-1 // one missing is still the script
	}
	switch {
	case all(hansSample):
		return LangHans
	case all(hangulSample):
		return LangKo
	case all(hantSample):
		return LangHant
	case all(kanaSample):
		return LangJa
	case all(hanSample):
		return LangHant
	case all(latinSample):
		return LangLatin
	}
	return LangOther
}

var nameToken = regexp.MustCompile(`(?:^|[^A-Za-z]|[a-z])(SC|CN|GB|GBK|GB2312|Hans|TC|HK|TW|Hant|Big5|JP|KR)(?:$|[^A-Za-z]|[A-Z][a-z])`)

// langFromName reads the region code font makers put in names, such as
// "Noto Sans CJK SC", "SourceHanSansTC" or "FZLanTingHei-B-GBK".
func langFromName(names string) string {
	for _, m := range nameToken.FindAllStringSubmatch(names, -1) {
		switch m[1] {
		case "SC", "CN", "GB", "GBK", "GB2312", "Hans":
			return LangHans
		case "TC", "HK", "TW", "Hant", "Big5":
			return LangHant
		case "JP":
			return LangJa
		case "KR":
			return LangKo
		}
	}
	return ""
}

// langFromScript goes by the letters of a name, for a file this package
// cannot read: kana or hangul say Japanese or Korean, han Chinese.
func langFromScript(names string) string {
	han := false
	for _, r := range names {
		switch {
		case unicode.In(r, unicode.Hiragana, unicode.Katakana):
			return LangJa
		case unicode.Is(unicode.Hangul, r):
			return LangKo
		case unicode.Is(unicode.Han, r):
			han = true
		}
	}
	if han {
		return LangHans
	}
	return "" // a Latin name says nothing about the glyphs
}

// windowsLang is the language of a Windows name record, when CJK.
func windowsLang(lang uint16) string {
	switch lang {
	case 0x0804, 0x1004:
		return LangHans
	case 0x0404, 0x0c04, 0x1404:
		return LangHant
	case 0x0411:
		return LangJa
	case 0x0412:
		return LangKo
	}
	return ""
}

// nameLangs lists the CJK languages of the family names in a name table.
func nameLangs(t []byte) []string {
	if len(t) < 6 {
		return nil
	}
	set := map[string]bool{}
	count := int(binary.BigEndian.Uint16(t[2:]))
	for i := 0; i < count; i++ {
		e := 6 + i*12
		if e+12 > len(t) {
			break
		}
		id := binary.BigEndian.Uint16(t[e+6:])
		if binary.BigEndian.Uint16(t[e:]) != 3 || (id != 1 && id != 16) {
			continue
		}
		if l := windowsLang(binary.BigEndian.Uint16(t[e+4:])); l != "" {
			set[l] = true
		}
	}
	return sortedKeys(set)
}

// codePages lists the CJK code pages OS/2 says the font covers.
func codePages(os2 []byte) []string {
	if len(os2) < 86 || binary.BigEndian.Uint16(os2) < 1 {
		return nil
	}
	bits := binary.BigEndian.Uint32(os2[78:])
	set := map[string]bool{}
	for bit, l := range map[uint]string{17: LangJa, 18: LangHans, 19: LangKo, 20: LangHant, 21: LangKo} {
		if bits&(1<<bit) != 0 {
			set[l] = true
		}
	}
	return sortedKeys(set)
}

func sortedKeys(set map[string]bool) []string {
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// cmapLookup reads the Unicode subtable of a cmap: format 12 when there is
// one, else format 4. Nil when there is neither.
func cmapLookup(t []byte) func(rune) bool {
	if len(t) < 4 {
		return nil
	}
	n := int(binary.BigEndian.Uint16(t[2:]))
	var best func(rune) bool
	bestRank := 0
	for i := 0; i < n; i++ {
		e := 4 + i*8
		if e+8 > len(t) {
			break
		}
		platform := binary.BigEndian.Uint16(t[e:])
		encoding := binary.BigEndian.Uint16(t[e+2:])
		off := int(binary.BigEndian.Uint32(t[e+4:]))
		if off+4 > len(t) || !(platform == 0 || (platform == 3 && (encoding == 1 || encoding == 10))) {
			continue
		}
		sub := t[off:]
		var f func(rune) bool
		rank := 0
		switch binary.BigEndian.Uint16(sub) {
		case 12:
			f, rank = cmap12(sub), 2
		case 4:
			f, rank = cmap4(sub), 1
		}
		if f != nil && rank > bestRank {
			best, bestRank = f, rank
		}
	}
	return best
}

func cmap12(t []byte) func(rune) bool {
	if len(t) < 16 {
		return nil
	}
	n := int(binary.BigEndian.Uint32(t[12:]))
	if n < 0 || 16+n*12 > len(t) {
		return nil
	}
	return func(r rune) bool {
		c := uint32(r)
		lo, hi := 0, n
		for lo < hi {
			m := (lo + hi) / 2
			g := t[16+m*12:]
			switch {
			case c < binary.BigEndian.Uint32(g):
				hi = m
			case c > binary.BigEndian.Uint32(g[4:]):
				lo = m + 1
			default:
				return binary.BigEndian.Uint32(g[8:])+c-binary.BigEndian.Uint32(g) != 0
			}
		}
		return false
	}
}

func cmap4(t []byte) func(rune) bool {
	if len(t) < 14 {
		return nil
	}
	segs := int(binary.BigEndian.Uint16(t[6:])) / 2
	ends, starts, deltas, ranges := 14, 16+segs*2, 16+segs*4, 16+segs*6
	if ranges+segs*2 > len(t) {
		return nil
	}
	u16 := func(at int) int {
		if at < 0 || at+2 > len(t) {
			return 0
		}
		return int(binary.BigEndian.Uint16(t[at:]))
	}
	return func(r rune) bool {
		if r > 0xffff {
			return false
		}
		c := int(r)
		for i := 0; i < segs; i++ {
			if c > u16(ends+i*2) {
				continue
			}
			start := u16(starts + i*2)
			if c < start {
				return false
			}
			ro := u16(ranges + i*2)
			if ro == 0 {
				return (c+u16(deltas+i*2))&0xffff != 0
			}
			g := u16(ranges + i*2 + ro + (c-start)*2)
			return g != 0
		}
		return false
	}
}
