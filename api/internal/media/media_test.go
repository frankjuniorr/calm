package media

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func solid(w, h int, c color.Color) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	return img
}

func encodeJPEG(t *testing.T, img image.Image, q int) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, img, &jpeg.Options{Quality: q}); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// withOrientation inserts an EXIF APP1 segment with the given orientation right after SOI.
func withOrientation(jpg []byte, o byte) []byte {
	tiff := []byte{'M', 'M', 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0}
	payload := append([]byte("Exif\x00\x00"), tiff...)
	size := len(payload) + 2
	seg := append([]byte{0xFF, 0xE1, byte(size >> 8), byte(size)}, payload...)
	return append(append([]byte{0xFF, 0xD8}, seg...), jpg[2:]...)
}

func saved(t *testing.T, l *LocalFS, raw []byte) (string, image.Image, string) {
	t.Helper()
	path, err := l.Save("x", bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(l.Dir(), path))
	if err != nil {
		t.Fatal(err)
	}
	img, format, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(l.Dir(), Thumb(path))); err != nil {
		t.Errorf("thumbnail missing: %v", err)
	}
	return path, img, format
}

func TestSaveShrinksAndRecompresses(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	// a noisy photo-like image at high quality: big file, big dimensions
	src := image.NewRGBA(image.Rect(0, 0, 3000, 2000))
	for y := 0; y < 2000; y++ {
		for x := 0; x < 3000; x++ {
			src.Set(x, y, color.RGBA{uint8(x * 7 % 256), uint8(y * 13 % 256), uint8((x ^ y) % 256), 255})
		}
	}
	raw := encodeJPEG(t, src, 100)
	path, img, format := saved(t, l, raw)
	if b := img.Bounds(); b.Dx() != 1200 || b.Dy() != 800 {
		t.Errorf("size = %v; want 1200x800 (aspect kept)", b.Size())
	}
	if format != "jpeg" || !strings.HasSuffix(path, ".jpg") {
		t.Errorf("format = %s, path = %s", format, path)
	}
	st, _ := os.Stat(filepath.Join(l.Dir(), path))
	if st.Size() >= int64(len(raw)) {
		t.Errorf("stored %d bytes, upload had %d: the original was kept", st.Size(), len(raw))
	}
}

func TestSaveKeepsSmallImageSize(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	_, img, _ := saved(t, l, encodeJPEG(t, solid(300, 200, color.White), 90))
	if b := img.Bounds(); b.Dx() != 300 || b.Dy() != 200 {
		t.Errorf("small image was resized to %v", b.Size())
	}
}

func TestSaveTransparentPNGStaysPNG(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	var b bytes.Buffer
	png.Encode(&b, solid(1600, 400, color.NRGBA{255, 0, 0, 0}))
	path, img, format := saved(t, l, b.Bytes())
	if format != "png" || !strings.HasSuffix(path, ".png") {
		t.Errorf("transparent image became %s (%s)", format, path)
	}
	if img.Bounds().Dx() != 1200 {
		t.Errorf("width = %d; want 1200", img.Bounds().Dx())
	}
	if _, _, _, a := img.At(0, 0).RGBA(); a != 0 {
		t.Errorf("transparency lost")
	}
}

func TestSaveOpaquePNGBecomesJPEG(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	var b bytes.Buffer
	png.Encode(&b, solid(500, 500, color.RGBA{10, 20, 30, 255}))
	if _, _, format := saved(t, l, b.Bytes()); format != "jpeg" {
		t.Errorf("opaque PNG stored as %s", format)
	}
}

func TestSaveAppliesExifOrientation(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	// 400x200 landscape: left half black, right half white; orientation 6 = rotate 90° clockwise
	src := solid(400, 200, color.White)
	for y := 0; y < 200; y++ {
		for x := 0; x < 200; x++ {
			src.Set(x, y, color.Black)
		}
	}
	raw := withOrientation(encodeJPEG(t, src, 95), 6)
	if o := jpegOrientation(raw); o != 6 {
		t.Fatalf("orientation read = %d; want 6", o)
	}
	_, img, _ := saved(t, l, raw)
	if b := img.Bounds(); b.Dx() != 200 || b.Dy() != 400 {
		t.Fatalf("size = %v; want 200x400 (rotated)", b.Size())
	}
	// after a clockwise turn the black (left) half is on top
	top, _, _, _ := img.At(100, 50).RGBA()
	bottom, _, _, _ := img.At(100, 350).RGBA()
	if top > 0x4000 || bottom < 0xC000 {
		t.Errorf("rotation wrong: top=%x bottom=%x", top, bottom)
	}
}

func TestJpegOrientationDefaults(t *testing.T) {
	if o := jpegOrientation([]byte("not a jpeg")); o != 1 {
		t.Errorf("garbage: %d", o)
	}
	if o := jpegOrientation(encodeJPEG(t, solid(10, 10, color.White), 80)); o != 1 {
		t.Errorf("no exif: %d", o)
	}
}

func TestSlug(t *testing.T) {
	cases := map[string]string{
		"Crônicas da Serra - Subsídios (1901-1930)": "cronicas-da-serra-subsidios-1901-1930",
		"cronicas da serra_Joana Prado Melo":        "cronicas-da-serra_joana-prado-melo",
		"  Ação & Reação!! ":                        "acao-reacao",
		"O'Brien: Vol. 2":                           "o-brien-vol-2",
		"!!!":                                       "",
	}
	for in, want := range cases {
		if got := Slug(in); got != want {
			t.Errorf("Slug(%q) = %q; want %q", in, got, want)
		}
	}
	if got := Slug(strings.Repeat("palavra ", 40)); len(got) > 120 || strings.HasSuffix(got, "-") {
		t.Errorf("long slug not capped cleanly: %q", got)
	}
}

func TestSaveAsReplacesInPlace(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	first, err := l.SaveAs("meu-livro_autor", bytes.NewReader(encodeJPEG(t, solid(50, 50, color.White), 90)))
	if err != nil || first != "orig/meu-livro_autor.jpg" {
		t.Fatalf("SaveAs = %q, %v", first, err)
	}
	second, _ := l.SaveAs("meu-livro_autor", bytes.NewReader(encodeJPEG(t, solid(80, 40, color.Black), 90)))
	l.Replaced(first, second) // same name: nothing may be deleted
	data, err := os.ReadFile(filepath.Join(l.Dir(), second))
	if err != nil {
		t.Fatalf("replaced file was deleted: %v", err)
	}
	img, _, _ := image.Decode(bytes.NewReader(data))
	if img.Bounds().Dx() != 80 {
		t.Errorf("file was not replaced by the new picture")
	}
}

func TestReplacedKeepsSharedThumb(t *testing.T) {
	l, _ := NewLocalFS(t.TempDir())
	var b bytes.Buffer
	png.Encode(&b, solid(50, 50, color.NRGBA{0, 0, 0, 0}))
	old, _ := l.SaveAs("capa", &b) // transparent -> orig/capa.png, thumb/capa.jpg
	cur, _ := l.SaveAs("capa", bytes.NewReader(encodeJPEG(t, solid(50, 50, color.White), 90)))
	if old != "orig/capa.png" || cur != "orig/capa.jpg" {
		t.Fatalf("paths: %s %s", old, cur)
	}
	l.Replaced(old, cur)
	if _, err := os.Stat(filepath.Join(l.Dir(), old)); err == nil {
		t.Error("old original should be gone")
	}
	for _, p := range []string{cur, Thumb(cur)} {
		if _, err := os.Stat(filepath.Join(l.Dir(), p)); err != nil {
			t.Errorf("%s was deleted: %v", p, err)
		}
	}
}
