package store

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMoveBlobsToFiles(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "liner.db")
	db, err := Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	files, err := OpenFiles(dir)
	if err != nil {
		t.Fatal(err)
	}
	// the tables as the previous version made them
	for _, q := range []string{
		"CREATE TABLE `asset_blobs` (`asset_id` integer PRIMARY KEY AUTOINCREMENT,`data` blob,CONSTRAINT `fk_assets_blob` FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON DELETE CASCADE)",
		"DROP TABLE remote_images",
		"CREATE TABLE `remote_images` (`cache_key` text,`url` text,`mime` text,`size` integer,`data` blob,`fetched_at` datetime,`used_at` datetime,PRIMARY KEY (`cache_key`))",
	} {
		if err := db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	one, two := bytes.Repeat([]byte("one"), 1<<20), bytes.Repeat([]byte("two"), 1<<20)
	pics := map[uint][]byte{1: one, 2: two, 3: one}
	for id, data := range pics {
		sum := sha256Hex(data)
		if id == 2 {
			sum = "wrong"
		}
		if err := db.Create(&Asset{ID: id, SHA256: sum}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&assetBlob{id, data}).Error; err != nil {
			t.Fatal(err)
		}
	}
	db.Create(&Asset{ID: 4, SHA256: "lost"}) // has no data: kept, not fatal
	const url = "https://cdn.example/x.jpg"
	if err := db.Exec("INSERT INTO remote_images VALUES (?, ?, 'image/jpeg', 3, ?, ?, ?)", cacheKey(url), url, []byte("pic"), time.Now(), time.Now()).Error; err != nil {
		t.Fatal(err)
	}

	// a failure leaves everything in the database
	bad := *files
	bad.Assets = FileDir(filepath.Join(path, "not-a-folder"))
	if err := MoveBlobsToFiles(db, &bad); err == nil {
		t.Fatal("no error")
	}
	var n int64
	if db.Model(&assetBlob{}).Count(&n); n != 3 {
		t.Fatalf("%d blobs after a failed move", n)
	}

	for range 2 { // the second time there is nothing to do
		if err := MoveBlobsToFiles(db, files); err != nil {
			t.Fatal(err)
		}
	}
	for id, data := range pics {
		var a Asset
		db.First(&a, id)
		if got, err := files.Assets.Read(a.SHA256); err != nil || !bytes.Equal(got, data) {
			t.Errorf("asset %d: %v", id, err)
		}
	}
	if db.Model(&Asset{}).Count(&n); n != 4 {
		t.Errorf("%d assets", n)
	}
	if got, mime, err := GetImage(db, files.Remote, url); err != nil || string(got) != "pic" || mime != "image/jpeg" {
		t.Errorf("cached picture: %q %s %v", got, mime, err)
	}
	if db.Migrator().HasTable("asset_blobs") || db.Migrator().HasColumn(&RemoteImage{}, "data") {
		t.Error("picture data is still in the database")
	}
	if st, err := os.Stat(path); err != nil {
		t.Error(err)
	} else if st.Size() > 1<<20 {
		t.Errorf("the database was not shrunk: %d bytes", st.Size())
	}
	if err := PutImage(db, files.Remote, url, "image/png", []byte("new")); err != nil {
		t.Error(err)
	}
}

func TestFileDirRefusesPaths(t *testing.T) {
	d := FileDir(t.TempDir())
	for _, name := range []string{"", "ab", "../../etc/passwd", "ab/cd", "abc.def"} {
		if d.Put(name, nil) == nil {
			t.Errorf("%q accepted", name)
		}
	}
}

func TestFileDirRemoveFunc(t *testing.T) {
	d := FileDir(t.TempDir())
	for _, name := range []string{"aa1-s200", "aa1-w200", "bb2-s64"} {
		if err := d.Put(name, []byte(name)); err != nil {
			t.Fatal(err)
		}
	}
	if err := d.RemoveFunc(func(name string) bool { return strings.Contains(name, "-s") }); err != nil {
		t.Fatal(err)
	}
	if d.Has("aa1-s200") || d.Has("bb2-s64") || !d.Has("aa1-w200") {
		t.Error("removed the wrong files")
	}
	if err := d.Remove("bb2-s64"); err != nil {
		t.Errorf("a file already gone: %v", err)
	}
}

func TestCachedImageWhoseFileIsGone(t *testing.T) {
	db := refsDB(t)
	files, err := OpenFiles(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	const url = "https://example.org/a.jpg"
	if _, _, err := GetImage(db, files.Remote, url); !errors.Is(err, ErrNotCached) {
		t.Fatalf("never cached: %v", err)
	}
	if err := PutImage(db, files.Remote, url, "image/jpeg", []byte("pic")); err != nil {
		t.Fatal(err)
	}
	old := time.Now().UTC().Add(-48 * time.Hour)
	db.Model(&RemoteImage{}).Where("url = ?", url).Update("used_at", old)
	if data, mime, err := GetImage(db, files.Remote, url); err != nil || string(data) != "pic" || mime != "image/jpeg" {
		t.Fatalf("%q %s %v", data, mime, err)
	}
	var row RemoteImage
	if db.First(&row); !row.UsedAt.After(old.Add(time.Hour)) {
		t.Errorf("not marked as used: %v", row.UsedAt)
	}
	// the cache folder may be emptied at any time
	if err := files.Remote.RemoveFunc(func(string) bool { return true }); err != nil {
		t.Fatal(err)
	}
	if _, _, err := GetImage(db, files.Remote, url); !errors.Is(err, ErrNotCached) {
		t.Fatalf("file gone: %v", err)
	}
}
