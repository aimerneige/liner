package store

import (
	"errors"
	"reflect"
	"testing"
)

func TestKeptScans(t *testing.T) {
	db := refsDB(t)
	files, err := OpenFiles(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	put := func(row ReleaseScan, data string) {
		t.Helper()
		row.Mime = "image/jpeg"
		if err := PutScan(db, files.Scans, row, []byte(data)); err != nil {
			t.Fatal(err)
		}
	}
	put(ReleaseScan{ReleaseID: "r1", File: "9.jpg", Original: true, Thumb: "9-250.jpg", Types: `["Back","Spine"]`, Comment: "obi", Position: 1}, "back")
	put(ReleaseScan{ReleaseID: "r1", File: "9-250.jpg"}, "small")
	put(ReleaseScan{ReleaseID: "r1", File: "10.jpg", Original: true}, "old front")
	put(ReleaseScan{ReleaseID: "r1", File: "10.jpg", Original: true}, "front") // fetched anew
	put(ReleaseScan{ReleaseID: "r2", File: "9.jpg", Original: true}, "back")   // the same picture elsewhere

	if data, mime, err := GetScan(db, files.Scans, "r1", "10.jpg"); err != nil || string(data) != "front" || mime != "image/jpeg" {
		t.Errorf("%q %s %v", data, mime, err)
	}
	if _, _, err := GetScan(db, files.Scans, "r2", "10.jpg"); !errors.Is(err, ErrNotCached) {
		t.Errorf("another release's scan: %v", err)
	}
	if kept, err := KeptScans(db, "r1"); err != nil || !reflect.DeepEqual(kept, map[string]bool{"9.jpg": true, "9-250.jpg": true, "10.jpg": true}) {
		t.Errorf("%v %v", kept, err)
	}
	// in the archive's order, without the thumbnails
	want := []KeptScan{{File: "10.jpg", Types: []string{}}, {File: "9.jpg", Thumb: "9-250.jpg", Comment: "obi", Types: []string{"Back", "Spine"}}}
	if got, err := KeptOriginals(db, "r1"); err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("%+v %v", got, err)
	}
	if st, err := KeptScanStats(db); err != nil || st != (ScanStats{Releases: 2, Scans: 3, Bytes: 4 + 5 + 5 + 4}) {
		t.Errorf("%+v %v", st, err)
	}

	// a picture somebody deleted by hand is asked for again rather than an error
	if err := files.Scans.RemoveFunc(func(string) bool { return true }); err != nil {
		t.Fatal(err)
	}
	if _, _, err := GetScan(db, files.Scans, "r1", "10.jpg"); !errors.Is(err, ErrNotCached) {
		t.Errorf("file gone: %v", err)
	}
}

func TestLinkedReleases(t *testing.T) {
	db := refsDB(t)
	db.Create(&[]AlbumMeta{{AlbumID: "a", ReleaseID: "r2"}, {AlbumID: "b", ReleaseID: "r1"}, {AlbumID: "c", ReleaseID: "r2"}, {AlbumID: "d", Notes: "none"}})
	if ids, err := LinkedReleases(db); err != nil || !reflect.DeepEqual(ids, []string{"r1", "r2"}) {
		t.Errorf("%v %v", ids, err)
	}
}
