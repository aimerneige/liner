package lyrics

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"testing"
)

func TestNormalizeAndSimilarity(t *testing.T) {
	if got := Normalize("Lemon (feat. Someone) [Remastered]"); got != "lemon" {
		t.Fatalf("Normalize = %q", got)
	}
	if s := Similarity("夜に駆ける", "夜に駆ける"); s != 1 {
		t.Fatalf("identical similarity = %v", s)
	}
	if s := Similarity("Lemon", "Orange"); s > 0.3 {
		t.Fatalf("unrelated similarity too high: %v", s)
	}
}

func TestRankPrefersMatchingDuration(t *testing.T) {
	cs := []Candidate{
		{ID: "far", Title: "Lemon", Artist: "米津玄師", Duration: 300, Synced: "[00:01.00]x"},
		{ID: "near", Title: "Lemon", Artist: "米津玄師", Duration: 256, Synced: "[00:01.00]x"},
	}
	r := Rank(cs, Query{Title: "Lemon", Artist: "米津玄師", Duration: 255})
	if r[0].ID != "near" {
		t.Fatalf("expected near first, got %s", r[0].ID)
	}
	if r[0].DurationDiff == nil || *r[0].DurationDiff != 1 {
		t.Fatalf("duration diff = %v", r[0].DurationDiff)
	}
}

func TestLyricsfileToELRC(t *testing.T) {
	src := `
lines:
  - start_ms: 1000
    end_ms: 2500
    text: hello world
    words:
      - start_ms: 1000
        text: "hello "
      - start_ms: 1600
        text: world
  - start_ms: 3000
    text: plain line
`
	out, multi := lyricsfileToELRC(src)
	if !multi {
		t.Fatal("expected multi-word timing")
	}
	want := "[00:01.00]<00:01.00>hello <00:01.60>world<00:02.50>\n[00:03.00]plain line"
	if out != want {
		t.Fatalf("got\n%s\nwant\n%s", out, want)
	}
	if _, m := lyricsfileToELRC("lines:\n  - start_ms: 0\n    words:\n      - start_ms: 0\n        text: whole line\n"); m {
		t.Fatal("single word per line is not karaoke timing")
	}
	if o, _ := lyricsfileToELRC("not: [yaml"); o != "" {
		t.Fatal("invalid yaml should yield empty")
	}
}

func TestHasWordSyncedYRC(t *testing.T) {
	yrc := "[0,0](0,0,0) 作词 : 唐恬\n[22310,4300](22310,2880,0)都 (25190,310,0)是(25500,290,0)勇(25790,230,0)敢(26020,590,0)的"
	if !hasWordSyncedYRC(yrc) {
		t.Fatal("expected word-synced YRC to be detected")
	}
	if hasWordSyncedYRC("[0,0](0,0,0) 作词 : 唐恬\n[1000,2000](1000,2000,0)整行") {
		t.Fatal("single-word YRC line should not be treated as word-synced")
	}
	if hasWordSyncedYRC("[00:01.00]plain lrc") {
		t.Fatal("plain LRC should not be treated as YRC")
	}
}

func TestNetEaseTiming(t *testing.T) {
	s := neSong{Title: "Song", Artist: "Artist"}
	plain := "[ti:Song]\n[ar:Artist]\n[00:72]invalid\nno timing [01:34]"
	lrc := "[00:01.20]first\n[00:04]second"
	yrc := "[1200,500](1200,200,0)fi(1400,300,0)rst"
	a := (&neLyric{lrc: plain}).candidate(s)
	b := (&neLyric{lrc: lrc}).candidate(s)
	if a.Plain != plain || a.Synced != "" || b.Synced != lrc || b.Plain != "" {
		t.Fatalf("plain and synced: %+v %+v", a, b)
	}
	r := Rank([]Candidate{*a, *b}, Query{Title: s.Title, Artist: s.Artist})
	if r[0].Synced != lrc || r[0].Score-r[1].Score != 6 {
		t.Fatalf("unexpected timing bonus: %+v", r)
	}
	c := (&neLyric{lrc: plain, yrc: yrc, wordSynced: true, tlyric: "original", ytlrc: "aligned", romalrc: "romanized"}).candidate(s)
	if !c.WordSynced || c.Synced != yrc || c.Plain != "" || c.Translation != "aligned" || c.TranslationLang != "zh-CN" || c.Romaji != "romanized" {
		t.Fatalf("word timing: %+v", c)
	}
	d := (&neLyric{instrumental: true}).candidate(s)
	if !d.Instrumental || d.Synced != "" || d.Plain != "" {
		t.Fatalf("instrumental: %+v", d)
	}
}

