package store

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// RemoteSearch caches a search answered by an outside catalogue (e.g. the
// Deezer artist search), so repeating it costs no network request.
type RemoteSearch struct {
	// Key is sha256(provider + "\x00" + query), hex.
	Key       string    `gorm:"primaryKey;column:cache_key;size:64"`
	Provider  string    `gorm:"size:32"`
	Query     string    `gorm:"size:512"`
	Body      string    `gorm:"type:text"` // JSON result
	FetchedAt time.Time `gorm:"index"`
}

// RemoteImage caches a picture downloaded from an outside catalogue, keyed by
// its URL. Catalogue CDN URLs carry the picture's hash, so they never change.
type RemoteImage struct {
	Key       string `gorm:"primaryKey;column:cache_key;size:64"` // sha256(URL), hex
	URL       string `gorm:"type:text"`
	Mime      string `gorm:"size:64"`
	Size      int64
	Data      []byte
	FetchedAt time.Time `gorm:"index"`
	UsedAt    time.Time `gorm:"index"`
}

func cacheKey(parts ...string) string {
	h := sha256.New()
	for i, p := range parts {
		if i > 0 {
			h.Write([]byte{0})
		}
		h.Write([]byte(p))
	}
	return hex.EncodeToString(h.Sum(nil))
}

func upsert(db *gorm.DB, v any) error {
	return db.Clauses(clause.OnConflict{UpdateAll: true}).Create(v).Error
}

// GetSearch loads a cached search result into v and says when it was
// fetched; ok is false when nothing usable is cached.
func GetSearch(db *gorm.DB, provider, query string, v any) (fetchedAt time.Time, ok bool) {
	var row RemoteSearch
	if err := db.Where("cache_key = ?", cacheKey(provider, query)).Limit(1).Find(&row).Error; err != nil || row.Key == "" {
		return time.Time{}, false
	}
	if json.Unmarshal([]byte(row.Body), v) != nil {
		return time.Time{}, false
	}
	return row.FetchedAt, true
}

func PutSearch(db *gorm.DB, provider, query string, v any) error {
	body, err := json.Marshal(v)
	if err != nil {
		return err
	}
	key, label := cacheKey(provider, query), query
	if len(label) > 512 {
		label = label[:512]
	}
	return upsert(db, &RemoteSearch{Key: key, Provider: provider, Query: label, Body: string(body), FetchedAt: time.Now().UTC()})
}

// ErrNotCached means the picture is not in the cache.
var ErrNotCached = errors.New("not cached")

// GetImage returns a cached picture and marks it used.
func GetImage(db *gorm.DB, url string) (data []byte, mime string, err error) {
	var row RemoteImage
	key := cacheKey(url)
	if err := db.Where("cache_key = ?", key).Limit(1).Find(&row).Error; err != nil {
		return nil, "", err
	}
	if row.Key == "" {
		return nil, "", ErrNotCached
	}
	// only touch UsedAt once a day, so reads stay reads
	if time.Since(row.UsedAt) > 24*time.Hour {
		db.Model(&RemoteImage{}).Where("cache_key = ?", key).Update("used_at", time.Now().UTC())
	}
	return row.Data, row.Mime, nil
}

func PutImage(db *gorm.DB, url, mime string, data []byte) error {
	now := time.Now().UTC()
	return upsert(db, &RemoteImage{Key: cacheKey(url), URL: url, Mime: mime, Size: int64(len(data)), Data: data, FetchedAt: now, UsedAt: now})
}

// PruneRemoteCache drops searches fetched before searchBefore and pictures
// not used since imageBefore.
func PruneRemoteCache(db *gorm.DB, searchBefore, imageBefore time.Time) error {
	if err := db.Where("fetched_at < ?", searchBefore).Delete(&RemoteSearch{}).Error; err != nil {
		return err
	}
	return db.Where("used_at < ?", imageBefore).Delete(&RemoteImage{}).Error
}
