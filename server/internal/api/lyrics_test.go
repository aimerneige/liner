package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
	check("POST", path+"/translations/en/ai", en, 409)    // already translated
	check("POST", path+"/translations/zh-CN/ai", en, 409) // the Chinese one stays
	check("POST", path+"/translations/und/ai", en, 400)
	check("POST", path+"/translations/en/ai", `{"stored":true,"content":"old","translation":"x"}`, 409)
	v = check("GET", path, "", 200)
	if len(v.Translations) != 2 || v.Translations[0].Lang != "en" || !v.Translations[0].AI || v.Translations[1].Content != "[00:01.00]你好" {
		t.Fatalf("two languages: %+v", v.Translations)
	}
	zh := v.Translations[1]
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
