// Package lyrics searches online lyric databases (LRCLIB, NetEase Cloud
// Music) and ranks candidates against a track.
package lyrics

import (
	"context"
	"fmt"
	"strings"
)

type Query struct {
	Title    string  `form:"title" json:"title"`
	Artist   string  `form:"artist" json:"artist"`
	Album    string  `form:"album" json:"album"`
	Duration float64 `form:"duration" json:"duration"` // seconds, 0 = unknown
}

type Candidate struct {
	Key          string  `json:"key"`
	Provider     string  `json:"provider"`
	ID           string  `json:"id"`
	Title        string  `json:"title"`
	Artist       string  `json:"artist"`
	Album        string  `json:"album"`
	Duration     float64 `json:"duration"`
	Instrumental bool    `json:"instrumental"`
	Synced       string  `json:"synced,omitempty"` // LRC or enhanced LRC
	Plain        string  `json:"plain,omitempty"`
	WordSynced   bool    `json:"wordSynced"`
	Translation  string  `json:"translation,omitempty"`
	// TranslationLang is the language of Translation, or "" if unknown.
	TranslationLang string   `json:"translationLang,omitempty"`
	Romaji          string   `json:"romaji,omitempty"`
	Credits         string   `json:"credits,omitempty"`
	Score           float64  `json:"score"`
	DurationDiff    *float64 `json:"durationDiff,omitempty"`
}

type Provider interface {
	Name() string
	Search(ctx context.Context, q Query) ([]Candidate, error)
}

// fmtTag renders seconds as an LRC timestamp body "mm:ss.xx".
func fmtTag(ms int) string {
	if ms < 0 {
		ms = 0
	}
	cs := ms / 10
	return fmt.Sprintf("%02d:%02d.%02d", cs/6000, (cs/100)%60, cs%100)
}

func cleanText(s string) string { return strings.TrimSpace(strings.ReplaceAll(s, "\r\n", "\n")) }
