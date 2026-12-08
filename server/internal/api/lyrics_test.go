package api

import "testing"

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
