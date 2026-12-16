package fonts

import (
	"encoding/binary"
	"testing"
)

// cmap4 builds a format 4 cmap that maps each rune to its own glyph.
func cmapTable4(runes []rune) []byte {
	segs := len(runes) + 1
	sub := make([]byte, 16+segs*8)
	binary.BigEndian.PutUint16(sub[0:], 4)
	binary.BigEndian.PutUint16(sub[2:], uint16(len(sub)))
	binary.BigEndian.PutUint16(sub[6:], uint16(segs*2))
	sortRunes(runes)
	for i := 0; i < segs; i++ {
		c, delta := uint16(0xffff), uint16(1)
		if i < len(runes) {
			c, delta = uint16(runes[i]), uint16(i+1-int(runes[i]))
		}
		binary.BigEndian.PutUint16(sub[14+i*2:], c)
		binary.BigEndian.PutUint16(sub[16+segs*2+i*2:], c)
		binary.BigEndian.PutUint16(sub[16+segs*4+i*2:], delta)
	}
	return cmapWrap(3, 1, sub)
}

func cmapTable12(runes []rune) []byte {
	sortRunes(runes)
	sub := make([]byte, 16+len(runes)*12)
	binary.BigEndian.PutUint16(sub[0:], 12)
	binary.BigEndian.PutUint32(sub[4:], uint32(len(sub)))
	binary.BigEndian.PutUint32(sub[12:], uint32(len(runes)))
	for i, r := range runes {
		g := sub[16+i*12:]
		binary.BigEndian.PutUint32(g, uint32(r))
		binary.BigEndian.PutUint32(g[4:], uint32(r))
		binary.BigEndian.PutUint32(g[8:], uint32(i+1))
	}
	return cmapWrap(3, 10, sub)
}

func cmapWrap(platform, encoding uint16, sub []byte) []byte {
	t := make([]byte, 12)
	binary.BigEndian.PutUint16(t[2:], 1)
	binary.BigEndian.PutUint16(t[4:], platform)
	binary.BigEndian.PutUint16(t[6:], encoding)
	binary.BigEndian.PutUint32(t[8:], 12)
	return append(t, sub...)
}

func sortRunes(r []rune) {
	for i := range r {
		for j := i + 1; j < len(r); j++ {
			if r[j] < r[i] {
				r[i], r[j] = r[j], r[i]
			}
		}
	}
}

func runes(sets ...[]rune) []rune {
	seen := map[rune]bool{}
	var out []rune
	for _, s := range sets {
		for _, r := range s {
			if !seen[r] {
				seen[r] = true
				out = append(out, r)
			}
		}
	}
	return out
}

func TestCmapLookup(t *testing.T) {
	for name, table := range map[string][]byte{"format 4": cmapTable4([]rune("Aあ们")), "format 12": cmapTable12([]rune("Aあ们𠀀"))} {
		has := cmapLookup(table)
		if has == nil {
			t.Fatalf("%s: no lookup", name)
		}
		for _, r := range "Aあ们" {
			if !has(r) {
				t.Errorf("%s: missing %c", name, r)
			}
		}
		for _, r := range "Bい們" {
			if has(r) {
				t.Errorf("%s: has %c", name, r)
			}
		}
	}
	if cmapLookup(nil) != nil || cmapLookup([]byte{0, 0, 0, 5}) != nil {
		t.Fatal("junk cmap gave a lookup")
	}
}

func TestDetectLang(t *testing.T) {
	cover := func(sets ...[]rune) func(rune) bool { return cmapLookup(cmapTable12(runes(sets...))) }
	for _, c := range []struct {
		name string
		h    langHints
		want string
	}{
		{"region in the name wins", langHints{names: "Noto Sans CJK JP", nameLangs: []string{LangHans}, has: cover(hansSample)}, LangJa},
		{"camel case region", langHints{names: "SourceHanSerifKR"}, LangKo},
		{"a word is no region", langHints{names: "SCRIPTINA JPop", has: cover(latinSample)}, LangLatin},
		{"one local name language", langHints{names: "Hiragino", nameLangs: []string{LangJa}, has: cover(hansSample, kanaSample)}, LangJa},
		{"one CJK code page", langHints{names: "X", nameLangs: []string{LangHans, LangJa}, codePages: []string{LangHant}}, LangHant},
		{"Chinese font with kana", langHints{names: "X", has: cover(hansSample, kanaSample, latinSample)}, LangHans},
		{"Korean font with kana and hanja", langHints{names: "X", has: cover(hangulSample, kanaSample, hanSample)}, LangKo},
		{"traditional font with kana", langHints{names: "X", has: cover(hantSample, kanaSample, hanSample)}, LangHant},
		{"Japanese font", langHints{names: "X", has: cover(kanaSample, hanSample, latinSample)}, LangJa},
		{"Latin font", langHints{names: "X", has: cover(latinSample)}, LangLatin},
		{"symbols", langHints{names: "X", has: cover([]rune("★☆"))}, LangOther},
		{"unread file with a Chinese name", langHints{names: "方正兰亭黑"}, LangHans},
		{"unread file with a Latin name", langHints{names: "Inter"}, LangOther},
	} {
		if got := detectLang(c.h); got != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
}

func TestReadMetaLang(t *testing.T) {
	names := nameTable([]nameRec{{3, 1, 0x0409, 1, "Plain"}})
	os2 := os2Table(400, false)
	binary.BigEndian.PutUint16(os2, 1)
	m, err := readMeta(sfnt(map[string][]byte{"name": names, "OS/2": os2, "cmap": cmapTable4(runes(kanaSample, hanSample))}))
	if err != nil || m.Lang != LangJa {
		t.Fatalf("got %+v %v", m, err)
	}
	binary.BigEndian.PutUint32(os2[78:], 1<<20) // claims Big5 only
	m, _ = readMeta(sfnt(map[string][]byte{"name": names, "OS/2": os2, "cmap": cmapTable4(runes(kanaSample, hanSample))}))
	if m.Lang != LangHant {
		t.Fatalf("code page: got %+v", m)
	}
}
