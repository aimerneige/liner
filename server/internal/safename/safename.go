// Package safename makes strings safe as single file or folder names on
// Linux, macOS and Windows.
package safename

import (
	"path"
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxBytes leaves room for an extension and a " (2)" in the 255 bytes most
// file systems allow.
const MaxBytes = 200

var unsafeChars = strings.NewReplacer(
	"/", "／", "\\", "＼", ":", "：", "*", "＊", "?", "？", `"`, "＂", "<", "＜", ">", "＞", "|", "｜",
)

// Part makes s safe as one folder or stem name everywhere: characters Windows
// refuses become their full-width forms, control characters go, leading dots
// are neutralized, trailing dots and spaces are trimmed, and Windows reserved
// device names are prefixed with "_".
func Part(s string) string {
	return finish(cutUTF8(clean(s), MaxBytes))
}

// existingBytes leaves room for a " (2)" in the 255 bytes a file name may have.
const existingBytes = 245

// Existing is for names that files have already. They stay as they are, double
// spaces and all, since cue sheets and playlists refer to them; only what some
// system refuses is changed.
func Existing(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, unsafeChars.Replace(s))
	if ext := path.Ext(s); len(s) > existingBytes && len(ext) <= 16 {
		s = cutUTF8(s[:len(s)-len(ext)], existingBytes-len(ext)) + ext
	}
	return finish(cutUTF8(s, existingBytes))
}

func clean(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(unsafeChars.Replace(s)), " ")
	if strings.HasPrefix(s, ".") {
		s = "．" + s[1:]
	}
	return strings.TrimRight(s, ". ")
}

func cutUTF8(s string, max int) string {
	if len(s) <= max {
		return s
	}
	cut := max
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

func finish(s string) string {
	s = strings.TrimRight(s, ". ")
	if s == "" {
		return "_"
	}
	if isWindowsReserved(s) {
		return "_" + s
	}
	return s
}

func isWindowsReserved(s string) bool {
	base, _, _ := strings.Cut(s, ".")
	base = strings.TrimRight(base, " ")
	switch strings.ToUpper(base) {
	case "CON", "PRN", "AUX", "NUL",
		"COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
		"LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9":
		return true
	}
	return false
}
