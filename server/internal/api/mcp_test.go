package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/modelcontextprotocol/go-sdk/mcp"

	"liner/internal/config"
	"liner/internal/subsonic"
)

type tokenTransport string

func (t tokenTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(t))
	r.Host = "liner.example" // as behind a proxy
	return http.DefaultTransport.RoundTrip(r)
}

func TestMCP(t *testing.T) {
	l := &ndLibrary{
		albums: []subsonic.Album{{ID: "al", Name: "Album", Artist: "A", ArtistID: "ar", CoverArt: "al-1"}},
		songs:  []subsonic.Song{{ID: "so", Title: "Song", Album: "Album", AlbumID: "al", Artist: "A", Duration: 60}},
	}
	s, h, root := withLibrary(t, l, config.Config{})
	srv := httptest.NewServer(h)
	defer srv.Close()
	defer s.CloseConnections()
	ctx := context.Background()
	connect := func(scopes ...string) *mcp.ClientSession {
		t.Helper()
		token, _ := newToken(root, "agent", scopes...)
		c, err := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{
			Endpoint: srv.URL + "/api/mcp", HTTPClient: &http.Client{Transport: tokenTransport(token)}, DisableStandaloneSSE: true, MaxRetries: -1,
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		return c
	}
	tools := func(c *mcp.ClientSession) string {
		t.Helper()
		r, err := c.ListTools(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		var names []string
		for _, x := range r.Tools {
			names = append(names, x.Name)
		}
		slices.Sort(names)
		return strings.Join(names, " ")
	}
	call := func(c *mcp.ClientSession, failed bool, name string, args gin.H) string {
		t.Helper()
		r, err := c.CallTool(ctx, &mcp.CallToolParams{Name: name, Arguments: args})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		text, _ := r.Content[0].(*mcp.TextContent)
		if text == nil || r.IsError != failed {
			t.Fatalf("%s: error %v: %+v", name, r.IsError, text)
		}
		return text.Text
	}

	// each scope brings its tools
	lib, all := connect(scopeLibrary), connect(allScopes...)
	if got := tools(lib); got != "get_album get_artist get_lyrics list_albums search_library" {
		t.Errorf("library tools: %s", got)
	}
	if got := tools(all); got != "control_playback get_album get_artist get_lyrics list_albums list_devices listening_stats neglected_albums now_playing play search_library" {
		t.Errorf("all tools: %s", got)
	}
	if _, err := lib.CallTool(ctx, &mcp.CallToolParams{Name: "play", Arguments: gin.H{"albumId": "al"}}); err == nil {
		t.Error("played without the scope")
	}

	for name, x := range map[string]struct {
		args gin.H
		part string
	}{
		"search_library":   {gin.H{"query": "Song"}, `"id":"so"`},
		"list_albums":      {gin.H{}, `"title":"Album"`},
		"get_lyrics":       {gin.H{"songId": "so"}, `"found":false`},
		"listening_stats":  {gin.H{"days": 30}, `"totals"`},
		"neglected_albums": {gin.H{}, `"title":"Album"`},
		"list_devices":     {gin.H{}, `"devices":[]`},
	} {
		if got := call(all, false, name, x.args); !strings.Contains(got, x.part) {
			t.Errorf("%s: %s", name, got)
		}
	}
	for name, x := range map[string]struct {
		args gin.H
		part string
	}{
		"get_album":        {gin.H{"id": "none"}, "not found"},
		"get_artist":       {gin.H{"id": "none"}, "not found"},
		"list_albums":      {gin.H{"type": "byGenre"}, "needs a genre"},
		"now_playing":      {gin.H{}, errNoDevice.Error()},
		"play":             {gin.H{}, "albumId or songId"},
		"control_playback": {gin.H{"action": "rename"}, "action must be"},
	} {
		if got := call(all, true, name, x.args); !strings.Contains(got, x.part) {
			t.Errorf("%s: %s", name, got)
		}
	}

	p := openPage(t, srv, root, "a", "Desk", "")
	until(t, "a device", func() bool { return strings.Contains(call(all, false, "list_devices", nil), "Desk") })
	call(all, false, "play", gin.H{"songId": "so"})
	call(all, false, "control_playback", gin.H{"action": "seek", "position": 0})
	if x, y := <-p.got, <-p.got; x.Command != "play" || x.SongID != "so" || y.Command != "seek" || *y.Value != 0 {
		t.Errorf("commands: %+v %+v", x, y)
	}

	// no token, or a login, is not enough
	body, _ := json.Marshal(gin.H{"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
	for _, cookie := range []string{"", root.cookie} {
		r := httptest.NewRequest("POST", "/api/mcp", strings.NewReader(string(body)))
		r.Header.Set("Cookie", cookie)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 401 {
			t.Errorf("without a token: %d", w.Code)
		}
	}
}
