set shell := ["bash", "-euo", "pipefail", "-c"]

golangci_version := "v2.15.0"
govulncheck_version := "v1.10.0"
compose_pg := "docker compose -f docker-compose.yml -f docker-compose.postgres.yml"
compose_all := "docker compose -f docker-compose.yml -f docker-compose.postgres.yml -f docker-compose.s3.yml"

default:
    @just --list

# --- run ------------------------------------------------------------------

# LOCAL TESTS: ONLY through Docker (never npm/vite/go run). Always run `just local` before any deploy/release.

# build the images and start the stack: the real nginx + api containers (http://localhost:${CALM_PORT:-8088})
local:
    docker compose up -d --build --remove-orphans
    @echo "ready: http://localhost:${CALM_PORT:-8088}  ('just local-logs' to follow, 'just down' to stop)"

# optional: copy ./data (calm.db + media) into the local Docker volume to test with real-looking data
local-seed:
    docker compose down
    docker volume create calm_calm-data >/dev/null
    docker run --rm -v calm_calm-data:/data -v "$PWD/data":/src:ro alpine sh -c 'cp -r /src/calm.db /src/media /data/ && chown -R 10001:10001 /data'
    @echo "volume seeded: now 'just local'"

# same stack with PostgreSQL instead of SQLite (starts empty: `just local-copy` brings the SQLite data over)
local-postgres:
    {{compose_pg}} up -d --build --remove-orphans
    @echo "ready (PostgreSQL): http://localhost:${CALM_PORT:-8088}"

# copy the SQLite data of the local volume into the local PostgreSQL (which must be empty)
local-copy:
    {{compose_pg}} build api
    {{compose_pg}} up -d --wait postgres
    {{compose_pg}} stop api web
    {{compose_pg}} run --rm api copy-to-postgres
    {{compose_pg}} up -d --remove-orphans

# like the cluster: PostgreSQL + pictures in a Garage bucket (starts empty: `just local-copy-s3`)
local-s3:
    {{compose_all}} up -d --build --remove-orphans
    @echo "ready (PostgreSQL + S3): http://localhost:${CALM_PORT:-8088}"

# copy the local volume (SQLite data and pictures) into the empty local PostgreSQL and bucket
local-copy-s3:
    {{compose_all}} build api
    {{compose_all}} up -d --wait postgres garage
    {{compose_all}} stop api web
    {{compose_all}} run --rm api copy-to-postgres
    {{compose_all}} run --rm api copy-to-s3
    {{compose_all}} up -d --remove-orphans

local-logs:
    docker compose logs -f

# build the CLI into ./bin/calm
build-cli:
    cd cli && go build -o ../bin/calm ./cmd/calm

# alias of `local`
up: local

# stop the local containers (keeps the data volume)
down:
    {{compose_all}} down

# replace the local volume with a copy of a deployed instance (CALM_SYNC_HOST = ssh host; one-way)
dev-sync:
    #!/usr/bin/env bash
    set -euo pipefail
    [ -f .env ] && { set -a; . ./.env; set +a; }
    host="${CALM_SYNC_HOST:?set CALM_SYNC_HOST in .env (ssh host of the deployed instance)}"
    dir="${CALM_SYNC_DIR:-/opt/stacks/calm}"
    snap="$(mktemp -d)"   # may hold saved tokens: always removed on exit
    trap 'rm -rf "$snap"' EXIT

    # fetch everything first, so a failure leaves the local volume untouched
    dump="$(ssh "$host" "ls -1 $dir/backup/calm-*.db | tail -n 1")"
    echo "copying $dump and media from $host"
    ssh "$host" "cat '$dump'" > "$snap/calm.db"
    ssh "$host" "tar -C $dir/data -cf - media" | tar -C "$snap" -xf -

    docker compose build
    docker compose down --volumes
    # extracting as the image user keeps the files owned by it
    tar -C "$snap" -cf - calm.db media \
      | docker compose run --rm --no-deps -T --entrypoint tar api -C /data -xf -
    echo "done: 'just local' to start, 'just dev-clean' to remove the data"

# remove the local containers AND the data volume
dev-clean:
    {{compose_all}} down --volumes

# --- quality --------------------------------------------------------------

# Go tests (race + coverage)
test:
    cd api && go test -race -cover ./...
    cd cli && go test ./...

