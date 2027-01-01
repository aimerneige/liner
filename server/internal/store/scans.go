package store

import (
	"encoding/json"
	"slices"
	"time"

	"gorm.io/gorm"
)

// SourceCAA is the Source of originals downloaded from the Cover Art Archive.
// They are kept like uploaded ones; their SourceInfo is a ScanInfo.
const SourceCAA = "coverartarchive"

// SourceAI is the Source of originals an image model made from a scan of the
// album. They are no scans, and are marked wherever they are shown; their
// SourceInfo is an AIInfo.
const SourceAI = "ai"

// AIInfo says how an original with SourceAI came about.
type AIInfo struct {
	Model string `json:"model"`
	// From is the original it was made from, which may have been deleted since.
	From uint `json:"from"`
	// Upscaled: it was only enlarged, not redrawn.
	Upscaled bool `json:"upscaled,omitempty"`
}

// Text is the info as Asset.SourceInfo has it.
func (i AIInfo) Text() string {
	b, _ := json.Marshal(i)
	return string(b)
}

// ScanInfo says which scan of the Cover Art Archive an original is, as the
// archive listed it.
type ScanInfo struct {
	Release string `json:"release"`
	// File and Thumb are the names the archive gives it, e.g. "123.jpg" and "123-250.jpg".
	File    string   `json:"file"`
	Thumb   string   `json:"thumb,omitempty"`
	Types   []string `json:"types"`
	Comment string   `json:"comment,omitempty"`
	// Position is its place in the release's list.
	Position int `json:"position"`
}

// Text is the info as Asset.SourceInfo has it.
func (i ScanInfo) Text() string {
	if i.Types == nil {
		i.Types = []string{}
	}
	b, _ := json.Marshal(i)
	return string(b)
}

// Scan is an original from the Cover Art Archive.
type Scan struct {
	Asset
	Info ScanInfo
}

func findScans(q *gorm.DB) ([]Scan, error) {
	var rows []Asset
	if err := q.Where("kind = ? AND source = ?", KindOriginal, SourceCAA).Order("id").Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]Scan, 0, len(rows))
	for _, a := range rows {
		s := Scan{Asset: a}
		if json.Unmarshal([]byte(a.SourceInfo), &s.Info) == nil {
			out = append(out, s)
		}
	}
	slices.SortStableFunc(out, func(a, b Scan) int { return a.Info.Position - b.Info.Position })
	return out, nil
}

// ReleaseScans are the downloaded scans of a release, of every album that has
// some, in the archive's order.
func ReleaseScans(db *gorm.DB, release string) ([]Scan, error) {
	all, err := findScans(db.Where("source_info LIKE ?", "%"+release+"%"))
	return slices.DeleteFunc(all, func(s Scan) bool { return s.Info.Release != release }), err
}

// AlbumScans are the downloaded scans an album has, in the archive's order.
func AlbumScans(db *gorm.DB, album string) ([]Scan, error) {
	return findScans(db.Where("album_id = ?", album))
}

// ScanStats sums up what was downloaded. A picture several albums have counts once.
type ScanStats struct {
	Releases int64 `json:"releases"`
	Scans    int64 `json:"scans"`
	Bytes    int64 `json:"bytes"`
}

func KeptScanStats(db *gorm.DB) (st ScanStats, err error) {
	all, err := findScans(db.Select("id", "sha256", "size", "source_info"))
	if err != nil {
		return st, err
	}
	releases, files := map[string]bool{}, map[string]bool{}
	for _, s := range all {
		releases[s.Info.Release] = true
		if !files[s.SHA256] {
			files[s.SHA256] = true
			st.Bytes += s.Size
		}
	}
	st.Releases, st.Scans = int64(len(releases)), int64(len(files))
	return st, nil
}

// LinkedAlbums are the albums of each release editors said they are.
func LinkedAlbums(db *gorm.DB) (map[string][]string, error) {
	var metas []AlbumMeta
	err := db.Select("album_id", "release_id").Where("release_id <> ''").Order("album_id").Find(&metas).Error
	out := map[string][]string{}
	for _, m := range metas {
		out[m.ReleaseID] = append(out[m.ReleaseID], m.AlbumID)
	}
	return out, err
}

// ReleaseScan is a scan an earlier version kept apart from the albums' originals,
// as the file Files.Scans names by SHA256. It becomes an original of the
// albums linked to its release, and waits here while there are none.
type ReleaseScan struct {
	ReleaseID string `gorm:"primaryKey;size:36"`
	File      string `gorm:"primaryKey;size:40"`
	// Original rows are the whole scans; the others are thumbnails.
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

// Info describes the scan as an original's SourceInfo does.
func (r ReleaseScan) Info() ScanInfo {
	i := ScanInfo{Release: r.ReleaseID, File: r.File, Thumb: r.Thumb, Comment: r.Comment, Position: r.Position}
	_ = json.Unmarshal([]byte(r.Types), &i.Types)
	return i
}

// OldScans are the whole scans of a release still kept apart; "" for all releases.
func OldScans(db *gorm.DB, release string) (rows []ReleaseScan, err error) {
	q := db.Where("original AND sha256 <> ''")
	if release != "" {
		q = q.Where("release_id = ?", release)
	}
	err = q.Order("release_id, position, file").Find(&rows).Error
	return rows, err
}

// DropOldScan forgets a scan that has become an original, and its thumbnail.
func DropOldScan(db *gorm.DB, dir FileDir, r ReleaseScan) error {
	var rows []ReleaseScan
	if err := db.Where("release_id = ? AND file IN ?", r.ReleaseID, []string{r.File, r.Thumb}).Find(&rows).Error; err != nil {
		return err
	}
	for _, x := range rows {
		if err := db.Delete(&ReleaseScan{}, "release_id = ? AND file = ?", x.ReleaseID, x.File).Error; err != nil {
			return err
		}
		var n int64
		if err := db.Model(&ReleaseScan{}).Where("sha256 = ?", x.SHA256).Count(&n).Error; err != nil {
			return err
		}
		if n == 0 && x.SHA256 != "" {
			if err := dir.Remove(x.SHA256); err != nil {
				return err
			}
		}
	}
	return nil
}
