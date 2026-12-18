package langtag

import (
	"regexp"
	"strings"
	"unicode"
)

// Romaji is the tag of Japanese in Latin letters.
const Romaji = "ja-Latn"

var reRomaji = regexp.MustCompile(`^(?:(?:kk?|ss?|tt?|n|h|m|y|r|w|g|z|j|d|b|pp?|f|k?ky|s?sh|s?sy|[ct]?ch|t?ty|t?ts|ny|hy|my|ry|gy|by|p?py|jy|zy)?[aiueoāīūēōâîûêô]|n'?)+$`)

// IsRomaji reports whether titles, known to be another spelling of Japanese
// ones, spell them out in Latin letters rather than translate them: most of
// their words are made of Japanese syllables.
func IsRomaji(titles []string) bool {
	words, romaji := 0, 0
	for _, t := range titles {
		for _, w := range strings.FieldsFunc(strings.ToLower(t), func(r rune) bool { return !unicode.IsLetter(r) && r != '\'' }) {
			words++
			if reRomaji.MatchString(w) {
				romaji++
			}
		}
	}
	return words > 0 && romaji*5 >= words*3
}

// OfRelease is the tag for a tracklist's language (ISO 639-3) and script (ISO
// 15924), in the form the interface names languages; Unknown if there is none.
func OfRelease(lang, script string) string {
	switch lang {
	case "jpn":
		if script == "Latn" {
			return Romaji
		}
		return "ja"
	case "zho", "cmn", "yue":
		switch script {
		case "Hant":
			return "zh-TW"
		case "Latn":
			return "zh-Latn"
		}
		return "zh-CN"
	case "kor":
		if script == "Latn" {
			return "ko-Latn"
		}
		return "ko"
	}
	if t, ok := iso3[lang]; ok {
		return t
	}
	return Unknown
}

var iso3 = map[string]string{
	"eng": "en", "deu": "de", "fra": "fr", "ita": "it", "spa": "es", "por": "pt", "rus": "ru",
	"tha": "th", "vie": "vi", "ind": "id",
}
