package api

import (
	"fmt"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
)

// Photos are pictures of an album or an artist that the player shows behind
// the lyrics. Unlike the artwork kinds, an owner has any number of them, in
// the order they were added; they are removed with DELETE /assets/:id.

// maxPhotos is how many photos one album or artist may have.
const maxPhotos = 60

// maxPhotoQuery bounds the owners one GET /photos asks about.
const maxPhotoQuery = 32

type PhotoView struct {
	ID       uint   `json:"id"`
	URL      string `json:"url"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
	AlbumID  string `json:"albumId,omitempty"`
	ArtistID string `json:"artistId,omitempty"`
}

func photoView(a store.Asset) PhotoView {
	return PhotoView{ID: a.ID, URL: assetURL(a.ID), Width: a.Width, Height: a.Height, AlbumID: a.AlbumID, ArtistID: a.ArtistID}
}

// ownerPhotos lists the photos of an album or an artist, oldest first; a
// merged artist has several ids.
func (s *Server) ownerPhotos(column string, ids ...string) []PhotoView {
	var rows []store.Asset
	s.db.Where("kind = ? AND "+column+" IN ?", store.KindPhoto, ids).Order("id").Find(&rows)
	out := make([]PhotoView, len(rows))
	for i, r := range rows {
		out[i] = photoView(r)
	}
	return out
}

// listPhotos answers GET /photos?album=…&artist=…&artist=… with every photo
// of the named album and artists: the album's first, then each artist's in
// the order asked.
func (s *Server) listPhotos(c *gin.Context) {
	albums, artists := c.QueryArray("album"), c.QueryArray("artist")
	if len(albums)+len(artists) > maxPhotoQuery {
		bad(c, fmt.Sprintf("at most %d albums and artists at once", maxPhotoQuery))
		return
	}
	out := []PhotoView{}
	seen := map[uint]bool{}
	add := func(p PhotoView) {
		if !seen[p.ID] {
			seen[p.ID] = true
			out = append(out, p)
		}
	}
	for _, id := range albums {
		if id != "" {
			for _, p := range s.ownerPhotos("album_id", id) {
				add(p)
			}
		}
	}
	for i, ids := range s.artistIDs(work(c), artists...) {
		if artists[i] == "" {
			continue
		}
		for _, p := range s.ownerPhotos("artist_id", ids...) {
			p.ArtistID = artists[i] // the player knows the artist by this id
			add(p)
		}
	}
	c.JSON(200, gin.H{"photos": out})
}

func (s *Server) uploadAlbumPhoto(c *gin.Context) {
	s.uploadPhoto(c, "album_id", func(a *store.Asset) { a.AlbumID = c.Param("id") })
}

func (s *Server) uploadArtistPhoto(c *gin.Context) {
	s.uploadPhoto(c, "artist_id", func(a *store.Asset) { a.ArtistID = c.Param("id") })
}

func (s *Server) uploadPhoto(c *gin.Context, column string, own func(*store.Asset)) {
	id := c.Param("id")
	if id == "" {
		bad(c, "id required")
		return
	}
	fh, err := c.FormFile("file")
	if err != nil {
		bad(c, "file required")
		return
	}
	a, data, err := s.readImage(fh)
	if err != nil {
		bad(c, err.Error())
		return
	}
	a.Kind = store.KindPhoto
	own(a)
	full := false
	err = s.assetTransaction(a, data, func(tx *assetTx) error {
		var n int64
		if err := tx.Model(&store.Asset{}).Where("kind = ? AND "+column+" = ?", store.KindPhoto, id).Count(&n).Error; err != nil {
			return err
		}
		if n >= maxPhotos {
			full = true
			return errPhotosFull
		}
		return tx.Create(a).Error
	})
	if full {
		c.JSON(409, gin.H{"error": fmt.Sprintf("at most %d photos each", maxPhotos), "code": "photosFull"})
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(201, photoView(*a))
}

var errPhotosFull = fmt.Errorf("too many photos")
