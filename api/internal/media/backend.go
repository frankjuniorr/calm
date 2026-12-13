package media

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

// Where the pictures live. Keys are the relative paths kept in the database ("orig/x.jpg",
// "thumb/x.jpg"), the same for every backend.
type backend interface {
	put(key string, data []byte) error
	remove(key string) error
	// open returns fs.ErrNotExist for a missing key.
	open(key string) (io.ReadSeekCloser, time.Time, error)
}

var folders = []string{"orig", "thumb"}

// validKey accepts only files directly inside the picture folders.
func validKey(key string) bool {
	dir, file := path.Split(key)
	return (dir == "orig/" || dir == "thumb/") && file != "" && file != "." && file != ".." && !strings.Contains(file, "\\")
}

func contentType(key string) string {
	if t := mime.TypeByExtension(path.Ext(key)); t != "" {
		return t
	}
	return "application/octet-stream"
}

// Handler serves the pictures; the request path is the key.
func (s *Store) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.URL.Path, "/")
		if !validKey(key) {
			http.NotFound(w, r)
			return
		}
		f, modified, err := s.b.open(key)
		if errors.Is(err, fs.ErrNotExist) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			slog.Error("read picture", "err", err)
			http.Error(w, "erro ao ler a imagem", http.StatusInternalServerError)
			return
		}
		defer f.Close()
		w.Header().Set("Content-Type", contentType(key))
		http.ServeContent(w, r, path.Base(key), modified, f)
	})
}

func (s *Store) delete(key string) {
	if err := s.b.remove(key); err != nil && !errors.Is(err, fs.ErrNotExist) {
		slog.Warn("remove picture", "err", err)
	}
}

// ---- local filesystem ----

type disk struct{ dir string }

func (d disk) put(key string, data []byte) error {
	return os.WriteFile(filepath.Join(d.dir, key), data, 0o644)
}

func (d disk) remove(key string) error { return os.Remove(filepath.Join(d.dir, key)) }

func (d disk) open(key string) (io.ReadSeekCloser, time.Time, error) {
	f, err := os.Open(filepath.Join(d.dir, key)) //nolint:gosec // G304: callers pass validated or stored keys
	if err != nil {
		return nil, time.Time{}, err
	}
	st, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, time.Time{}, err
	}
	return f, st.ModTime(), nil
}

// memory is what S3 reads go through: pictures are small (at most maxSide pixels).
type memory struct{ *bytes.Reader }

func (memory) Close() error { return nil }
