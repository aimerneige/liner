package lyrics

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

var (
	wordTag     = regexp.MustCompile(`<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>`)
	voicePrefix = regexp.MustCompile(`(?i)^\s*(?:v1|v2|v1000|v2000|D|F|M)\s*:\s*`)
	versionTag  = regexp.MustCompile(`(?i)\b(live|cover|remix|acoustic|instrumental|karaoke)\b|现场|現場|翻唱|翻自|伴奏|ライブ`)
)

type timedLine struct {
	ms   int
	text string
}

// Read just the start and text, leaving all original word timing intact.
// LRC can repeat a line at several times. YRC stores milliseconds directly.
func timedLines(src string) []timedLine {
	var lines []timedLine
	for raw := range strings.SplitSeq(src, "\n") {
		raw = strings.TrimSpace(strings.TrimPrefix(raw, "\uFEFF"))
		if y := reYRCLine.FindStringSubmatch(raw); y != nil {
			ms, err := strconv.ParseInt(y[1], 10, 32)
			text := strings.TrimSpace(reYRCWord.ReplaceAllString(raw[len(y[0]):], ""))
			if err == nil && text != "" {
				lines = append(lines, timedLine{int(ms), text})
			}
			continue
		}
		var times []int
		for {
			tag := reLRCStamp.FindStringSubmatch(raw)
			if tag == nil {
				break
			}
			m, _ := strconv.Atoi(tag[1])
			s, _ := strconv.Atoi(tag[2])
			ms, _ := strconv.Atoi((tag[3] + "000")[:3])
			times = append(times, (m*60+s)*1000+ms)
			raw = raw[len(tag[0]):]
		}
		text := strings.TrimSpace(wordTag.ReplaceAllString(voicePrefix.ReplaceAllString(raw, ""), ""))
		if text != "" {
			for _, ms := range times {
				lines = append(lines, timedLine{ms, text})
			}
		}
	}
	sort.SliceStable(lines, func(i, j int) bool { return lines[i].ms < lines[j].ms })
	return lines
}

// Each annotation belongs only to its nearest original line. A credit
// immediately before the first lyric must not take its translation.
func attach(lines []timedLine, src string) []string {
	out := make([]string, len(lines))
	dist := make([]int, len(lines))
	for _, a := range timedLines(src) {
		j := sort.Search(len(lines), func(j int) bool { return lines[j].ms >= a.ms })
		if j > 0 && (j == len(lines) || a.ms-lines[j-1].ms < lines[j].ms-a.ms) {
			j--
		}
		if j == len(lines) || a.text == lines[j].text {
			continue
		}
		d := absMS(a.ms - lines[j].ms)
		if d <= 300 && (out[j] == "" || d < dist[j]) {
			out[j], dist[j] = a.text, d
		}
	}
	return out
}

