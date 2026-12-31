package webfonts

import (
	"crypto/sha256"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var pkg = map[string]string{
	"LICENSE":             "OFL",
	"400.css":             "@font-face{src: url(./files/a-1.woff2) format('woff2'), url(./files/a-1.woff) format('woff')}",
	"700.css":             "@font-face{src: url('./files/a-2.woff2')}@font-face{src:url(./files/a-1.woff2)}",
	"files/a-1.woff2":     "wOF2 one",
	"files/a-2.woff2":     "wOF2 two",
	"files/unrelated.txt": "not asked for",
}

func testFont(id string) Font {
	f := Font{ID: id, Family: strings.ToUpper(id), Package: "@x/" + id, Version: "1.0.0", Sheets: []string{"400.css", "700.css"}, License: "LICENSE"}
	sums := map[string][sha256.Size]byte{}
	for name, data := range pkg {
		if name != "files/unrelated.txt" {
			sums[name] = sha256.Sum256([]byte(data))
			f.Size += int64(len(data))
		}
	}
	f.SHA256 = digest(sums)
	return f
}

// mirror serves pkg for every package, as jsDelivr does.
func mirror(t *testing.T, serve func(w http.ResponseWriter, name string)) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, name, _ := strings.Cut(r.URL.Path, "@1.0.0/")
		serve(w, name)
	}))
	t.Cleanup(srv.Close)
	return srv.URL + "/{package}@{version}/{path}"
}

func good(w http.ResponseWriter, name string) {
	if data, ok := pkg[name]; ok && name != "files/unrelated.txt" {
		_, _ = w.Write([]byte(data))
		return
	}
	w.WriteHeader(404)
}

func testStore(t *testing.T, mirrors ...string) *Store {
	s := New(t.TempDir(), "")
	s.catalog, s.mirrors = []Font{testFont("a"), testFont("b")}, mirrors
	return s
}

