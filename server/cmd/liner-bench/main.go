// liner-bench drives a running Liner server with a weighted mix of real
// operations from many concurrent clients and reports throughput, latency
// percentiles and errors per operation.
//
//	go run ./cmd/liner-bench -url http://127.0.0.1:8080 -user admin -pass ... -c 64 -d 60s
//
// It only calls Liner (and therefore Navidrome); online lyric providers are
// never hit, so it is safe to run at high concurrency.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"math/rand/v2"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"os"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var (
	base    = flag.String("url", "http://127.0.0.1:8080", "Liner base URL")
	user    = flag.String("user", "admin", "Liner administrator")
	pass    = flag.String("pass", "", "Liner password")
	conc    = flag.Int("c", 64, "concurrent clients")
	dur     = flag.Duration("d", 60*time.Second, "test duration")
	writes  = flag.Float64("writes", 1, "multiplier for write-operation weights (0 = read only)")
	label   = flag.String("label", "", "label printed with the results")
	jsonOut = flag.String("json", "", "write results as JSON to this file")
)

type op struct {
	name   string
	weight float64
	run    func(c *client) error
}

type stats struct {
	mu   sync.Mutex
	lat  map[string][]time.Duration
	errs map[string]int
	samp map[string]string
}

func (s *stats) add(name string, d time.Duration, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err != nil {
		s.errs[name]++
		if _, ok := s.samp[name]; !ok {
			s.samp[name] = err.Error()
		}
		return
	}
	s.lat[name] = append(s.lat[name], d)
}

type client struct {
	h *http.Client
}

type library struct {
	albums []string
	songs  []string
	covers []string
}

var lib library

func newClient() (*client, error) {
	jar, _ := cookiejar.New(nil)
	c := &client{h: &http.Client{Jar: jar, Timeout: 60 * time.Second, Transport: &http.Transport{MaxIdleConnsPerHost: 8}}}
	body, _ := json.Marshal(map[string]string{"username": *user, "password": *pass})
	res, err := c.h.Post(*base+"/api/auth/login", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		b, _ := io.ReadAll(res.Body)
		return nil, fmt.Errorf("login: %d %s", res.StatusCode, b)
	}
	return c, nil
}

func (c *client) do(method, path string, body io.Reader, ctype string, hdr map[string]string) ([]byte, int, error) {
	req, _ := http.NewRequest(method, *base+path, body)
	if ctype != "" {
		req.Header.Set("Content-Type", ctype)
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	res, err := c.h.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, res.StatusCode, err
	}
	if res.StatusCode >= 400 {
		msg := strings.TrimSpace(string(b))
		if len(msg) > 160 {
			msg = msg[:160]
		}
		return b, res.StatusCode, fmt.Errorf("%s %s: HTTP %d %s", method, strings.SplitN(path, "?", 2)[0], res.StatusCode, msg)
	}
	return b, res.StatusCode, nil
}

func (c *client) getJSON(path string, out any) error {
	b, _, err := c.do("GET", path, nil, "", nil)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func pick[T any](a []T) T { return a[rand.IntN(len(a))] }

var pngBytes = func() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 256, 256))
	for y := range 256 {
		for x := range 256 {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 120, 255})
		}
	}
	var b bytes.Buffer
	_ = png.Encode(&b, img)
	return b.Bytes()
}()

func multipartBody(fields map[string]string, file []byte) (*bytes.Buffer, string) {
	var b bytes.Buffer
	w := multipart.NewWriter(&b)
	for k, v := range fields {
		_ = w.WriteField(k, v)
	}
	fw, _ := w.CreateFormFile("file", "art.png")
	_, _ = fw.Write(file)
	_ = w.Close()
	return &b, w.FormDataContentType()
}

var lyricBody = func() string {
	var b strings.Builder
	for i := range 120 {
		fmt.Fprintf(&b, "[%02d:%02d.%02d]line %d 歌词 ✓\n", i*2/60, i*2%60, i%100, i)
	}
	return b.String()
}()

