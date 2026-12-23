package api

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBookletPages(t *testing.T) {
	s, r := testServer(t)
	r.DELETE("/booklet/:pageId", s.deleteBookletPage)
	r.PUT("/albums/:id/booklet/order", s.reorderBooklet)
	pages := func(w *httptest.ResponseRecorder, code int) []BookletPageView {
		t.Helper()
		var out struct{ Booklet []BookletPageView }
		if w.Code != code || json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatalf("got %d %s, want %d", w.Code, w.Body, code)
		}
		return out.Booklet
	}
	titles := func(ps []BookletPageView) string {
		var out []string
		for _, p := range ps {
			out = append(out, p.Title)
		}
		return strings.Join(out, " ")
	}

	pages(doForm(r, "POST", "/albums/a/booklet", map[string]string{"title": " ", "text": ""}), 400) // nothing on it
	pages(doForm(r, "POST", "/albums/b/booklet", map[string]string{"title": "other"}), 201)
	pages(doForm(r, "POST", "/albums/a/booklet", map[string]string{"title": "one"}), 201)
	pages(doForm(r, "POST", "/albums/a/booklet", map[string]string{"title": "three", "songId": " s3 "}), 201)
	ps := pages(doForm(r, "POST", "/albums/a/booklet", map[string]string{"title": "two", "position": "1"}), 201)
	if titles(ps) != "one two three" || ps[2].SongID != "s3" {
		t.Fatalf("inserted: %+v", ps)
	}

	ps = pages(do(r, "PUT", "/albums/a/booklet/order", fmt.Sprintf(`{"ids":[%d,%d,%d]}`, ps[2].ID, ps[0].ID, ps[1].ID)), 200)
	if titles(ps) != "three one two" {
		t.Fatalf("reordered: %+v", ps)
	}
	// another album's order does not reach these pages
	pages(do(r, "PUT", "/albums/b/booklet/order", fmt.Sprintf(`{"ids":[9999,%d]}`, ps[0].ID)), 200)
	if got := s.bookletViews("a"); titles(got) != "three one two" {
		t.Fatalf("moved by another album: %+v", got)
	}
	pages(do(r, "PUT", "/albums/a/booklet/order", `{"ids":"x"}`), 400)

	// a change of the text leaves the picture, until it is taken off
	ps = pages(postImage(r, "/albums/a/booklet", 30, 20), 201)
	path := fmt.Sprintf("/booklet/%d", ps[3].ID)
	if ps[3].ImageURL == "" || ps[3].Width != 30 {
		t.Fatalf("picture: %+v", ps[3])
	}
	if p := pages(doForm(r, "PATCH", path, map[string]string{"text": "la la"}), 200)[3]; p.Text != "la la" || p.ImageURL != ps[3].ImageURL {
		t.Fatalf("text: %+v", p)
	}
	if p := pages(doForm(r, "PATCH", path, map[string]string{"removeImage": "true"}), 200)[3]; p.Text != "la la" || p.ImageURL != "" {
		t.Fatalf("without the picture: %+v", p)
	}
	if left := filesIn(t, s.files.Assets); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}

	// an id is a number, never SQL
	for _, id := range []string{"1=1", "1%20OR%201=1", "1=1;DELETE%20FROM%20booklet_pages;--", "x"} {
		for _, method := range []string{"PATCH", "DELETE"} {
			if w := doForm(r, method, "/booklet/"+id, map[string]string{"text": "x"}); w.Code != 400 {
				t.Errorf("%s %s: %d %s", method, id, w.Code, w.Body)
			}
		}
	}
	pages(do(r, "DELETE", "/booklet/9999", ""), 404)
	if got := s.bookletViews("a"); len(got) != 4 {
		t.Fatalf("left: %+v", got)
	}

	// deleting a page deletes its picture
	ps = pages(postImage(r, "/albums/a/booklet", 40, 20), 201)
	ps = pages(do(r, "DELETE", fmt.Sprintf("/booklet/%d", ps[4].ID), ""), 200)
	if left := filesIn(t, s.files.Assets); len(ps) != 4 || len(left) != 0 {
		t.Errorf("%d pages, files %v", len(ps), left)
	}
	pages(do(r, "DELETE", "/booklet/9999", ""), 404)
	pages(doForm(r, "PATCH", "/booklet/9999", nil), 404)
}
