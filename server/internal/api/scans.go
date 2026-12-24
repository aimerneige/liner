package api

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/musicbrainz"
	"liner/internal/store"
)

// Scans of the Cover Art Archive. A scan somebody downloads, alone or with all
// others, becomes an original of the album like an uploaded one, so there is one
// place that has the album's scans. Before that only thumbnails are shown.

// scanInfo describes the image at position i of a release's list.
func scanInfo(release string, im musicbrainz.Image, i int) store.ScanInfo {
	return store.ScanInfo{Release: release, File: im.File, Thumb: im.Thumb, Types: im.Types, Comment: im.Comment, Position: i}
}

// scanName is what the original is called: "Booklet, Front · disc 1".
func scanName(i store.ScanInfo) string {
	name := strings.Join(i.Types, ", ")
	if i.Comment != "" {
		if name != "" {
			name += " · "
		}
		name += i.Comment
	}
	if name == "" {
		name = i.File
	}
	if r := []rune(name); len(r) > 200 {
		name = string(r[:200])
	}
	return name
}

// scanAsset describes a downloaded scan, if it can be used at all.
func scanAsset(data []byte) (*store.Asset, error) {
	a, err := imageAsset(data)
	if err == nil && int64(a.Width)*int64(a.Height) > maxPicturePixels {
		err = errTooLarge
	}
	return a, err
}

// saveScan makes a scan an original of an album. One the album has already, also
// as an upload, is not added again.
func (s *Server) saveScan(album string, info store.ScanInfo, pic store.Asset, data []byte) (store.Asset, error) {
	a := pic
	a.AlbumID, a.Kind, a.Name, a.Source, a.SourceInfo = album, store.KindOriginal, scanName(info), store.SourceCAA, info.Text()
	err := s.assetTransaction(&a, data, func(tx *assetTx) error {
		scans, err := store.AlbumScans(tx.DB, album)
		if err != nil {
			return err
		}
		for _, x := range scans {
			if x.Info.Release == info.Release && x.Info.File == info.File {
				a = x.Asset
				return nil
			}
		}
		var same store.Asset
		q := tx.Where("album_id = ? AND kind = ? AND source = '' AND sha256 = ?", album, store.KindOriginal, a.SHA256).Limit(1).Find(&same)
		if q.Error != nil {
			return q.Error
		}
		if q.RowsAffected == 0 {
			return tx.Create(&a).Error
		}
		// uploaded, or cut from this scan by an earlier version
		same.Source, same.SourceInfo = a.Source, a.SourceInfo
		a = same
		return tx.Model(&store.Asset{}).Where("id = ?", same.ID).Updates(map[string]any{"source": a.Source, "source_info": a.SourceInfo}).Error
	})
	return a, err
}

// scanData is a scan somebody downloaded before, for any album; an error
// matching fs.ErrNotExist when nobody did.
func (s *Server) scanData(release, file string) ([]byte, error) {
	scans, err := store.ReleaseScans(s.db, release)
	if err != nil {
		return nil, err
	}
	for _, x := range scans {
		if x.Info.File == file {
			if data, err := s.files.Assets.Read(x.SHA256); err == nil {
				return data, nil
			}
		}
	}
	old, err := store.OldScans(s.db, release)
	if err != nil {
		return nil, err
	}
	for _, x := range old {
		if x.File == file {
			return s.files.Scans.Read(x.SHA256)
		}
	}
	return nil, fs.ErrNotExist
}

// adoptScans makes the scans an earlier version kept apart originals of the
// albums linked to their release ("" = all releases). Those of releases no album
// is linked to wait until one is.
func (s *Server) adoptScans(release string) {
	old, err := store.OldScans(s.db, release)
	if err != nil || len(old) == 0 {
		if err != nil {
			log.Printf("adopt scans: %v", err)
		}
		return
	}
	albums, err := store.LinkedAlbums(s.db)
	if err != nil {
		log.Printf("adopt scans: %v", err)
		return
	}
	moved := 0
	for _, r := range old {
		if len(albums[r.ReleaseID]) == 0 {
			continue
		}
		if err := s.adoptScan(r, albums[r.ReleaseID]); err != nil {
			log.Printf("adopt scan %s/%s: %v", r.ReleaseID, r.File, err)
			continue
		}
		moved++
	}
	if moved > 0 {
		log.Printf("%d archived scans are now originals of their albums", moved)
	}
}

func (s *Server) adoptScan(r store.ReleaseScan, albums []string) error {
	data, err := s.files.Scans.Read(r.SHA256)
	if err != nil {
		return err
	}
	pic, err := scanAsset(data)
	if err != nil {
		return err
	}
	for _, al := range albums {
		if _, err := s.saveScan(al, r.Info(), *pic, data); err != nil {
			return err
		}
	}
	return store.DropOldScan(s.db, s.files.Scans, r)
}