var ops = []op{
	{"albums.list", 22, func(c *client) error {
		types := []string{"alphabeticalByName", "newest", "random", "frequent", "byYear"}
		var r struct{ Albums []json.RawMessage }
		return c.getJSON(fmt.Sprintf("/api/albums?type=%s&size=60", pick(types)), &r)
	}},
	{"albums.detail", 22, func(c *client) error {
		var r struct{ Discs []json.RawMessage }
		return c.getJSON("/api/albums/"+pick(lib.albums), &r)
	}},
	{"search", 6, func(c *client) error {
		var r map[string]any
		return c.getJSON("/api/search?q="+pick([]string{"a", "the", "米", "love", "1"}), &r)
	}},
	{"stream.range", 16, func(c *client) error {
		// stay inside the shortest test tracks (~160 KB) so the range is satisfiable
		start := rand.IntN(96 << 10)
		b, code, err := c.do("GET", "/api/stream/"+pick(lib.songs), nil, "", map[string]string{"Range": fmt.Sprintf("bytes=%d-%d", start, start+65535)})
		if err != nil {
			return err
		}
		if code != 206 || len(b) == 0 {
			return fmt.Errorf("range: HTTP %d, %d bytes", code, len(b))
		}
		return nil
	}},
	{"cover", 10, func(c *client) error {
		_, _, err := c.do("GET", pick(lib.covers)+"?size=300", nil, "", nil)
		return err
	}},
	{"lyrics.get", 12, func(c *client) error {
		var r map[string]any
		return c.getJSON("/api/songs/"+pick(lib.songs)+"/lyrics", &r)
	}},
	{"lyrics.put", 5, func(c *client) error {
		body, _ := json.Marshal(map[string]any{"content": lyricBody, "translation": "[00:00.00]译", "offsetMs": rand.IntN(500), "source": "manual"})
		_, _, err := c.do("PUT", "/api/songs/"+pick(lib.songs)+"/lyrics", bytes.NewReader(body), "application/json", nil)
		return err
	}},
	{"meta.put", 3, func(c *client) error {
		body, _ := json.Marshal(map[string]any{"color": fmt.Sprintf("#%06x", rand.IntN(1<<24)), "notes": "bench 测试"})
		_, _, err := c.do("PUT", "/api/albums/"+pick(lib.albums)+"/meta", bytes.NewReader(body), "application/json", nil)
		return err
	}},
	{"asset.upload", 1.5, func(c *client) error {
		b, ct := multipartBody(map[string]string{"kind": pick([]string{"back", "spine", "obi"})}, pngBytes)
		_, _, err := c.do("POST", "/api/albums/"+pick(lib.albums)+"/assets", b, ct, nil)
		return err
	}},
	{"booklet.add", 1, func(c *client) error {
		b, ct := multipartBody(map[string]string{"title": "bench"}, pngBytes)
		_, _, err := c.do("POST", "/api/albums/"+pick(lib.albums)+"/booklet", b, ct, nil)
		return err
	}},
}

func loadLibrary(c *client) error {
	var r struct {
		Albums []struct {
			ID       string `json:"id"`
			CoverURL string `json:"coverUrl"`
		} `json:"albums"`
	}
	if err := c.getJSON("/api/albums?type=alphabeticalByName&size=500", &r); err != nil {
		return err
	}
	for _, a := range r.Albums {
		lib.albums = append(lib.albums, a.ID)
		if strings.HasPrefix(a.CoverURL, "/api/cover/") {
			lib.covers = append(lib.covers, a.CoverURL)
		}
		var d struct {
			Discs []struct {
				Tracks []struct {
					ID string `json:"id"`
				} `json:"tracks"`
			} `json:"discs"`
		}
		if err := c.getJSON("/api/albums/"+a.ID, &d); err != nil {
			return err
		}
		for _, disc := range d.Discs {
			for _, t := range disc.Tracks {
				lib.songs = append(lib.songs, t.ID)
			}
		}
	}
	if len(lib.albums) == 0 || len(lib.songs) == 0 || len(lib.covers) == 0 {
		return fmt.Errorf("library is empty (albums=%d songs=%d covers=%d)", len(lib.albums), len(lib.songs), len(lib.covers))
	}
	return nil
}

// streamIntegrity downloads a song whole and in 16 parallel ranges and
// compares the bytes.
func streamIntegrity(c *client) error {
	id := lib.songs[0]
	full, _, err := c.do("GET", "/api/stream/"+id, nil, "", nil)
	if err != nil {
		return err
	}
	n := len(full)
	parts := make([][]byte, 16)
	var wg sync.WaitGroup
	var firstErr atomic.Value
	for i := range 16 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			from, to := i*n/16, (i+1)*n/16-1
			b, code, err := c.do("GET", "/api/stream/"+id, nil, "", map[string]string{"Range": fmt.Sprintf("bytes=%d-%d", from, to)})
			if err == nil && code != 206 {
				err = fmt.Errorf("range %d: HTTP %d", i, code)
			}
			if err != nil {
				firstErr.CompareAndSwap(nil, err)
			}
			parts[i] = b
		}()
	}
	wg.Wait()
	if e, ok := firstErr.Load().(error); ok {
		return e
	}
	joined := bytes.Join(parts, nil)
	if sha256.Sum256(joined) != sha256.Sum256(full) {
		return fmt.Errorf("ranged download (%d bytes) differs from full download (%d bytes)", len(joined), n)
	}
	return nil
}

