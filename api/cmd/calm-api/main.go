package main

import (
	"context"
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

func main() {
	dir := env("CALM_DATA_DIR", "./data")
	addr := env("CALM_ADDR", ":8080")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		slog.Error("data dir", "err", err)
		os.Exit(1)
	}
	st, err := store.Open(filepath.Join(dir, "calm.db"))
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
		slog.Info("calm-api listening", "version", version, "addr", addr, "data", dir)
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
