package api

import (
	"bytes"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"liner/internal/store"
)

type fanartTransport func(*http.Request) (*http.Response, error)

func (f fanartTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFanart(t *testing.T) {
	const group = "00000000-0000-4000-8000-000000000001"
	const release = "00000000-0000-4000-8000-000000000002"
	const path = "/fanart/album/" + group
	const artist = "/fanart/artist/" + group
	s, r := testServer(t)
	s.cfg.EnableReleaseLookup = true
	r.PUT("/settings/fanart", s.putFanart)
	r.DELETE("/settings/fanart", s.putFanart)
	r.GET("/fanart/artists", s.fanartArtists)
	r.GET("/fanart/:scope/:mbid", s.fanartImages)
	r.GET("/fanart/:scope/:mbid/:kind/:image", s.fanartImages)
	r.POST("/fanart/:scope/:mbid/:kind/:image", s.fanartImages)
	s.db.Create(&store.AlbumMeta{AlbumID: "al", ReleaseID: release})
	mb := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/artist" {
			fmt.Fprintf(w, `{"artists":[{"id":%q,"name":"A","disambiguation":"JP"}]}`, group)
			return
		}
		fmt.Fprintf(w, `{"id":%q,"release-group":{"id":%q},"relations":[{"type":"discogs","url":{"resource":"https://www.discogs.com/release/123-A"}}]}`, release, group)
	}))
	defer mb.Close()
	s.releases.API = mb.URL
	var pic bytes.Buffer
	if err := png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 20, 20))); err != nil {
		t.Fatal(err)
	}
	var lists, previews, originals int
	s.fanart.HTTP.Transport = fanartTransport(func(r *http.Request) (*http.Response, error) {
		res := &http.Response{StatusCode: 200, Header: make(http.Header)}
		switch r.URL.Host {
		case "webservice.fanart.tv":
			lists++
			if r.Header.Get("api-key") != "project-secret" || r.Header.Get("client-key") != "personal-secret" || r.URL.RawQuery != "" {
				t.Error("key headers")
			}
			if r.URL.Path != "/v3.2/music/albums/"+group && r.URL.Path != "/v3.2/music/"+group {
				t.Error(r.URL)
			}
			res.Body = io.NopCloser(strings.NewReader(fmt.Sprintf(`{
 "artistthumb":[{"id":10,"url":"https://assets.fanart.tv/fanart/music/artist/a.jpg"}],
 "hdmusiclogo":[{"id":11,"url":"https://assets.fanart.tv/fanart/music/artist/logo.png"}],
 "artistbackground":[{"id":"12","url":"https://assets.fanart.tv/fanart/music/artist/bg.jpg"}],
 "albums":[{"release_group_id":"other","cdart":[{"id":888,"url":"https://assets.fanart.tv/fanart/test-576eac7017343.png"}]},
 {"release_group_id":%q,"cdart":[{"id":"9","url":"https://assets.fanart.tv/fanart/test-576eac7017343.png","disc":"2","copyright":"Example","copyright_link":"https://example.org/"}],
 "albumcover":[{"id":7,"url":"https://assets.fanart.tv/fanart/cover-53afcfaa65a86.jpg"},{"id":123,"url":"https://assets.fanart.tv.example.org/fanart/music/test.png"}]}]}`, group)))
		case "assets.fanart.tv":
			if r.Header.Get("api-key") != "" || r.Header.Get("client-key") != "" {
				t.Error("keys sent to CDN")
			}
			if p := r.URL.Path; p != "/bigpreview/test-576eac7017343.png" && !strings.HasPrefix(p, "/fanart/") {
				t.Error("image address", p)
			}
			if strings.HasPrefix(r.URL.Path, "/bigpreview/") {
				previews++
			} else {
				originals++
			}
			res.Body = io.NopCloser(bytes.NewReader(pic.Bytes()))
		default:
			t.Fatalf("unexpected host %v", r.URL)
		}
		return res, nil
	})
	check := func(method, url, body string, status int) string {
		t.Helper()
		w := do(r, method, url, body)
		if w.Code != status || strings.Contains(w.Body.String(), "-secret") {
			t.Fatalf("%s %s: %d %s", method, url, w.Code, w.Body)
		}
		return w.Body.String()
	}
	check("GET", path, "", 503)
	check("PUT", "/settings/fanart", `{"project":"project-secret","personal":"personal-secret"}`, 200)
	got := check("GET", path, "", 200)
	if strings.Contains(got, "888") || strings.Contains(got, "example.org/fanart") || !strings.Contains(got, `"disc":2`) || !strings.Contains(got, `"kind":"cover"`) {
		t.Fatal(got)
	}
	for range 2 {
		check("GET", path+"/disc/9", "", 200)
	}
	if lists != 1 || previews != 1 || originals != 0 {
		t.Fatal(lists, previews, originals)
	}
	check("POST", path+"/disc/9", `{"owner":"al"}`, 400)
	check("POST", path+"/disc/9", `{"owner":"al","disc":1}`, 201)
	check("POST", path+"/disc/9", `{"owner":"al","disc":2}`, 201)
	check("POST", path+"/cover/7", `{"owner":"al"}`, 201)
	check("POST", path+"/cover/9", `{"owner":"al"}`, 404)
	var assets []store.Asset
	s.db.Where("album_id = ?", "al").Order("id").Find(&assets)
	if len(assets) != 3 || assets[1].DiscNo != 2 || assets[0].Source != "fanart" || !strings.Contains(assets[0].SourceInfo, "Example") {
		t.Fatal(assets)
	}
	rel, err := s.release(t.Context(), release)
	if err != nil || rel.Discogs != "https://www.discogs.com/release/123" {
		t.Fatal(rel, err)
	}
	if !strings.Contains(check("GET", "/fanart/artists?q=A", "", 200), "JP") {
		t.Fatal("artist match")
	}
	for _, k := range []string{"logo/11", "artist/10", "background/12", "logo/11"} {
		check("POST", artist+"/"+k, `{"owner":"ar"}`, 201)
	}
	var count int64
	s.db.Model(&store.Asset{}).Where("artist_id = ?", "ar").Count(&count)
	if count != 3 || lists != 2 {
		t.Fatal(count, lists)
	}
	s.cfg.EnableReleaseLookup = false
	check("GET", path, "", 501)
	check("DELETE", "/settings/fanart", "", 200)
	s.cfg.EnableReleaseLookup = true
	check("GET", path+"/disc/9", "", 503)
}
