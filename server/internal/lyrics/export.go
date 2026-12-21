package lyrics

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

var reOffsetTag = regexp.MustCompile(`(?mi)^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$`)

// LineLRC turns LRC, enhanced LRC or YRC into plain line-synced LRC, which
// every player reads. offsetMs is Liner's offset of the lyric (lyric time =
// media time + offset); it and an [offset:] tag of the source are worked into
// the times. "" when src has no timed lines.
func LineLRC(src string, offsetMs int) string {
	if m := reOffsetTag.FindStringSubmatch(src); m != nil {
		n, _ := strconv.Atoi(m[1])
		offsetMs += n
	}
	lines := timedLines(src)
	if len(lines) == 0 {
		return ""
	}
	var b strings.Builder
	for _, l := range lines {
		ms := max(l.ms-offsetMs, 0)
		fmt.Fprintf(&b, "[%02d:%02d.%02d]%s\n", ms/60000, (ms/1000)%60, (ms%1000)/10, l.text)
	}
	return b.String()
}
