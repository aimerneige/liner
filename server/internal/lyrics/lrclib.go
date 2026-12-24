package lyrics

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"gopkg.in/yaml.v3"
)

// maxResponseBytes caps JSON bodies read from third-party lyrics providers.
const maxResponseBytes = 8 << 20

type LRCLIB struct {
	HTTP *http.Client
	Base string
}

func NewLRCLIB() *LRCLIB {
	return &LRCLIB{HTTP: &http.Client{Timeout: 20 * time.Second}, Base: "https://lrclib.net/api"}
}

func (*LRCLIB) Name() string { return "lrclib" }

type lrclibRecord struct {
	ID           int64    `json:"id"`
	TrackName    string   `json:"trackName"`
	ArtistName   string   `json:"artistName"`
	AlbumName    string   `json:"albumName"`
	Duration     *float64 `json:"duration"`
	Instrumental bool     `json:"instrumental"`
	PlainLyrics  string   `json:"plainLyrics"`
	SyncedLyrics string   `json:"syncedLyrics"`
	Lyricsfile   string   `json:"lyricsfile"`
}

func (p *LRCLIB) get(ctx context.Context, params url.Values) ([]lrclibRecord, error) {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, p.Base+"/search?"+params.Encode(), nil)
	req.Header.Set("Lrclib-Client", "liner/0.1 (self-hosted music server)")
	req.Header.Set("User-Agent", "liner/0.1")
	res, err := p.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return nil, nil
	}
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("lrclib HTTP %d", res.StatusCode)
	}
	var out []lrclibRecord
	return out, json.NewDecoder(io.LimitReader(res.Body, maxResponseBytes)).Decode(&out)
}

// Search runs a structured and a free-text query in parallel and merges them:
// the free-text one rescues tracks whose tags are formatted differently.
func (p *LRCLIB) Search(ctx context.Context, q Query) ([]Candidate, error) {
	structured := url.Values{"track_name": {q.Title}}
	if q.Artist != "" {
		structured.Set("artist_name", q.Artist)
	}
	free := url.Values{"q": {strings.TrimSpace(q.Title + " " + q.Artist)}}

	var wg sync.WaitGroup
	results := make([][]lrclibRecord, 2)
	errs := make([]error, 2)
	for i, params := range []url.Values{structured, free} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i], errs[i] = p.get(ctx, params)
		}()
	}
	wg.Wait()

	seen := map[int64]bool{}
	var out []Candidate
	for _, rs := range results {
		for _, r := range rs {
			if seen[r.ID] {
				continue
			}
			seen[r.ID] = true
			c := Candidate{
				Key:          "lrclib:" + strconv.FormatInt(r.ID, 10),
				Provider:     "lrclib",
				ID:           strconv.FormatInt(r.ID, 10),
				Title:        r.TrackName,
				Artist:       r.ArtistName,
				Album:        r.AlbumName,
				Instrumental: r.Instrumental,
				Synced:       cleanText(r.SyncedLyrics),
				Plain:        cleanText(r.PlainLyrics),
			}
			if r.Duration != nil {
				c.Duration = *r.Duration
			}
			if r.Lyricsfile != "" {
				if elrc, multi := lyricsfileToELRC(r.Lyricsfile); elrc != "" {
					c.Synced = elrc
					c.WordSynced = multi
				}
			}
			out = append(out, c)
		}
	}
	if len(out) == 0 && errs[0] != nil && errs[1] != nil {
		return nil, errs[0]
	}
	return out, nil
}

// lyricsfileToELRC converts LRCLIB's YAML word-timed format to enhanced LRC
// ("[mm:ss.xx]<mm:ss.xx>word <mm:ss.xx>word<mm:ss.xx>"). multi reports whether
// any line has more than one timed word (i.e. real karaoke timing rather than
// whole-line timing with end times).
func lyricsfileToELRC(src string) (elrc string, multi bool) {
	var doc struct {
		Lines []struct {
			StartMs *int   `yaml:"start_ms"`
			EndMs   *int   `yaml:"end_ms"`
			Text    string `yaml:"text"`
			Words   []struct {
				StartMs *int   `yaml:"start_ms"`
				Text    string `yaml:"text"`
			} `yaml:"words"`
		} `yaml:"lines"`
	}
	if err := yaml.Unmarshal([]byte(src), &doc); err != nil || len(doc.Lines) == 0 {
		return "", false
	}
	var b strings.Builder
	words := 0
	for _, l := range doc.Lines {
		if l.StartMs == nil {
			continue
		}
		b.WriteString("[" + fmtTag(*l.StartMs) + "]")
		wrote := 0
		for _, w := range l.Words {
			if w.StartMs == nil || w.Text == "" {
				continue
			}
			b.WriteString("<" + fmtTag(*w.StartMs) + ">" + w.Text)
			wrote++
			words++
		}
		if wrote > 1 {
			multi = true
		}
		if wrote == 0 {
			b.WriteString(strings.TrimSpace(l.Text))
		} else if l.EndMs != nil {
			b.WriteString("<" + fmtTag(*l.EndMs) + ">")
		}
		b.WriteByte('\n')
	}
	if words == 0 {
		return "", false
	}
	return strings.TrimSpace(b.String()), multi
}
