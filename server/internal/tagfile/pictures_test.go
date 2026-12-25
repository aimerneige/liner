package tagfile

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestAlbumPictures(t *testing.T) {
	for name, c := range map[string]struct {
		files, own, also, want []string
		err                    error
	}{
		"subfolders, in natural order": {
			files: []string{"A/1.flac", "A/cover.jpg", "A/Scans/10.PNG", "A/Scans/2.webp", "A/Scans/BOX SCAN/1.jpeg", "A/Scans/a.tif", "A/.x.jpg", "A/@eaDir/t.jpg", "B/2.flac", "B/b.jpg"},
			own:   []string{"A/1.flac"},
			want:  []string{"A/cover.jpg", "A/Scans/2.webp", "A/Scans/10.PNG", "A/Scans/BOX SCAN/1.jpeg"},
		},
		"scans beside the audio folder": {
			files: []string{"A/FLAC/1.flac", "A/Scan/1.jpg", "B/2.flac"},
			own:   []string{"A/FLAC/1.flac"},
			want:  []string{"A/Scan/1.jpg"},
		},
		"other albums above": {
			files: []string{"Artist/A/1.flac", "Artist/A/a.jpg", "Artist/B/2.flac", "Artist/B/b.jpg", "Artist/artist.jpg"},
			own:   []string{"Artist/A/1.flac"},
			want:  []string{"Artist/A/a.jpg"},
		},
		"a folder shared with other albums": {
			files: []string{"X/1.flac", "X/2.flac", "X/x.jpg", "X/Scans/s.jpg", "X/B/3.flac", "X/B/Scans/b.jpg"},
			own:   []string{"X/1.flac"},
			want:  []string{"X/x.jpg", "X/Scans/s.jpg"},
		},
		"discs in the root": {
			files: []string{"D1/1.flac", "D1/a.jpg", "D2/2.flac", "D2/b.jpg", "C/3.flac", "C/c.jpg", "root.jpg"},
			own:   []string{"D1/1.flac", "D2/2.flac"},
			want:  []string{"D1/a.jpg", "D2/b.jpg"},
		},
		"another edition": {
			files: []string{"A/CD/1.flac", "A/Hi-res/1.flac", "A/Scans/a.jpg"},
			own:   []string{"A/CD/1.flac"},
			also:  []string{"A/Hi-res/1.flac"},
			want:  []string{"A/Scans/a.jpg"},
		},
		"files in the root": {
			files: []string{"1.flac", "a.jpg"},
			own:   []string{"1.flac"},
			err:   ErrInRoot,
		},
	} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			for _, f := range c.files {
				p := filepath.Join(root, filepath.FromSlash(f))
				os.MkdirAll(filepath.Dir(p), 0o755)
				if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			l, err := New(root)
			if err != nil {
				t.Fatal(err)
			}
			pics, err := l.AlbumPictures(c.own, c.also)
			if !errors.Is(err, c.err) {
				t.Fatal(err)
			}
			var got []string
			for _, p := range pics {
				got = append(got, p.Path)
			}
			if !slices.Equal(got, c.want) {
				t.Errorf("got %q, want %q", got, c.want)
			}
		})
	}
}

func TestAlbumPicturesStayInside(t *testing.T) {
	root, out := t.TempDir(), t.TempDir()
	os.WriteFile(filepath.Join(out, "secret.jpg"), []byte("x"), 0o644)
	os.MkdirAll(filepath.Join(root, "A"), 0o755)
	os.WriteFile(filepath.Join(root, "A", "1.flac"), nil, 0o644)
	if err := os.Symlink(filepath.Join(out, "secret.jpg"), filepath.Join(root, "A", "a.jpg")); err != nil {
		t.Skip(err)
	}
	os.Symlink(out, filepath.Join(root, "A", "Scans"))
	l, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	if pics, err := l.AlbumPictures([]string{"A/1.flac"}, nil); err != nil || len(pics) != 0 {
		t.Errorf("%v %v", pics, err)
	}
}
