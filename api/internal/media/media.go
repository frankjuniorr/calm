// Package media stores item images on the local filesystem (a Docker volume).
// Swap this for an S3-backed implementation of ImageStore if an object storage is added later.
package media

import (
	"bytes"
	"fmt"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
	"golang.org/x/text/unicode/norm"
)

const (
	MaxBytes   = 15 << 20 // largest upload accepted
	thumbWidth = 480
	maxSide    = 1200 // longest side of the stored image (biggest on-screen use is ~220px wide)
	quality    = 85
)

type ImageStore interface {
	// Save validates the image, stores an optimized copy (never the uploaded bytes)
	// plus a thumbnail, and returns the relative path of the optimized copy.
	// The file is named id-<unix time>.
	Save(id string, r io.Reader) (string, error)
	// SaveAs is Save with an exact file name (no extension; it is chosen by the format).
	// A file with that name is replaced.
	SaveAs(name string, r io.Reader) (string, error)
	Remove(path string)
	// Replaced removes the previous picture of something that now uses `current`,
	// keeping any file the two share (same name, or the same thumbnail).
	Replaced(old, current string)
	Dir() string
}

type LocalFS struct{ dir string }

func NewLocalFS(dir string) (*LocalFS, error) {
	for _, d := range []string{"orig", "thumb"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o755); err != nil {
			return nil, err
		}
	}
	return &LocalFS{dir: dir}, nil
}

func (l *LocalFS) Dir() string { return l.dir }

// Thumb returns the thumbnail path that belongs to an original path.
func Thumb(orig string) string {
	if orig == "" {
		return ""
	}
	base := strings.TrimSuffix(filepath.Base(orig), filepath.Ext(orig))
	return "thumb/" + base + ".jpg"
}

func (l *LocalFS) Save(id string, r io.Reader) (string, error) {
	return l.save(fmt.Sprintf("%s-%d", id, time.Now().Unix()), r) // version in the name busts browser caches
}

func (l *LocalFS) SaveAs(name string, r io.Reader) (string, error) {
	if name = Slug(name); name == "" {
		return "", fmt.Errorf("nome de arquivo vazio")
	}
	return l.save(name, r)
}

func (l *LocalFS) save(base string, r io.Reader) (string, error) {
	raw, err := io.ReadAll(io.LimitReader(r, MaxBytes+1))
	if err != nil {
		return "", err
	}
	if len(raw) > MaxBytes {
		return "", fmt.Errorf("imagem maior que %d MB", MaxBytes>>20)
	}
	img, format, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("arquivo não é uma imagem válida (jpeg, png, gif ou webp)")
	}
	if format == "jpeg" {
		img = orient(img, jpegOrientation(raw))
	}
	main, ext, err := Optimize(img)
	if err != nil {
		return "", err
	}
	// "orig/" is kept as the folder name so paths already stored keep working; it now holds the optimized copy
	orig := "orig/" + base + "." + ext
	if err := os.WriteFile(filepath.Join(l.dir, orig), main, 0o644); err != nil {
		return "", err
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, flatten(fit(img, thumbWidth)), &jpeg.Options{Quality: 82}); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(l.dir, Thumb(orig)), buf.Bytes(), 0o644); err != nil {
		return "", err
	}
	return orig, nil
}

// Optimize shrinks the image to maxSide and re-encodes it: JPEG, or PNG when it
// has real transparency. Metadata (EXIF, GPS) is dropped along the way.
func Optimize(img image.Image) (data []byte, ext string, err error) {
	img = fit(img, maxSide)
	var buf bytes.Buffer
	if transparent(img) {
		err = (&png.Encoder{CompressionLevel: png.BestCompression}).Encode(&buf, img)
		return buf.Bytes(), "png", err
	}
	err = jpeg.Encode(&buf, flatten(img), &jpeg.Options{Quality: quality})
	return buf.Bytes(), "jpg", err
}

// fit scales the image down so its longest side is at most max (never up).
func fit(img image.Image, max int) image.Image {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= max && h <= max {
		return img
	}
	if w >= h {
		w, h = max, h*max/w
	} else {
		w, h = w*max/h, max
	}
	dst := image.NewRGBA(image.Rect(0, 0, max1(w), max1(h)))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), img, b, xdraw.Over, nil)
	return dst
}

func max1(n int) int {
	if n < 1 {
		return 1
	}
	return n
}

// transparent reports whether any pixel is not fully opaque.
func transparent(img image.Image) bool {
	if o, ok := img.(interface{ Opaque() bool }); ok {
		return !o.Opaque()
	}
	return false
}

// flatten draws transparent images on white so the JPEG thumbnail has no black background.
func flatten(src image.Image) image.Image {
	dst := image.NewRGBA(src.Bounds())
	xdraw.Draw(dst, dst.Bounds(), image.White, image.Point{}, xdraw.Src)
	xdraw.Draw(dst, dst.Bounds(), src, src.Bounds().Min, xdraw.Over)
	return dst
}

func (l *LocalFS) Replaced(old, current string) {
	if old == "" || old == current {
		return
	}
	os.Remove(filepath.Join(l.dir, old))
	if Thumb(old) != Thumb(current) { // e.g. cover.png -> cover.jpg share thumb/cover.jpg
		os.Remove(filepath.Join(l.dir, Thumb(old)))
	}
}

func (l *LocalFS) Remove(path string) {
	if path == "" {
		return
	}
	os.Remove(filepath.Join(l.dir, path))
	os.Remove(filepath.Join(l.dir, Thumb(path)))
}

// Fetch downloads a remote image (used to cache covers locally).
func Fetch(raw string) (io.ReadCloser, error) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, fmt.Errorf("url inválida")
	}
	cl := &http.Client{Timeout: 20 * time.Second}
	req, _ := http.NewRequest(http.MethodGet, raw, nil)
	req.Header.Set("User-Agent", "calm/1.0")
	resp, err := cl.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("download falhou: HTTP %d", resp.StatusCode)
	}
	return resp.Body, nil
}

var _ = gif.Decode
var _ = png.Decode

// Slug turns free text into a file-name piece: "Crônicas da Serra!" -> "cronicas-da-serra".
// Underscores are kept, so "title_author" survives; length is capped.
func Slug(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range norm.NFD.String(strings.ToLower(s)) {
		switch {
		case r >= 0x300 && r <= 0x36f: // combining accents
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '_':
			if dash && b.Len() > 0 && !strings.HasSuffix(b.String(), "_") && r != '_' {
				b.WriteByte('-')
			}
			dash = false
			b.WriteRune(r)
		default:
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-_")
	if len(out) > 120 {
		out = strings.TrimRight(out[:120], "-_")
	}
	return out
}