// listScans is what the archive has of a release. When it cannot be reached,
// the downloaded scans are still listed.
func (s *Server) listScans(ctx context.Context, release string) ([]musicbrainz.Image, error) {
	images, err := cachedSearch(ctx, s, "caa", release, func() ([]musicbrainz.Image, error) { return s.releases.Images(ctx, release) })
	if err == nil {
		return images, nil
	}
	scans, serr := store.ReleaseScans(s.db, release)
	if serr != nil || len(scans) == 0 {
		return nil, err
	}
	log.Printf("scans of release %s: %v (showing the downloaded ones)", release, err)
	seen := map[string]bool{}
	for _, x := range scans {
		if !seen[x.Info.File] {
			seen[x.Info.File] = true
			images = append(images, musicbrainz.Image{File: x.Info.File, Thumb: x.Info.Thumb, Types: x.Info.Types, Comment: x.Info.Comment})
		}
	}
	return images, nil
}

// scanView is a scan as the client gets it.
type scanView struct {
	musicbrainz.Image
	// Original is the album's original it was downloaded as.
	Original *OriginalView `json:"original,omitempty"`
}

// albumRelease is the release an album is linked to; false when it is answered already.
func (s *Server) albumRelease(c *gin.Context) (string, bool) {
	var m store.AlbumMeta
	if err := s.db.Select("release_id").Where("album_id = ?", c.Param("id")).Limit(1).Find(&m).Error; err != nil {
		fail(c, err)
		return "", false
	}
	if m.ReleaseID == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "the album is not linked to a release", "code": "releaseNotLinked"})
		return "", false
	}
	return m.ReleaseID, true
}

func scansFailed(c *gin.Context, err error) {
	c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "code": "scansFailed"})
}

// albumScans lists the scans of the album's release, with the originals of those
// the album has.
func (s *Server) albumScans(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	release, ok := s.albumRelease(c)
	if !ok {
		return
	}
	images, err := s.listScans(work(c), release)
	if err != nil {
		log.Printf("scans of release %s: %v", release, err)
		scansFailed(c, err)
		return
	}
	have, err := s.scanOriginals(c.Param("id"), release)
	if err != nil {
		fail(c, err)
		return
	}
	out := make([]scanView, len(images))
	for i, im := range images {
		out[i] = scanView{Image: im, Original: have[im.File]}
	}
	c.JSON(200, gin.H{"images": out})
}

// scanOriginals are the album's originals that are scans of the release, by file.
func (s *Server) scanOriginals(album, release string) (map[string]*OriginalView, error) {
	scans, err := store.AlbumScans(s.db, album)
	if err != nil {
		return nil, err
	}
	views, err := s.originalViews(album)
	if err != nil {
		return nil, err
	}
	out := map[string]*OriginalView{}
	for _, x := range scans {
		if x.Info.Release != release {
			continue
		}
		if i := slices.IndexFunc(views, func(v OriginalView) bool { return v.ID == x.ID }); i >= 0 {
			out[x.Info.File] = &views[i]
		}
	}
	return out, nil
}

// downloadScan makes one scan of the album's release an original of the album.
// The archive is only asked for one nobody downloaded before. It goes on when
// the browser stops waiting.
func (s *Server) downloadScan(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	release, ok := s.albumRelease(c)
	if !ok {
		return
	}
	album, file := c.Param("id"), c.Param("file")
	images, err := s.listScans(work(c), release)
	if err != nil {
		scansFailed(c, err)
		return
	}
	at := slices.IndexFunc(images, func(im musicbrainz.Image) bool { return im.File == file })
	u, ok := s.releases.ScanURL(release, file)
	if at < 0 || !ok {
		c.JSON(http.StatusNotFound, gin.H{"error": "no such scan", "code": "notFound"})
		return
	}
	answer := func(status int) bool {
		have, err := s.scanOriginals(album, release)
		if err != nil {
			fail(c, err)
			return true
		}
		if have[file] == nil {
			return false
		}
		c.JSON(status, have[file])
		return true
	}
	if answer(http.StatusOK) {
		return
	}
	data, err := s.scanData(release, file)
	if errors.Is(err, fs.ErrNotExist) {
		if data, err = s.releases.Download(work(c), u); err != nil {
			log.Printf("scan %s/%s: %v", release, file, err)
			scansFailed(c, err)
			return
		}
	}
	if err != nil {
		fail(c, err)
		return
	}
	pic, err := scanAsset(data)
	if errors.Is(err, errTooLarge) {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": err.Error(), "code": "pictureTooLarge"})
		return
	}
	if err != nil {
		scansFailed(c, err)
		return
	}
	if _, err := s.saveScan(album, scanInfo(release, images[at], at), *pic, data); err != nil {
		fail(c, err)
		return
	}
	if !answer(http.StatusCreated) {
		fail(c, fmt.Errorf("scan %s was deleted meanwhile", file))
	}
}

// serveScanThumb passes on a scan's thumbnail and caches it. Whole scans are only
// downloaded as originals.
func (s *Server) serveScanThumb(c *gin.Context) {
	if !s.releasesOn(c) {
		return
	}
	u, ok := s.releases.ScanURL(c.Param("release"), c.Param("file"))
	if !ok || !strings.Contains(c.Param("file"), "-") {
		bad(c, "no such thumbnail")
		return
	}
	data, mime, err := s.cachedPicture(work(c), u, s.releases.Download)
	writeRemotePicture(c, data, mime, err)
}
