package store

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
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
// The picture itself is the file Files.Remote names by Key.
type RemoteImage struct {
	Key       string `gorm:"primaryKey;column:cache_key;size:64"` // sha256(URL), hex
	URL       string `gorm:"type:text"`
	Mime      string `gorm:"size:64"`
	Size      int64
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

// EachSearch hands over every cached answer of provider, expired ones included.
func EachSearch[T any](db *gorm.DB, provider string, f func(query string, answer T)) error {
	var rows []RemoteSearch
	if err := db.Select("query", "body").Where("provider = ?", provider).Find(&rows).Error; err != nil {
		return err
	}
	for _, r := range rows {
		var v T
		if json.Unmarshal([]byte(r.Body), &v) == nil {
			f(r.Query, v)
		}
	}
	return nil
}

// DropSearch forgets a cached answer.
func DropSearch(db *gorm.DB, provider, query string) error {
	return db.Delete(&RemoteSearch{}, "cache_key = ?", cacheKey(provider, query)).Error
}

// ErrNotCached means the picture is not in the cache.
var ErrNotCached = errors.New("not cached")

// GetImage returns a cached picture and marks it used.
func GetImage(db *gorm.DB, dir FileDir, url string) (data []byte, mime string, err error) {
	var row RemoteImage
	key := cacheKey(url)
	if err := db.Where("cache_key = ?", key).Limit(1).Find(&row).Error; err != nil {
		return nil, "", err
	}
	if row.Key == "" {
		return nil, "", ErrNotCached
	}
	if data, err = dir.Read(key); errors.Is(err, fs.ErrNotExist) {
		return nil, "", ErrNotCached // the cache folder was emptied
	} else if err != nil {
		return nil, "", err
	}
	// only touch UsedAt once a day, so reads stay reads
	if time.Since(row.UsedAt) > 24*time.Hour {
		db.Model(&RemoteImage{}).Where("cache_key = ?", key).Update("used_at", time.Now().UTC())
	}
	return data, row.Mime, nil
}

func PutImage(db *gorm.DB, dir FileDir, url, mime string, data []byte) error {
	now, key := time.Now().UTC(), cacheKey(url)
	if err := dir.Put(key, data); err != nil {
		return err
	}
	return upsert(db, &RemoteImage{Key: key, URL: url, Mime: mime, Size: int64(len(data)), FetchedAt: now, UsedAt: now})
}

// PruneRemoteCache drops searches fetched before searchBefore and pictures
// not used since imageBefore.
func PruneRemoteCache(db *gorm.DB, dir FileDir, searchBefore, imageBefore time.Time) error {
	if err := db.Where("fetched_at < ?", searchBefore).Delete(&RemoteSearch{}).Error; err != nil {
		return err
	}
	var keys []string
	if err := db.Model(&RemoteImage{}).Where("used_at < ?", imageBefore).Pluck("cache_key", &keys).Error; err != nil {
		return err
	}
	for _, k := range keys {
		if err := dir.Remove(k); err != nil {
			return err
		}
		if err := db.Delete(&RemoteImage{}, "cache_key = ?", k).Error; err != nil {
			return err
		}
	}
	return nil
}
