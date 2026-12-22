// Package desktop runs the Navidrome that comes with the desktop client. It
// listens on this computer only, and only Liner knows its password.
package desktop

import (
	"bytes"
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// User is Liner's account in Navidrome.
const User = "liner"

const (
	passwordFile = "liner-password"
	// startTimeout is long: a new version may first have to convert the
	// database of a large library.
	startTimeout = 5 * time.Minute
	stopTimeout  = 5 * time.Second
	restartDelay = 2 * time.Second
)

// Navidrome is a Navidrome process that is started again when it ends.
type Navidrome struct {
	Bin    string // the program
	FFmpeg string // the ffmpeg it converts songs with
	Data   string // its own folder
	Music  string // the music folder, which it only reads
	Log    io.Writer

	URL      string
	Password string

	port int
	stop context.CancelFunc
	done chan struct{}
}

// Start runs Navidrome and returns once Liner can log in to it.
func (n *Navidrome) Start(ctx context.Context) error {
	if err := os.MkdirAll(n.Data, 0o700); err != nil {
		return err
	}
	if err := n.replacePlaceholder(); err != nil {
		return err
	}
	var err error
	if n.Password, err = password(filepath.Join(n.Data, passwordFile)); err != nil {
		return err
	}
	if n.port, err = freePort(); err != nil {
		return err
	}
	n.URL = "http://127.0.0.1:" + strconv.Itoa(n.port)

	run, stop := context.WithCancel(context.Background())
	n.stop, n.done = stop, make(chan struct{})
	first := make(chan error, 1)
	go n.supervise(run, first)

	ctx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	if err := n.wait(ctx, first); err != nil {
		n.Stop()
		return fmt.Errorf("navidrome: %w", err)
	}
	if err := n.createAccount(ctx); err != nil {
		n.Stop()
		return fmt.Errorf("navidrome account: %w", err)
	}
	return nil
}

// Stop ends the process and waits for it.
func (n *Navidrome) Stop() {
	if n.stop == nil {
		return
	}
	n.stop()
	<-n.done
}

// supervise keeps the process running until ctx ends. The first end is
// reported, so that Start need not wait for a program that cannot run.
func (n *Navidrome) supervise(ctx context.Context, first chan<- error) {
	defer close(n.done)
	for {
		err := n.run(ctx)
		if ctx.Err() != nil {
			return
		}
		if err == nil {
			err = errors.New("ended unexpectedly")
		}
		log.Printf("navidrome: %v", err)
		select {
		case first <- err:
		default:
		}
		select {
		case <-time.After(restartDelay):
		case <-ctx.Done():
			return
		}
	}
}

func (n *Navidrome) run(ctx context.Context) error {
	cmd := exec.CommandContext(ctx, n.Bin)
	cmd.Dir = n.Data
	cmd.Env = n.env(os.Environ())
	cmd.Stdout, cmd.Stderr = n.Log, n.Log
	cmd.Cancel = func() error { return terminate(cmd.Process) }
	cmd.WaitDelay = stopTimeout
	return runBound(cmd)
}

// env is the environment without settings meant for some other Navidrome on
// this computer, and with ours.
func (n *Navidrome) env(base []string) []string {
	var env []string
	for _, kv := range base {
		if k, _, _ := strings.Cut(kv, "="); !strings.HasPrefix(strings.ToUpper(k), "ND_") {
			env = append(env, kv)
		}
	}
	return append(env,
		"ND_ADDRESS=127.0.0.1",
		"ND_PORT="+strconv.Itoa(n.port),
		"ND_DATAFOLDER="+n.Data,
		"ND_MUSICFOLDER="+n.Music,
		"ND_FFMPEGPATH="+n.FFmpeg,
		"ND_LOGLEVEL=warn",
		// it is Liner's own part, not an installation to count
		"ND_ENABLEINSIGHTSCOLLECTOR=false",
		// nobody sees its login page, so it need not fetch a picture for it
		"ND_UILOGINBACKGROUNDURL=data:,",
	)
}

func (n *Navidrome) wait(ctx context.Context, first <-chan error) error {
	for {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, n.URL+"/ping", nil)
		if err != nil {
			return err
		}
		if res, err := client.Do(req); err == nil {
			res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return nil
			}
		}
		select {
		case err := <-first:
			return err
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// createAccount makes Liner's account the way Navidrome's first page does.
// Navidrome refuses once it has one, which is every time but the first.
// (ND_DEVAUTOCREATEADMINPASSWORD would write the password into the log.)
func (n *Navidrome) createAccount(ctx context.Context) error {
	body, err := json.Marshal(map[string]string{"username": User, "password": n.Password})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, n.URL+"/auth/createAdmin", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusForbidden {
		return fmt.Errorf("HTTP %d", res.StatusCode)
	}
	return nil
}

// client never asks a proxy for an address on this computer.
var client = &http.Client{Transport: &http.Transport{}, Timeout: 30 * time.Second}

// password reads the password kept in file, or makes one.
func password(file string) (string, error) {
	b, err := os.ReadFile(file)
	if p := strings.TrimSpace(string(b)); err == nil && p != "" {
		return p, nil
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	p := rand.Text()
	return p, os.WriteFile(file, []byte(p+"\n"), 0o600)
}

func freePort() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port, nil
}

// albumPlaceholder is shown for albums without a cover. Navidrome's own has
// its name on it, which means nothing to people who only know Liner.
//
//go:embed album-placeholder.webp
var albumPlaceholder []byte

// replacePlaceholder puts it where Navidrome looks before its built-in files.
func (n *Navidrome) replacePlaceholder() error {
	file := filepath.Join(n.Data, "resources", "album-placeholder.webp")
	if old, err := os.ReadFile(file); err == nil && bytes.Equal(old, albumPlaceholder) {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		return err
	}
	return os.WriteFile(file, albumPlaceholder, 0o600)
}
