package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"liner/internal/store"
	"liner/internal/subsonic"
)

func TestDetectFormat(t *testing.T) {
	cases := map[string]string{
		"[00:01.00]hello":                        "lrc",
		"[00:01.00]<00:01.00>he<00:01.50>llo":    "elrc",
		"[1000,2000](1000,500,0)he(1500,500,0)y": "yrc",
		`<?xml version="1.0"?><tt></tt>`:         "ttml",
		"WEBVTT\n\n00:00.000 --> 00:01.000\nhi":  "vtt",
		"1\n00:00:01,000 --> 00:00:02,000\nhi":   "srt",
		"just words":                             "text",
	}
	for in, want := range cases {
		if got := DetectFormat(in); got != want {
			t.Errorf("DetectFormat(%q) = %s, want %s", in, got, want)
		}
	}
}

func TestTranslationsByLanguage(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil
	r.GET("/songs/:id/lyrics", s.getLyrics)
	r.PUT("/songs/:id/lyrics", s.putLyrics)
	r.DELETE("/songs/:id/lyrics", s.deleteLyrics)
	r.POST("/songs/:id/lyrics/translations/:lang/ai", s.addAITranslation)
	const path = "/songs/song/lyrics"
	check := func(method, url, data string, want int) LyricsView {
		t.Helper()
		w := do(r, method, url, data)
		if w.Code != want {
			t.Fatalf("%s %s = %d want %d: %s", method, url, w.Code, want, w.Body)
		}
		var v LyricsView
		json.Unmarshal(w.Body.Bytes(), &v)
		return v
	}
	// a NetEase candidate's translation is Chinese
	v := check("PUT", path, `{"content":"[00:01.00]hello","source":"netease","translation":"[00:01.00]你好","translationLang":"zh-cn"}`, 200)
	if len(v.Translations) != 1 || v.Translations[0].Lang != "zh-CN" || v.Translations[0].AI {
		t.Fatalf("netease translation: %+v", v.Translations)
	}
	// an English one is added beside it, by AI
	const en = `{"stored":true,"content":"[00:01.00]hello","translation":"[00:01.000]Hello"}`
	check("POST", path+"/translations/en/ai", en, 200)
	check("POST", path+"/translations/en/ai", en, 409) // already translated by AI
	const again = `{"stored":true,"content":"[00:01.00]hello","translation":"[00:01.000]Hi","replaces":"`
	check("POST", path+"/translations/en/ai", again+`something else"}`, 409)
	check("POST", path+"/translations/fr/ai", again+`gone"}`, 409)
	// agreed to by the user
	v = check("POST", path+"/translations/en/ai", again+`[00:01.000]Hello"}`, 200)
	if len(v.Translations) != 2 || v.Translations[0].Content != "[00:01.000]Hi" || !v.Translations[0].AI {
		t.Fatalf("overwritten: %+v", v.Translations)
	}
	check("POST", path+"/translations/und/ai", en, 400)
	check("POST", path+"/translations/en/ai", `{"stored":true,"content":"old","translation":"x"}`, 409)
	v = check("GET", path, "", 200)
	if len(v.Translations) != 2 || v.Translations[0].Lang != "en" || !v.Translations[0].AI || v.Translations[1].Content != "[00:01.00]你好" {
		t.Fatalf("two languages: %+v", v.Translations)
	}
	zh := v.Translations[1]
	// AI may translate into a language people did too: both are kept
	v = check("POST", path+"/translations/zh-CN/ai", `{"stored":true,"content":"[00:01.00]hello","translation":"[00:01.000]您好"}`, 200)
	if len(v.Translations) != 3 || v.Translations[1] != zh || v.Translations[2].Lang != "zh-CN" || !v.Translations[2].AI {
		t.Fatalf("Chinese by people and AI: %+v", v.Translations)
	}
	aiZh := v.Translations[2]
	v = check("PUT", path, `{"content":"[00:01.00]hello","translations":[{"lang":"zh-CN","content":"[00:01.000]您好","ai":true},{"lang":"zh-CN","content":"改"}]}`, 200)
	if len(v.Translations) != 2 || v.Translations[0].Content != "改" || v.Translations[1] != aiZh {
		t.Fatalf("edit one of two: %+v", v.Translations)
	}
	v = check("PUT", path, `{"content":"[00:01.00]hello","translations":[{"lang":"zh-CN","content":"[00:01.00]你好"}]}`, 200)
	zh = v.Translations[0]
	// editing one language leaves the other's history alone
	v = check("PUT", path, `{"content":"[00:01.00]hello","translations":[{"lang":"en","content":"Hi"},{"lang":"zh-CN","content":"[00:01.00]你好"},{"lang":"ja","content":" "}]}`, 200)
	if len(v.Translations) != 2 || v.Translations[0].AI || v.Translations[0].Content != "Hi" || v.Translations[1].UpdatedAt != zh.UpdatedAt {
		t.Fatalf("edit: %+v", v.Translations)
	}
	check("PUT", path, `{"content":"x","translations":[{"lang":"en","content":"a"},{"lang":"EN","content":"b"}]}`, 400)
	check("PUT", path, `{"content":"x","translations":[{"lang":"not a tag","content":"a"}]}`, 400)
	// a translation of unknown language is kept for someone to name
	v = check("PUT", path, `{"content":"x","translation":"bonjour"}`, 200)
	if len(v.Translations) != 1 || v.Translations[0].Lang != "und" {
		t.Fatalf("legacy translation: %+v", v.Translations)
	}
	check("PUT", path, `{"content":"[00:01.00]hello","instrumental":true}`, 200)
	check("POST", path+"/translations/en/ai", en, 409)
	check("DELETE", path, "", 204)
	var n int64
	s.db.Model(&store.LyricTranslation{}).Count(&n)
	if n != 0 {
		t.Fatalf("%d translations left", n)
	}
}

