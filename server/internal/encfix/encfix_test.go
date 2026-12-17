package encfix

import "testing"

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
