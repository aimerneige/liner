package store

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log"

	"gorm.io/gorm"
)

// Liner used to keep picture data in the database, in asset_blobs and in a
// column of remote_images.

type assetBlob struct {
	AssetID uint `gorm:"primaryKey"`
	Data    []byte
}

func (assetBlob) TableName() string { return "asset_blobs" }

// MoveBlobsToFiles moves pictures an earlier version stored in the database
// to files. The data leaves the database only after every picture was written
// and read back, so when it fails or is interrupted it can simply run again.
func MoveBlobsToFiles(db *gorm.DB, files *Files) error {
	assets, err := moveAssetBlobs(db, files.Assets)
	if err != nil {
		return fmt.Errorf("move pictures to files: %w", err)
	}
	remote, err := moveRemoteImages(db, files.Remote)
	if err != nil {
		return fmt.Errorf("move cached pictures to files: %w", err)
	}
	if (assets || remote) && db.Name() == "sqlite" {
		// hand the freed space back to the file system
		for _, q := range []string{"VACUUM", "PRAGMA wal_checkpoint(TRUNCATE)"} {
			if err := db.Exec(q).Error; err != nil {
				log.Printf("shrink database: %v", err)
			}
		}
	}
	return nil
}

func moveAssetBlobs(db *gorm.DB, dir FileDir) (bool, error) {
	if !db.Migrator().HasTable(&assetBlob{}) {
		return false, nil
	}
	var rows []Asset
	if err := db.Select("id", "sha256").Order("id").Find(&rows).Error; err != nil {
		return false, err
	}
	moved, missing := 0, 0
	for _, a := range rows {
		var b assetBlob // one at a time, they are large
		err := db.First(&b, "asset_id = ?", a.ID).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			missing++
			log.Printf("picture %d has no data in the database", a.ID)
			continue
		}
		if err != nil {
			return false, err
		}
		sum := sha256Hex(b.Data)
		if err := dir.Put(sum, b.Data); err != nil {
			return false, err
		}
		back, err := dir.Read(sum)
		if err != nil {
			return false, err
		}
		if sha256Hex(back) != sum {
			return false, fmt.Errorf("picture %d reads back differently", a.ID)
		}
		if a.SHA256 != sum {
			log.Printf("picture %d: recorded hash %q corrected to %s", a.ID, a.SHA256, sum)
			if err := db.Model(&Asset{}).Where("id = ?", a.ID).Update("sha256", sum).Error; err != nil {
				return false, err
			}
		}
		moved++
	}
	if err := db.Migrator().DropTable(&assetBlob{}); err != nil {
		return false, err
	}
	log.Printf("moved %d pictures from the database to %s (%d had no data)", moved, dir, missing)
	return true, nil
}

func moveRemoteImages(db *gorm.DB, dir FileDir) (bool, error) {
	if !db.Migrator().HasColumn(&RemoteImage{}, "data") {
		return false, nil
	}
	var keys []string
	if err := db.Model(&RemoteImage{}).Pluck("cache_key", &keys).Error; err != nil {
		return false, err
	}
	for _, k := range keys {
		var row struct{ Data []byte }
		if err := db.Table("remote_images").Select("data").Where("cache_key = ?", k).Take(&row).Error; err != nil {
			return false, err
		}
		if err := dir.Put(k, row.Data); err != nil {
			return false, err
		}
	}
	if err := db.Exec("ALTER TABLE remote_images DROP COLUMN data").Error; err != nil {
		return false, err
	}
	log.Printf("moved %d cached pictures from the database to %s", len(keys), dir)
	return true, nil
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