func TestAddAITranslationToEmbeddedLyrics(t *testing.T) {
	s, r := testServer(t)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte(`{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[{"synced":true,"offset":50,"line":[{"start":1230,"value":"hello"}]}]}}}`))
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	r.POST("/songs/:id/lyrics/translations/:lang/ai", s.addAITranslation)
	w := do(r, "POST", "/songs/s/lyrics/translations/ja/ai", `{"stored":false,"content":"[00:01.23]hello","translation":"[00:01.230]こんにちは"}`)
	var v LyricsView
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil || len(v.Translations) != 1 || v.Translations[0].Lang != "ja" || !v.Stored || v.OffsetMs != 50 || v.Source != "navidrome" {
		t.Fatalf("save embedded lyrics: %d %s", w.Code, w.Body)
	}
}

func TestAIRomaji(t *testing.T) {
	s, r := testServer(t)
	r.POST("/songs/:id/lyrics/romaji/ai", s.addAIRomaji)
	r.POST("/lyrics/romanize", s.romanizeLines)
	const path = "/songs/s/lyrics/romaji/ai"
	s.db.Create(&store.Lyric{SongID: "s", Format: "lrc", Content: "[00:01.00]青", Source: "lrclib", SourceID: "7", OffsetMs: 20})
	s.db.Create(&store.LyricTranslation{SongID: "s", Lang: "en", Content: "[00:01.00]blue"})
	if w := do(r, "POST", path, `{"stored":true,"content":"[00:01.00]赤","romaji":"[00:01.000]aka"}`); w.Code != 409 {
		t.Fatalf("changed lyric: %d %s", w.Code, w.Body)
	}
	const body = `{"stored":true,"content":"[00:01.00]青","romaji":"[00:01.000]ao"}`
	w := do(r, "POST", path, body)
	var v LyricsView
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil || v.Romaji != "[00:01.000]ao" || v.SourceID != "7" || v.OffsetMs != 20 || len(v.Translations) != 1 {
		t.Fatalf("save: %d %s", w.Code, w.Body)
	}
	// romanization that is there is not replaced unasked
	if w := do(r, "POST", path, body); w.Code != 409 || !strings.Contains(w.Body.String(), "lyricsChanged") {
		t.Fatalf("again: %d %s", w.Code, w.Body)
	}
	const again = `{"stored":true,"content":"[00:01.00]青","romaji":"[00:01.000]AO","replaces":"`
	if w := do(r, "POST", path, again+`old"}`); w.Code != 409 {
		t.Fatalf("replace another: %d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", path, again+`[00:01.000]ao"}`); w.Code != 200 || !strings.Contains(w.Body.String(), "AO") {
		t.Fatalf("replace: %d %s", w.Code, w.Body)
	}
	for body, want := range map[string]int{
		`{"lines":["青"]}`: 409, `{"lines":["青"],"promptOnly":true}`: 200, `{"lines":["青"],"reply":"[1] ao"}`: 200,
		`{"lines":["青"],"reply":"ao"}`: 422, `{"lines":[" "]}`: 400, `{"lines":[]}`: 400,
	} {
		if w := do(r, "POST", "/lyrics/romanize", body); w.Code != want {
			t.Errorf("%s: %d %s", body, w.Code, w.Body)
		}
	}
}

func TestTranslateLinesAndLLMSettings(t *testing.T) {
	s, r := testServer(t)
	r.PUT("/settings/llm", s.putLLM)
	r.DELETE("/settings/llm/:id", s.deleteLLM)
	r.POST("/lyrics/translate", s.translateLines)
	var got string
	llmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r.Header.Get("Authorization")
		w.Write([]byte(`{"choices":[{"message":{"content":"[1] Hi\n[2] Bye"}}]}`))
	}))
	defer llmSrv.Close()
	const lines = `"lines":["你好","再见"],"lang":"en","languageName":"English"`
	// nothing configured: prompts and pasted replies still work
	if w := do(r, "POST", "/lyrics/translate", `{`+lines+`}`); w.Code != 409 {
		t.Fatalf("unconfigured: %d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", "/lyrics/translate", `{`+lines+`,"promptOnly":true}`); w.Code != 200 || !strings.Contains(w.Body.String(), `into English (en)`) {
		t.Fatalf("prompt: %d %s", w.Code, w.Body)
	}
	if w := do(r, "POST", "/lyrics/translate", `{`+lines+`,"reply":"[1] A"}`); w.Code != 422 {
		t.Fatalf("misaligned: %d %s", w.Code, w.Body)
	}
	// the key is required for a new endpoint, kept for the same, and never shown
	if w := do(r, "PUT", "/settings/llm", `{"endpoint":"`+llmSrv.URL+`","model":"m"}`); w.Code != 400 {
		t.Fatalf("no key: %d", w.Code)
	}
	if w := do(r, "PUT", "/settings/llm", `{"endpoint":"`+llmSrv.URL+`","model":"m","key":"sk-test-key"}`); w.Code != 200 || strings.Contains(w.Body.String(), "sk-test") || !strings.Contains(w.Body.String(), `"ready":true`) {
		t.Fatalf("save: %d %s", w.Code, w.Body)
	}
	id := s.defaultModel(textModels).ID
	if w := do(r, "PUT", "/settings/llm", `{"id":"`+id+`","endpoint":"`+llmSrv.URL+`","model":"m2"}`); w.Code != 200 || s.defaultModel(textModels).Key != "sk-test-key" || s.defaultModel(textModels).Model != "m2" {
		t.Fatalf("keep key: %d %+v", w.Code, s.defaultModel(textModels))
	}
	w := do(r, "POST", "/lyrics/translate", `{`+lines+`}`)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `["Hi","Bye"]`) || got != "Bearer sk-test-key" {
		t.Fatalf("translate: %d %s %q", w.Code, w.Body, got)
	}
	if w := do(r, "PUT", "/settings/llm", `{"endpoint":"https://other.invalid/v1","model":"m"}`); w.Code != 400 {
		t.Fatalf("key followed a new endpoint: %d", w.Code)
	}
	do(r, "DELETE", "/settings/llm/"+id, "")
	if s.defaultModel(textModels).config().Ready() {
		t.Fatal("not cleared")
	}
}

