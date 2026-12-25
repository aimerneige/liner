package api

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"liner/internal/store"
	"liner/internal/subsonic"
	"liner/internal/tagfile"
)

// Scans often lie in a folder beside the music. An editor picks some of an
// album's, and they are copied to its originals like uploads. The music folder
// is only read, and only the album's own pictures can be reached: every path
// asked for must be in the list made for the album.

type folderPictures struct {
	folder string // what the paths have in common
	list   []tagfile.Picture
	read   time.Time
}

// folderPictureCache remembers the lists, as the dialog asks for a thumbnail of
// each picture.
type folderPictureCache struct {
	mu     sync.Mutex
	albums map[string]folderPictures
}

const folderPicturesFor = 10 * time.Minute

func (fc *folderPictureCache) get(album string) (folderPictures, bool) {
	fc.mu.Lock()
	defer fc.mu.Unlock()
	p, ok := fc.albums[album]
	return p, ok && time.Since(p.read) < folderPicturesFor
}

func (fc *folderPictureCache) put(album string, p folderPictures) {
	fc.mu.Lock()
	defer fc.mu.Unlock()
	if fc.albums == nil {
		fc.albums = map[string]folderPictures{}
	}
	for id, x := range fc.albums {
		if time.Since(x.read) >= folderPicturesFor {
			delete(fc.albums, id)
		}
	}
	fc.albums[album] = p
}

// readFolderPictures looks for the pictures in an album's folder.
func (s *Server) readFolderPictures(ctx context.Context, id string) (folderPictures, error) {
	var out folderPictures
	a, err := s.sub.Album(ctx, s.creds(), id)
	if err != nil {
		return out, err
	}
	nf := albumFilesError{}
	locate := func(songs []subsonic.Song) (rels []string) {
		for _, so := range songs {
			nf.paths = append(nf.paths, so.Path)
			if rel, ok := s.tags.lib.Locate(so.Path); ok {
				rels = append(rels, rel)
			}
		}
		return rels
	}
	own := locate(a.Song)
	if len(own) == 0 {
		return out, nf
	}
	var also []string
	if s.sub.Editions().Any() {
		whole, err := s.sub.WholeAlbum(ctx, s.creds(), id)
		if err != nil {
			return out, err
		}
		also = locate(whole.Song)
	}
	if out.list, err = s.tags.lib.AlbumPictures(own, also); err != nil {
		return out, err
	}
	out.folder, out.read = pictureFolder(out.list), time.Now()
	s.folderPictures.put(id, out)
	return out, nil
}

// pictureFolder is the folder all pictures are in, "" when it is the root.
func pictureFolder(list []tagfile.Picture) string {
	var common []string
	for i, p := range list {
		dir := strings.Split(path.Dir(p.Path), "/")
		if i == 0 {
			common = dir
		}
		n := 0
		for n < len(common) && n < len(dir) && common[n] == dir[n] {
			n++
		}
		common = common[:n]
	}
	return strings.Join(common, "/")
}

// name is what a picture is called within the folder.
func (p folderPictures) name(x tagfile.Picture) string {
	return strings.TrimPrefix(strings.TrimPrefix(x.Path, p.folder), "/")
}

var errFileTooLarge = errors.New("the picture's file is larger than an upload may be")

func (s *Server) folderFail(c *gin.Context, err error) {
	answer := func(status int, code string) {
		c.AbortWithStatusJSON(status, gin.H{"error": err.Error(), "code": code})
	}
	var nf albumFilesError
	switch {
	case errors.As(err, &nf):
		answer(http.StatusNotFound, nf.code())
	case errors.Is(err, tagfile.ErrInRoot):
		answer(http.StatusNotFound, "albumInMusicRoot")
	case errors.Is(err, tagfile.ErrNotFound), errors.Is(err, tagfile.ErrOutside):
		answer(http.StatusNotFound, "notFound")
	case errors.Is(err, errTooLarge):
		answer(http.StatusRequestEntityTooLarge, "pictureTooLarge")
	case errors.Is(err, errFileTooLarge):
		answer(http.StatusRequestEntityTooLarge, "pictureFileTooLarge")
	default:
		fail(c, err)
	}
}

type folderPictureView struct {
	Path string `json:"path"`
	Name string `json:"name"` // the path within the folder
	Size int64  `json:"size"`
	URL  string `json:"url"` // a small copy
	// Added: the album has this picture among its originals
	Added bool `json:"added"`
}

func (s *Server) listFolderPictures(c *gin.Context) {
	id := c.Param("id")
	pics, err := s.readFolderPictures(work(c), id)
	if err != nil {
		s.folderFail(c, err)
		return
	}
	var have []store.Asset
	if err := s.db.Select("sha256", "size").Where("album_id = ? AND kind = ?", id, store.KindOriginal).Find(&have).Error; err != nil {
		fail(c, err)
		return
	}
	out := make([]folderPictureView, len(pics.list))
	for i, p := range pics.list {
		out[i] = folderPictureView{Path: p.Path, Name: pics.name(p), Size: p.Size, URL: folderPictureURL(id, p)}
		// only a file as long as an original can be the same
		if slices.ContainsFunc(have, func(a store.Asset) bool { return a.Size == p.Size }) {
			sum, err := s.folderFileSum(p.Path)
			out[i].Added = err == nil && slices.ContainsFunc(have, func(a store.Asset) bool { return a.SHA256 == sum })
		}
	}
	c.JSON(200, gin.H{"folder": pics.folder, "pictures": out})
}

