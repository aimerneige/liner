package langtag

import "testing"

func TestIsRomaji(t *testing.T) {
	for _, c := range []struct {
		want   bool
		titles []string
	}{
		{true, []string{"Emily to 15 no Yakusoku", "Wonderland", "Kuruoshii hodo Boku ni wa Utsukushii", "Paranoia"}},
		{true, []string{"Seishun Complex", "Hitoribocchi Tokyo"}},
		{true, []string{"Raise de Ganbarimasu", "Shakai ga Kowai", "Mou Dame da......", "Peppekepee"}},
		{false, []string{"Sanketsu-girl", "Tower of Flower", "About a Voyage", "World Secret"}},
		{false, []string{"for Lonely with Mao Abe"}},
		{false, []string{"Unsteady", "I'll do my best!", "Social Anxiety"}},
		{false, nil},
	} {
		if got := IsRomaji(c.titles); got != c.want {
			t.Errorf("IsRomaji(%q) = %v", c.titles, got)
		}
	}
}

func TestOfRelease(t *testing.T) {
	for in, want := range map[[2]string]string{
		{"jpn", "Jpan"}: "ja", {"jpn", "Latn"}: "ja-Latn", {"zho", "Hant"}: "zh-TW", {"zho", "Hans"}: "zh-CN",
		{"eng", "Latn"}: "en", {"", ""}: "und", {"mul", "Qaaa"}: "und",
	} {
		if got := OfRelease(in[0], in[1]); got != want {
			t.Errorf("%v = %q, want %q", in, got, want)
		}
	}
}