func TestSimilarityOfPartsAndShortNames(t *testing.T) {
	for _, c := range []struct {
		a, b     string
		min, max float64
	}{
		{"", "...", 1, 1}, // nothing left of either
		{"", "Lemon", 0, 0},
		{"A", "B", 0, 0},
		{"Lemon", "ＬＥＭＯＮ!", 1, 1},
		{"Lemon", "Lemon Tree", 0.6, 0.65}, // contained: by how much of it
		{"night", "nacht", 0.24, 0.26},     // one pair of letters in four
	} {
		for _, got := range []float64{Similarity(c.a, c.b), Similarity(c.b, c.a)} {
			if got < c.min || got > c.max {
				t.Errorf("%q and %q: %v", c.a, c.b, got)
			}
		}
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// paddedJSON streams n spaces before suffix without allocating n bytes.
type paddedJSON struct {
	spaces int64
	suffix string
	read   int64
}

func (p *paddedJSON) Read(b []byte) (int, error) {
	if p.spaces > 0 {
		n := int(min(int64(len(b)), p.spaces))
		for i := range n {
			b[i] = ' '
		}
		p.spaces -= int64(n)
		p.read += int64(n)
		return n, nil
	}
	if p.suffix == "" {
		return 0, io.EOF
	}
	n := copy(b, p.suffix)
	p.suffix = p.suffix[n:]
	p.read += int64(n)
	return n, nil
}

func TestLyricsProvidersLimitResponseSize(t *testing.T) {
	lrclibBody := &paddedJSON{spaces: maxResponseBytes + 1024, suffix: "[]"}
	lrc := NewLRCLIB()
	lrc.HTTP = &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(lrclibBody)}, nil
	})}
	if _, err := lrc.get(context.Background(), url.Values{"q": {"Song"}}); err == nil {
		t.Fatal("LRCLIB should reject response exceeding maxResponseBytes")
	}
	if lrclibBody.read > maxResponseBytes {
		t.Fatalf("LRCLIB read %d bytes, limit is %d", lrclibBody.read, maxResponseBytes)
	}

	neBody := &paddedJSON{spaces: maxResponseBytes + 1024, suffix: `{"code":200}`}
	ne := NewNetEase()
	ne.HTTP = &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(neBody)}, nil
	})}
	var out map[string]any
	if err := ne.get(context.Background(), "/api/song/lyric", url.Values{"id": {"1"}}, &out); err == nil {
		t.Fatal("NetEase should reject response exceeding maxResponseBytes")
	}
	if neBody.read > maxResponseBytes {
		t.Fatalf("NetEase read %d bytes, limit is %d", neBody.read, maxResponseBytes)
	}
}

func TestPrefer(t *testing.T) {
	cs := []Candidate{
		{Key: "a", Provider: "lrclib", Score: 98, Synced: "x"},
		{Key: "b", Provider: "netease", Score: 95, Plain: "x"},
		{Key: "c", Provider: "netease", Score: 90, Synced: "x"},
		{Key: "d", Provider: "netease", Score: 80}, // nothing in it
		{Key: "e", Provider: "lrclib", Score: 74, Synced: "x"},
		{Key: "f", Provider: "netease", Score: 60, Synced: "x"}, // doubtful
	}
	for source, want := range map[string]string{"": "abcdef", "netease": "cabdef", "lrclib": "acbdef"} {
		got := ""
		for _, c := range prefer(append([]Candidate(nil), cs...), source) {
			got += c.Key
		}
		if got != want {
			t.Errorf("%q first: %s, want %s", source, got, want)
		}
	}
}
