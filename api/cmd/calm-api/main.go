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

func main() {
	dir := env("CALM_DATA_DIR", "./data")
	if len(os.Args) > 1 {
		if os.Args[1] != "copy-to-postgres" {
			slog.Error("comando desconhecido", "command", os.Args[1])
			os.Exit(2)
		}
		if err := copyToPostgres(dir); err != nil {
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
	fs, err := media.NewLocalFS(filepath.Join(dir, "media"))
	if err != nil {
		slog.Error("media dir", "err", err)
		os.Exit(1)
	}
	srv := &http.Server{Addr: addr, Handler: server.New(st, fs), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		slog.Info("calm-api listening", "version", version, "addr", addr, "data", dir, "database", db)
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
