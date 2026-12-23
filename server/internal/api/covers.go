package api

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"

	"liner/internal/coverart"
	"liner/internal/store"
	"liner/internal/subsonic"
)

// Album covers from Deezer and iTunes. A fetched cover is an ordinary cover
// asset with its Source set; files in the library are never touched.

var errUploadedCover = errors.New("this album has an uploaded cover; remove it first")

func (s *Server) deezerCovers(ctx context.Context, query string) ([]coverart.Candidate, error) {
	return cachedSearch(ctx, s, "deezer-album", query, func() ([]coverart.Candidate, error) { return s.covers.Deezer(ctx, query) })
}

func (s *Server) itunesCovers(ctx context.Context, storefront, query string) ([]coverart.Candidate, error) {
	return cachedSearch(ctx, s, "itunes-album-"+storefront, query, func() ([]coverart.Candidate, error) { return s.covers.ITunes(ctx, storefront, query) })
}

// coverCandidates asks every catalogue. It fails only when nothing was found
// and some catalogue could not be asked.
func (s *Server) coverCandidates(ctx context.Context, al coverart.Album, query string) ([]coverart.Candidate, error) {
	stores := coverart.Storefronts(query)
	lists, errs := make([][]coverart.Candidate, 1+len(stores)), make([]error, 1+len(stores))
	var wg sync.WaitGroup
	wg.Go(func() { lists[0], errs[0] = s.deezerCovers(ctx, query) })
	for i, st := range stores {
		wg.Go(func() { lists[i+1], errs[i+1] = s.itunesCovers(ctx, st, query) })
	}
	wg.Wait()
	seen := map[string]bool{}
	all := []coverart.Candidate{}
	for _, l := range lists {
		for _, c := range l {
			if !seen[c.Picture] { // the stores share their pictures
				seen[c.Picture] = true
				all = append(all, c)
			}
		}
	}
	err := errors.Join(errs...)
	if len(all) == 0 {
		return all, err
	}
	if err != nil && refetching(ctx) {
		return nil, err // the list they have is the fuller one
	}
	if err != nil {
		log.Printf("cover search %q: %v (showing the other results)", query, err)
	}
	return al.Mark(all), nil
}

// bestCover is the cover safe to use without asking. The catalogues are asked
// one after the other, so iTunes, which allows few searches, is spared when
// Deezer knows the album.
func (s *Server) bestCover(ctx context.Context, al coverart.Album) (*coverart.Candidate, error) {
	query := al.Query()
	if query == "" {
		return nil, nil
	}
	cs, err := s.deezerCovers(ctx, query)
	if best, ok := al.Best(cs); ok {
		return &best, nil
	}
	errs := []error{err}
	for _, st := range coverart.Storefronts(query) {
		cs, err := s.itunesCovers(ctx, st, query)
		if best, ok := al.Best(cs); ok {
			return &best, nil
		}
		errs = append(errs, err)
	}
	return nil, errors.Join(errs...)
}

// coverAlbum resolves the album through Navidrome, with the names corrected in
// Liner, if any.
func (s *Server) coverAlbum(c *gin.Context) (*subsonic.Album, coverart.Album, bool) {
	if !s.settingOn(setAlbumCovers) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "album cover lookup is turned off in the settings", "code": "coverLookupOff"})
		return nil, coverart.Album{}, false
	}
	a, err := s.sub.Album(work(c), s.creds(), c.Param("id"))
	if err != nil {
		fail(c, err)
		return nil, coverart.Album{}, false
	}
	v := s.loadExtras([]string{a.ID}).view(*a)
	return a, coverart.Album{Title: v.Name, Artist: v.Artist, Tracks: v.SongCount, Year: v.Year}, true
}

// albumCoverCandidates lists covers to pick from; q replaces the search text.
func (s *Server) albumCoverCandidates(c *gin.Context) {
	_, al, ok := s.coverAlbum(c)
	if !ok {
		return
	}
	query := strings.TrimSpace(c.Query("q"))
	if query == "" {
		query = al.Query()
	}
	if len(query) > 500 {
		bad(c, "search text too long")
		return
	}
	cs := []coverart.Candidate{}
	if query != "" {
		var err error
		if cs, err = s.coverCandidates(work(c), al, query); err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
			return
		}
	}
	for i := range cs {
		cs[i].Thumb = "/api/album-covers/remote?u=" + url.QueryEscape(cs[i].Thumb)
	}
	c.JSON(200, gin.H{"query": query, "candidates": cs})
}