# picture tests against a throwaway Garage, everything in containers
test-s3:
    #!/usr/bin/env bash
    set -euo pipefail
    garage="$(sed -n 's/^ *image: \(dxflrs.*\)$/\1/p' docker-compose.s3.yml)"
    go="$(sed -n 's/^FROM .*\(golang:[^ ]*\) AS .*/\1/p' api/Dockerfile)"
    key=GK000000000000000000000001
    secret=0000000000000000000000000000000000000000000000000000000000000002
    trap 'docker rm -f calm-test-garage >/dev/null 2>&1; docker network rm calm-test-s3 >/dev/null 2>&1' EXIT
    docker network create calm-test-s3 >/dev/null
    docker run -d --name calm-test-garage --network calm-test-s3 -v "$PWD/docker/garage-local.toml":/etc/garage.toml:ro \
      -e GARAGE_DEFAULT_ACCESS_KEY="$key" -e GARAGE_DEFAULT_SECRET_KEY="$secret" -e GARAGE_DEFAULT_BUCKET=calm \
      "$garage" /garage server --single-node --default-bucket >/dev/null
    for _ in $(seq 1 60); do docker exec calm-test-garage /garage bucket info calm >/dev/null 2>&1 && break; sleep 1; done
    docker run --rm --network calm-test-s3 -v "$PWD":/src -w /src/api -v calm-test-gomod:/go/pkg/mod -e GOFLAGS=-buildvcs=false \
      -e CALM_TEST_S3_ENDPOINT=http://calm-test-garage:3900 -e CALM_TEST_S3_BUCKET=calm \
      -e CALM_TEST_S3_ACCESS_KEY_ID="$key" -e CALM_TEST_S3_SECRET_ACCESS_KEY="$secret" "$go" go test -count=1 -v -run 'Backend|S3' ./internal/media/

# API tests against PostgreSQL, everything in containers
test-postgres:
    #!/usr/bin/env bash
    set -euo pipefail
    pg="$(sed -n 's/^ *image: \(postgres:.*\)$/\1/p' docker-compose.postgres.yml)"
    go="$(sed -n 's/^FROM .*\(golang:[^ ]*\) AS .*/\1/p' api/Dockerfile)"
    trap 'docker rm -f calm-test-pg >/dev/null 2>&1; docker network rm calm-test >/dev/null 2>&1' EXIT
    docker network create calm-test >/dev/null
    docker run -d --name calm-test-pg --network calm-test -e POSTGRES_PASSWORD=test "$pg" >/dev/null
    for _ in $(seq 1 60); do docker exec calm-test-pg pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
    docker run --rm --network calm-test -v "$PWD":/src -w /src/api -v calm-test-gomod:/go/pkg/mod -e GOFLAGS=-buildvcs=false \
      -e CALM_TEST_DATABASE_URL='postgres://postgres:test@calm-test-pg:5432/postgres?sslmode=disable' "$go" go test -count=1 ./...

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

# (run `just local` and test in the browser first) full release: main, pull, CHANGELOG.md, tag, push, wait for the Release workflow, print the URL
release VERSION:
    #!/usr/bin/env bash
    set -euo pipefail
    v="{{VERSION}}"; v="${v#v}"
    [[ "$v" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$ ]] \
      || { echo "error: '$v' is not semver (X.Y.Z or X.Y.Z-rc.N)"; exit 1; }
    tag="v$v"
    command -v gh >/dev/null || { echo "error: gh (GitHub CLI) is required"; exit 1; }
    [[ -z "$(git status --porcelain)" ]] || { echo "error: working tree is not clean (commit or stash first)"; exit 1; }

    echo "==> switching to main and pulling"
    git checkout main
    git pull --ff-only origin main
    git fetch --quiet --force --tags origin
    ! git rev-parse -q --verify "refs/tags/$tag" >/dev/null || { echo "error: tag $tag already exists"; exit 1; }

    echo "==> updating CHANGELOG.md"
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    if [[ -f cliff.toml ]]; then
      cp cliff.toml "$tmp/cliff.toml"
    else
      curl -fsSL -o "$tmp/cliff.toml" \
        https://raw.githubusercontent.com/frankjuniorr/github-pipelines/v1/actions/release-notes/cliff.toml
    fi
    docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -v "$tmp/cliff.toml:/cliff.toml:ro" \
      orhunp/git-cliff:2.14.2@sha256:1e696a381a1b0366bb6ccbb6bd4e50e73473fda88eab3a757b95e0d0d66c9531 \
      --config /cliff.toml --tag "$tag" --output /app/CHANGELOG.md
    git add CHANGELOG.md
    git commit -m "🔖 chore(release): $tag"

    echo "==> tagging $tag at $(git rev-parse --short HEAD) and pushing"
    git tag -a "$tag" -m "CALM $tag"
    git push --atomic origin main "$tag"

    echo "==> waiting for the Release workflow (Trivy gate, images, SBOM, cosign, GitHub Release)"
    run=""
    for _ in $(seq 1 30); do
      run="$(gh run list --workflow release.yml --branch "$tag" --limit 1 --json databaseId -q '.[0].databaseId // empty')"
      [[ -n "$run" ]] && break
      sleep 2
    done
    [[ -n "$run" ]] || { echo "error: Release workflow did not start; check GitHub Actions"; exit 1; }
    gh run watch "$run" --exit-status || { echo "error: Release workflow failed: gh run view $run --log-failed"; exit 1; }

    echo "==> released $tag"
    gh release view "$tag" --json url -q .url
