package lyrics

import "testing"

func TestLineLRC(t *testing.T) {
	for _, c := range []struct {
		name, src string
		offset    int
		want      string
	}{
		{"lrc", "[ar:X]\n[00:01.50]one\n[00:03.00][00:05.00]two\n", 0, "[00:01.50]one\n[00:03.00]two\n[00:05.00]two\n"},
		{"enhanced", "[00:41.34]<00:41.34>また <00:46.12>焼けた<00:47.69>\n", 0, "[00:41.34]また 焼けた\n"},
		{"yrc", "[1000,2000](1000,500,0)Hel(1500,500,0)lo\n", 0, "[00:01.00]Hello\n"},
		{"offset", "[00:02.00]one\n", 500, "[00:01.50]one\n"},
		{"offset tag", "[offset:+1000]\n[00:02.00]one\n", 0, "[00:01.00]one\n"},
		{"not before zero", "[00:00.20]one\n", 500, "[00:00.00]one\n"},
		{"plain text", "just words\nmore", 0, ""},
	} {
		if got := LineLRC(c.src, c.offset); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
