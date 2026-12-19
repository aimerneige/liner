package lyrics

import (
	"strings"
	"testing"
)

func TestAlignWordTiming(t *testing.T) {
	const original = "[offset:90]\n[00:01.123]<00:01.123>blue <00:01.50>sky<00:02.00>\n[00:03]missing\n[00:05.2]green fields\n[00:09:00]hello again"
	base := Candidate{Provider: "lrclib", ID: "42", Synced: original, WordSynced: true, Credits: "Original"}
	source := Candidate{
		Provider: "netease", ID: "7", WordSynced: true, Credits: "Translator",
		Synced:      "[5900,100](5900,100,0)credit\n[6000,2000](6000,500,0)Blue (6500,1500,0)sky!\n[10200,1000](10200,1000,0)green field\n[14000,1300](14000,1300,0)hello again",
		Translation: "[00:06.01]蓝天\n[00:10.20]绿地\n[00:14]又见面了", TranslationLang: "zh-CN",
		Romaji: "[00:06]aozora\n[00:14]mata",
	}
	cs := []Candidate{base, source}
	enrichLRCLIB(cs)
	c := cs[0]
	if c.Synced != original || !c.WordSynced || c.Provider != "lrclib" || c.ID != "42" || cs[1] != source {
		t.Fatalf("changed originals: %+v", cs)
	}
	if c.Translation != "[00:01.123]蓝天\n[00:03.000]\n[00:05.200]绿地\n[00:09.000]又见面了" || c.TranslationLang != "zh-CN" ||
		c.Romaji != "[00:01.123]aozora\n[00:03.000]\n[00:05.200]\n[00:09.000]mata" || c.Credits != "Original · NetEase #7 · Translator" {
		t.Fatalf("wrong annotations: %+v", c)
	}
}

func TestAlignRepeatedLines(t *testing.T) {
	cs := []Candidate{
		{Provider: "lrclib", Synced: "[00:01][00:21]chorus\n[00:05]verse\n[00:20.7]chorus"},
		{Provider: "netease", Synced: "[00:06][00:26]chorus\n[00:10]verse", Romaji: "[00:06]one\n[00:10]two\n[00:26]three"},
	}
	enrichLRCLIB(cs)
	if cs[0].Romaji != "[00:01.000]one\n[00:05.000]two\n[00:20.700]\n[00:21.000]three" || cs[0].Translation != "" || cs[0].TranslationLang != "" {
		t.Fatalf("chorus repeated or misplaced: %+v", cs[0])
	}
}

func TestAlignmentConfidence(t *testing.T) {
	base := Candidate{Provider: "lrclib", Title: "Song", Artist: "Artist", Duration: 180, Synced: "[00:01]one\n[00:04]two\n[00:07]three\n[00:10]four"}
	source := base
	source.Provider = "netease"
	source.Translation = "[00:01]一\n[00:04]二\n[00:07]三\n[00:10]四"
	for name, change := range map[string]func(*Candidate){
		"cover":            func(c *Candidate) { c.Artist = "Someone else" },
		"live":             func(c *Candidate) { c.Title = "Song (Live)" },
		"different length": func(c *Candidate) { c.Duration = 219 },
		"instrumental":     func(c *Candidate) { c.Instrumental = true },
		"untimed":          func(c *Candidate) { c.Synced = "one\ntwo" },
		"low coverage":     func(c *Candidate) { c.Translation = "[00:01]一" },
		"incorrect timing": func(c *Candidate) { c.Translation = "[00:02]一\n[00:05]二" },
		"copied original":  func(c *Candidate) { c.Translation = base.Synced },
	} {
		t.Run(name, func(t *testing.T) {
			cs := []Candidate{base, source}
			change(&cs[1])
			enrichLRCLIB(cs)
			if cs[0] != base {
				t.Fatalf("false match: %+v", cs[0])
			}
		})
	}
	near, far, partial := source, source, source
	near.ID, far.ID, partial.ID = "near", "far", "partial"
	near.Duration, far.Duration = 181, 185
	partial.Translation = "[00:01]一\n[00:04]二"
	cs := []Candidate{base, partial, far, near}
	enrichLRCLIB(cs)
	if !strings.Contains(cs[0].Credits, "#near") {
		t.Fatalf("wrong source: %+v", cs[0])
	}
	cs = []Candidate{base, partial}
	enrichLRCLIB(cs)
	if cs[0].Translation == "" {
		t.Fatal("50% coverage should be accepted")
	}
}
