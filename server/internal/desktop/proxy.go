package desktop

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	// proxyFresh is how long an answer is used: people switch proxies on and
	// off while Liner runs.
	proxyFresh = 20 * time.Second
	// proxyPatience is how long a request waits for the answer before it goes
	// out directly.
	proxyPatience = 5 * time.Second
)

// Client talks to the desktop client over the pipes between them, one line
// of JSON at a time.
//
// Go knows proxies only from the environment, which programs started from an
// icon do not have. The client's browser engine knows the system's settings,
// scripts that choose a proxy by address included, so it is asked.
type Client struct {
	mu      sync.Mutex
	out     io.Writer
	answers map[string]*proxyAnswer
}

type proxyAnswer struct {
	at    time.Time
	ready chan struct{} // closed once proxy is there
	proxy *url.URL
}

type proxyLine struct {
	For   string `json:"proxyFor"`
	Proxy string `json:"proxy,omitempty"`
}

func NewClient(out io.Writer) *Client {
	return &Client{out: out, answers: map[string]*proxyAnswer{}}
}

// Send writes a line for the client.
func (c *Client) Send(v any) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return json.NewEncoder(c.out).Encode(v)
}

// Listen reads the client's answers until it closes the pipe.
func (c *Client) Listen(in io.Reader) {
	lines := bufio.NewReader(in)
	for {
		line, err := lines.ReadBytes('\n')
		var a proxyLine
		if json.Unmarshal(line, &a) == nil && a.For != "" {
			c.answer(a)
		}
		if err != nil {
			return
		}
	}
}

func (c *Client) answer(a proxyLine) {
	c.mu.Lock()
	defer c.mu.Unlock()
	w := c.answers[a.For]
	if w == nil {
		return
	}
	select {
	case <-w.ready:
	default:
		w.proxy = parseProxy(a.Proxy)
		close(w.ready)
	}
}

// Proxy is for http.Transport. The client hears where a request goes, not
// what it asks for.
func (c *Client) Proxy(r *http.Request) (*url.URL, error) {
	if local(r.URL.Hostname()) {
		return nil, nil
	}
	// somebody who starts Liner with a proxy means it
	if proxyInEnvironment() {
		return http.ProxyFromEnvironment(r)
	}
	site := r.URL.Scheme + "://" + r.URL.Host + "/"
	c.mu.Lock()
	w := c.answers[site]
	ask := w == nil || time.Since(w.at) > proxyFresh
	if ask {
		w = &proxyAnswer{at: time.Now(), ready: make(chan struct{})}
		c.answers[site] = w
	}
	c.mu.Unlock()
	if ask {
		if err := c.Send(proxyLine{For: site}); err != nil {
			return nil, nil
		}
	}
	late := time.NewTimer(proxyPatience)
	defer late.Stop()
	select {
	case <-w.ready:
		return w.proxy, nil
	case <-late.C:
		return nil, nil
	case <-r.Context().Done():
		return nil, r.Context().Err()
	}
}

func local(host string) bool {
	ip := net.ParseIP(host)
	return strings.EqualFold(host, "localhost") || ip != nil && ip.IsLoopback()
}

func proxyInEnvironment() bool {
	for _, k := range []string{"HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"} {
		if os.Getenv(k) != "" {
			return true
		}
	}
	return false
}

// parseProxy takes the first entry that Go can use of a list as browsers
// write it: "PROXY 127.0.0.1:7890; SOCKS5 127.0.0.1:7891; DIRECT".
func parseProxy(list string) *url.URL {
	for entry := range strings.SplitSeq(list, ";") {
		kind, addr, _ := strings.Cut(strings.TrimSpace(entry), " ")
		scheme := ""
		switch strings.ToUpper(kind) {
		case "DIRECT":
			return nil
		case "PROXY", "HTTP":
			scheme = "http"
		case "HTTPS":
			scheme = "https"
		case "SOCKS", "SOCKS5":
			// "SOCKS" is version 4, which Go lacks; what speaks it today
			// speaks 5 as well. The proxy looks names up, as browsers have it.
			scheme = "socks5h"
		}
		addr = strings.TrimSpace(addr)
		if host, port, err := net.SplitHostPort(addr); scheme == "" || err != nil || host == "" || port == "" {
			continue
		}
		return &url.URL{Scheme: scheme, Host: addr}
	}
	return nil
}
