package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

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

func TestAddAITranslation(t *testing.T) {
	s, r := testServer(t)
	s.sub = nil
	r.GET("/songs/:id/lyrics", s.getLyrics)
	r.PUT("/songs/:id/lyrics", s.putLyrics)
	r.PATCH("/songs/:id/lyrics/ai-translation", s.addAITranslation)
	const path = "/songs/song/lyrics"
	const original = `{"content":"[00:01.00]hello","offsetMs":133,"source":"netease","sourceId":"42","credits":"artist","romaji":"[00:01.00]hello"}`
	const input = `{"stored":true,"content":"[00:01.00]hello","translation":"[00:01.000]你好"}`
	check := func(method, url, data string, want int) LyricsView {
		t.Helper()
		w := do(r, method, url, data)
		if w.Code != want {
			t.Fatalf("%s %s = %d want %d: %s", method, url, w.Code, want, w.Body)
		}
		var v LyricsView
		if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	const patch = path + "/ai-translation"
	check("PATCH", patch, input, 409)
	check("PUT", path, original, 200)
	check("PATCH", patch, `{"stored":true,"content":"old","translation":"译文"}`, 409)
	check("PATCH", patch, `{"content":"[00:01.00]hello","translation":" "}`, 400)
	check("PATCH", patch, input, 200)
	check("PATCH", patch, input, 409)
	v := check("GET", path, "", 200)
	if !v.TranslationAI || v.Translation != "[00:01.000]你好" || v.Content != "[00:01.00]hello" ||
		v.OffsetMs != 133 || v.Source != "netease" || v.SourceID != "42" || v.Credits != "artist" ||
		v.Romaji != "[00:01.00]hello" || v.Format != "lrc" || v.UpdatedBy != "admin" {
		t.Fatalf("unexpected saved lyric: %+v", v)
	}
	check("PUT", path, `{"content":"[00:01.00]hello","translation":"人工翻译"}`, 200)
	check("PATCH", patch, input, 409)
	if v := check("GET", path, "", 200); v.TranslationAI || v.Translation != "人工翻译" {
		t.Fatalf("human translation: %+v", v)
	}
	if v := check("PUT", path, `{"content":"hello","translationAI":true,"translation":"  "}`, 200); v.TranslationAI {
		t.Fatal("flag on empty translation")
	}
	check("PUT", path, `{"content":"[00:01.00]hello","instrumental":true}`, 200)
	check("PATCH", patch, input, 409)
}

func TestAddAITranslationToEmbeddedLyrics(t *testing.T) {
	s, r := testServer(t)
	nd := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte(`{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[{"synced":true,"offset":50,"line":[{"start":1230,"value":"hello"}]}]}}}`))
	}))
	defer nd.Close()
	s.sub = subsonic.New(nd.URL, 0)
	r.PATCH("/songs/:id/lyrics/ai-translation", s.addAITranslation)
	w := do(r, "PATCH", "/songs/s/lyrics/ai-translation", `{"stored":false,"content":"[00:01.23]hello","translation":"[00:01.230]你好"}`)
	var v LyricsView
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil || !v.TranslationAI || !v.Stored || v.OffsetMs != 50 || v.Source != "navidrome" {
		t.Fatalf("save embedded lyrics: %d %s", w.Code, w.Body)
	}
}
