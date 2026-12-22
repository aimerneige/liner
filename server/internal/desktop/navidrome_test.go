package desktop

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// The tests run this test program again as Navidrome: as much of it as Start
// needs, with its accounts in a file.
func TestMain(m *testing.M) {
	if os.Getenv("ND_PORT") != "" {
		fakeNavidrome()
		return
	}
	os.Exit(m.Run())
}

func fakeNavidrome() {
	accounts := filepath.Join(os.Getenv("ND_DATAFOLDER"), "accounts")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /ping", func(http.ResponseWriter, *http.Request) {})
	mux.HandleFunc("POST /auth/createAdmin", func(w http.ResponseWriter, r *http.Request) {
		if _, err := os.Stat(accounts); err == nil {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		b, _ := io.ReadAll(r.Body)
		_ = os.WriteFile(accounts, b, 0o600)
	})
	mux.HandleFunc("GET /env", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(os.Environ())
	})
	mux.HandleFunc("POST /crash", func(http.ResponseWriter, *http.Request) { os.Exit(3) })
	_ = http.ListenAndServe(os.Getenv("ND_ADDRESS")+":"+os.Getenv("ND_PORT"), mux)
}

func start(t *testing.T, data string) *Navidrome {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	n := &Navidrome{Bin: exe, FFmpeg: "/opt/ffmpeg", Data: data, Music: "/music", Log: io.Discard}
	if err := n.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(n.Stop)
	return n
}

func answers(n *Navidrome) bool {
	res, err := client.Get(n.URL + "/ping")
	if err != nil {
		return false
	}
	res.Body.Close()
	return true
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(15 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatal("never: " + what)
}

func TestStartKeepsOneAccount(t *testing.T) {
	data := filepath.Join(t.TempDir(), "navidrome")
	first := start(t, data)
	if b, err := os.ReadFile(filepath.Join(data, "resources", "album-placeholder.webp")); err != nil || len(b) == 0 {
		t.Errorf("no placeholder of Liner's own: %v", err)
	}
	first.Stop()
	if answers(first) {
		t.Error("still running after Stop")
	}
	second := start(t, data)
	if second.Password != first.Password {
		t.Error("the password changed, but Navidrome keeps the first one")
	}
	b, err := os.ReadFile(filepath.Join(data, "accounts"))
	if err != nil {
		t.Fatal(err)
	}
	var account struct{ Username, Password string }
	if err := json.Unmarshal(b, &account); err != nil || account.Username != User || account.Password != first.Password || len(account.Password) < 20 {
		t.Errorf("account %+v %v", account, err)
	}
}

func TestItIsPrivateAndIgnoresOtherSettings(t *testing.T) {
	t.Setenv("ND_BASEURL", "https://music.example.com")
	t.Setenv("ND_MUSICFOLDER", "/elsewhere")
	n := start(t, t.TempDir())
	res, err := client.Get(n.URL + "/env")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var env []string
	if err := json.NewDecoder(res.Body).Decode(&env); err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, kv := range env {
		k, v, _ := strings.Cut(kv, "=")
		if _, twice := got[k]; twice {
			t.Errorf("%s is set twice", k)
		}
		got[k] = v
	}
	if _, ok := got["ND_BASEURL"]; ok {
		t.Error("took over a setting of another Navidrome")
	}
	for k, want := range map[string]string{"ND_ADDRESS": "127.0.0.1", "ND_MUSICFOLDER": "/music", "ND_FFMPEGPATH": "/opt/ffmpeg", "ND_PORT": strconv.Itoa(n.port)} {
		if got[k] != want {
			t.Errorf("%s=%q, want %q", k, got[k], want)
		}
	}
}

func TestItComesBackAfterACrash(t *testing.T) {
	n := start(t, t.TempDir())
	if res, err := client.Post(n.URL+"/crash", "", nil); err == nil {
		res.Body.Close()
		t.Fatal("did not crash")
	}
	eventually(t, "answers again", func() bool { return answers(n) })
}

func TestStartReportsAProgramThatCannotRun(t *testing.T) {
	n := &Navidrome{Bin: filepath.Join(t.TempDir(), "missing"), Data: t.TempDir(), Log: io.Discard}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	err := n.Start(ctx)
	if err == nil || strings.Contains(err.Error(), "deadline") {
		t.Fatalf("got %v", err)
	}
}
