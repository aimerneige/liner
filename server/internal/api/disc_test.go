package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"

	"liner/internal/config"
)

// An album without disc numbers in its tags, kept in one folder per disc:
// connecting turns on real paths for Liner's player alone, and the discs are
// then told apart by folder.
func TestDiscsFromFolders(t *testing.T) {
	var real atomic.Bool
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /auth/login":
			fmt.Fprint(w, `{"token":"jwt"}`)
		case "GET /api/player":
			fmt.Fprint(w, `[{"id":"web","client":"NavidromeUI","userName":"svc"},{"id":"other","client":"liner","userName":"bob"},{"id":"own","client":"liner","userName":"svc","maxBitRate":320,"reportRealPath":false}]`)
		case "PUT /api/player/own":
			var p map[string]any
			_ = json.NewDecoder(r.Body).Decode(&p)
			if r.Header.Get("X-ND-Authorization") != "Bearer jwt" || p["maxBitRate"] != 320.0 {
				t.Errorf("player update: %v", p)
			}
			real.Store(p["reportRealPath"] == true)
			fmt.Fprint(w, `{}`)
		case "GET /rest/ping":
			fmt.Fprint(w, `{"subsonic-response":{"status":"ok"}}`)
		case "GET /rest/getAlbum":
			dirs := []string{"HOYO/Realm", "HOYO/Realm"}
			if real.Load() {
				dirs = []string{"/music/Realm/Disc CD 01 Sakura", "/music/Realm/Disc CD 02 Stories"}
			}
			fmt.Fprintf(w, `{"subsonic-response":{"status":"ok","album":{"id":"al","name":"Realm","song":[
				{"id":"b1","track":1,"path":"%[2]s/01.flac"},{"id":"a1","track":1,"path":"%[1]s/01.flac"},
				{"id":"a2","track":2,"path":"%[1]s/02.flac"}]}}}`, dirs[0], dirs[1])
		default:
			t.Errorf("unexpected %s %s", r.Method, r.URL.Path)
		}
	}))
	t.Cleanup(nd.Close)

	_, _, root := newLiner(t, openTestDB(t), config.Config{NavidromeURL: nd.URL})
	root.want(200, "PUT", "/api/settings/navidrome", gin.H{"url": nd.URL, "username": "svc", "password": "one"})

	var d AlbumDetail
	if err := json.Unmarshal(root.do("GET", "/api/albums/al", nil).Body.Bytes(), &d); err != nil {
		t.Fatal(err)
	}
	if len(d.Discs) != 2 || d.Discs[0].Title != "Sakura" || d.Discs[1].Title != "Stories" || d.Discs[1].No != 2 ||
		len(d.Discs[0].Tracks) != 2 || d.Discs[1].Tracks[0].ID != "b1" || d.Discs[1].Tracks[0].DiscNumber != 2 {
		t.Fatalf("discs: %+v", d.Discs)
	}
}
