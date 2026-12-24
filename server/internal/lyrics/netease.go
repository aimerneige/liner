package lyrics

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// NetEase reads lyrics, human translations and romaji from NetEase Cloud
// Music's public web endpoints. Only search and lyric endpoints are used.
type NetEase struct {
	HTTP *http.Client
}

func NewNetEase() *NetEase { return &NetEase{HTTP: &http.Client{Timeout: 10 * time.Second}} }

func (*NetEase) Name() string { return "netease" }

const neBase = "https://music.163.com"

func (p *NetEase) get(ctx context.Context, path string, params url.Values, out any) error {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, neBase+path+"?"+params.Encode(), nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36")
	req.Header.Set("Referer", "https://music.163.com/")
	req.Header.Set("Accept", "application/json")
	res, err := p.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("netease HTTP %d", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, maxResponseBytes)).Decode(out)
}

type neSong struct {
	ID       int64
	Title    string
	Artist   string
	Album    string
	Duration float64
}

func (p *NetEase) search(ctx context.Context, q string, limit int) ([]neSong, error) {
	var d struct {
		Code   int `json:"code"`
		Result struct {
			Songs []struct {
				ID   int64  `json:"id"`
				Name string `json:"name"`
				Dt   int64  `json:"dt"`
				Ar   []struct {
					Name string `json:"name"`
				} `json:"ar"`
				Al struct {
					Name string `json:"name"`
				} `json:"al"`
			} `json:"songs"`
		} `json:"result"`
	}
	err := p.get(ctx, "/api/cloudsearch/pc", url.Values{"s": {q}, "type": {"1"}, "limit": {strconv.Itoa(limit)}, "offset": {"0"}}, &d)
	if err != nil {
		return nil, err
	}
	out := make([]neSong, 0, len(d.Result.Songs))
	for _, s := range d.Result.Songs {
		var ar []string
		for _, a := range s.Ar {
			if a.Name != "" {
				ar = append(ar, a.Name)
			}
		}
		out = append(out, neSong{ID: s.ID, Title: s.Name, Artist: strings.Join(ar, ", "), Album: s.Al.Name, Duration: float64(s.Dt) / 1000})
	}
	return out, nil
}

type neLyric struct {
	lrc, tlyric, romalrc     string
	yrc, ytlrc, yromalrc     string
	wordSynced, instrumental bool
	credits                  []string
}

var (
	reLRCStamp = regexp.MustCompile(`^\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]`)
	reYRCLine  = regexp.MustCompile(`^\[(\d+),\d+\]`)
	reYRCWord  = regexp.MustCompile(`\(\d+,(\d+)(?:,\d+)?\)`)
)

// hasWordSyncedYRC reports whether src contains at least one YRC line with
// multiple timed word spans (real word-by-word timing rather than line-only).
func hasWordSyncedYRC(src string) bool {
	if src == "" {
		return false
	}
	for _, line := range strings.Split(src, "\n") {
		line = strings.TrimSpace(line)
		if !reYRCLine.MatchString(line) {
			continue
		}
		matches := reYRCWord.FindAllStringSubmatch(line, -1)
		timed := 0
		for _, m := range matches {
			if dur, _ := strconv.Atoi(m[1]); dur > 0 {
				timed++
			}
		}
		if timed >= 2 {
			return true
		}
	}
	return false
}

func firstNonEmpty(vs ...string) string {
	for _, v := range vs {
		if v != "" {
			return v
		}
	}
	return ""
}

