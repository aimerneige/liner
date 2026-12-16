package fonts

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"errors"
	"io"
	"strings"
	"unicode/utf16"
)

// Meta is what a font file says about itself.
type Meta struct {
	// Family is the English (or only) family name; LocalFamily a Chinese,
	// Japanese or Korean one when the file has it.
	Family      string
	LocalFamily string
	Weight      int
	// WeightMax is above Weight for a variable font with a weight axis.
	WeightMax int
	Italic    bool
	// Lang is the language the font is made for: see the Lang constants.
	Lang string
}

var errFormat = errors.New("not a font this reader understands")

// readMeta reads TrueType / OpenType and WOFF files. WOFF2 is Brotli
// compressed and is left to the file name.
func readMeta(data []byte) (Meta, error) {
	tables, err := sfntTables(data)
	if err != nil {
		return Meta{}, err
	}
	var m Meta
	name, ok := tables["name"]
	if !ok {
		return Meta{}, errFormat
	}
	sub := parseNames(name, &m)
	m.Weight = 400
	if os2, ok := tables["OS/2"]; ok && len(os2) >= 64 {
		if w := int(binary.BigEndian.Uint16(os2[4:])); w >= 1 && w <= 1000 {
			m.Weight = w
		}
		m.Italic = binary.BigEndian.Uint16(os2[62:])&1 != 0
	}
	if !m.Italic {
		low := strings.ToLower(sub)
		m.Italic = strings.Contains(low, "italic") || strings.Contains(low, "oblique")
	}
	if fvar, ok := tables["fvar"]; ok {
		if lo, hi, ok := weightAxis(fvar); ok {
			m.Weight, m.WeightMax = lo, hi
		}
	}
	if m.Family == "" {
		return Meta{}, errFormat
	}
	m.Lang = detectLang(langHints{
		names:     m.Family + " " + m.LocalFamily,
		nameLangs: nameLangs(name),
		codePages: codePages(tables["OS/2"]),
		has:       cmapLookup(tables["cmap"]),
	})
	return m, nil
}

// sfntTables returns the tables a parser here needs, decompressed.
func sfntTables(data []byte) (map[string][]byte, error) {
	want := map[string]bool{"name": true, "OS/2": true, "fvar": true, "cmap": true}
	out := map[string][]byte{}
	if len(data) < 12 {
		return nil, errFormat
	}
	switch string(data[:4]) {
	case "wOFF":
		if len(data) < 44 {
			return nil, errFormat
		}
		n := int(binary.BigEndian.Uint16(data[12:]))
		for i := 0; i < n; i++ {
			e := 44 + i*20
			if e+20 > len(data) {
				return nil, errFormat
			}
			tag := string(data[e : e+4])
			if !want[tag] {
				continue
			}
			off := int(binary.BigEndian.Uint32(data[e+4:]))
			comp := int(binary.BigEndian.Uint32(data[e+8:]))
			orig := int(binary.BigEndian.Uint32(data[e+12:]))
			if off < 0 || comp < 0 || off+comp > len(data) || orig > 16<<20 {
				return nil, errFormat
			}
			raw := data[off : off+comp]
			if comp < orig {
				r, err := zlib.NewReader(bytes.NewReader(raw))
				if err != nil {
					return nil, errFormat
				}
				raw, err = io.ReadAll(io.LimitReader(r, int64(orig)))
				if err != nil {
					return nil, errFormat
				}
			}
			out[tag] = raw
		}
	case "\x00\x01\x00\x00", "OTTO", "true":
		n := int(binary.BigEndian.Uint16(data[4:]))
		for i := 0; i < n; i++ {
			e := 12 + i*16
			if e+16 > len(data) {
				return nil, errFormat
			}
			tag := string(data[e : e+4])
			if !want[tag] {
				continue
			}
			off := int(binary.BigEndian.Uint32(data[e+8:]))
			length := int(binary.BigEndian.Uint32(data[e+12:]))
			if off < 0 || length < 0 || off+length > len(data) {
				return nil, errFormat
			}
			out[tag] = data[off : off+length]
		}
	default:
		return nil, errFormat
	}
	return out, nil
}

