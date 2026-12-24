# syntax=docker/dockerfile:1

# ---- build ----------------------------------------------------------------
FROM --platform=$BUILDPLATFORM golang:1.27.5-alpine3.25@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS build
WORKDIR /src
ENV CGO_ENABLED=0 GOTOOLCHAIN=local GOFLAGS=-buildvcs=false
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
ARG VERSION=dev
ARG TARGETOS TARGETARCH
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /out/calm-api ./cmd/calm-api

# ---- runtime --------------------------------------------------------------
FROM alpine:3.25.0@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc
# busybox: CVE-2026-124747, fixed in the repository before a new base image ships it
# hadolint ignore=DL3018
RUN apk add --no-cache ca-certificates tzdata \
 && apk add --no-cache --upgrade busybox busybox-binsh ssl_client \
 && adduser -D -H -u 10001 -s /sbin/nologin calm \
 && mkdir /data && chown calm:calm /data
COPY --from=build /out/calm-api /usr/local/bin/calm-api
USER 10001:10001
ENV CALM_DATA_DIR=/data CALM_ADDR=:8080
VOLUME /data
EXPOSE 8080
# busybox wget (part of the base image) is enough for the probe
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/healthz"]
ENTRYPOINT ["calm-api"]