func (p *NetEase) lyric(ctx context.Context, id int64) (*neLyric, error) {
	type part struct {
		Lyric string `json:"lyric"`
	}
	type user struct {
		Nickname string `json:"nickname"`
	}
	var d struct {
		Code      int   `json:"code"`
		Lrc       *part `json:"lrc"`
		Tlyric    *part `json:"tlyric"`
		Romalrc   *part `json:"romalrc"`
		Yrc       *part `json:"yrc"`
		Ytlrc     *part `json:"ytlrc"`
		Yromalrc  *part `json:"yromalrc"`
		PureMusic bool  `json:"pureMusic"`
		Nolyric   bool  `json:"nolyric"`
		LyricUser *user `json:"lyricUser"`
		TransUser *user `json:"transUser"`
		RomeUser  *user `json:"romeUser"`
	}
	err := p.get(ctx, "/api/song/lyric", url.Values{"id": {strconv.FormatInt(id, 10)}, "lv": {"1"}, "tv": {"-1"}, "rv": {"-1"}, "yv": {"1"}}, &d)
	if err != nil {
		return nil, err
	}
	txt := func(x *part) string {
		if x == nil {
			return ""
		}
		return cleanText(x.Lyric)
	}
	yrc := txt(d.Yrc)
	l := &neLyric{
		lrc:          txt(d.Lrc),
		tlyric:       txt(d.Tlyric),
		romalrc:      txt(d.Romalrc),
		yrc:          yrc,
		ytlrc:        txt(d.Ytlrc),
		yromalrc:     txt(d.Yromalrc),
		wordSynced:   hasWordSyncedYRC(yrc),
		instrumental: d.PureMusic || d.Nolyric,
	}
	if d.LyricUser != nil && d.LyricUser.Nickname != "" {
		l.credits = append(l.credits, "歌词: "+d.LyricUser.Nickname)
	}
	if d.TransUser != nil && d.TransUser.Nickname != "" && (l.tlyric != "" || l.ytlrc != "") {
		l.credits = append(l.credits, "翻译: "+d.TransUser.Nickname)
	}
	if d.RomeUser != nil && d.RomeUser.Nickname != "" && (l.romalrc != "" || l.yromalrc != "") {
		l.credits = append(l.credits, "罗马音: "+d.RomeUser.Nickname)
	}
	return l, nil
}

func hasLRCStamp(src string) bool {
	for line := range strings.SplitSeq(src, "\n") {
		if reLRCStamp.MatchString(strings.TrimSpace(strings.TrimPrefix(line, "\uFEFF"))) {
			return true
		}
	}
	return false
}

func (l *neLyric) candidate(s neSong) *Candidate {
	id := strconv.FormatInt(s.ID, 10)
	c := &Candidate{
		Key: "netease:" + id, Provider: "netease", ID: id,
		Title: s.Title, Artist: s.Artist, Album: s.Album, Duration: s.Duration,
		Instrumental: l.instrumental, WordSynced: l.wordSynced,
		Translation: l.tlyric, Romaji: l.romalrc, Credits: strings.Join(l.credits, " · "),
	}
	switch {
	case l.wordSynced:
		c.Synced = l.yrc
		c.Translation = firstNonEmpty(l.ytlrc, l.tlyric)
		c.Romaji = firstNonEmpty(l.yromalrc, l.romalrc)
	case hasLRCStamp(l.lrc):
		c.Synced = l.lrc
	default:
		c.Plain = l.lrc
	}
	c.TranslationLang = neteaseTranslationLang(c.Translation)
	return c
}

// Search queries "title artist" and "title" in parallel (NetEase hides some
// versions from the combined query) then fetches lyrics for the top hits.
func (p *NetEase) Search(ctx context.Context, q Query) ([]Candidate, error) {
	const limit = 8
	var precise, loose []neSong
	var errLoose error
	var wg sync.WaitGroup
	if q.Artist != "" {
		wg.Add(1)
		go func() { defer wg.Done(); precise, _ = p.search(ctx, q.Title+" "+q.Artist, limit) }()
	}
	wg.Add(1)
	go func() { defer wg.Done(); loose, errLoose = p.search(ctx, q.Title, limit) }()
	wg.Wait()
	if len(precise) == 0 && errLoose != nil {
		return nil, errLoose
	}
	if q.Artist != "" && len(loose) > 4 {
		loose = loose[:4]
	}
	seen := map[int64]bool{}
	var picked []neSong
	for _, s := range append(precise, loose...) {
		if !seen[s.ID] {
			seen[s.ID] = true
			picked = append(picked, s)
		}
	}

	out := make([]*Candidate, len(picked))
	for i, s := range picked {
		wg.Add(1)
		go func() {
			defer wg.Done()
			l, err := p.lyric(ctx, s.ID)
			if err != nil || (l.lrc == "" && !l.wordSynced && !l.instrumental) {
				return
			}
			out[i] = l.candidate(s)
		}()
	}
	wg.Wait()
	var res []Candidate
	for _, c := range out {
		if c != nil {
			res = append(res, *c)
		}
	}
	return res, nil
}

// neteaseTranslationLang: NetEase translations are in simplified Chinese.
func neteaseTranslationLang(trans string) string {
	if strings.TrimSpace(trans) == "" {
		return ""
	}
	return "zh-CN"
}
