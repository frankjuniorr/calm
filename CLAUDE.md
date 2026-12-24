# CLAUDE.md

Guidance for Claude Code (claude.ai/code) and other contributors working in this repository.

## What this is

**CALM — Collection Archiving & Library Manager**: a self-hosted catalog for personal collections
(vinyl records, books, comics, electronics). Three components in one repo:

| Dir | Component | Stack |
|---|---|---|
| `api/` | REST API (`calm-api`) | Go, chi, SQLite via `modernc.org/sqlite` or PostgreSQL via `pgx` (pure Go, `CGO_ENABLED=0`) |
| `web/` | Web UI (`calm-web`) | React + Vite + TypeScript + Tailwind + Recharts, served by nginx |
| `cli/` | CLI (`calm`) | Go + cobra, HTTP client of the API |

`go.work` at the root ties `api` and `cli` together (run Go commands inside each module dir; `go build ./...`
at the root does not work).

### Runtime architecture

```
browser ──► calm-web (nginx, :8080, non-root)
              ├─ /            static SPA (dist/)
              └─ /api/ /media/ /healthz ──► calm-api (:8080, uid 10001) ──► /data (calm.db + media/)
```

- Only `calm-web` is published; `calm-api` is reachable on the internal network as `api:8080`
  (override with `CALM_API_UPSTREAM`; DNS via `NGINX_RESOLVER`, default Docker's `127.0.0.11`).
- nginx config: `web/nginx/nginx.conf` (non-root main config) + `web/nginx/default.conf.template`
  (rendered by `web/nginx/entrypoint.sh` with `envsubst`). Upload limit: 64 MB.
- Health: `calm-api` `/healthz` (DB ping); `calm-web` `/web-healthz` (nginx only).
- Collections are declared in Go (`api/internal/collections`): the schema drives validation, the
  `/api/v1/{c}/schema` endpoint, dynamic forms, import/export columns, CLI and dashboards.
  Items live in one `items` table with an `attributes` JSON column.
- Boxes (books only): `boxes` table; a book belongs to at most one box through its `box` (name) and
  `box_position` attributes, kept as 1, 2, 3… by the API. Deleting a box keeps its books unless
  `?books=delete`. API under `/api/v1/registry/boxes`. Reading state is `read` + `reading`.
- Images: uploaded or cached from a remote `image_url`, stored with thumbnails under `/data/media` or in an
  S3 bucket (`media.ImageStore`, same keys in both), always served by the API at `/media/`.
  `calm-api copy-to-s3` sends the local files to the bucket.
- **Pick lists and registries live only in the database** (see below). The code holds the schema
  (which fields are pick lists, single/multi, max, strict), never the values.
- Spotify (optional, vinyl only): the API matches records to albums (client credentials, no user
  login) and stores only the album id in `spotify_links`; playback is Spotify's embed in the browser.
- External metadata: Discogs, Open Library, BrasilAPI, Wikidata, Apify (all optional).

### Configuration (env)

| Var | Used by | Default |
|---|---|---|
| `CALM_DATA_DIR` | api | `./data` (`/data` in the image) |
| `CALM_ADDR` | api | `:8080` |
| `CALM_DATABASE_URL` | api | empty (SQLite in the data dir); `postgres://...` uses PostgreSQL 16+ |
| `CALM_S3_ENDPOINT` | api | empty (pictures in `<data>/media`); `http(s)://host:port` uses a bucket |
| `CALM_S3_BUCKET` / `CALM_S3_REGION` | api | `calm` / `us-east-1` |
| `CALM_S3_ACCESS_KEY_ID` / `CALM_S3_SECRET_ACCESS_KEY` | api | empty |
| `CALM_DISCOGS_TOKEN` | api | empty (optional; a token saved in the UI takes precedence) |
| `CALM_APIFY_TOKEN` | api | empty (optional; a token saved in the UI takes precedence) |
| `CALM_SPOTIFY_CLIENT_ID` / `CALM_SPOTIFY_CLIENT_SECRET` | api | empty (optional; credentials saved in the UI take precedence) |
| `CALM_IMAGE_ALLOWED_HOSTS` | api | empty; hosts of the private network images may be downloaded from (public hosts always work) |
| `CALM_API_UPSTREAM` | web | `http://api:8080` |
| `NGINX_RESOLVER` | web | `127.0.0.11` |
| `CALM_PORT` | docker compose | `8088` (host port → web `8080`) |
| `CALM_SYNC_HOST` | `just dev-sync` | empty (ssh host of the deployed instance) |
| `CALM_SYNC_DIR` | `just dev-sync` | `/opt/stacks/calm` (expects `backup/calm-*.db` and `data/media`) |
| `CALM_API_URL` | cli | `http://localhost:8088` |

## Pick lists and registries (no values in code)

| Kind | Fields | Storage |
|---|---|---|
| Pick lists | every `select`/`multiselect` field (countries, genres, formats, tags, types, publishers, universes, brands, categories, status, ...) | `options` table (`collection`, `field`, `value`) |
| Registries | stores, labels, authors, artists | `stores`, `labels`, `authors`, `artists` tables |

- A fresh install starts with **empty lists**. On every startup the API backfills lists/registries from
  values already used by items (idempotent), and saving/importing an item registers its new values.
- **Strict** fields (e.g. vinyl genres, book/comic tags) only accept registered values on create/update
  (422 otherwise); the value is rewritten to the registered spelling. Item import (`/import`) registers
  new values instead of failing.
- Manage lists in the UI (tab **Listas** in each collection, plus the dedicated tabs) or via API:
  `GET|POST|PUT|DELETE /api/v1/registry/options/{collection}/{field}` (list / add / rename+rewrite items /
  remove if unused).
- Bulk load: `GET /api/v1/registry/export` and `POST /api/v1/registry/import` (JSON below; import only
  adds missing entries, case-insensitive, never overwrites). CLI: `calm options export --out f.json`,
  `calm options import f.json`, `calm options list <collection> <field>`. UI: Configurações → Importar e exportar.

```json
{
  "version": 1,
  "options": { "vinyl": { "genres": ["Rock", "Jazz"], "country": ["Brasil"] }, "book": { "tags": ["Ficção"] } },
  "stores":  [{ "name": "Some Record Shop", "kind": "loja" }, { "name": "A Friend", "kind": "amigo" }],
  "labels":  [{ "name": "Some Label", "country": "Brasil" }],
  "authors": [{ "name": "Some Author" }],
  "artists": [{ "name": "Some Band", "country": "Brasil" }]
}
```

Never add value lists (or real names) to the code: keep personal seed files outside the repo
(`.claude/` is git-ignored) and load them with `calm options import`.

## Commands (`just`)

```bash
just local              # build + start the Docker stack (web on http://localhost:${CALM_PORT:-8088})
just local-seed         # optional: copy ./data into the local Docker volume first
just local-postgres     # same stack on PostgreSQL (docker-compose.postgres.yml)
just local-copy         # copy the SQLite data of the local volume into the empty local PostgreSQL
just local-logs | down  # follow logs / stop the stack (`up` is an alias of `local`)
just dev-sync           # replace the local volume with a copy of a deployed instance (CALM_SYNC_HOST)
just dev-clean          # docker compose down + delete the local data volume
just build-cli          # ./bin/calm
just test               # go test -race -cover (api, cli)
just test-postgres      # API tests against PostgreSQL, in containers
just local-s3           # PostgreSQL + pictures in Garage (docker-compose.s3.yml)
just local-copy-s3      # copy the local volume into the empty local PostgreSQL and bucket
just test-s3            # picture tests against a throwaway Garage
just lint               # go vet + golangci-lint (api, cli) + oxlint + tsc (web)
just scan               # gitleaks, trivy fs, govulncheck, npm audit (skips tools not installed)
just scan-images        # build both images locally + trivy image
just release X.Y.Z      # checkout main + pull, CHANGELOG.md, tag vX.Y.Z, push, wait for the Release workflow, print the URL
```

**Rule: local tests run ONLY through Docker (`just local`), never with `npm run dev`, Vite or `go run`.
Every change must be tested locally this way (in the browser, on the real nginx + api images) before any
deploy or release.**

Web checks only (no running the app): `cd web && npm ci && npm run lint && npm run typecheck && npm run build`.

## CI/CD (`.github/workflows`)

- `ci.yml` (PR + push to main): Go vet/golangci-lint/test/govulncheck, web lint/typecheck/build/audit,
  hadolint, actionlint, gitleaks (full history), Trivy fs (SARIF), dependency review, image build + Trivy.
- `codeql.yml`: Go, JS/TS and Actions (push, PR, weekly).
- `release.yml` (tag `v*`): Trivy gate → multi-arch push to GHCR (`X.Y.Z`, `X.Y`, `latest`) with SBOM
  and provenance → cosign keyless signing → build provenance attestation → GitHub Release (shared workflow
  in `frankjuniorr/github-pipelines`: AI summary, image digests, commit list).
  After the images are published, the `deploy` job bumps `image.tag` in the chart `k8s/calm` of the
  `frankjuniorr/homelab` repo and merges that pull request (major versions are left open for review);
  Argo CD applies it. Pre-releases are not deployed.
- `scan-images.yml`: weekly Trivy scan of the published `latest` images.
- Renovate (`renovate.json`): gomod (including the `go` directive and `go.work`), npm, docker,
  github-actions (weekly, grouped).

## Conventions

- **Go**: `gofmt`; lint config in `.golangci.yml` (shared by both modules, run with
  `--config ../.golangci.yml`). Table-driven tests; SQLite in temp dirs. No CGO.
  User-facing error strings are Portuguese and may start with a proper noun (ST1005 disabled).
- **Database migrations**: numbered SQL files in `api/internal/store/migrations` (`NNNN_name.sql`),
  embedded in the binary; version in SQLite `PRAGMA user_version`, one transaction each, automatic
  `calm.db.v<N>-<timestamp>.bak` before applying. Never edit a released file; no down migrations
  (restore the backup). A database newer than the binary is refused.
- **Two databases**: SQLite (default) and PostgreSQL. Queries are written once with `?` placeholders
  (`store/db.go` renumbers them) and must run on both; `json_extract`, `json_each`, `json_tree`, `unaccent`
  and the `NOCASE` collation are recreated by the PostgreSQL migrations. Use `ON CONFLICT DO NOTHING`, not
  `INSERT OR IGNORE`. **Every schema change needs a migration in both** `migrations/` and
  `migrations/postgres/` (numbered independently). Tests open the store with `storetest.Open`.
  `calm-api copy-to-postgres` moves SQLite data into an empty PostgreSQL (stop the server first).
  Back up the database (`pg_dump` for PostgreSQL) and the pictures (data dir or bucket).
- **Web**: TypeScript strict; lint with **oxlint** (`web/.oxlintrc.json`). typescript-eslint does not
  support the TypeScript 7 native compiler used here, so ESLint is not used.
- **Docker**: base images pinned by tag **and** digest; Renovate bumps them. Build stages run on
  `$BUILDPLATFORM` (cross-compile) so multi-arch builds stay fast. Runtime images are non-root
  (api uid 10001, web uid 10101), run fine with `read_only: true` + tmpfs `/tmp`.
- **GitHub Actions**: every `uses:` pinned to a full commit SHA with a `# vX.Y.Z` comment;
  `permissions: {}` at the top and least privilege per job; `concurrency` set; `persist-credentials: false`.
- Commits: Conventional Commits (`feat:`, `fix:`, `build(deps):`, `ci:` ...).
- Releases only via `just release X.Y.Z` (semver, clean tree): it switches to main, pulls, tags, pushes the tag, waits for the Release workflow and prints the release URL.

## Secrets

- **Never commit `.env`** (git-ignored; `.env.example` documents the variables with empty values).
- Real values live in a **password manager**; deployments inject them from their own secret store.
- CI uses the ephemeral `GITHUB_TOKEN`, plus one repository secret: `HOMELAB_DEPLOY_TOKEN`, a
  fine-grained token limited to the `homelab` repo (contents and pull requests), used only by the
  release `deploy` job. Do not add others.
- Tokens saved from the UI are stored in the SQLite `settings` table: treat DB backups as sensitive.
  The API never returns token values, only whether one is configured.
- Do not put personal data (names, hostnames, IPs, domains, private links, local paths) in tracked
  files, including test fixtures (use fictitious names). Private notes belong in `.claude/` (git-ignored).

## Security model

No authentication by design: run CALM only on a trusted network (LAN/VPN) behind a reverse proxy.
See `SECURITY.md`.
