package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// restoreServer has an image model that answers with what answer returns.
func restoreServer(t *testing.T, answer func(scan image.Image, task string) (int, []byte)) (*Server, *gin.Engine, string) {
	s, r := originalsServer(t)
	r.PUT("/settings/llm", s.putLLM)
	r.PUT("/settings/images", s.putImageModel)
	r.POST("/settings/images/:id/test", s.testImageModel)
	r.DELETE("/settings/images/:id", s.deleteImageModel)
	r.POST("/albums/:id/originals/:original/restore", s.restoreOriginal)
	r.POST("/albums/:id/originals/:original/swap", s.swapOriginal)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			return
		}
		var in struct {
			Contents []struct {
				Parts []struct{ InlineData *struct{ Data []byte } }
			}
			GenerationConfig struct{ ImageConfig map[string]string }
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			t.Error(err)
			return
		}
		scan, _, err := image.Decode(bytes.NewReader(in.Contents[0].Parts[0].InlineData.Data))
		if err != nil {
			t.Error(err)
			return
		}
		code, made := answer(scan, in.GenerationConfig.ImageConfig["task"])
		w.WriteHeader(code)
		_, _ = io.WriteString(w, `{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"image/png","data":"`+base64.StdEncoding.EncodeToString(made)+`"}}]}}]}`)
	}))
	t.Cleanup(srv.Close)
	return s, r, srv.URL + "/v1beta/models"
}

