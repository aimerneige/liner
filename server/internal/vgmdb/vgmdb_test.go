package vgmdb

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func TestDiscID(t *testing.T) {
	// a disc of 1:00 and 2:00: the tracks start at 2 s and 62 s
	id, offsets, secs := discID([]float64{60, 120})
	if id != "0a00b402" || strings.Join(offsets, " ") != "150 4650" || secs != 182 {
		t.Errorf("%s %v %d", id, offsets, secs)
	}
}

func TestClient(t *testing.T) {
	answer := ""
	var path, cmd string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, cmd = r.URL.Path, r.URL.Query().Get("cmd")
		fmt.Fprint(w, strings.ReplaceAll(answer, "\n", "\r\n"))
	}))
	defer srv.Close()
	c := New()
	c.Base = srv.URL
	c.pace.Every = 0
	ctx := context.Background()

	answer = "200 Soundtrack31088 3f060305 [LACM-4816] ダイヤモンドプリンセスの憂鬱 / BiBi\n"
	ms, err := c.Find(ctx, []float64{60, 120})
	if err != nil || len(ms) != 1 || ms[0] != (Match{"31088", "3f060305", "LACM-4816", "ダイヤモンドプリンセスの憂鬱 / BiBi"}) {
		t.Errorf("%+v %v", ms, err)
	}
	if path != "/ja.utf8" || cmd != "cddb query 0a00b402 2 150 4650 182" {
		t.Errorf("asked %s %q", path, cmd)
	}
	answer = "211 Found inexact matches\nSoundtrack1 3f060305 No number &amp; more\nSoundtrack2 3f060306 [A-1] Two / B\n.\n"
	if ms, err = c.Find(ctx, nil); err != nil || len(ms) != 2 || ms[0].Title != "No number & more" || ms[1].CatalogNo != "A-1" {
		t.Errorf("%+v %v", ms, err)
	}
	answer = "202 No match found\n.\n"
	if ms, err = c.Find(ctx, nil); err != nil || len(ms) != 0 {
		t.Errorf("%+v %v", ms, err)
	}
	answer = "530 Internal server error\n.\n"
	if _, err = c.Find(ctx, nil); err == nil {
		t.Error("a server error is no empty answer")
	}

	answer = "210 Soundtrack 3f060305\n# xmcd\nDTITLE= / Album\nTTITLE0=One\\\\Two\nTTITLE1=Long \nTTITLE1=title\nEXTT0=\n.\n"
	titles, err := c.Titles(ctx, "31088", "3f060305", "ja-Latn")
	if err != nil || !slices.Equal(titles, []string{`One\Two`, "Long title"}) || path != "/ja-Latn" {
		t.Errorf("%q %v %s", titles, err, path)
	}
	if _, err = c.Titles(ctx, "1 x", "3f060305", "en"); err != ErrNotFound {
		t.Error(err)
	}
}
