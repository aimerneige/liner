package fonts

import (
	"bytes"
	"compress/zlib"
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
	"time"
	"unicode/utf16"
)

type nameRec struct {
	platform, encoding, lang, id uint16
	s                            string
}

func nameTable(recs []nameRec) []byte {
	var strs bytes.Buffer
	head := new(bytes.Buffer)
	w := func(v uint16) { _ = binary.Write(head, binary.BigEndian, v) }
	w(0)
	w(uint16(len(recs)))
	w(uint16(6 + 12*len(recs)))
	for _, r := range recs {
		var b []byte
		if r.platform == 1 {
			b = []byte(r.s)
		} else {
			for _, u := range utf16.Encode([]rune(r.s)) {
				b = binary.BigEndian.AppendUint16(b, u)
			}
		}
		w(r.platform)
		w(r.encoding)
		w(r.lang)
		w(r.id)
		w(uint16(len(b)))
		w(uint16(strs.Len()))
		strs.Write(b)
	}
	return append(head.Bytes(), strs.Bytes()...)
}

func os2Table(weight uint16, italic bool) []byte {
	t := make([]byte, 96)
	binary.BigEndian.PutUint16(t[4:], weight)
	if italic {
		binary.BigEndian.PutUint16(t[62:], 1)
	}
	return t
}

func fvarTable(lo, hi int) []byte {
	t := make([]byte, 16+20)
	binary.BigEndian.PutUint16(t[4:], 16) // axes offset
	binary.BigEndian.PutUint16(t[8:], 1)  // axis count
	binary.BigEndian.PutUint16(t[10:], 20)
	copy(t[16:], "wght")
	binary.BigEndian.PutUint32(t[20:], uint32(lo<<16))
	binary.BigEndian.PutUint32(t[24:], uint32(400<<16))
	binary.BigEndian.PutUint32(t[28:], uint32(hi<<16))
	return t
}

// sfnt builds a font file holding only the given tables.
func sfnt(tables map[string][]byte) []byte {
	tags := []string{}
	for _, tag := range []string{"OS/2", "cmap", "fvar", "name"} {
		if _, ok := tables[tag]; ok {
			tags = append(tags, tag)
		}
	}
	out := []byte{0, 1, 0, 0}
	out = binary.BigEndian.AppendUint16(out, uint16(len(tags)))
	out = append(out, make([]byte, 6)...)
	off := 12 + 16*len(tags)
	var body []byte
	for _, tag := range tags {
		out = append(out, tag...)
		out = binary.BigEndian.AppendUint32(out, 0)
		out = binary.BigEndian.AppendUint32(out, uint32(off+len(body)))
		out = binary.BigEndian.AppendUint32(out, uint32(len(tables[tag])))
		body = append(body, tables[tag]...)
	}
	return append(out, body...)
}

// woff builds a WOFF 1 file with compressed tables.
func woff(tables map[string][]byte) []byte {
	tags := []string{"OS/2", "name"}
	out := make([]byte, 44)
	copy(out, "wOFF")
	binary.BigEndian.PutUint16(out[12:], uint16(len(tags)))
	var body []byte
	off := 44 + 20*len(tags)
	for _, tag := range tags {
		var z bytes.Buffer
		zw := zlib.NewWriter(&z)
		zw.Write(tables[tag])
		zw.Close()
		data := z.Bytes()
		if len(data) >= len(tables[tag]) { // as WOFF does: stored when that is smaller
			data = tables[tag]
		}
		out = append(out, tag...)
		out = binary.BigEndian.AppendUint32(out, uint32(off+len(body)))
		out = binary.BigEndian.AppendUint32(out, uint32(len(data)))
		out = binary.BigEndian.AppendUint32(out, uint32(len(tables[tag])))
		out = binary.BigEndian.AppendUint32(out, 0)
		body = append(body, data...)
	}
	return append(out, body...)
}

