set shell := ["bash", "-euo", "pipefail", "-c"]

golangci_version := "v2.15.0"
govulncheck_version := "v1.10.0"

default:
    @just --list

# --- run ------------------------------------------------------------------

# API on :8080 with data in ./data (loads .env if present)
dev-api:
    set -a; [ -f .env ] && . ./.env; set +a; cd api && CALM_DATA_DIR=../data go run ./cmd/calm-api

# frontend (vite) with proxy to the API
dev-web:
    cd web && npm run dev

# build the CLI into ./bin/calm
build-cli:
    cd cli && go build -o ../bin/calm ./cmd/calm

# start the containers (web on http://localhost:${CALM_PORT:-8088})
up:
    docker compose up -d --build

down:
    docker compose down

# --- quality --------------------------------------------------------------

# Go tests (race + coverage)
test:
    cd api && go test -race -cover ./...
    cd cli && go test ./...

# go vet + golangci-lint (local binary or docker) + web lint/typecheck
lint:
    cd api && go vet ./...
    cd cli && go vet ./...
    just _golangci api
    just _golangci cli
    cd web && npm run lint && npm run typecheck

_golangci module:
    #!/usr/bin/env bash
    set -euo pipefail
    if command -v golangci-lint >/dev/null; then
      cd {{module}} && golangci-lint run --config ../.golangci.yml ./...
    elif command -v docker >/dev/null; then
      docker run --rm -v "$PWD":/app -w /app/{{module}} -e GOFLAGS=-buildvcs=false \
        golangci/golangci-lint:{{golangci_version}} golangci-lint run --config /app/.golangci.yml ./...
    else
      echo "golangci-lint not installed (and no docker) - skipping"
    fi

# security scans: gitleaks, trivy fs, govulncheck, npm audit (skips missing tools)
scan:
    #!/usr/bin/env bash
    set -uo pipefail
    rc=0
    if command -v gitleaks >/dev/null; then
      if git rev-parse --git-dir >/dev/null 2>&1; then
        gitleaks git --redact --verbose . || rc=1
      fi
      gitleaks dir --redact --verbose . || rc=1
    else echo "gitleaks not installed - skipping"; fi
    if command -v trivy >/dev/null; then
      trivy fs --scanners vuln,misconfig,secret --severity HIGH,CRITICAL --ignore-unfixed \
        --skip-dirs web/node_modules --skip-dirs web/dist --exit-code 1 . || rc=1
    else echo "trivy not installed - skipping"; fi
    (cd api && go run golang.org/x/vuln/cmd/govulncheck@{{govulncheck_version}} ./...) || rc=1
    (cd cli && go run golang.org/x/vuln/cmd/govulncheck@{{govulncheck_version}} ./...) || rc=1
    (cd web && npm audit --omit=dev --audit-level=high) || rc=1
    exit $rc

# build both images locally and scan them with trivy (if installed)
scan-images:
    docker build -t calm-api:scan api
    docker build -t calm-web:scan web
    if command -v trivy >/dev/null; then \
      trivy image --scanners vuln,secret --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 calm-api:scan && \
      trivy image --scanners vuln,secret --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 calm-web:scan; \
    else echo "trivy not installed - skipping"; fi

# --- release --------------------------------------------------------------

# tag vVERSION on main and push it; CI builds, scans, signs and publishes the images
release VERSION:
    #!/usr/bin/env bash
    set -euo pipefail
    v="{{VERSION}}"; v="${v#v}"
    [[ "$v" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$ ]] \
      || { echo "error: '$v' is not semver (X.Y.Z or X.Y.Z-rc.N)"; exit 1; }
    tag="v$v"
    [[ "$(git rev-parse --abbrev-ref HEAD)" == "main" ]] || { echo "error: not on main"; exit 1; }
    [[ -z "$(git status --porcelain)" ]] || { echo "error: working tree is not clean"; exit 1; }
    git fetch --quiet --tags origin main
    [[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] \
      || { echo "error: local main differs from origin/main (pull/push first)"; exit 1; }
    ! git rev-parse -q --verify "refs/tags/$tag" >/dev/null || { echo "error: tag $tag already exists"; exit 1; }
    git tag -a "$tag" -m "CALM $tag"
    git push origin "$tag"
    echo "pushed $tag - follow the Release workflow in GitHub Actions"