func TestLyricsLibrary(t *testing.T) {
	s, r := testServer(t)
	r.GET("/lyrics/library", s.lyricsLibrary)
	s.db.Create(&store.AlbumRef{AlbumID: "A", Name: "Album"})
	s.db.Create(&store.SongRef{SongID: "1", AlbumID: "A", Title: "One", Track: 1})
	s.db.Create(&store.SongRef{SongID: "2", AlbumID: "A", Title: "Two", Track: 2})
	s.db.Create(&store.Lyric{SongID: "1", Source: "netease", Format: "lrc", Content: "x", Romaji: "r"})
	s.db.Create(&store.LyricTranslation{SongID: "1", Lang: "zh-CN", Content: "y"})
	s.db.Create(&store.LyricTranslation{SongID: "1", Lang: "en", Content: "z", AI: true})
	s.db.Create(&store.SongMark{SongID: "2", Kind: store.SongKindInstrumental})
	w := do(r, "GET", "/lyrics/library", "")
	var v struct {
		Albums []libraryAlbum
		Songs  []librarySong
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil || len(v.Albums) != 1 || len(v.Songs) != 2 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	one, two := v.Songs[0], v.Songs[1]
	if one.Lyrics == nil || !one.Lyrics.Romaji || one.Lyrics.Source != "netease" || len(one.Translations) != 2 || one.Translations[0].Lang != "en" || !one.Translations[0].AI {
		t.Fatalf("one: %+v %+v", one, one.Lyrics)
	}
	if two.Lyrics != nil || two.Kind != store.SongKindInstrumental || strings.Contains(w.Body.String(), `"x"`) {
		t.Fatalf("two: %+v", two)
	}
	s.db.Create(&store.AlbumRef{AlbumID: "B", Name: "Other"})
	s.db.Create(&store.SongRef{SongID: "3", AlbumID: "B", Title: "Three"})
	w = do(r, "GET", "/lyrics/library?album=B", "")
	if json.Unmarshal(w.Body.Bytes(), &v) != nil || len(v.Albums) != 1 || len(v.Songs) != 1 || v.Songs[0].ID != "3" {
		t.Fatalf("one album: %s", w.Body)
	}
}

func TestTheLLMCanBeTried(t *testing.T) {
	s, r := testServer(t)
	r.POST("/settings/llm/test", s.testLLM) // the default one
	status, content := 200, "OK "+strings.Repeat("x", 100)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": content}}}})
	}))
	defer srv.Close()
	try := func(code int, want string) {
		t.Helper()
		if w := do(r, "POST", "/settings/llm/test", ""); w.Code != code || !strings.Contains(w.Body.String(), want) {
			t.Errorf("got %d %s, want %d %s", w.Code, w.Body, code, want)
		}
	}
	try(409, `"llmNotConfigured"`)
	s.cfg.LLMEndpoint, s.cfg.LLMModel, s.cfg.LLMKey = srv.URL, "m", "sk-secret-key"
	try(200, `"reply":"OK `+strings.Repeat("x", 37)+`"`)
	status = 500
	try(502, `"llmFailed"`)
	// an endpoint that echoes the key does not get it shown
	status, content = 200, "you sent sk-secret-key"
	try(502, `"llmFailed"`)
}
