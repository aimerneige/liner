package llm

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGeminiURL(t *testing.T) {
	const want = "https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent"
	for _, c := range []struct{ endpoint, model, want string }{
		{"https://generativelanguage.googleapis.com/v1beta/models", "gemini-x", want},
		{"https://generativelanguage.googleapis.com/v1beta/models/", "models/gemini-x", want},
		{"https://generativelanguage.googleapis.com/v1beta", "gemini-x", want},
		{"https://generativelanguage.googleapis.com", "gemini-x", want},
		{"https://generativelanguage.googleapis.com/v1beta/models/other:generateContent?key=k", "gemini-x", want},
		{"https://proxy.example/g/v1beta/models", "gemini-x", "https://proxy.example/g/v1beta/models/gemini-x:generateContent"},
		{"https://generativelanguage.googleapis.com/v1beta/models", "a/../b?c", "https://generativelanguage.googleapis.com/v1beta/models/a%2F..%2Fb%3Fc:generateContent"},
		{"https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "gemini-x", ""},
		{"https://api.openai.com/v1/chat/completions", "gpt", ""},
	} {
		got, ok := geminiURL(c.endpoint, c.model)
		if got != c.want || ok != (c.want != "") {
			t.Errorf("%s: got %q %v, want %q", c.endpoint, got, ok, c.want)
		}
	}
}

func TestGeminiLines(t *testing.T) {
	var reply, path, key, auth, sent string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, key, auth = r.URL.Path, r.Header.Get("x-goog-api-key"), r.Header.Get("Authorization")
		var body struct {
			Contents []struct {
				Role  string
				Parts []struct{ Text string }
			}
		}
		if json.NewDecoder(r.Body).Decode(&body) == nil && len(body.Contents) == 1 && body.Contents[0].Role == "user" {
			sent = body.Contents[0].Parts[0].Text
		}
		_, _ = w.Write([]byte(reply))
	}))
	defer srv.Close()
	c := New()
	cfg := Config{Endpoint: srv.URL + "/v1beta/models", Model: "gemini-x", Key: "secret-key"}
	prompt := Prompt([]string{"one", "two"}, "zh-CN", "简体中文")

	reply = `{"candidates":[{"content":{"role":"model","parts":[{"text":"thinking","thought":true},{"text":"[1] 一\n"},{"text":"[2] 二"}]},"finishReason":"STOP"}]}`
	got, err := c.Lines(context.Background(), cfg, prompt, 2)
	if err != nil || strings.Join(got, "|") != "一|二" {
		t.Fatal(got, err)
	}
	if path != "/v1beta/models/gemini-x:generateContent" || key != "secret-key" || auth != "" || sent != prompt {
		t.Fatal(path, key, auth, sent)
	}

	for _, reply = range []string{
		`{"promptFeedback":{"blockReason":"SAFETY"}}`,
		`{"candidates":[{"finishReason":"RECITATION"}]}`,
		`{"candidates":[{"content":{"parts":[{"text":"[1] 一"}]},"finishReason":"SAFETY"}]}`,
	} {
		if _, err := c.Lines(context.Background(), cfg, prompt, 2); !errors.Is(err, ErrRefused) {
			t.Errorf("%s: %v", reply, err)
		}
	}
	for _, reply = range []string{
		`{}`, `not json`,
		`{"candidates":[{"finishReason":"MAX_TOKENS"}]}`,
		`{"candidates":[{"content":{"parts":[{"text":"[1] secret-key\n[2] x"}]},"finishReason":"STOP"}]}`,
	} {
		var e *Error
		if _, err := c.Lines(context.Background(), cfg, prompt, 2); !errors.As(err, &e) {
			t.Errorf("%s: %v", reply, err)
		}
	}
}