func wait(t *testing.T, s *Store) Job {
	t.Helper()
	for range 500 {
		if _, j := s.Status(); j != nil && !j.Running {
			return *j
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("still running")
	return Job{}
}

func leftovers(t *testing.T, s *Store) []string {
	left, _ := filepath.Glob(filepath.Join(s.root, tmpPrefix+"*"))
	return left
}

func TestCatalog(t *testing.T) {
	seen := map[string]bool{}
	for _, f := range New(t.TempDir(), "").catalog {
		if seen[f.ID] || f.Family == "" || f.Size == 0 || len(f.SHA256) != 64 || len(f.Sheets) == 0 || !servable.MatchString(f.dir()+"/"+f.Sheets[0]) {
			t.Errorf("%+v", f)
		}
		seen[f.ID] = true
	}
	if len(seen) < 20 {
		t.Errorf("%d fonts", len(seen))
	}
}

func TestInstallAndRemove(t *testing.T) {
	broken := mirror(t, func(w http.ResponseWriter, _ string) { w.WriteHeader(500) })
	portal := mirror(t, func(w http.ResponseWriter, name string) {
		if strings.HasSuffix(name, ".woff2") {
			_, _ = w.Write([]byte("<html>please log in"))
			return
		}
		good(w, name)
	})
	s := testStore(t, broken, portal, mirror(t, good))
	if err := s.Install([]string{"nope"}); !errors.Is(err, ErrUnknown) {
		t.Fatal(err)
	}
	if err := s.Install([]string{"a", "b", "a"}); err != nil {
		t.Fatal(err)
	}
	j := wait(t, s)
	if j.Err != nil || j.Loaded != j.Total || j.Total != 2*s.catalog[0].Size || len(j.Queue) != 0 {
		t.Fatalf("%+v", j)
	}
	items, _ := s.Status()
	if got := strings.Join(items[0].Sheets, " "); got != "a@1.0.0/400.css a@1.0.0/700.css" {
		t.Fatal(got)
	}
	for _, name := range []string{"a@1.0.0/400.css", "a@1.0.0/files/a-2.woff2"} {
		p, ok := s.File(name)
		if _, err := os.Stat(p); !ok || err != nil {
			t.Errorf("%s: %v %v", name, ok, err)
		}
	}
	for _, name := range []string{"a@1.0.0/../b@1.0.0/400.css", "../liner.db", "a@1.0.0/LICENSE", "a@../400.css", ""} {
		if p, ok := s.File(name); ok {
			t.Errorf("%q serves %s", name, p)
		}
	}
	// a newer catalog keeps using what is there
	s.catalog[0].Version = "2.0.0"
	if items, _ := s.Status(); len(items[0].Sheets) != 2 {
		t.Errorf("%+v", items[0])
	}
	if err := s.Remove("a"); err != nil {
		t.Fatal(err)
	}
	if items, _ := s.Status(); len(items[0].Sheets) != 0 || len(items[1].Sheets) != 2 {
		t.Errorf("%+v", items)
	}
	if left := leftovers(t, s); len(left) > 0 {
		t.Errorf("left: %v", left)
	}
}

// Packages that are not Fontsource's keep their files in another folder,
// under names of their own.
func TestOtherLayout(t *testing.T) {
	files := map[string]string{
		"OFL.txt":                      "OFL",
		"round.css":                    "@font-face{src: url('fonts/Round-400-004E00.woff2') format('woff2')}",
		"fonts/Round-400-004E00.woff2": "wOF2 round",
	}
	f := Font{ID: "round", Family: "Round", Package: "@x/round", Version: "1.0.0", Sheets: []string{"round.css"}, License: "OFL.txt"}
	sums := map[string][sha256.Size]byte{}
	for name, data := range files {
		sums[name] = sha256.Sum256([]byte(data))
		f.Size += int64(len(data))
	}
	f.SHA256 = digest(sums)
	s := New(t.TempDir(), "")
	s.catalog, s.mirrors = []Font{f}, []string{mirror(t, func(w http.ResponseWriter, name string) {
		if data, ok := files[name]; ok {
			_, _ = w.Write([]byte(data))
			return
		}
		w.WriteHeader(404)
	})}
	if err := s.Install([]string{"round"}); err != nil {
		t.Fatal(err)
	}
	if j := wait(t, s); j.Err != nil || j.Loaded != f.Size {
		t.Fatalf("%+v", j)
	}
	for _, name := range []string{"round@1.0.0/round.css", "round@1.0.0/fonts/Round-400-004E00.woff2"} {
		p, ok := s.File(name)
		if _, err := os.Stat(p); !ok || err != nil {
			t.Errorf("%s: %v %v", name, ok, err)
		}
	}
	for _, name := range []string{"round@1.0.0/other/Round-400-004E00.woff2", "round@1.0.0/fonts/../round.css", "round@1.0.0/fonts/a/b.woff2", "round@1.0.0/OFL.txt"} {
		if p, ok := s.File(name); ok {
			t.Errorf("%q serves %s", name, p)
		}
	}
}

func TestDamagedFontIsNotInstalled(t *testing.T) {
	s := testStore(t, mirror(t, func(w http.ResponseWriter, name string) {
		if name == "files/a-2.woff2" {
			_, _ = w.Write([]byte("wOF2 other"))
			return
		}
		good(w, name)
	}))
	if err := s.Install([]string{"a", "b"}); err != nil {
		t.Fatal(err)
	}
	if j := wait(t, s); !errors.Is(j.Err, ErrDamaged) {
		t.Errorf("%+v", j)
	}
	if items, _ := s.Status(); len(items[0].Sheets) != 0 || len(leftovers(t, s)) > 0 {
		t.Errorf("%+v %v", items, leftovers(t, s))
	}
}

func TestUnreachable(t *testing.T) {
	s := testStore(t, mirror(t, func(w http.ResponseWriter, _ string) { w.WriteHeader(404) }))
	_ = s.Install([]string{"a"})
	if j := wait(t, s); !errors.Is(j.Err, ErrUnreachable) {
		t.Errorf("%+v", j)
	}
}

func TestStop(t *testing.T) {
	asked, release := make(chan struct{}, 100), make(chan struct{})
	s := testStore(t, mirror(t, func(w http.ResponseWriter, name string) {
		asked <- struct{}{}
		<-release
		good(w, name)
	}))
	defer close(release)
	_ = s.Install([]string{"a", "b"})
	<-asked
	s.Stop()
	if j := wait(t, s); j.Err != nil || len(j.Queue) != 0 {
		t.Errorf("%+v", j)
	}
	for range 200 {
		if len(leftovers(t, s)) == 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if items, _ := s.Status(); len(items[0].Sheets) != 0 || len(leftovers(t, s)) > 0 {
		t.Errorf("%+v %v", items, leftovers(t, s))
	}
}
