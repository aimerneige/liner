package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"liner/internal/store"
)

func TestSeveralLLMs(t *testing.T) {
	s, r := testServer(t)
	r.PUT("/settings/llm", s.putLLM)
	r.PUT("/settings/llm/default", s.putDefaultLLM)
	r.DELETE("/settings/llm/:id", s.deleteLLM)
	r.POST("/lyrics/translate", s.translateLines)
	var auth, model string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		var body struct{ Model string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		model = body.Model
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"[1] x"}}]}`))
	}))
	defer srv.Close()

	call := func(code int, method, path, body string) llmView {
		t.Helper()
		w := do(r, method, path, body)
		if w.Code != code || strings.Contains(w.Body.String(), "-secret") {
			t.Fatalf("%s %s %s: %d %s", method, path, body, w.Code, w.Body)
		}
		var v struct{ LLM llmView }
		_ = json.Unmarshal(w.Body.Bytes(), &v)
		return v.LLM
	}
	asks := func(id, wantModel, wantKey string) {
		t.Helper()
		call(200, "POST", "/lyrics/translate", `{"lines":["a"],"lang":"en","model":"`+id+`"}`)
		if model != wantModel || auth != "Bearer "+wantKey {
			t.Fatalf("asked %s with %s, want %s with %s", model, auth, wantModel, wantKey)
		}
	}

	// the environment's, until one is saved
	s.cfg.LLMEndpoint, s.cfg.LLMModel, s.cfg.LLMKey = srv.URL+"/env", "from-env", "env-secret"
	asks("", "from-env", "env-secret")

	// the one an earlier version saved stays the default, and keeps its key when changed
	old := map[string]string{setLLMEndpoint: srv.URL + "/a", setLLMModel: "old", setLLMKey: "a-secret"}
	for k, v := range old {
		s.saved.set(map[string]*string{k: &v})
	}
	asks("", "old", "a-secret")
	v := call(200, "PUT", "/settings/llm", `{"id":"saved","endpoint":"`+srv.URL+`/a","model":"one"}`)
	if len(v.Models) != 2 || v.Default != "saved" || !v.Models[1].Env {
		t.Fatalf("%+v", v)
	}
	if _, ok := s.saved.get(setLLMKey); ok {
		t.Fatal("the old settings are still there")
	}

	// another model at the same endpoint takes its key; one elsewhere needs its own
	v = call(200, "PUT", "/settings/llm", `{"endpoint":"`+srv.URL+`/a","model":"two"}`)
	two := v.Models[1].ID
	call(400, "PUT", "/settings/llm", `{"endpoint":"`+srv.URL+`/b","model":"three"}`)
	call(400, "PUT", "/settings/llm", `{"id":"`+two+`","endpoint":"`+srv.URL+`/b","model":"three"}`)
	call(404, "PUT", "/settings/llm", `{"id":"env","endpoint":"`+srv.URL+`/a","model":"x"}`)
	v = call(200, "PUT", "/settings/llm", `{"endpoint":"`+srv.URL+`/b","model":"three","key":"b-secret"}`)
	three := v.Models[2].ID
	// three requests at once unless set, and a change without it keeps it
	body := `{"id":"` + two + `","endpoint":"` + srv.URL + `/a","model":"two"`
	if v.Models[1].Concurrency != 3 {
		t.Fatalf("%+v", v)
	}
	for _, more := range []string{`,"concurrency":7}`, `}`} {
		if got := call(200, "PUT", "/settings/llm", body+more).Models[1].Concurrency; got != 7 {
			t.Fatal(more, got)
		}
	}
	call(400, "PUT", "/settings/llm", body+`,"concurrency":21}`)
	if v.Default != "saved" || len(v.Models) != 4 {
		t.Fatalf("%+v", v)
	}
	asks("", "one", "a-secret")
	asks(two, "two", "a-secret")
	asks(three, "three", "b-secret")
	asks("env", "from-env", "env-secret")
	call(404, "POST", "/lyrics/translate", `{"lines":["a"],"lang":"en","model":"gone"}`)

	call(404, "PUT", "/settings/llm/default", `{"id":"gone"}`)
	if v = call(200, "PUT", "/settings/llm/default", `{"id":"`+three+`"}`); v.Default != three {
		t.Fatalf("%+v", v)
	}
	asks("", "three", "b-secret")
	// removing another keeps the default, removing the default moves it on
	if v = call(200, "DELETE", "/settings/llm/"+two, ""); v.Default != three || len(v.Models) != 3 {
		t.Fatalf("%+v", v)
	}
	if v = call(200, "DELETE", "/settings/llm/"+three, ""); v.Default != "saved" {
		t.Fatalf("%+v", v)
	}
	if v = call(200, "DELETE", "/settings/llm/saved", ""); v.Default != "env" || len(v.Models) != 1 || !v.Ready {
		t.Fatalf("%+v", v)
	}
	// all of it is in the database
	m, err := store.Settings(s.db)
	if err != nil || m[setLLMs] != "[]" {
		t.Fatal(m, err)
	}
}

func TestLLMInTheBackground(t *testing.T) {
	s, r := testServer(t)
	r.POST("/lyrics/translate", s.translateLines)
	r.GET("/lyrics/jobs/:id", s.llmJobState)
	answer := make(chan string)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"` + <-answer + `"}}]}`))
	}))
	defer srv.Close()
	s.cfg.LLMEndpoint, s.cfg.LLMModel, s.cfg.LLMKey = srv.URL, "m", "secret"

	ask := func(reply string, code int, want string) {
		t.Helper()
		w := do(r, "POST", "/lyrics/translate", `{"lines":["a"],"lang":"en","background":true}`)
		var v struct{ Job string }
		_ = json.Unmarshal(w.Body.Bytes(), &v)
		if w.Code != 202 || v.Job == "" {
			t.Fatal(w.Code, w.Body)
		}
		if w = do(r, "GET", "/lyrics/jobs/"+v.Job, ""); w.Code != 200 || !strings.Contains(w.Body.String(), "running") {
			t.Fatal(w.Code, w.Body)
		}
		answer <- reply
		for end := time.Now().Add(5 * time.Second); strings.Contains(w.Body.String(), "running") && time.Now().Before(end); {
			time.Sleep(5 * time.Millisecond)
			w = do(r, "GET", "/lyrics/jobs/"+v.Job, "")
		}
		if w.Code != code || !strings.Contains(w.Body.String(), want) {
			t.Fatal(w.Code, w.Body)
		}
	}
	ask("[1] x", 200, `"lines":["x"]`)
	ask("nonsense", 422, "llmMisaligned")
	if w := do(r, "GET", "/lyrics/jobs/gone", ""); w.Code != 404 {
		t.Fatal(w.Code)
	}
}
