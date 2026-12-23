package encfix

import (
	"strings"
	"testing"

	"golang.org/x/text/encoding"
)

// Real tags from an album tagged on Korean Windows and read as Latin-1.
var album = []string{
	"×Ê«×«ê«ó & ªïª¿ª¢ªá",
	"êÀª¤Íö - ×Ê«×«ê«ó & ªïª¿ª¢ªá",
	"ªÎªÖªÊª¬",
	"«°«ê«ê",
	"«ß«ß«Ã«¯ - ªïª¿ª¢ªá",
	"voices in a bottle ¢¦ú­ªòêÆª¨?ª¤ª¿Ê°?¢¦",
	"Various Artists",
	"2011",
}

func TestAnalyzeAlbum(t *testing.T) {
	a := Analyze(album)
	best := a.Results[0]
	if best.ID != "cp949" {
		t.Fatalf("best = %s (%v)", best.ID, a.Results)
	}
	want := map[int]string{0: "栗プリン & わたあめ", 1: "遠い空 - 栗プリン & わたあめ", 2: "のぶなが", 3: "グリリ", 4: "ミミック - わたあめ", 6: "Various Artists"}
	for i, w := range want {
		if best.Texts[i] != w {
			t.Errorf("text %d = %q, want %q", i, best.Texts[i], w)
		}
	}
	if !best.Lossy {
		t.Error("the album title lost characters ('?') and should be flagged")
	}
	if a.Suspects[6] || a.Suspects[7] || !a.Suspects[0] {
		t.Errorf("suspects = %v", a.Suspects)
	}
}

func TestShiftJIS(t *testing.T) {
	// "テスト" in Shift_JIS (83 65 83 58 83 67) read as Windows-1252.
	s := "ƒeƒXƒg"
	a := Analyze([]string{s})
	if a.Results[0].ID != "shift_jis" || a.Results[0].Texts[0] != "テスト" {
		t.Fatalf("got %s %q", a.Results[0].ID, a.Results[0].Texts[0])
	}
}

func TestDoubleUTF8(t *testing.T) {
	a := Analyze([]string{"CafÃ© æ\u0097¥æ\u009c¬"})
	if a.Results[0].ID != "utf8" || a.Results[0].Texts[0] != "Café 日本" {
		t.Fatalf("got %s %q", a.Results[0].ID, a.Results[0].Texts[0])
	}
}

func TestRealAccentsNotImproved(t *testing.T) {
	a := Analyze([]string{"Beyoncé", "Sigur Rós"})
	for _, r := range a.Results {
		if r.Invalid == 0 && r.Gain > 0.5 {
			t.Errorf("%s claims a big gain on genuine text: %v", r.ID, r.Texts)
		}
	}
}

func TestNotMojibake(t *testing.T) {
	if _, ok := Bytes("のぶなが"); ok {
		t.Error("real Japanese is not mojibake-shaped")
	}
	if _, ok := Bytes("plain"); ok {
		t.Error("ASCII has nothing to repair")
	}
}

// Bytes of one East Asian encoding are mostly valid in the others too.
func TestTellsEastAsianEncodingsApart(t *testing.T) {
	encs := map[string]encoding.Encoding{}
	for _, e := range Encodings {
		encs[e.ID] = e.enc
	}
	for text, id := range map[string]string{
		"周杰伦精选集":     "gbk",
		"林俊杰 一千年以后":  "gbk",
		"01 晴天的记忆":   "gbk",
		"张学友":        "gbk",
		"周杰倫 范特西":    "big5",
		"張學友 吻別":     "big5",
		"五月天 後青春期的詩": "big5",
		"残酷な天使のテーゼ":  "shift_jis",
		"宇多田光 初恋":    "shift_jis",
		"中島みゆき 時代":   "euc-jp",
		"아이유 좋은 날":   "cp949",
		"방탄소년단 봄날":   "cp949",
	} {
		b, err := encs[id].NewEncoder().Bytes([]byte(text))
		if err != nil {
			t.Fatal(text, err)
		}
		var read strings.Builder
		for _, c := range b {
			read.WriteRune(rune(c))
		}
		if best := Analyze([]string{read.String()}).Results[0]; best.Texts[0] != text {
			t.Errorf("%s in %s: got %s %q", text, id, best.ID, best.Texts[0])
		}
	}
}
