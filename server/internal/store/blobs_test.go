package store

import (
	"bytes"
	"os"
	"path/filepath"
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
	if st, err := os.Stat(path); err != nil || st.Size() > 1<<20 {
		t.Errorf("the database was not shrunk: %v %v", st.Size(), err)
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
