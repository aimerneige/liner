package desktop

import (
	"bufio"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestParseProxy(t *testing.T) {
	for list, want := range map[string]string{
		"DIRECT":                                "",
		"":                                      "",
		"PROXY 127.0.0.1:7890":                  "http://127.0.0.1:7890",
		"SOCKS5 127.0.0.1:7891; DIRECT":         "socks5h://127.0.0.1:7891",
		"SOCKS 10.0.0.1:1080":                   "socks5h://10.0.0.1:1080",
		"QUIC x:443; HTTPS proxy.example:8443":  "https://proxy.example:8443",
		"PROXY [::1]:8080;PROXY 10.0.0.1:3128 ": "http://[::1]:8080",
		"PROXY nonsense; DIRECT":                "",
	} {
		got := ""
		if u := parseProxy(list); u != nil {
			got = u.String()
		}
		if got != want {
			t.Errorf("%q: got %q, want %q", list, got, want)
		}
	}
}

// answering stands in for the desktop client, with proxy for every site.
func answering(t *testing.T, proxy string) (*Client, func() []string) {
	t.Helper()
	for _, k := range []string{"HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"} {
		t.Setenv(k, "")
	}
	fromServer, toClient := io.Pipe()
	fromClient, toServer := io.Pipe()
	c := NewClient(toClient)
	go c.Listen(fromClient)
	asked := make(chan string, 10)
	go func() {
		lines := bufio.NewScanner(fromServer)
		for lines.Scan() {
			var q proxyLine
			if json.Unmarshal(lines.Bytes(), &q) != nil || q.For == "" {
				continue
			}
			asked <- q.For
			_ = json.NewEncoder(toServer).Encode(proxyLine{For: q.For, Proxy: proxy})
		}
	}()
	t.Cleanup(func() { toClient.Close(); toServer.Close() })
	return c, func() []string {
		var all []string
		for {
			select {
			case a := <-asked:
				all = append(all, a)
			default:
				return all
			}
		}
	}
}

func TestRequestsGoThroughTheSystemsProxy(t *testing.T) {
	var through []string
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		through = append(through, r.URL.String())
		_, _ = io.WriteString(w, "by proxy")
	}))
	defer proxy.Close()
	c, asked := answering(t, "PROXY "+proxy.Listener.Addr().String())
	h := &http.Client{Transport: &http.Transport{Proxy: c.Proxy}, Timeout: 10 * time.Second}
	for range 2 {
		res, err := h.Get("http://music.example/search?q=secret")
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if string(b) != "by proxy" {
			t.Fatalf("got %q", b)
		}
	}
	if len(through) != 2 {
		t.Errorf("through the proxy: %v", through)
	}
	// once for both, and without what was looked for
	if a := asked(); len(a) != 1 || a[0] != "http://music.example/" {
		t.Errorf("asked: %v", a)
	}
}

func TestThisComputerNeedsNoProxy(t *testing.T) {
	c, asked := answering(t, "PROXY 127.0.0.1:1")
	for _, u := range []string{"http://127.0.0.1:4533/x", "http://localhost/x", "http://[::1]:80/x"} {
		r, _ := http.NewRequest("GET", u, nil)
		if p, err := c.Proxy(r); p != nil || err != nil {
			t.Errorf("%s: %v %v", u, p, err)
		}
	}
	if a := asked(); len(a) != 0 {
		t.Errorf("asked: %v", a)
	}
}
