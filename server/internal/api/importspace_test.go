package api

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/gin-gonic/gin"
)

func zipOf(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestDiskReserve(t *testing.T) {
	const gb = 1 << 30
	for total, want := range map[uint64]uint64{10 * gb: gb, 60 * gb: 3 * gb, 8000 * gb: 5 * gb} {
		if got := diskReserve(total); got != want {
			t.Errorf("of %d: %d, want %d", total, got, want)
		}
	}
	if free, total, err := diskSpace(t.TempDir()); err != nil || total == 0 || free > total {
		t.Errorf("this disk: %d of %d, %v", free, total, err)
	}
}

func TestImportLeavesRoomOnTheDisk(t *testing.T) {
	s, _, root, music, data, _ := importLiner(t)
	const total = 100 << 30
	// free beyond the reserve, on the disks of the staged files and of the music
	staging, library := int64(1000), int64(1<<30)
	var unknown error
	s.imports.space = func(dir string) (uint64, uint64, error) {
		left := staging
		if dir == s.tags.lib.Root() {
			left = library
		}
		return uint64(maxDiskReserve + left), total, unknown
	}
	low := func(what string, m map[string]any) {
		t.Helper()
		if m["code"] != "diskLow" {
			t.Fatalf("%s: %v", what, m)
		}
	}

	low("announced", root.want(507, "POST", "/api/import", gin.H{"bytes": 1001}))
	if left, _ := os.ReadDir(filepath.Join(data, "import")); len(left) != 0 {
		t.Fatalf("left behind: %v", left)
	}
	id := root.want(201, "POST", "/api/import", gin.H{"bytes": 1000})["id"].(string)

	song := taggedMP3(t, map[string][]string{"ALBUM": {"Room"}, "ARTIST": {"A"}})
	if w := uploadRaw(t, root, id, "01.mp3", song); w.Code != 507 || !strings.Contains(w.Body.String(), "diskLow") {
		t.Fatalf("upload: %d %s", w.Code, w.Body)
	}

	// small to send, large once unpacked
	bomb := zipOf(t, map[string][]byte{"Bomb/01.wav": make([]byte, 4<<20)})
	staging = int64(len(bomb))
	if w := uploadRaw(t, root, id, "bomb.zip", bomb); w.Code != 204 {
		t.Fatalf("upload zip: %d %s", w.Code, w.Body)
	}
	low("unpacking", root.want(507, "POST", "/api/import/"+id+"/plan", nil))
	if left, _ := os.ReadDir(filepath.Join(data, "import", id)); len(left) != 1 {
		t.Fatalf("after unpacking failed: %v", left)
	}

	// the music may be on another disk
	staging, library = 1<<30, 10
	id = root.want(201, "POST", "/api/import", nil)["id"].(string)
	if w := uploadRaw(t, root, id, "01.mp3", song); w.Code != 204 {
		t.Fatalf("upload: %d %s", w.Code, w.Body)
	}
	plan := root.want(200, "POST", "/api/import/"+id+"/plan", nil)
	key := plan["albums"].([]any)[0].(map[string]any)["key"]
	r := root.want(200, "POST", "/api/import/"+id+"/apply", gin.H{"albums": []any{key}})
	if e := r["errors"].([]any); r["files"] != 0.0 || len(e) != 1 {
		t.Fatalf("copied: %v", r)
	} else {
		low("copying", e[0].(map[string]any))
	}
	if got := listFiles(t, music); len(got) != 0 {
		t.Fatalf("music: %v", got)
	}

	// some network folders cannot tell
	staging, unknown = 0, errors.New("not supported")
	root.want(201, "POST", "/api/import", gin.H{"bytes": 1 << 40})
}

func TestRoomWriterStops(t *testing.T) {
	asked := 0
	w := &roomWriter{Writer: io.Discard, room: func(int64) error {
		if asked++; asked == 2 {
			return errDiskLow
		}
		return nil
	}}
	n, err := io.Copy(w, io.LimitReader(zeros{}, 10*roomStep))
	if !errors.Is(err, errDiskLow) || n != 2*roomStep {
		t.Fatalf("%d bytes, %v", n, err)
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

func TestImportZipsShareOneLimitAndLeaveTheRest(t *testing.T) {
	s, _, root, _, data, _ := importLiner(t)
	id := root.want(201, "POST", "/api/import", nil)["id"].(string)
	song := taggedMP3(t, map[string][]string{"ALBUM": {"One"}, "ARTIST": {"A"}})
	for name, z := range map[string][]byte{
		"a.zip": zipOf(t, map[string][]byte{"One/01.mp3": song, "One/setup.exe": []byte("x"), "One/more.rar": []byte("x")}),
		"b.zip": zipOf(t, map[string][]byte{"Two/01.mp3": song}),
	} {
		if w := uploadRaw(t, root, id, name, z); w.Code != 204 {
			t.Fatalf("upload: %d %s", w.Code, w.Body)
		}
	}
	// as if others had been unpacked before: the first still fits
	sess, _ := s.imports.get(id)
	sess.zipBytes = maxUnpacked - int64(len(song))

	plan := root.want(200, "POST", "/api/import/"+id+"/plan", nil)
	if a := plan["albums"].([]any); len(a) != 1 || plan["ignored"] != 1.0 {
		t.Fatalf("plan: %v", plan)
	}
	got := map[string]any{}
	for _, p := range plan["problems"].([]any) {
		got[p.(map[string]any)["name"].(string)] = p.(map[string]any)["code"]
	}
	if len(got) != 2 || got["a/One/more.rar"] != "archive" || got["b.zip"] != "tooLarge" {
		t.Fatalf("problems: %v", got)
	}
	if files := listFiles(t, filepath.Join(data, "import", id)); len(files) != 1 {
		t.Fatalf("unpacked: %v", files)
	}
}

func TestCleanImports(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		st := newImportStore(t.TempDir())
		dir := filepath.Join(st.dir, "x")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		sess := &importSession{id: "x", dir: dir}
		sess.used.Store(time.Now().UnixNano())
		st.s["x"] = sess

		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go (&Server{imports: st}).CleanImports(ctx)
		time.Sleep(importSessionTTL - time.Minute)
		synctest.Wait()
		if _, err := os.Stat(dir); err != nil {
			t.Fatalf("gone too early: %v", err)
		}
		time.Sleep(2 * importCleanEvery)
		synctest.Wait()
		if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("still there: %v", err)
		}
	})
}