// parseNames fills the family names and returns the style name.
func parseNames(t []byte, m *Meta) (subfamily string) {
	if len(t) < 6 {
		return ""
	}
	count := int(binary.BigEndian.Uint16(t[2:]))
	strOff := int(binary.BigEndian.Uint16(t[4:]))
	// best[id] ranks the English names; local holds CJK ones.
	type pick struct {
		rank int
		s    string
	}
	english := map[int]pick{}
	local := map[int]pick{}
	for i := 0; i < count; i++ {
		e := 6 + i*12
		if e+12 > len(t) {
			break
		}
		platform := binary.BigEndian.Uint16(t[e:])
		encoding := binary.BigEndian.Uint16(t[e+2:])
		lang := binary.BigEndian.Uint16(t[e+4:])
		id := int(binary.BigEndian.Uint16(t[e+6:]))
		length := int(binary.BigEndian.Uint16(t[e+8:]))
		off := strOff + int(binary.BigEndian.Uint16(t[e+10:]))
		if id != 1 && id != 2 && id != 16 && id != 17 {
			continue
		}
		if off+length > len(t) {
			continue
		}
		raw := t[off : off+length]
		var s string
		switch {
		case platform == 0 || (platform == 3 && (encoding == 1 || encoding == 10)):
			s = decodeUTF16(raw)
		case platform == 1 && encoding == 0:
			s = decodeLatin1(raw)
		default:
			continue
		}
		s = strings.TrimSpace(strings.ToValidUTF8(s, ""))
		if s == "" {
			continue
		}
		if platform == 3 && cjkLang(lang) > 0 {
			if r := cjkLang(lang); local[id].s == "" || r < local[id].rank {
				local[id] = pick{r, s}
			}
			continue
		}
		rank := 3
		switch {
		case platform == 3 && lang == 0x0409:
			rank = 0
		case platform == 3 && lang&0xff == 0x09:
			rank = 1
		case platform == 1 && lang == 0, platform == 0:
			rank = 2
		}
		if p, ok := english[id]; !ok || rank < p.rank {
			english[id] = pick{rank, s}
		}
	}
	first := func(m map[int]pick, ids ...int) string {
		for _, id := range ids {
			if p, ok := m[id]; ok {
				return p.s
			}
		}
		return ""
	}
	m.Family = first(english, 16, 1)
	m.LocalFamily = first(local, 16, 1)
	if m.Family == "" {
		m.Family, m.LocalFamily = m.LocalFamily, ""
	}
	if m.LocalFamily == m.Family {
		m.LocalFamily = ""
	}
	return first(english, 17, 2)
}

// cjkLang ranks Windows language ids: simplified Chinese first.
func cjkLang(lang uint16) int {
	switch lang {
	case 0x0804, 0x1004:
		return 1
	case 0x0404, 0x0c04, 0x1404:
		return 2
	case 0x0411:
		return 3
	case 0x0412:
		return 4
	}
	return 0
}

// weightAxis reads the range of the wght axis of a variable font.
func weightAxis(t []byte) (lo, hi int, ok bool) {
	if len(t) < 16 {
		return 0, 0, false
	}
	axesOff := int(binary.BigEndian.Uint16(t[4:]))
	count := int(binary.BigEndian.Uint16(t[8:]))
	size := int(binary.BigEndian.Uint16(t[10:]))
	for i := 0; i < count; i++ {
		e := axesOff + i*size
		if size < 20 || e+20 > len(t) {
			return 0, 0, false
		}
		if string(t[e:e+4]) != "wght" {
			continue
		}
		fixed := func(b []byte) int { return int(int32(binary.BigEndian.Uint32(b)) >> 16) }
		lo, hi = fixed(t[e+4:]), fixed(t[e+12:])
		if lo >= 1 && hi <= 1000 && lo < hi {
			return lo, hi, true
		}
	}
	return 0, 0, false
}

func decodeUTF16(b []byte) string {
	u := make([]uint16, len(b)/2)
	for i := range u {
		u[i] = binary.BigEndian.Uint16(b[i*2:])
	}
	return string(utf16.Decode(u))
}

func decodeLatin1(b []byte) string {
	r := make([]rune, len(b))
	for i, c := range b {
		r[i] = rune(c)
	}
	return string(r)
}

// guessFromName reads a family and style from a file name such as
// "SourceHanSans-BoldItalic.woff2".
func guessFromName(stem string) Meta {
	m := Meta{Weight: 400}
	family := stem
	style := ""
	if i := strings.LastIndexAny(stem, "-_"); i > 0 {
		family, style = stem[:i], stem[i+1:]
	}
	low := strings.ToLower(style)
	m.Italic = strings.Contains(low, "italic") || strings.Contains(low, "oblique")
	low = strings.NewReplacer("italic", "", "oblique", "").Replace(low)
	weights := []struct {
		key string
		w   int
	}{
		{"extralight", 200}, {"ultralight", 200}, {"semibold", 600}, {"demibold", 600},
		{"extrabold", 800}, {"ultrabold", 800}, {"thin", 100}, {"hairline", 100}, {"light", 300},
		{"regular", 400}, {"normal", 400}, {"book", 400}, {"medium", 500}, {"bold", 700},
		{"black", 900}, {"heavy", 900},
	}
	known := low == "" && m.Italic
	for _, w := range weights {
		if strings.Contains(low, w.key) {
			m.Weight, known = w.w, true
			break
		}
	}
	if !known {
		family = stem // the part after the dash was not a style
	}
	m.Family = strings.TrimSpace(strings.NewReplacer("_", " ").Replace(family))
	m.Lang = detectLang(langHints{names: stem})
	return m
}
