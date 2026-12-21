package store

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"time"

	"gorm.io/gorm"
)

// ReleaseScan is a Cover Art Archive scan an editor chose to keep on the
// server. Unlike the remote cache it is never pruned, and turning MusicBrainz
// or the archive off keeps it. The picture is the file Files.Scans names by
// SHA256.
type ReleaseScan struct {
	ReleaseID string `gorm:"primaryKey;size:36"`
	// File is the name the archive gives it, e.g. "123.jpg" or "123-250.jpg".
	File string `gorm:"primaryKey;size:40"`
	// Original rows are the whole scans, as the archive lists them; Thumb,
	// Types, Comment and Position describe them. Thumbnails have none.
	Original bool
	Thumb    string `gorm:"size:40"`
	Types    string `gorm:"type:text"` // JSON list
	Comment  string `gorm:"type:text"`
	Position int
	SHA256   string `gorm:"size:64;index"`
	Mime     string `gorm:"size:64"`
	Size     int64
	SavedAt  time.Time
}

// PutScan saves a scan's picture and describes it.
func PutScan(db *gorm.DB, dir FileDir, row ReleaseScan, data []byte) error {
	sum := sha256.Sum256(data)
	row.SHA256, row.Size, row.SavedAt = hex.EncodeToString(sum[:]), int64(len(data)), time.Now().UTC()
	if err := dir.Put(row.SHA256, data); err != nil {
		return err
	}
	return upsert(db, &row)
}

// GetScan returns a kept scan, or ErrNotCached.
func GetScan(db *gorm.DB, dir FileDir, release, file string) (data []byte, mime string, err error) {
	var row ReleaseScan
	if err := db.Where("release_id = ? AND file = ?", release, file).Limit(1).Find(&row).Error; err != nil {
		return nil, "", err
	}
	if row.SHA256 == "" {
		return nil, "", ErrNotCached
	}
	if data, err = dir.Read(row.SHA256); errors.Is(err, fs.ErrNotExist) {
		return nil, "", ErrNotCached
	} else if err != nil {
		return nil, "", err
	}
	return data, row.Mime, nil
}

// KeptScans names the release's kept files.
func KeptScans(db *gorm.DB, release string) (map[string]bool, error) {
	var files []string
	if err := db.Model(&ReleaseScan{}).Where("release_id = ?", release).Pluck("file", &files).Error; err != nil {
		return nil, err
	}
	out := make(map[string]bool, len(files))
	for _, f := range files {
		out[f] = true
	}
	return out, nil
}

// KeptScan describes a kept whole scan, as the archive listed it.
type KeptScan struct {
	File, Thumb, Comment string
	Types                []string
}

// KeptOriginals lists the release's kept whole scans in the archive's order.
func KeptOriginals(db *gorm.DB, release string) ([]KeptScan, error) {
	var rows []ReleaseScan
	if err := db.Where("release_id = ? AND original", release).Order("position, file").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]KeptScan, len(rows))
	for i, r := range rows {
		out[i] = KeptScan{File: r.File, Thumb: r.Thumb, Comment: r.Comment, Types: []string{}}
		_ = json.Unmarshal([]byte(r.Types), &out[i].Types)
	}
	return out, nil
}

// ScanStats sums up what is kept.
type ScanStats struct {
	Releases int64 `json:"releases"`
	Scans    int64 `json:"scans"`
	Bytes    int64 `json:"bytes"`
}

func KeptScanStats(db *gorm.DB) (ScanStats, error) {
	var st ScanStats
	err := db.Model(&ReleaseScan{}).
		Select("COUNT(DISTINCT release_id) AS releases, COALESCE(SUM(CASE WHEN original THEN 1 ELSE 0 END), 0) AS scans, COALESCE(SUM(size), 0) AS bytes").
		Scan(&st).Error
	return st, err
}

// LinkedReleases are the releases editors said albums are, each once.
func LinkedReleases(db *gorm.DB) ([]string, error) {
	var ids []string
	err := db.Model(&AlbumMeta{}).Where("release_id <> ''").Distinct("release_id").Order("release_id").Pluck("release_id", &ids).Error
	return ids, err
}