func pct(d []time.Duration, p float64) time.Duration {
	if len(d) == 0 {
		return 0
	}
	return d[min(len(d)-1, int(float64(len(d))*p))]
}

type result struct {
	Op     string  `json:"op"`
	OK     int     `json:"ok"`
	Errors int     `json:"errors"`
	RPS    float64 `json:"rps"`
	P50    float64 `json:"p50_ms"`
	P95    float64 `json:"p95_ms"`
	P99    float64 `json:"p99_ms"`
	Max    float64 `json:"max_ms"`
	Sample string  `json:"sample_error,omitempty"`
}

func main() {
	flag.Parse()
	setup, err := newClient()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := loadLibrary(setup); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if err := streamIntegrity(setup); err != nil {
		fmt.Fprintln(os.Stderr, "stream integrity FAILED:", err)
		os.Exit(1)
	}
	fmt.Printf("library: %d albums, %d songs · stream integrity OK\n", len(lib.albums), len(lib.songs))

	var total float64
	weights := make([]float64, len(ops))
	for i, o := range ops {
		w := o.weight
		if strings.Contains(o.name, "put") || strings.Contains(o.name, "upload") || strings.Contains(o.name, "add") {
			w *= *writes
		}
		weights[i] = w
		total += w
	}

	st := &stats{lat: map[string][]time.Duration{}, errs: map[string]int{}, samp: map[string]string{}}
	clients := make([]*client, *conc)
	var loginWG sync.WaitGroup
	loginStart := time.Now()
	for i := range clients {
		loginWG.Add(1)
		go func() {
			defer loginWG.Done()
			t := time.Now()
			c, err := newClient()
			st.add("auth.login", time.Since(t), err)
			clients[i] = c
		}()
	}
	loginWG.Wait()
	fmt.Printf("%d logins in %v\n", *conc, time.Since(loginStart).Round(time.Millisecond))

	deadline := time.Now().Add(*dur)
	var wg sync.WaitGroup
	for _, c := range clients {
		if c == nil {
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			for time.Now().Before(deadline) {
				r := rand.Float64() * total
				i := 0
				for ; i < len(ops)-1 && r >= weights[i]; i++ {
					r -= weights[i]
				}
				t := time.Now()
				err := ops[i].run(c)
				st.add(ops[i].name, time.Since(t), err)
			}
		}()
	}
	wg.Wait()

	names := make([]string, 0, len(st.lat)+len(st.errs))
	seen := map[string]bool{}
	for n := range st.lat {
		names, seen[n] = append(names, n), true
	}
	for n := range st.errs {
		if !seen[n] {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	ms := func(d time.Duration) float64 { return float64(d.Microseconds()) / 1000 }
	var results []result
	okAll, errAll := 0, 0
	fmt.Printf("\n%s  c=%d d=%v writes=%.1fx\n", *label, *conc, *dur, *writes)
	fmt.Printf("%-14s %8s %6s %9s %8s %8s %8s %8s\n", "op", "ok", "err", "req/s", "p50ms", "p95ms", "p99ms", "maxms")
	for _, n := range names {
		d := st.lat[n]
		sort.Slice(d, func(i, j int) bool { return d[i] < d[j] })
		r := result{Op: n, OK: len(d), Errors: st.errs[n], P50: ms(pct(d, .5)), P95: ms(pct(d, .95)), P99: ms(pct(d, .99)), Sample: st.samp[n]}
		if len(d) > 0 {
			r.Max = ms(d[len(d)-1])
		}
		if n != "auth.login" {
			r.RPS = float64(r.OK) / dur.Seconds()
			okAll += r.OK
			errAll += r.Errors
		}
		results = append(results, r)
		fmt.Printf("%-14s %8d %6d %9.1f %8.1f %8.1f %8.1f %8.1f\n", n, r.OK, r.Errors, r.RPS, r.P50, r.P95, r.P99, r.Max)
	}
	fmt.Printf("%-14s %8d %6d %9.1f\n", "TOTAL", okAll, errAll, float64(okAll)/dur.Seconds())
	for _, r := range results {
		if r.Sample != "" {
			fmt.Printf("  sample error [%s]: %s\n", r.Op, r.Sample)
		}
	}
	if *jsonOut != "" {
		b, _ := json.MarshalIndent(map[string]any{"label": *label, "concurrency": *conc, "seconds": dur.Seconds(), "results": results}, "", "  ")
		_ = os.WriteFile(*jsonOut, b, 0o644)
	}
	if errAll > 0 {
		os.Exit(2)
	}
}
