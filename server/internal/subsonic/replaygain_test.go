package subsonic

import (
	"encoding/json"
	"testing"
)

func TestReplayGainTagged(t *testing.T) {
	for in, want := range map[string]string{
		`{}`: `null`,
		`{"trackGain":0,"albumGain":0,"trackPeak":1,"albumPeak":1}`:       `null`,
		`{"trackGain":0,"albumGain":0}`:                                   `null`,
		`{"trackGain":-7.5,"trackPeak":0.98,"albumGain":0,"albumPeak":0}`: `{"trackGain":-7.5,"trackPeak":0.98}`,
		`{"trackGain":0,"trackPeak":0.7,"albumGain":2.5,"albumPeak":0}`:   `{"trackGain":0,"trackPeak":0.7,"albumGain":2.5}`,
	} {
		var g ReplayGain
		if err := json.Unmarshal([]byte(in), &g); err != nil {
			t.Fatal(err)
		}
		if got, _ := json.Marshal(g.Tagged()); string(got) != want {
			t.Errorf("%s: %s, want %s", in, got, want)
		}
	}
	if (*ReplayGain)(nil).Tagged() != nil {
		t.Error("nil")
	}
}
