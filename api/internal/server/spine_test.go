package server

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"calm/api/internal/collections"
	"calm/api/internal/media"
	"calm/api/internal/store"
)

func TestSpinePhoto(t *testing.T) {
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

	book, err := st.Create(t.Context(), collections.Get("book"), map[string]any{"title": "Green Book", "authors": []string{"Nobody"}})
	if err != nil {
		t.Fatal(err)
	}

	send := func(method, path string) (int, string) {
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		part, err := form.CreateFormFile("file", "x.png")
		if err != nil {
			t.Fatal(err)
		}
		if err := png.Encode(part, image.NewRGBA(image.Rect(0, 0, 20, 200))); err != nil {
			t.Fatal(err)
		}
		_ = form.Close()
		req := httptest.NewRequest(method, path, &body)
		req.Header.Set("Content-Type", form.FormDataContentType())
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		var out struct {
			Spine string `json:"spine"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		return rec.Code, out.Spine
	}
	exists := func(p string) bool {
		_, err := os.Stat(filepath.Join(dir, "media", p))
		return err == nil
	}
	base := "/api/v1/book/items/" + book.ID

	code, url := send(http.MethodPut, base+"/spine")
	if code != 200 || !strings.HasPrefix(url, "/media/orig/green-book_nobody_lombada.") {
		t.Fatalf("upload: %d %q", code, url)
	}
	file := strings.TrimPrefix(strings.Split(url, "?")[0], "/media/")
	if !exists(file) {
		t.Fatalf("missing %s", file)
	}
	if code, _ := send(http.MethodPut, "/api/v1/vinyl/items/"+book.ID+"/spine"); code != 404 {
		t.Fatalf("vinyl spine: %d", code)
	}
	if code, _ := send(http.MethodDelete, base); code != 204 || exists(file) {
		t.Fatalf("delete item: %d, file kept=%v", code, exists(file))
	}
}
