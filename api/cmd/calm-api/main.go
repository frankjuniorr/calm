package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"calm/api/internal/media"
	"calm/api/internal/server"
	"calm/api/internal/store"
)

// version is set at build time (-ldflags "-X main.version=...").
var version = "dev"

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

// openStore picks the database: PostgreSQL when CALM_DATABASE_URL is set, else SQLite in dir.
func openStore(dir string) (*store.Store, string, error) {
	if url := os.Getenv("CALM_DATABASE_URL"); url != "" {
		st, err := store.OpenPostgres(url)
		return st, "postgres", err
	}
	st, err := store.Open(filepath.Join(dir, "calm.db"))
	return st, "sqlite", err
}

// copyToPostgres moves the SQLite data of dir into the empty database of CALM_DATABASE_URL.
// Run it with the server stopped: `calm-api copy-to-postgres`.
func copyToPostgres(dir string) error {
	url := os.Getenv("CALM_DATABASE_URL")
	if url == "" {
		return errors.New("defina CALM_DATABASE_URL com o PostgreSQL de destino")
	}
	path := filepath.Join(dir, "calm.db")
	if _, err := os.Stat(path); err != nil {
		return err // opening would create an empty database
	}
	src, err := store.Open(path)
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := store.OpenPostgres(url)
	if err != nil {
		return err
	}
	defer dst.Close()
	counts, err := src.CopyTo(context.Background(), dst)
	for _, c := range counts {
		fmt.Printf("%-14s %d\n", c.Table, c.Rows)
	}
	return err
}

func s3Config() media.S3Config {
	return media.S3Config{
		Endpoint:  os.Getenv("CALM_S3_ENDPOINT"),
		Bucket:    env("CALM_S3_BUCKET", "calm"),
		AccessKey: os.Getenv("CALM_S3_ACCESS_KEY_ID"),
		SecretKey: os.Getenv("CALM_S3_SECRET_ACCESS_KEY"),
		Region:    os.Getenv("CALM_S3_REGION"),
	}
}

// openMedia picks where pictures live: a bucket when CALM_S3_ENDPOINT is set, else dir/media.
func openMedia(dir string) (media.ImageStore, string, error) {
	if c := s3Config(); c.Endpoint != "" {
		m, err := media.NewS3(c)
		return m, "s3", err
	}
	m, err := media.NewLocalFS(filepath.Join(dir, "media"))
	return m, "local", err
}

// copyToS3 sends the local pictures of dir to the bucket: `calm-api copy-to-s3`.
func copyToS3(dir string) error {
	c := s3Config()
	if c.Endpoint == "" {
		return errors.New("defina CALM_S3_ENDPOINT com o servidor S3 de destino")
	}
	m, err := media.NewS3(c)
	if err != nil {
		return err
	}
	res, err := m.CopyLocal(context.Background(), filepath.Join(dir, "media"))
	fmt.Printf("enviadas %d (%d bytes), já existentes %d\n", res.Copied, res.Bytes, res.Skipped)
	return err
}

func main() {
	dir := env("CALM_DATA_DIR", "./data")
	if len(os.Args) > 1 {
		commands := map[string]func(string) error{"copy-to-postgres": copyToPostgres, "copy-to-s3": copyToS3}
		run, ok := commands[os.Args[1]]
		if !ok {
			slog.Error("comando desconhecido", "command", os.Args[1])
			os.Exit(2)
		}
		if err := run(dir); err != nil {
			slog.Error("copy", "err", err)
			os.Exit(1)
		}
		return
	}
	addr := env("CALM_ADDR", ":8080")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		slog.Error("data dir", "err", err)
		os.Exit(1)
	}
	st, db, err := openStore(dir)
	if err != nil {
		slog.Error("open db", "err", err)
		os.Exit(1)
	}
	defer st.Close()
	pictures, images, err := openMedia(dir)
	if err != nil {
		slog.Error("media", "err", err)
		os.Exit(1)
	}
	server.Version = version
	srv := &http.Server{Addr: addr, Handler: server.New(st, pictures), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		slog.Info("calm-api listening", "version", version, "addr", addr, "data", dir, "database", db, "images", images)
		if err := srv.ListenAndServe(); err != http.ErrServerClosed {
			slog.Error("server", "err", err)
			os.Exit(1)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		slog.Error("shutdown", "err", err)
	}
}
