package server

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"calm/api/internal/media"
	"calm/api/internal/store/storetest"
)

// A file over the in-memory limit of the multipart reader (32 MB) goes to disk
// and must not stay there after the request.
func TestImportRemovesTempFile(t *testing.T) {
	dir := t.TempDir()
	st, err := storetest.Open(t, dir)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	m, err := media.NewLocalFS(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	h := New(st, m)

	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("file", "big.csv")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(bytes.Repeat([]byte("a"), 40<<20)); err != nil {
		t.Fatal(err)
	}
	_ = form.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/vinyl/import?dry_run=1", &body)
	req.Header.Set("Content-Type", form.FormDataContentType())

	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body)
	}
	left, err := os.ReadDir(tmp)
	if err != nil {
		t.Fatal(err)
	}
	if len(left) != 0 {
		t.Errorf("temporary files left behind: %v", left)
	}
}
