// Package langtag names the language of a lyric translation.
package langtag

import (
	"regexp"
	"strings"
	"unicode"
)

// Unknown is the tag of a translation whose language nobody gave.
const Unknown = "und"

var reTag = regexp.MustCompile(`^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$`)

// Normalize returns tag in its usual case (zh-Hant-TW, pt-BR), or "" if it is
// not a language tag.
func Normalize(tag string) string {
	tag = strings.ReplaceAll(strings.TrimSpace(tag), "_", "-")
	if len(tag) > 35 || !reTag.MatchString(tag) {
		return ""
	}
	parts := strings.Split(tag, "-")
	parts[0] = strings.ToLower(parts[0])
	for i := 1; i < len(parts); i++ {
		p := parts[i]
		switch {
		case len(p) == 2 && isAlpha(p):
			parts[i] = strings.ToUpper(p)
		case len(p) == 4 && isAlpha(p):
			parts[i] = strings.ToUpper(p[:1]) + strings.ToLower(p[1:])
		default:
			parts[i] = strings.ToLower(p)
		}
	}
	return strings.Join(parts, "-")
}

func isAlpha(s string) bool {
	for _, r := range s {
		if r > unicode.MaxASCII || !unicode.IsLetter(r) {
			return false
		}
	}
	return true
}

// Guess names the language of a translation from its script. Only scripts that
// point to one language are told apart; anything else is Unknown, for a person
// to name.
func Guess(text string) string {
	var han, kana, hangul, letters int
	for _, r := range text {
		switch {
		case unicode.In(r, unicode.Hiragana, unicode.Katakana):
			kana++
		case unicode.Is(unicode.Hangul, r):
			hangul++
		case unicode.Is(unicode.Han, r):
			han++
		}
		if unicode.IsLetter(r) {
			letters++
		}
	}
	switch {
	case letters == 0:
		return Unknown
	case kana*20 > letters:
		return "ja"
	case hangul*5 > letters:
		return "ko"
	case han*5 > letters:
		return "zh-CN"
	}
	return Unknown
}
