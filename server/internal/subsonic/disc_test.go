package subsonic

import "testing"

func TestFolderDisc(t *testing.T) {
	for _, c := range []struct {
		path  string
		no    int
		title string
	}{
		{"/music/Genshin [FLAC]/Disc CD 01 Sakura and Violet Thunder  稻光与雷樱的土地/01. Inazuma.flac", 1, "Sakura and Violet Thunder 稻光与雷樱的土地"},
		{"/music/Genshin [FLAC]/Disc CD 03 Battles of Inazuma 稻妻征战记/01. Duel.flac", 3, "Battles of Inazuma 稻妻征战记"},
		{"/music/A/CD1/01.flac", 1, ""},
		{"/music/A/cd 12/01.flac", 12, ""},
		{"/music/A/Disc 2 - Live/01.flac", 2, "Live"},
		{"/music/A/[Disc 2] Live/01.flac", 2, "Live"},
		{"/music/A/Disk_2/01.flac", 2, ""},
		{"/music/A/ディスク2/01.flac", 2, ""},
		{"/music/A/第2碟 现场/01.flac", 2, "现场"},
		{"/music/A/Some Album (Disc 2)/01.flac", 2, ""},
		{"/music/A/Some Album CD2/01.flac", 2, ""},
		{`D:\music\A\CD2\01.flac`, 2, ""},

		{"/music/A/Some Album/01.flac", 0, ""},
		{"/music/A/Some Album [CD FLAC] {LACM-24469}/01.flac", 0, ""},
		{"/music/A/Some Album [CD 16-44]/01.flac", 0, ""},
		{"/music/A/CD 2019/01.flac", 0, ""},
		{"/music/A/Disc 0/01.flac", 0, ""},
		{"/music/A/Discovery 2/01.flac", 0, ""},
		{"/music/A/CD2/extra/01.flac", 0, ""},
		// made up by Navidrome from the tags: "CD 2" is the album's name
		{"Artist/CD 2/01-01 - Song.flac", 0, ""},
		{"", 0, ""},
	} {
		if no, title := FolderDisc(c.path); no != c.no || title != c.title {
			t.Errorf("%q: got %d %q, want %d %q", c.path, no, title, c.no, c.title)
		}
	}
}

func TestTaggedDiscWins(t *testing.T) {
	if no, title := (Song{DiscNumber: 1, Path: "/music/A/CD2 Live/01.flac"}).Disc(); no != 1 || title != "" {
		t.Fatalf("got %d %q", no, title)
	}
	if no, _ := (Song{}).Disc(); no != 1 {
		t.Fatalf("got %d, want 1", no)
	}
	if no, _ := (Song{Album: "CD 2", Path: "/music/CD 2/01.flac"}).Disc(); no != 1 {
		t.Fatalf("the album's own name was taken for a disc: %d", no)
	}
}