func absMS(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

type annotations struct {
	c             Candidate
	lines         []timedLine
	trans, romaji []string
	times         map[string][]int
}

func readAnnotations(c Candidate) annotations {
	lines := timedLines(c.Synced)
	a := annotations{c: c, lines: lines, trans: attach(lines, c.Translation), romaji: attach(lines, c.Romaji), times: map[string][]int{}}
	for i, l := range lines {
		key := Normalize(l.text)
		lines[i].text = key
		if key != "" {
			a.times[key] = append(a.times[key], l.ms)
		}
	}
	return a
}

// Median of the offsets of identical lines. For repeated choruses use
// the closest occurrence, not the first one in the song.
func (a annotations) offset(base []timedLine) int {
	var diffs []int
	for _, l := range base {
		times := a.times[l.text]
		if len(times) == 0 {
			continue
		}
		j := sort.SearchInts(times, l.ms)
		if j > 0 && (j == len(times) || l.ms-times[j-1] < times[j]-l.ms) {
			j--
		}
		diffs = append(diffs, times[j]-l.ms)
	}
	if len(diffs) == 0 {
		return 0
	}
	sort.Ints(diffs)
	return (diffs[len(diffs)/2] + diffs[(len(diffs)-1)/2]) / 2
}

type alignment struct {
	source               annotations
	index                []int // 1-based source indices; zero leaves a blank row
	matched              int
	artist, durationDiff float64
}

func (r alignment) betterThan(other alignment) bool {
	if r.matched != other.matched {
		return r.matched > other.matched
	}
	if r.artist != other.artist {
		return r.artist > other.artist
	}
	return r.durationDiff < other.durationDiff
}

func (a annotations) align(target Candidate, base []timedLine) alignment {
	artist := Similarity(target.Artist, a.c.Artist)
	delta := math.Inf(1)
	if target.Duration > 0 && a.c.Duration > 0 {
		delta = math.Abs(target.Duration - a.c.Duration)
		if delta > 10 {
			return alignment{}
		}
	}
	if artist < 0.55 || Similarity(target.Title, a.c.Title) < 0.55 || !strings.EqualFold(versionTag.FindString(target.Title), versionTag.FindString(a.c.Title)) {
		return alignment{}
	}
	offset := a.offset(base)
	result := alignment{source: a, index: make([]int, len(base)), artist: artist, durationDiff: delta}
	// Walk forward within the time window. If two target lines compete
	// for the same source line, keep only the better match.
	prev, prevScore := -1, 0.0
	total := 0
	for i, l := range base {
		if l.text == "" {
			continue
		}
		total++
		t := l.ms + offset
		start := sort.Search(len(a.lines), func(j int) bool { return a.lines[j].ms >= t-2500 })
		if prev >= 0 {
			start = max(start, result.index[prev]-1)
		}
		best, score := -1, 0.0
		for j := start; j < len(a.lines) && a.lines[j].ms <= t+2500; j++ {
			if a.trans[j] == "" && a.romaji[j] == "" {
				continue
			}
			sim := normalizedSimilarity(l.text, a.lines[j].text)
			v := sim - float64(absMS(t-a.lines[j].ms))/10000
			if sim >= 0.55 && v > score {
				best, score = j, v
			}
		}
		if best < 0 {
			continue
		}
		if prev >= 0 && result.index[prev] == best+1 {
			if score <= prevScore {
				continue
			}
			result.index[prev] = 0
			result.matched--
		}
		result.index[i] = best + 1
		result.matched++
		prev, prevScore = i, score
	}
	if result.matched < 2 || result.matched*2 < total {
		return alignment{}
	}
	return result
}

// Emit the same complete timestamped rows as the line editor, including
// blanks. This keeps an unmatched line separate from a very close neighbour.
func (r alignment) render(base []timedLine, values []string) string {
	var b strings.Builder
	anyText := false
	for i, l := range base {
		text := ""
		if j := r.index[i]; j > 0 {
			text = values[j-1]
		}
		anyText = anyText || text != ""
		fmt.Fprintf(&b, "[%02d:%02d.%03d]%s\n", l.ms/60000, l.ms/1000%60, l.ms%1000, text)
	}
	if !anyText {
		return ""
	}
	return strings.TrimSuffix(b.String(), "\n")
}

// Enrich once before caching, using only the current search's NetEase
// results. Never change the selected recording, timing or provider.
func enrichLRCLIB(all []Candidate) {
	var sources []annotations
	for _, c := range all {
		if c.Provider == "netease" && !c.Instrumental && c.Synced != "" && (c.Translation != "" || c.Romaji != "") {
			sources = append(sources, readAnnotations(c))
		}
	}
	if len(sources) == 0 {
		return
	}
	for i := range all {
		c := &all[i]
		if c.Provider != "lrclib" || c.Instrumental || c.Synced == "" || c.Translation != "" || c.Romaji != "" {
			continue
		}
		base := timedLines(c.Synced)
		for j, l := range base {
			// Simultaneous rows are already treated as embedded translations by the player.
			if j > 0 && l.ms-base[j-1].ms < 20 {
				base = nil
				break
			}
			base[j].text = Normalize(l.text)
		}
		if len(base) < 2 {
			continue
		}
		var best alignment
		for _, a := range sources {
			r := a.align(*c, base)
			if r.betterThan(best) {
				best = r
			}
		}
		if best.matched == 0 {
			continue
		}
		c.Translation = best.render(base, best.source.trans)
		if c.Translation != "" {
			c.TranslationLang = best.source.c.TranslationLang
		}
		c.Romaji = best.render(base, best.source.romaji)
		credit := "NetEase #" + best.source.c.ID
		if best.source.c.Credits != "" {
			credit += " · " + best.source.c.Credits
		}
		if c.Credits != "" {
			credit = c.Credits + " · " + credit
		}
		c.Credits = credit
	}
}
