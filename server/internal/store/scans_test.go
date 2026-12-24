package store

import (
	"reflect"
	"testing"
)

func TestScans(t *testing.T) {
	db := refsDB(t)
	add := func(album, sum string, size int64, i ScanInfo) {
		t.Helper()
		if err := db.Create(&Asset{AlbumID: album, Kind: KindOriginal, Source: SourceCAA, SourceInfo: i.Text(), SHA256: sum, Size: size}).Error; err != nil {
			t.Fatal(err)
		}
	}
	add("a", "back", 4, ScanInfo{Release: "r1", File: "9.jpg", Position: 1})
	add("a", "front", 5, ScanInfo{Release: "r1", File: "10.jpg"})
	add("b", "front", 5, ScanInfo{Release: "r1", File: "10.jpg"})
	add("c", "other", 6, ScanInfo{Release: "r2", File: "11.jpg", Comment: "not r1"})
	db.Create(&Asset{AlbumID: "a", Kind: KindOriginal, SHA256: "mine", Size: 100})

	names := func(list []Scan, err error) (out []string) {
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range list {
			out = append(out, s.AlbumID+" "+s.Info.File)
		}
		return out
	}
	if got := names(ReleaseScans(db, "r1")); !reflect.DeepEqual(got, []string{"a 10.jpg", "b 10.jpg", "a 9.jpg"}) {
		t.Errorf("of a release: %q", got)
	}
	if got := names(AlbumScans(db, "a")); !reflect.DeepEqual(got, []string{"a 10.jpg", "a 9.jpg"}) {
		t.Errorf("of an album: %q", got)
	}
	if st, err := KeptScanStats(db); err != nil || st != (ScanStats{Releases: 2, Scans: 3, Bytes: 15}) {
		t.Errorf("%+v %v", st, err)
	}
}

func TestLinkedAlbums(t *testing.T) {
	db := refsDB(t)
	db.Create(&[]AlbumMeta{{AlbumID: "a", ReleaseID: "r2"}, {AlbumID: "b", ReleaseID: "r1"}, {AlbumID: "c", ReleaseID: "r2"}, {AlbumID: "d", Notes: "none"}})
	if got, err := LinkedAlbums(db); err != nil || !reflect.DeepEqual(got, map[string][]string{"r1": {"b"}, "r2": {"a", "c"}}) {
		t.Errorf("%v %v", got, err)
	}
}
