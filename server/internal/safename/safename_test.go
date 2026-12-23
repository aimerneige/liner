package safename

import (
	"strings"
	"testing"
)

func TestNames(t *testing.T) {
	for in, want := range map[string]string{
		"AC/DC":          "AC／DC",
		"What? Why: me*": "What？ Why： me＊",
		".hack":          "．hack",
		"end.  ":         "end",
		"  ":             "_",
		"a\tb\nc":        "a b c",
		"CON":            "_CON",
		"con":            "_con",
		"NUL.txt":        "_NUL.txt",
		"COM1":           "_COM1",
		"lpt9.flac":      "_lpt9.flac",
		"AUX .mp3":       "_AUX .mp3",
		"CONSOLE":        "CONSOLE",
	} {
		if got := Part(in); got != want {
			t.Errorf("Part(%q) = %q, want %q", in, got, want)
		}
	}

	long := strings.Repeat("あ", 100) // 300 bytes
	if got := Part(long); len(got) > MaxBytes || !strings.HasPrefix(long, got) {
		t.Errorf("Part(long): %d bytes", len(got))
	}
	for in, want := range map[string]string{
		"01  Two  spaces.flac": "01  Two  spaces.flac",
		"What?.flac":           "What？.flac",
		"nul.flac":             "_nul.flac",
		"Live.":                "Live",
	} {
		if got := Existing(in); got != want {
			t.Errorf("Existing(%q) = %q, want %q", in, got, want)
		}
	}
	if got := Existing(long + ".flac"); len(got) > 250 || !strings.HasSuffix(got, "あ.flac") {
		t.Errorf("Existing(long) = %q (%d bytes)", got, len(got))
	}
}