func (s *Server) folderFileSum(rel string) (string, error) {
	f, err := s.tags.lib.Open(rel)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// folderPicture is one of the album's by its path.
func (s *Server) folderPicture(ctx context.Context, album, rel string) (folderPictures, tagfile.Picture, error) {
	pics, ok := s.folderPictures.get(album)
	if !ok {
		var err error
		if pics, err = s.readFolderPictures(ctx, album); err != nil {
			return pics, tagfile.Picture{}, err
		}
	}
	i := slices.IndexFunc(pics.list, func(p tagfile.Picture) bool { return p.Path == rel })
	if i < 0 {
		return pics, tagfile.Picture{}, tagfile.ErrNotFound
	}
	return pics, pics.list[i], nil
}

// readFolderPicture reads one and checks it like an upload.
func (s *Server) readFolderPicture(rel string) (*store.Asset, []byte, error) {
	f, err := s.tags.lib.Open(rel)
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()
	limit := s.cfg.MaxUploadMB << 20
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, nil, err
	}
	if int64(len(data)) > limit {
		return nil, nil, errFileTooLarge
	}
	a, err := scanAsset(data)
	return a, data, err
}

// failFolderPicture answers for a file that could not be used.
func (s *Server) failFolderPicture(c *gin.Context, rel string, err error) {
	if errors.Is(err, errTooLarge) || errors.Is(err, errFileTooLarge) || errors.Is(err, tagfile.ErrNotFound) || errors.Is(err, tagfile.ErrOutside) {
		s.folderFail(c, err)
		return
	}
	log.Printf("picture %s in the music folder: %v", rel, err)
	c.AbortWithStatusJSON(http.StatusUnprocessableEntity, gin.H{"error": "the picture could not be read", "code": "pictureUnreadable"})
}

const folderThumbSize = 256

func folderThumbKey(p tagfile.Picture) string {
	sum := sha256.Sum256(fmt.Appendf(nil, "%s\x00%d\x00%d", p.Path, p.Size, p.ModTime.UnixNano()))
	return hex.EncodeToString(sum[:])
}

// folderPictureURL changes with the file, so the browser may keep the copy.
func folderPictureURL(album string, p tagfile.Picture) string {
	return "/api/albums/" + url.PathEscape(album) + "/folder-pictures/thumb?path=" + url.QueryEscape(p.Path) + "&v=" + folderThumbKey(p)[:12]
}

func (s *Server) serveFolderThumb(c *gin.Context) {
	_, p, err := s.folderPicture(work(c), c.Param("id"), c.Query("path"))
	if err != nil {
		s.folderFail(c, err)
		return
	}
	data, err := s.folderThumb(p)
	if err != nil {
		s.failFolderPicture(c, p.Path, err)
		return
	}
	c.Header("Cache-Control", "private, max-age=86400")
	c.Data(200, http.DetectContentType(data), data)
}

func (s *Server) folderThumb(p tagfile.Picture) ([]byte, error) {
	name := fmt.Sprintf("%s-folder-w%d", folderThumbKey(p), folderThumbSize)
	if data, err := s.files.Thumbs.Read(name); err == nil {
		return data, nil
	}
	s.resizing <- struct{}{}
	defer func() { <-s.resizing }()
	a, data, err := s.readFolderPicture(p.Path)
	if err != nil {
		return nil, err
	}
	want, ok := copyOf(*a, folderThumbSize, 0, 1000)
	if !ok {
		return data, nil // small already
	}
	img, release, err := s.decodePicture(data)
	if err != nil {
		return nil, err
	}
	defer release()
	out, err := makeCopy(data, img, want)
	if err != nil {
		return nil, err
	}
	if err := s.files.Thumbs.Put(name, out); err != nil {
		log.Printf("cache picture %s: %v", name, err)
	}
	return out, nil
}

// addFolderPicture copies a picture to the album's originals.
func (s *Server) addFolderPicture(c *gin.Context) {
	var body struct {
		Path string `json:"path"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		bad(c, "path required")
		return
	}
	id := c.Param("id")
	pics, p, err := s.folderPicture(work(c), id, body.Path)
	if err != nil {
		s.folderFail(c, err)
		return
	}
	a, data, err := s.readFolderPicture(p.Path)
	if err != nil {
		s.failFolderPicture(c, p.Path, err)
		return
	}
	a.AlbumID, a.Kind, a.Name = id, store.KindOriginal, originalName(pics.name(p))
	s.keepOriginal(c, a, data)
}
