package llm

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGeminiImage(t *testing.T) {
	type part struct {
		InlineData *struct {
			MimeType string
			Data     []byte
		}
		Text string
	}
	var (
		sent struct {
			Contents         []struct{ Parts []part }
			GenerationConfig struct {
				ResponseModalities []string
				ImageConfig        map[string]string
			}
		}
		path, key, method, reply string
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		method, path, key = r.Method, r.URL.Path, r.Header.Get("x-goog-api-key")
		sent.Contents, sent.GenerationConfig.ImageConfig = nil, nil
		_ = json.NewDecoder(r.Body).Decode(&sent)
		_, _ = io.WriteString(w, reply)
	}))
	defer srv.Close()
	cfg := Config{Endpoint: srv.URL + "/v1beta/models", Model: "gemini-nano-banana-3", Key: "k"}
	scan := Picture{Data: []byte("scan"), Mime: "image/png", Width: 1000, Height: 800}
	c := New()
	ctx := context.Background()

	// a draft among the thoughts is not the result
	reply = `{"candidates":[{"content":{"parts":[{"text":"hm"},{"thought":true,"inlineData":{"mimeType":"image/png","data":"ZHJhZnQ="}},{"inlineData":{"mimeType":"image/png","data":"bmV3"}}]},"finishReason":"STOP"}]}`
	got, err := c.Image(ctx, cfg, scan, ImageTask{Size: 4})
	if err != nil || string(got) != "new" {
		t.Fatal(string(got), err)
	}
	if method != "POST" || path != "/v1beta/models/gemini-nano-banana-3:generateContent" || key != "k" {
		t.Fatal(method, path, key)
	}
	parts := sent.Contents[0].Parts
	if len(parts) != 2 || string(parts[0].InlineData.Data) != "scan" || parts[0].InlineData.MimeType != "image/png" || parts[1].Text != restorePrompt {
		t.Fatalf("%+v", parts)
	}
	if conf := sent.GenerationConfig.ImageConfig; conf["imageSize"] != "4K" || conf["task"] != "" {
		t.Fatal(conf)
	}

	// enlarging takes no prompt
	if _, err = c.Image(ctx, cfg, scan, ImageTask{Upscale: true, Size: 2}); err != nil {
		t.Fatal(err)
	}
	if conf := sent.GenerationConfig.ImageConfig; len(sent.Contents[0].Parts) != 1 || conf["imageSize"] != "2K" || conf["task"] != "UPSCALE" {
		t.Fatalf("%+v", sent)
	}

	for _, bad := range []struct {
		reply   string
		refused bool
	}{
		{`{"promptFeedback":{"blockReason":"PROHIBITED_CONTENT"}}`, true},
		{`{"candidates":[{"finishReason":"IMAGE_SAFETY"}]}`, true},
		{`{"candidates":[{"content":{"parts":[{"text":"I cannot"}]}}]}`, false},
		{`{"candidates":[{"content":{"parts":[{"inlineData":{}}]}}]}`, false},
		{`<html>`, false},
	} {
		reply = bad.reply
		_, err := c.Image(ctx, cfg, scan, ImageTask{Size: 2})
		var e *Error
		if errors.Is(err, ErrRefused) != bad.refused || errors.As(err, &e) == bad.refused {
			t.Errorf("%s: %v", bad.reply, err)
		}
	}

	if _, err = c.Image(ctx, cfg, Picture{Width: 900, Height: 100}, ImageTask{Size: 2}); !errors.Is(err, ErrShape) {
		t.Error(err)
	}
	if _, err = c.Image(ctx, Config{}, scan, ImageTask{Size: 2}); !errors.Is(err, ErrNotConfigured) {
		t.Error(err)
	}
	if err = c.CheckImageModel(ctx, cfg); err != nil || method != "GET" || path != "/v1beta/models/gemini-nano-banana-3" {
		t.Error(err, method, path)
	}
}

func TestImageEdit(t *testing.T) {
	var sizes []string
	var form map[string][]string
	var file, auth, path, mime string
	fixed := false // only knows a few sizes, as older models do
	reply := `{"data":[{"b64_json":"bmV3"}]}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth, path = r.Header.Get("Authorization"), r.URL.Path
		if r.Method == http.MethodGet {
			return
		}
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Error(err)
			return
		}
		form = r.MultipartForm.Value
		sizes = append(sizes, r.FormValue("size"))
		f, head, err := r.FormFile("image")
		if err != nil {
			t.Error(err)
			return
		}
		data, _ := io.ReadAll(f)
		file, mime = string(data), head.Header.Get("Content-Type")
		if fixed && r.FormValue("size") != "" {
			http.Error(w, "size", http.StatusBadRequest)
			return
		}
		_, _ = io.WriteString(w, reply)
	}))
	defer srv.Close()
	cfg := Config{Endpoint: srv.URL + "/v1/images/edits", Model: "painter", Key: "k"}
	scan := Picture{Data: []byte("scan"), Mime: "image/jpeg", Width: 1000, Height: 800}
	c := New()
	ctx := context.Background()

	got, err := c.Image(ctx, cfg, scan, ImageTask{Size: 2})
	if err != nil || string(got) != "new" || file != "scan" || mime != "image/jpeg" || auth != "Bearer k" {
		t.Fatal(string(got), err, file, mime, auth)
	}
	if form["model"][0] != "painter" || form["prompt"][0] != restorePrompt || sizes[0] != "2288x1824" {
		t.Fatal(form)
	}

	fixed, sizes = true, nil
	if got, err = c.Image(ctx, cfg, scan, ImageTask{Size: 4}); err != nil || string(got) != "new" || len(sizes) != 2 || sizes[1] != "" {
		t.Fatal(string(got), err, sizes)
	}
	// an address is not followed
	reply = `{"data":[{"url":"http://127.0.0.1/x.png"}]}`
	var e *Error
	if _, err = c.Image(ctx, cfg, scan, ImageTask{Size: 2}); !errors.As(err, &e) {
		t.Fatal(err)
	}
	if err = c.CheckImageModel(ctx, cfg); err != nil || path != "/v1/models/painter" {
		t.Fatal(err, path)
	}
	if err = c.CheckImageModel(ctx, Config{Endpoint: srv.URL + "/v1/chat/completions", Model: "m", Key: "k"}); err == nil {
		t.Fatal("this endpoint edits no pictures")
	}
}

func TestEditSize(t *testing.T) {
	for _, c := range []struct {
		w, h, size int
		want       string
	}{
		{500, 500, 2, "2048x2048"},
		{500, 500, 4, "2880x2880"},
		{300, 100, 4, "3840x1280"},
		{100, 300, 2, "1168x3536"},
	} {
		if got, err := editSize(c.w, c.h, c.size); got != c.want || err != nil {
			t.Errorf("%+v: %s %v", c, got, err)
		}
	}
	if _, err := editSize(301, 100, 2); !errors.Is(err, ErrShape) {
		t.Error(err)
	}
}

func TestCanUpscale(t *testing.T) {
	const google = "https://generativelanguage.googleapis.com/v1beta/models"
	for cfg, want := range map[Config]bool{
		{Endpoint: google, Model: "gemini-nano-banana-3"}:                                   true,
		{Endpoint: google, Model: "models/gemini-nano-banana-3"}:                            true,
		{Endpoint: google, Model: "gemini-3-pro-image"}:                                     false,
		{Endpoint: "https://api.openai.com/v1/images/edits", Model: "gemini-nano-banana-3"}: false,
	} {
		if got := CanUpscale(cfg); got != want {
			t.Errorf("%+v: %v", cfg, got)
		}
	}
}
