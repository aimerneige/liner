package subsonic

import (
	"path"
	"regexp"
	"strconv"
	"strings"
)

// Many rips keep each disc in a folder of its own and leave the disc number
// out of the tags. Then the folder's name is the only place that has it.
const discWord = `(?:dis[ck]|cd|ディスク)`

var (
	// "CD1", "Disc 02 - Title", "Disc CD 01 Title", "Disc_1"
	discFolder = regexp.MustCompile(`(?i)^[\[(【]?\s*` + discWord + `(?:[\s._-]*cd)?[\s._#-]*(\d{1,2})(?:$|[\s._:\-\])】、：])(.*)$`)
	// "第2碟 Title", "第 1 张"
	discFolderCJK = regexp.MustCompile(`^第\s*(\d{1,2})\s*[碟张張枚盤盘](.*)$`)
	// "Album (Disc 2)", "Album CD2"; what precedes is the album, not a title
	discFolderEnd = regexp.MustCompile(`(?i)[\s._\-\[(【]` + discWord + `[\s._#-]*(\d{1,2})\s*[\])】]?$`)
	windowsDrive  = regexp.MustCompile(`^[A-Za-z]:/`)
)

// FolderDisc reads the disc number, and its title if there is one, from the
// folder a file is in. It returns 0 if the folder does not name a disc.
//
// Only absolute paths count: unless a player is set to report real paths,
// Navidrome makes up a relative "Artist/Album/01 - Title" from the tags.
func FolderDisc(file string) (no int, title string) {
	file = strings.ReplaceAll(file, `\`, "/")
	if !strings.HasPrefix(file, "/") && !windowsDrive.MatchString(file) {
		return 0, ""
	}
	parts := strings.Split(file, "/")
	if len(parts) < 3 {
		return 0, ""
	}
	dir := strings.TrimSpace(parts[len(parts)-2])
	m := discFolder.FindStringSubmatch(dir)
	if m == nil {
		m = discFolderCJK.FindStringSubmatch(dir)
	}
	if m != nil {
		title = strings.Join(strings.Fields(strings.TrimLeft(m[2], " ._:-])】、：")), " ")
	} else if m = discFolderEnd.FindStringSubmatch(dir); m == nil {
		return 0, ""
	}
	if no, _ = strconv.Atoi(m[1]); no == 0 {
		return 0, ""
	}
	return no, title
}

// Disc is the song's disc: from its tags, else from its folder, else 1.
// The title is only set when the folder had to be used.
func (s Song) Disc() (no int, title string) {
	if s.DiscNumber > 0 {
		return s.DiscNumber, ""
	}
	// an album may itself be called "CD 2"
	if dir := path.Base(path.Dir(strings.ReplaceAll(s.Path, `\`, "/"))); s.Album != "" && strings.EqualFold(dir, s.Album) {
		return 1, ""
	}
	if no, title = FolderDisc(s.Path); no > 0 {
		return no, title
	}
	return 1, ""
}
