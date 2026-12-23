package api

import (
	"cmp"
	"net/http"
	"path"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"

	"liner/internal/subsonic"
)

// Navidrome files songs without an album tag under one album called
// "[Unknown Album]", and songs without an artist under "[Unknown Artist]".
// Neither is a real album or artist: every untagged file of the library ends
// up in the same one, whatever folder it is in, and the album keeps that name
// while any such file is left. Liner leaves them out of the library and the
// artists, and lists them as tags to fix instead (libraryIssues).
const (
	unknownAlbum  = "[Unknown Album]"
	unknownArtist = "[Unknown Artist]"
)

func isUnknownAlbum(a subsonic.Album) bool { return strings.TrimSpace(a.Name) == unknownAlbum }

func isUnknownArtist(name string) bool { return strings.TrimSpace(name) == unknownArtist }

// knownAlbums drops Navidrome's stand-in album.
func knownAlbums(as []subsonic.Album) []subsonic.Album {
	return slices.DeleteFunc(slices.Clone(as), isUnknownAlbum)
}

// knownSongs drops the songs of the stand-in album.
func knownSongs(ss []subsonic.Song) []subsonic.Song {
	return slices.DeleteFunc(slices.Clone(ss), func(s subsonic.Song) bool { return strings.TrimSpace(s.Album) == unknownAlbum })
}

// knownArtists drops Navidrome's stand-in artist.
func knownArtists(as []subsonic.Artist) []subsonic.Artist {
	return slices.DeleteFunc(slices.Clone(as), func(a subsonic.Artist) bool { return isUnknownArtist(a.Name) })
}

// libraryIssue is one folder of songs whose tags lack the album or artist.
type libraryIssue struct {
	// Kind: "album" (no album tag) or "artist" (an album without an artist)
	Kind    string `json:"kind"`
	AlbumID string `json:"albumId"`
	// Album is the album's name for an "artist" issue
	Album string `json:"album,omitempty"`
	// Folder is Navidrome's folder of the files
	Folder string `json:"folder"`
	// TagFolder opens the folder in the tag editor; empty when it cannot
	TagFolder *string  `json:"tagFolder,omitempty"`
	Songs     int      `json:"songs"`
	Titles    []string `json:"titles"`
}

const issueTitles = 3

// libraryIssues lists the songs Navidrome could not file under an album or an
// artist, by folder, so they can be fixed in the tag editor.
func (s *Server) libraryIssues(c *gin.Context) {
	_, _, issues, err := s.libraryAlbums(work(c))
	if err != nil {
		fail(c, err)
		return
	}
	out := []libraryIssue{}
	for _, a := range issues {
		full, err := s.sub.Album(work(c), s.creds(), a.ID)
		if err != nil {
			continue // gone since the list was read
		}
		kind := "artist"
		if isUnknownAlbum(*full) {
			kind = "album"
		}
		by := map[string]*libraryIssue{}
		var order []string
		for _, so := range full.Song {
			dir := path.Dir(strings.ReplaceAll(so.Path, "\\", "/"))
			is := by[dir]
			if is == nil {
				is = &libraryIssue{Kind: kind, AlbumID: a.ID, Folder: dir, Titles: []string{}}
				if kind == "artist" {
					is.Album = full.Name
				}
				by[dir] = is
				order = append(order, dir)
			}
			is.Songs++
			if len(is.Titles) < issueTitles {
				is.Titles = append(is.Titles, so.Title)
			}
			if is.TagFolder == nil && s.tags.ready() {
				if rel, ok := s.tags.lib.Locate(so.Path); ok {
					f := path.Dir(rel)
					if f == "." {
						f = ""
					}
					is.TagFolder = &f
				}
			}
		}
		for _, dir := range order {
			out = append(out, *by[dir])
		}
	}
	slices.SortStableFunc(out, func(a, b libraryIssue) int {
		return cmp.Or(cmp.Compare(a.Kind, b.Kind), cmp.Compare(a.Folder, b.Folder))
	})
	c.JSON(http.StatusOK, gin.H{"issues": out, "canFix": s.isAdmin(session(c)) && s.tags.ready()})
}
