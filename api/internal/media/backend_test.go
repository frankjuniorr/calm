package media

import (
	"bytes"
	"context"
	"image/color"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func get(s ImageStore, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	s.Handler().ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/"+path, nil))
	return w
}

// roundTrip saves, serves, replaces and removes a picture.
func roundTrip(t *testing.T, s ImageStore) {
	t.Helper()
	name := "test-" + t.Name() + time.Now().Format("150405.000000")
	raw := encodeJPEG(t, solid(900, 600, color.RGBA{200, 10, 10, 255}), 90)
	path, err := s.SaveAs(name, bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{path, Thumb(path)} {
		w := get(s, p)
		if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "image/jpeg" || w.Body.Len() == 0 {
			t.Fatalf("get %s: %d %s %d bytes", p, w.Code, w.Header().Get("Content-Type"), w.Body.Len())
		}
	}
	for _, bad := range []string{"", "orig/", "orig/..", "other/x.jpg", "orig/missing.jpg"} {
		if w := get(s, bad); w.Code != http.StatusNotFound {
			t.Errorf("get %q: %d", bad, w.Code)
		}
	}
	s.Remove(path)
	if get(s, path).Code != http.StatusNotFound || get(s, Thumb(path)).Code != http.StatusNotFound {
		t.Fatal("picture still there after Remove")
	}
}

func TestLocalBackend(t *testing.T) {
	l, err := NewLocalFS(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	roundTrip(t, l)
}

func testS3(t *testing.T) *S3 {
	t.Helper()
	if os.Getenv("CALM_TEST_S3_ENDPOINT") == "" {
		t.Skip("CALM_TEST_S3_ENDPOINT not set")
	}
	s, err := NewS3(S3Config{Endpoint: os.Getenv("CALM_TEST_S3_ENDPOINT"), Bucket: os.Getenv("CALM_TEST_S3_BUCKET"),
		AccessKey: os.Getenv("CALM_TEST_S3_ACCESS_KEY_ID"), SecretKey: os.Getenv("CALM_TEST_S3_SECRET_ACCESS_KEY"), Region: "garage"})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestS3Backend(t *testing.T) { roundTrip(t, testS3(t)) }

func TestCopyLocalToS3(t *testing.T) {
	s := testS3(t)
	l, err := NewLocalFS(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	name := "copy-" + time.Now().Format("150405-000000")
	path, err := l.SaveAs(name, bytes.NewReader(encodeJPEG(t, solid(100, 100, color.RGBA{1, 2, 3, 255}), 90)))
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	res, err := s.CopyLocal(ctx, l.Dir())
	if err != nil || res.Copied != 2 || res.Skipped != 0 {
		t.Fatalf("first copy: %+v %v", res, err)
	}
	if res, err = s.CopyLocal(ctx, l.Dir()); err != nil || res.Copied != 0 || res.Skipped != 2 {
		t.Fatalf("second copy: %+v %v", res, err)
	}
	if get(s, path).Code != http.StatusOK {
		t.Fatal("copied picture not served")
	}
	s.Remove(path)
	if _, err := s.CopyLocal(ctx, t.TempDir()); err == nil {
		t.Fatal("a directory without pictures folders must fail")
	}
}

func TestLocalBackendStaysInItsFolder(t *testing.T) {
	d := disk{t.TempDir()}
	for _, key := range []string{"", "x.jpg", "orig/../x.jpg", "../orig/x.jpg", "/etc/passwd", "orig/a/b.jpg"} {
		if err := d.put(key, []byte("x")); err == nil {
			t.Errorf("put %q accepted", key)
		}
		if err := d.remove(key); err == nil {
			t.Errorf("remove %q accepted", key)
		}
	}
}
