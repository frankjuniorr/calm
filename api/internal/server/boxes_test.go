package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"calm/api/internal/media"
	"calm/api/internal/store"
)

func TestBoxes(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "calm.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	m, err := media.NewLocalFS(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	h := New(st, m)

	call := func(method, path, body string, want int) map[string]any {
		t.Helper()
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader(body)))
		if rec.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body)
		}
		var out map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return out
	}
	book := func(body string) string {
		t.Helper()
		return call(http.MethodPost, "/api/v1/book/items", body, 201)["id"].(string)
	}
	// "position box name" of every book
	state := func(id string) (any, any) {
		t.Helper()
		data := call(http.MethodGet, "/api/v1/book/items/"+id, "", 200)["data"].(map[string]any)
		return data["box"], data["box_position"]
	}
	want := func(id string, box, position any) {
		t.Helper()
		if b, p := state(id); b != box || p != position {
			t.Fatalf("box %v at %v, want %v at %v", b, p, box, position)
		}
	}

	one := book(`{"title":"One","box":"Blue Set"}`) // creates the box
	two := book(`{"title":"Two","box":"blue set"}`)
	three := book(`{"title":"Three","box":"Blue Set","box_position":1}`)
	want(three, "Blue Set", 1.0)
	want(one, "Blue Set", 2.0)
	want(two, "Blue Set", 3.0)

	boxes, err := st.ListBoxes(t.Context())
	if err != nil || len(boxes) != 1 {
		t.Fatalf("boxes: %v %v", boxes, err)
	}
	id := boxes[0].ID

	call(http.MethodPut, "/api/v1/registry/boxes/"+id+"/books", `{"ids":["`+two+`","`+one+`"]}`, 204)
	want(two, "Blue Set", 1.0)
	want(one, "Blue Set", 2.0)
	want(three, nil, nil)

	call(http.MethodPut, "/api/v1/registry/boxes/"+id, `{"name":"Red Set","kind":"estojo"}`, 200)
	want(two, "Red Set", 1.0)

	call(http.MethodDelete, "/api/v1/book/items/"+two, "", 204)
	want(one, "Red Set", 1.0)

	call(http.MethodDelete, "/api/v1/registry/boxes/"+id, "", 204)
	want(one, nil, nil) // the book stays

	data := call(http.MethodPost, "/api/v1/book/items", `{"title":"Done","read":true,"reading":true}`, 201)["data"].(map[string]any)
	if data["reading"] != nil {
		t.Fatal("a finished book is still being read")
	}
}