// settled is the album's originals once no model works on them any more.
func settled(t *testing.T, r http.Handler, album string) []OriginalView {
	t.Helper()
	for range 500 {
		list, running := originalsOf(t, r, album), false
		for _, o := range list {
			running = running || o.Restoring
		}
		if !running {
			return list
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("still running")
	return nil
}

func TestRestoreScan(t *testing.T) {
	var sent image.Rectangle
	var task string
	code, made := 200, pngOf(t, quarters(800, 600))
	s, r, endpoint := restoreServer(t, func(scan image.Image, tk string) (int, []byte) {
		sent, task = scan.Bounds(), tk
		return code, made
	})
	upload := func(album string, img image.Image) OriginalView {
		t.Helper()
		var o OriginalView
		w := postForm(r, "/albums/"+album+"/originals", pngOf(t, img), map[string]string{"name": "back.png"})
		if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &o) != nil {
			t.Fatal(w.Code, w.Body)
		}
		return o
	}
	want := func(code int, has, method, path, body string) {
		t.Helper()
		if w := do(r, method, path, body); w.Code != code || !strings.Contains(w.Body.String(), has) {
			t.Fatalf("%s %s %s: %d %s", method, path, body, w.Code, w.Body)
		}
	}
	scan := upload("a", quarters(400, 300))
	before := upload("a", quarters(40, 30))
	path := fmt.Sprintf("/albums/a/originals/%d/", scan.ID)

	want(409, "imageModelMissing", "POST", path+"restore", `{"size":2}`)
	// its key is the one saved for the same endpoint, here of a text model
	want(400, "llmKeyRequired", "PUT", "/settings/images", `{"endpoint":"`+endpoint+`","model":"gemini-nano-banana-3"}`)
	want(200, "", "PUT", "/settings/llm", `{"endpoint":"`+endpoint+`","model":"text","key":"secret"}`)
	want(200, `"upscale":true`, "PUT", "/settings/images", `{"endpoint":"`+endpoint+`","model":"gemini-nano-banana-3"}`)
	if text, pictures := s.models(textModels), s.models(imageModels); len(text) != 1 || len(pictures) != 1 || pictures[0].Key != "secret" {
		t.Fatalf("%+v %+v", text, pictures)
	}
	want(200, "ok", "POST", "/settings/images/"+s.models(imageModels)[0].ID+"/test", "")

	want(400, "", "POST", path+"restore", `{"size":8}`)
	want(404, "llmUnknown", "POST", path+"restore", `{"size":2,"model":"gone"}`)
	want(404, "notFound", "POST", fmt.Sprintf("/albums/b/originals/%d/restore", scan.ID), `{"size":2}`)
	want(202, "", "POST", path+"restore", `{"size":2}`)
	list := settled(t, r, "a")
	if len(list) != 3 || list[0].ID != before.ID || list[1].ID != scan.ID || list[2].AI == nil {
		t.Fatalf("%+v", list) // right after its scan
	}
	ai := list[2]
	if ai.AI.From != scan.ID || ai.AI.Model != "gemini-nano-banana-3" || ai.AI.Upscaled || ai.Name != "back (AI)" || ai.Width != 800 || list[1].AI != nil {
		t.Fatalf("%+v %+v", ai, ai.AI)
	}
	if sent != image.Rect(0, 0, 400, 300) || task != "" {
		t.Fatal(sent, task)
	}
	if got := do(r, "GET", strings.TrimPrefix(ai.URL, "/api"), "").Body.Bytes(); !bytes.Equal(got, made) {
		t.Fatal("the model's file was changed")
	}
	// the result is no scan to start from
	want(400, "", "POST", fmt.Sprintf("/albums/a/originals/%d/restore", ai.ID), `{"size":2}`)

	// two parts and a page cut from the scan
	cut := `{"rotation":0,"x":0.5,"y":0,"w":0.5,"h":0.5}`
	from := map[string]string{"original": fmt.Sprint(scan.ID), "cut": cut}
	form := func(path string, more map[string]string) {
		t.Helper()
		for k, v := range from {
			more[k] = v
		}
		if w := postForm(r, path, nil, more); w.Code/100 != 2 {
			t.Fatal(w.Code, w.Body)
		}
	}
	form("/albums/a/assets", map[string]string{"kind": "back"})
	form("/albums/a/assets", map[string]string{"kind": "disc", "disc": "2"})
	form("/albums/a/booklet", map[string]string{"title": "page"})
	var old []uint
	s.db.Model(&store.Asset{}).Where("original_id = ?", scan.ID).Order("id").Pluck("id", &old)

	swap := func(from, to uint) {
		t.Helper()
		want(200, `"count":3`, "POST", fmt.Sprintf("/albums/a/originals/%d/swap", from), fmt.Sprintf(`{"with":%d}`, to))
	}
	marks := func() (n int) {
		t.Helper()
		var parts []store.Asset
		s.db.Where("original_id <> 0").Find(&parts)
		for _, a := range parts {
			if s.madeByAI(parts)[a.OriginalID] {
				n++
			}
		}
		for _, v := range s.pageViews("album_id = ?", "a")[0] {
			if v.AI {
				n += 10
			}
		}
		return n
	}
	if marks() != 0 {
		t.Fatal("scans are marked as made by AI")
	}
	swap(scan.ID, ai.ID)
	if n := marks(); n != 13 {
		t.Fatal(n)
	}
	var parts []store.Asset
	s.db.Where("original_id = ?", ai.ID).Order("id").Find(&parts)
	for _, a := range parts {
		if a.Cut != parts[0].Cut || a.Width != 400 || a.Height != 300 || a.ID <= old[2] {
			t.Fatalf("%+v", a)
		}
	}
	if parts[1].Kind != store.KindDisc || parts[1].DiscNo != 2 {
		t.Fatalf("%+v", parts[1])
	}
	want(404, "", "GET", fmt.Sprintf("/assets/%d", old[0]), "")
	img, _, err := image.Decode(do(r, "GET", fmt.Sprintf("/assets/%d?size=256", parts[0].ID), "").Body)
	if err != nil || colourAt(img, .5, .5) != "g" {
		t.Fatal(err)
	}
	want(409, "originalInUse", "DELETE", fmt.Sprintf("/assets/%d", ai.ID), "")
	swap(ai.ID, scan.ID)
	if marks() != 0 {
		t.Fatal("still marked")
	}

	// one of another shape does not fit the cuts
	made = pngOf(t, quarters(600, 600))
	want(202, "", "POST", path+"restore", `{"size":4,"upscale":true}`)
	list = settled(t, r, "a")
	square := list[2] // the newest first
	if task != "UPSCALE" || square.Width != 600 || !square.AI.Upscaled {
		t.Fatalf("%s %+v", task, square)
	}
	want(409, "originalShape", "POST", path+"swap", fmt.Sprintf(`{"with":%d}`, square.ID))
	want(404, "", "POST", path+"swap", `{"with":9999}`)

	// a failure is told, keeps nothing and goes with the next attempt
	for _, bad := range []struct {
		code int
		made []byte
		want string
	}{{500, nil, "llmFailed"}, {200, []byte("no picture"), "pictureNotMade"}} {
		code, made = bad.code, bad.made
		want(202, "", "POST", path+"restore", `{"size":2}`)
		list = settled(t, r, "a")
		if e := list[1].RestoreError; len(list) != 4 || e == nil || e.Code != bad.want {
			t.Fatalf("%s: %+v", bad.want, list[1])
		}
	}
	code, made = 200, pngOf(t, quarters(800, 600))
	want(202, "", "POST", path+"restore", `{"size":2}`)
	if list = settled(t, r, "a"); len(list) != 5 || list[1].RestoreError != nil {
		t.Fatalf("%+v", list)
	}

	// without the scan, what was made of it stays
	s.db.Where("original_id = ?", scan.ID).Delete(&store.Asset{})
	want(204, "", "DELETE", fmt.Sprintf("/assets/%d", scan.ID), "")
	if list = originalsOf(t, r, "a"); len(list) != 4 || list[1].AI == nil {
		t.Fatalf("%+v", list)
	}
}

func TestPictureToSend(t *testing.T) {
	s, _ := testServer(t)
	img := image.NewNRGBA(image.Rect(0, 0, 3000, 1000))
	img.SetNRGBA(0, 0, color.NRGBA{0, 0, 0, 255})
	data := pngOf(t, img)
	if err := s.files.Assets.Put("sum", data); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		long, w, h int
		mime       string
	}{{4096, 3000, 1000, "image/jpeg"}, {1500, 1500, 500, "image/png"}} {
		p, err := s.pictureToSend("sum", c.long)
		if err != nil || p.Width != c.w || p.Height != c.h || p.Mime != c.mime {
			t.Fatal(p.Width, p.Height, p.Mime, err)
		}
		got, _, err := image.Decode(bytes.NewReader(p.Data))
		if err != nil || got.Bounds() != image.Rect(0, 0, c.w, c.h) || colourAt(got, .5, .5) != "rgb" {
			t.Fatal(err, "what is see-through is white")
		}
	}
}

func TestAIName(t *testing.T) {
	for in, want := range map[string]string{
		"背卡.PNG": "背卡 (AI)", "v1.5 scan": "v1.5 scan (AI)", "": " (AI)",
		strings.Repeat("字", 210): strings.Repeat("字", 195) + " (AI)",
	} {
		if got := aiName(in); got != want {
			t.Errorf("%q: %q", in, got)
		}
	}
}