func TestReadMeta(t *testing.T) {
	names := nameTable([]nameRec{
		{1, 0, 0, 1, "Mac Name"},
		{3, 1, 0x0409, 1, "FZ LanTing Hei"},
		{3, 1, 0x0409, 2, "Bold"},
		{3, 1, 0x0804, 1, "方正兰亭黑"},
		{3, 1, 0x0411, 1, "日本語名"},
	})
	m, err := readMeta(sfnt(map[string][]byte{"name": names, "OS/2": os2Table(700, false)}))
	if err != nil {
		t.Fatal(err)
	}
	if m.Family != "FZ LanTing Hei" || m.LocalFamily != "方正兰亭黑" || m.Weight != 700 || m.Italic {
		t.Fatalf("got %+v", m)
	}

	// The typographic family wins over the legacy one; the style name says italic.
	names = nameTable([]nameRec{
		{3, 1, 0x0409, 1, "Foo Light"},
		{3, 1, 0x0409, 2, "Italic"},
		{3, 1, 0x0409, 16, "Foo"},
		{3, 1, 0x0409, 17, "Light Italic"},
	})
	m, err = readMeta(woff(map[string][]byte{"name": names, "OS/2": make([]byte, 60)}))
	if err != nil {
		t.Fatal(err)
	}
	if m.Family != "Foo" || m.Weight != 400 || !m.Italic {
		t.Fatalf("woff: got %+v", m)
	}

	m, err = readMeta(sfnt(map[string][]byte{"name": names, "fvar": fvarTable(100, 900), "OS/2": os2Table(400, true)}))
	if err != nil || m.Weight != 100 || m.WeightMax != 900 || !m.Italic {
		t.Fatalf("variable: got %+v %v", m, err)
	}

	// Only a Chinese name: it becomes the family.
	m, err = readMeta(sfnt(map[string][]byte{"name": nameTable([]nameRec{{3, 1, 0x0804, 1, "汉仪旗黑"}})}))
	if err != nil || m.Family != "汉仪旗黑" || m.LocalFamily != "" {
		t.Fatalf("chinese only: got %+v %v", m, err)
	}

	for _, junk := range [][]byte{nil, []byte("hello world, not a font"), {0, 1, 0, 0, 0, 200, 0, 0, 0, 0, 0, 0}} {
		if _, err := readMeta(junk); err == nil {
			t.Fatalf("read %q as a font", junk)
		}
	}
}

func TestGuessFromName(t *testing.T) {
	for stem, want := range map[string]Meta{
		"SourceHanSans-Bold":       {Family: "SourceHanSans", Weight: 700, Lang: LangOther},
		"SourceHanSansTC-Bold":     {Family: "SourceHanSansTC", Weight: 700, Lang: LangHant},
		"Foo_SemiBoldItalic":       {Family: "Foo", Weight: 600, Italic: true, Lang: LangOther},
		"Foo-Italic":               {Family: "Foo", Weight: 400, Italic: true, Lang: LangOther},
		"My Font":                  {Family: "My Font", Weight: 400, Lang: LangOther},
		"Noto-Sans-CJK":            {Family: "Noto-Sans-CJK", Weight: 400, Lang: LangOther},
		"Inter-ExtraLight":         {Family: "Inter", Weight: 200, Lang: LangOther},
		"FZLanTingHei-B-GBK-Black": {Family: "FZLanTingHei-B-GBK", Weight: 900, Lang: LangHans},
		"汉仪文黑-85W":                 {Family: "汉仪文黑-85W", Weight: 400, Lang: LangHans},
		"モトヤ-Bold":                 {Family: "モトヤ", Weight: 700, Lang: LangJa},
	} {
		if got := guessFromName(stem); got != want {
			t.Errorf("%s: got %+v, want %+v", stem, got, want)
		}
	}
}

func TestDir(t *testing.T) {
	root := t.TempDir()
	write := func(rel string, data []byte) {
		p := filepath.Join(root, rel)
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	names := nameTable([]nameRec{{3, 1, 0x0409, 1, "Brand Sans"}})
	write("brand/BrandSans-Regular.ttf", sfnt(map[string][]byte{"name": names, "OS/2": os2Table(400, false)}))
	write("brand/BrandSans-Bold.ttf", sfnt(map[string][]byte{"name": names, "OS/2": os2Table(700, false)}))
	write("Other-Black.woff2", []byte("wOF2 not parsed"))
	write("broken.otf", []byte("garbage"))
	write("readme.txt", []byte("x"))
	write(".hidden/Hidden.ttf", []byte("x"))

	d := NewDir(root)
	faces, err := d.List()
	if err != nil {
		t.Fatal(err)
	}
	got := []string{}
	for _, f := range faces {
		got = append(got, f.Family+"/"+f.File)
	}
	want := []string{"Brand Sans/brand/BrandSans-Regular.ttf", "Brand Sans/brand/BrandSans-Bold.ttf", "broken/broken.otf", "Other/Other-Black.woff2"}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
	if faces[3].Weight != 900 || faces[3].Format != "woff2" || faces[1].Weight != 700 {
		t.Fatalf("faces %+v", faces)
	}

	bold := faces[1]
	if f, ok := d.Open(bold.ID); !ok || f.Path() != filepath.Join(root, "brand/BrandSans-Bold.ttf") {
		t.Fatalf("open %v %v", f, ok)
	}
	if _, ok := d.Open("nope"); ok {
		t.Fatal("opened an unknown id")
	}

	// A changed file gets a new id; the old one is gone.
	later := time.Now().Add(time.Hour)
	os.Chtimes(filepath.Join(root, "brand/BrandSans-Bold.ttf"), later, later)
	if _, ok := d.Open(bold.ID); ok {
		t.Fatal("old id still opens a changed file")
	}
	faces, _ = d.List()
	if faces[1].ID == bold.ID || faces[1].Weight != 700 {
		t.Fatalf("after change %+v", faces[1])
	}

	if faces, err := NewDir(filepath.Join(root, "missing")).List(); err != nil || len(faces) != 0 {
		t.Fatalf("missing folder: %v %v", faces, err)
	}
}