func (s *Server) serveRemoteCover(c *gin.Context) {
	if !s.settingOn(setAlbumCovers) {
		c.JSON(http.StatusNotImplemented, gin.H{"error": "album cover lookup is turned off in the settings", "code": "coverLookupOff"})
		return
	}
	data, mime, err := s.cachedPicture(work(c), c.Query("u"), s.covers.Download)
	writeRemotePicture(c, data, mime, err)
}

// fetchAlbumCover stores a catalogue's cover: the one picked from the
// candidates (url), or the one certain match. With onlyMissing, an album that
// has any cover is left alone.
func (s *Server) fetchAlbumCover(c *gin.Context) {
	var body struct {
		URL         string `json:"url"`
		OnlyMissing bool   `json:"onlyMissing"`
	}
	_ = c.ShouldBindJSON(&body)
	a, al, ok := s.coverAlbum(c)
	if !ok {
		return
	}
	var own []store.Asset
	if err := s.db.Select("id", "source").Where("album_id = ? AND kind = ?", a.ID, store.KindCover).Find(&own).Error; err != nil {
		fail(c, err)
		return
	}
	if body.OnlyMissing {
		has := len(own) > 0
		if !has {
			var err error
			if has, err = s.libraryCover(work(c), a); err != nil {
				fail(c, err)
				return
			}
		}
		if has {
			c.JSON(200, gin.H{"skipped": true})
			return
		}
	}
	// said before searching; replaceFetchedCover checks again
	if hasUpload(own) {
		c.JSON(http.StatusConflict, gin.H{"error": errUploadedCover.Error(), "code": "uploadedCover"})
		return
	}
	pic := body.URL
	if pic == "" {
		best, err := s.bestCover(work(c), al)
		if err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
			return
		}
		if best == nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "no certain match for this album", "code": "noCoverMatch"})
			return
		}
		pic = best.Picture
	}
	data, _, err := s.cachedPicture(work(c), pic, s.covers.Download)
	var as *store.Asset
	if err == nil {
		as, err = imageAsset(data)
	}
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	as.AlbumID, as.Kind, as.Source = a.ID, store.KindCover, coverart.Source(pic)
	if err := s.replaceFetchedCover(as, data); errors.Is(err, errUploadedCover) {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error(), "code": "uploadedCover"})
		return
	} else if err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, assetView(*as))
}

func hasUpload(covers []store.Asset) bool {
	for _, a := range covers {
		if a.Source == "" {
			return true
		}
	}
	return false
}

// replaceFetchedCover saves a fetched cover over an earlier fetched one, never
// over an upload.
func (s *Server) replaceFetchedCover(a *store.Asset, data []byte) error {
	return s.assetTransaction(a, data, func(tx *assetTx) error {
		var old []store.Asset
		if err := tx.Select("id", "source").Where("album_id = ? AND kind = ?", a.AlbumID, store.KindCover).Find(&old).Error; err != nil {
			return err
		}
		if hasUpload(old) {
			return errUploadedCover
		}
		ids := make([]uint, len(old))
		for i, o := range old {
			ids[i] = o.ID
		}
		if err := tx.deleteAssets(ids...); err != nil {
			return err
		}
		return tx.Create(a).Error
	})
}

// libraryCover reports whether the music library has a cover for the album.
// Navidrome gives an album without one no cover id, or else answers it with
// the placeholder it also sends for an empty id.
func (s *Server) libraryCover(ctx context.Context, a *subsonic.Album) (bool, error) {
	if a.CoverArt == "" {
		return false, nil
	}
	res, err := s.sub.Raw(ctx, s.creds(), "getCoverArt", url.Values{"id": {a.CoverArt}}, nil)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return false, &subsonic.Unavailable{Err: fmt.Errorf("navidrome cover: HTTP %d", res.StatusCode)}
	}
	if !strings.HasPrefix(res.Header.Get("Content-Type"), "image/") {
		return false, nil // "not found", sent as JSON
	}
	ph, err := s.sub.Raw(ctx, s.creds(), "getCoverArt", url.Values{"id": {""}}, nil)
	if err != nil {
		return false, err
	}
	defer ph.Body.Close()
	if ph.StatusCode != http.StatusOK || !strings.HasPrefix(ph.Header.Get("Content-Type"), "image/") {
		return true, nil // this server has no placeholder
	}
	// covers are large: compare them only when they are the same size
	if res.ContentLength != ph.ContentLength {
		return true, nil
	}
	x, y := sha256.New(), sha256.New()
	if _, err := io.Copy(x, res.Body); err != nil {
		return false, err
	}
	if _, err := io.Copy(y, ph.Body); err != nil {
		return false, err
	}
	return string(x.Sum(nil)) != string(y.Sum(nil)), nil
}
