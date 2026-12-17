package langtag

import "testing"

func TestNormalize(t *testing.T) {
	for in, want := range map[string]string{"zh-cn": "zh-CN", "ZH_hant_tw": "zh-Hant-TW", "en": "en", "es-419": "es-419", "x": "", "en us": "", "": ""} {
		if got := Normalize(in); got != want {
			t.Errorf("Normalize(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestGuess(t *testing.T) {
	for in, want := range map[string]string{
		"[00:01.00]如果是梦\n[00:02.00]该有多好":    "zh-CN",
		"[00:01.00]夢なら どれほど良かったでしょう":        "ja",
		"[00:01.00]꿈이라면 좋을 텐데":              "ko",
		"[00:01.00]If only it were a dream": "und",
		"[00:01.00]":                        "und",
	} {
		if got := Guess(in); got != want {
			t.Errorf("Guess(%q) = %q, want %q", in, got, want)
		}
	}
}
