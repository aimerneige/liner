package llm

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestPromptAndReply(t *testing.T) {
	p := Prompt([]string{"Hello  world", "Again", "Again"}, "zh-CN", "简体中文")
	if !strings.Contains(p, "简体中文（zh-CN）") || !strings.HasSuffix(p, "[1] Hello world\n[2] Again\n[3] Again") {
		t.Fatal(p)
	}
	if p := Prompt([]string{"x"}, "pt-BR", "Brazilian Portuguese"); !strings.Contains(p, "into Brazilian Portuguese (pt-BR)") {
		t.Fatal(p)
	}
	if p := RomanizePrompt([]string{"青い  空", "Again"}); !strings.Contains(p, "only the 2 romanized lines") || !strings.HasSuffix(p, "\n\n[1] 青い 空\n[2] Again") {
		t.Fatal(p)
	}
	got, err := ParseReply("```text\r\n[1] 你好，世界\n\n[2] 再次\n[3] 再次\n```", 3)
	if err != nil || strings.Join(got, "|") != "你好，世界|再次|再次" {
		t.Fatal(got, err)
	}
	for _, bad := range []string{"", "[1] A\n[3] C", "[2] B\n[1] A\n[3] C", "[1] A\n[2] B\n[3] ", "[1] A\n[2] B\n[3] C\nextra", "[1] [00:01]A\n[2] B\n[3] C"} {
		var mis *ErrMisaligned
		if _, err := ParseReply(bad, 3); !errors.As(err, &mis) {
			t.Errorf("%q: %v", bad, err)
		}
	}
}

func TestLines(t *testing.T) {
	var auth, model string
	reply := "[1] 一\n[2] 二"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		var body struct{ Model string }
		json.NewDecoder(r.Body).Decode(&body)
		model = body.Model
		if r.URL.Path == "/fail" {
			http.Error(w, "bad key sk-secret-key", 401)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": reply}}}})
	}))
	defer srv.Close()
	c := New()
	cfg := Config{Endpoint: srv.URL + "/v1", Model: "m", Key: "sk-secret-key"}
	got, err := c.Lines(context.Background(), cfg, Prompt([]string{"one", "two"}, "zh-CN", "简体中文"), 2)
	if err != nil || strings.Join(got, "|") != "一|二" || auth != "Bearer sk-secret-key" || model != "m" {
		t.Fatal(got, err, auth, model)
	}
	cfg.Endpoint = srv.URL + "/fail"
	if _, err := c.Lines(context.Background(), cfg, Prompt([]string{"one"}, "en", "English"), 1); err == nil || strings.Contains(err.Error(), "secret") {
		t.Fatal(err)
	}
	cfg.Endpoint = srv.URL
	reply = "[1] sk-secret-key\n[2] x"
	if _, err := c.Lines(context.Background(), cfg, Prompt([]string{"one", "two"}, "en", "English"), 2); err == nil {
		t.Fatal("echoed key accepted")
	}
	if _, err := c.Lines(context.Background(), Config{}, Prompt([]string{"one"}, "en", "English"), 1); !errors.Is(err, ErrNotConfigured) {
		t.Fatal(err)
	}
}

func TestEachModelHasItsOwnLimit(t *testing.T) {
	asked, release := make(chan string, 20), make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Model string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		asked <- body.Model
		<-release
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"x"}}]}`))
	}))
	defer srv.Close()
	c := New()
	var wg sync.WaitGroup
	limits := map[string]int{"a": 1, "b": 0, "c": 5} // b has the default
	for m, n := range limits {
		for range 6 {
			wg.Go(func() {
				if _, err := c.Chat(context.Background(), Config{Endpoint: srv.URL, Model: m, Key: "k", Concurrency: n}, "hi"); err != nil {
					t.Error(err)
				}
			})
		}
	}
	count := map[string]int{}
	for range 1 + DefaultConcurrency + 5 {
		select {
		case m := <-asked:
			count[m]++
		case <-time.After(5 * time.Second):
			t.Fatal("too few calls at once", count)
		}
	}
	select {
	case m := <-asked:
		t.Error("one too many for", m)
	case <-time.After(50 * time.Millisecond):
	}
	if count["a"] != 1 || count["b"] != DefaultConcurrency || count["c"] != 5 {
		t.Error(count)
	}
	close(release)
	wg.Wait()
}
