package media

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// S3Config points at a bucket of any S3 compatible server (Garage, MinIO, AWS).
type S3Config struct {
	Endpoint  string // http://host:port or https://host
	Bucket    string // must exist
	AccessKey string
	SecretKey string
	Region    string // default "us-east-1"; Garage uses "garage" unless configured otherwise
}

const s3Timeout = 30 * time.Second

type bucket struct {
	client *minio.Client
	name   string
}

// S3 keeps the pictures in a bucket, under the same keys as the local folders.
type S3 struct {
	Store
	b bucket
}

// NewS3 connects and checks that the bucket is reachable.
func NewS3(c S3Config) (*S3, error) {
	u, err := url.Parse(c.Endpoint)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("endpoint S3 inválido: use http://host:porta ou https://host")
	}
	if c.Region == "" {
		c.Region = "us-east-1"
	}
	client, err := minio.New(u.Host, &minio.Options{
		Creds:        credentials.NewStaticV4(c.AccessKey, c.SecretKey, ""),
		Secure:       u.Scheme == "https",
		Region:       c.Region,
		BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), s3Timeout)
	defer cancel()
	ok, err := client.BucketExists(ctx, c.Bucket)
	if err != nil {
		return nil, fmt.Errorf("acesso ao bucket: %w", err)
	}
	if !ok {
		return nil, fmt.Errorf("o bucket %q não existe", c.Bucket)
	}
	b := bucket{client: client, name: c.Bucket}
	return &S3{Store: Store{b: b}, b: b}, nil
}

func (b bucket) put(key string, data []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), s3Timeout)
	defer cancel()
	_, err := b.client.PutObject(ctx, b.name, key, bytes.NewReader(data), int64(len(data)), minio.PutObjectOptions{ContentType: contentType(key)})
	return err
}

func (b bucket) remove(key string) error {
	ctx, cancel := context.WithTimeout(context.Background(), s3Timeout)
	defer cancel()
	return b.client.RemoveObject(ctx, b.name, key, minio.RemoveObjectOptions{})
}

func notFound(err error) error {
	if minio.ToErrorResponse(err).StatusCode == http.StatusNotFound {
		return fs.ErrNotExist
	}
	return err
}

// size of an object; fs.ErrNotExist when it is not there.
func (b bucket) size(ctx context.Context, key string) (int64, error) {
	info, err := b.client.StatObject(ctx, b.name, key, minio.StatObjectOptions{})
	if err != nil {
		return 0, notFound(err)
	}
	return info.Size, nil
}

func (b bucket) open(key string) (io.ReadSeekCloser, time.Time, error) {
	ctx, cancel := context.WithTimeout(context.Background(), s3Timeout)
	defer cancel()
	obj, err := b.client.GetObject(ctx, b.name, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, time.Time{}, notFound(err)
	}
	defer obj.Close()
	info, err := obj.Stat()
	if err != nil {
		return nil, time.Time{}, notFound(err)
	}
	data, err := io.ReadAll(obj)
	if err != nil {
		return nil, time.Time{}, err
	}
	return memory{bytes.NewReader(data)}, info.LastModified, nil
}

// CopyResult sums up CopyLocal.
type CopyResult struct {
	Copied, Skipped int // files sent / already in the bucket with the same size
	Bytes           int64
}

// CopyLocal sends every picture of a local media directory to the bucket, skipping what is already
// there with the same size, and then checks that all of them arrived. The directory is not changed.
func (s *S3) CopyLocal(ctx context.Context, dir string) (CopyResult, error) {
	var res CopyResult
	sizes := map[string]int64{}
	for _, folder := range folders {
		entries, err := os.ReadDir(filepath.Join(dir, folder))
		if err != nil {
			return res, err // a wrong directory must not look like a finished copy
		}
		for _, e := range entries {
			key := folder + "/" + e.Name()
			if !e.Type().IsRegular() || !validKey(key) {
				continue
			}
			data, err := os.ReadFile(filepath.Join(dir, key)) //nolint:gosec // G304: key is a file listed in the operator's media dir
			if err != nil {
				return res, err
			}
			sizes[key] = int64(len(data))
			if n, err := s.b.size(ctx, key); err == nil && n == int64(len(data)) {
				res.Skipped++
				continue
			} else if err != nil && !errors.Is(err, fs.ErrNotExist) {
				return res, fmt.Errorf("%s: %w", key, err)
			}
			if err := s.b.put(key, data); err != nil {
				return res, fmt.Errorf("%s: %w", key, err)
			}
			res.Copied++
			res.Bytes += int64(len(data))
		}
	}
	for key, want := range sizes {
		if got, err := s.b.size(ctx, key); err != nil || got != want {
			return res, fmt.Errorf("%s não conferiu no bucket (%d bytes, esperado %d): %v", key, got, want, err)
		}
	}
	return res, nil
}
