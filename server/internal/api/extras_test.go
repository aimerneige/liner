package api

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"

	"liner/internal/store"
)

func TestExtras(t *testing.T) {
	s, r := testServer(t)
	r.POST("/albums/:id/extras", s.createExtra)
	r.PUT("/albums/:id/extras/order", s.reorderExtras)
	r.PATCH("/extras/:extraId", s.updateExtra)
	r.DELETE("/extras/:extraId", s.deleteExtra)
	r.POST("/extras/:extraId/pages", s.createExtraPage)
	r.PUT("/extras/:extraId/pages/order", s.reorderExtraPages)
	r.DELETE("/booklet/:pageId", s.deleteBookletPage)

	extras := func(w *httptest.ResponseRecorder, code int) []ExtraView {
		t.Helper()
		var out struct{ Extras []ExtraView }
		if err := json.Unmarshal(w.Body.Bytes(), &out); w.Code != code || err != nil || out.Extras == nil {
			t.Fatalf("want %d with extras, got %d %s", code, w.Code, w.Body)
		}
		return out.Extras
	}

	extras(do(r, "POST", "/albums/al/extras", `{"kind":"photobook","format":"booklet","title":" Photos "}`), 201)
	list := extras(do(r, "POST", "/albums/al/extras", `{"kind":"ticket"}`), 201)
	if len(list) != 2 || list[0].Title != "Photos" || list[1].Format != "card" || list[1].Opens != "side" {
		t.Fatalf("created %+v", list)
	}
	book, ticket := list[0].ID, list[1].ID
	for _, body := range []string{`{}`, `{"kind":"spaceship"}`, `{"kind":"card","format":"scroll"}`, `{"kind":"card","opens":"up"}`} {
		if w := do(r, "POST", "/albums/al/extras", body); w.Code != 400 {
			t.Errorf("%s: want 400, got %d", body, w.Code)
		}
	}

	// pages go to their own extra, the booklet's stay apart
	if w := postImage(r, "/albums/al/booklet", 5, 5); w.Code != 201 {
		t.Fatalf("booklet page: %d %s", w.Code, w.Body)
	}
	pages := fmt.Sprintf("/extras/%d/pages", book)
	extras(postImage(r, pages, 30, 40), 201)
	extras(postImage(r, pages, 31, 40), 201)
	list = extras(postImage(r, fmt.Sprintf("/extras/%d/pages", ticket), 80, 40), 201)
	if len(list[0].Pages) != 2 || len(list[1].Pages) != 1 || list[0].Pages[1].Position != 1 || list[1].Pages[0].Width != 80 {
		t.Fatalf("pages %+v", list)
	}
	if b := s.bookletViews("al"); len(b) != 1 || b[0].Width != 5 {
		t.Fatalf("booklet %+v", b)
	}

	list = extras(do(r, "PUT", pages+"/order", fmt.Sprintf(`{"ids":[%d,%d]}`, list[0].Pages[1].ID, list[0].Pages[0].ID)), 200)
	if list[0].Pages[0].Width != 31 {
		t.Fatalf("pages not reordered: %+v", list[0].Pages)
	}
	list = extras(do(r, "PUT", "/albums/al/extras/order", fmt.Sprintf(`{"ids":[%d,%d]}`, ticket, book)), 200)
	if list[0].ID != ticket {
		t.Fatalf("extras not reordered: %+v", list)
	}
	list = extras(do(r, "PATCH", fmt.Sprintf("/extras/%d", ticket), `{"singleSided":true}`), 200)
	if !list[0].SingleSided || list[0].Kind != "ticket" {
		t.Fatalf("change %+v", list[0])
	}
	list = extras(do(r, "DELETE", fmt.Sprintf("/booklet/%d", list[1].Pages[0].ID), ""), 200)
	if len(list[1].Pages) != 1 {
		t.Fatalf("page not deleted: %+v", list[1])
	}

	// an extra goes with its pictures, the others keep theirs
	list = extras(do(r, "DELETE", fmt.Sprintf("/extras/%d", book), ""), 200)
	var pictures, rows int64
	s.db.Model(&store.Asset{}).Count(&pictures)
	s.db.Model(&store.BookletPage{}).Count(&rows)
	if len(list) != 1 || pictures != 2 || rows != 2 {
		t.Fatalf("left %+v, %d pictures, %d pages", list, pictures, rows)
	}
	if w := do(r, "DELETE", fmt.Sprintf("/extras/%d", book), ""); w.Code != 404 {
		t.Errorf("deleted twice: %d", w.Code)
	}
}
