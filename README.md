# CALM — Collection Archiving & Library Manager

[![CI](https://github.com/frankjuniorr/calm/actions/workflows/ci.yml/badge.svg)](https://github.com/frankjuniorr/calm/actions/workflows/ci.yml)
[![CodeQL](https://github.com/frankjuniorr/calm/actions/workflows/codeql.yml/badge.svg)](https://github.com/frankjuniorr/calm/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Catálogo self-hosted de coleções: **discos de vinil, livros, quadrinhos e eletrônicos**.
API em Go + SQLite, frontend React, CLI em Go. Cada coleção tem área, tema e dashboard próprios,
com import/export (XLSX/CSV/JSON) e imagens por item.

> **Sem autenticação**: feito para rodar numa rede confiável (LAN/VPN) atrás de um reverse proxy.
> Veja [SECURITY.md](SECURITY.md).

## Imagens

| Imagem | Porta | Usuário | Observações |
|---|---|---|---|
| `ghcr.io/frankjuniorr/calm-api` | `8080` | uid `10001` | dados em `/data` (SQLite + mídia), healthcheck `/healthz` |
| `ghcr.io/frankjuniorr/calm-web` | `8080` | uid `10101` | nginx não-root; serve o SPA e faz proxy de `/api/`, `/media/`, `/healthz` para `http://api:8080` |

Tags: `X.Y.Z`, `X.Y` e `latest` (só releases estáveis). Plataformas: `linux/amd64`, `linux/arm64`.
Todas as imagens são assinadas com cosign (keyless) e trazem SBOM + proveniência SLSA.

Exemplo mínimo de `compose.yaml` usando as imagens publicadas:

```yaml
services:
  api:
    image: ghcr.io/frankjuniorr/calm-api:1.0.0
    restart: unless-stopped
    env_file: [.env]          # tokens e credenciais das integrações (opcionais)
    volumes: [calm-data:/data]
    read_only: true
    tmpfs: [/tmp]
  web:
    image: ghcr.io/frankjuniorr/calm-web:1.0.0
    restart: unless-stopped
    depends_on: { api: { condition: service_healthy } }
    ports: ["8088:8080"]
    read_only: true
    tmpfs: [/tmp]
volumes:
  calm-data:
```

O serviço da API **precisa** se chamar `api` (ou defina `CALM_API_UPSTREAM` no `web`).

## Rodar localmente (Docker)

```bash
cp .env.example .env   # opcional: preencha os tokens
just up                # http://localhost:8088  (porta: CALM_PORT)
just build-cli         # ./bin/calm
export CALM_API_URL=http://localhost:8088
./bin/calm import vinyl ~/Downloads/discos.xlsx
```

Dados (SQLite + imagens) ficam no volume `calm-data` (`/data`). Backup = copiar o volume
(com a API parada, ou `sqlite3 calm.db "VACUUM INTO 'backup.db'"`).

## Variáveis de ambiente e segredos (`.env`)

O `.env` **nunca** vai para o Git (está no `.gitignore`). O `.env.example` lista as variáveis com
valores vazios; os valores reais ficam num **gerenciador de senhas** e são copiados para o `.env`
local ou injetados pelo sistema de deploy.

| Variável | Para quê |
|---|---|
| `CALM_DISCOGS_TOKEN` | Token pessoal do Discogs (busca de discos, wishlist, sync). Opcional; também configurável pela UI (o da UI tem precedência). |
| `CALM_APIFY_TOKEN` | Token do Apify (fotos de perfil do Instagram). Opcional; também configurável pela UI (o da UI tem precedência). |
| `CALM_IMAGE_ALLOWED_HOSTS` | Imagens são baixadas de qualquer site público. Para baixar de um host da sua própria rede (um NAS, por exemplo), liste-o aqui, separado por vírgulas. |
| `CALM_SPOTIFY_CLIENT_ID` / `CALM_SPOTIFY_CLIENT_SECRET` | Credenciais de um app do Spotify (procura os discos e mostra o player). Opcionais; também configuráveis pela UI (a da UI tem precedência). |
| `CALM_PORT` | Porta do host onde o `docker compose` publica o web (padrão `8088`). |

Tokens salvos pela UI ficam na tabela `settings` do SQLite — trate backups do banco como sensíveis.
A API nunca devolve o valor de um token, só se ele está configurado.

## Banco de dados

Por padrão o CALM usa **SQLite**, sem nada a configurar. Para usar **PostgreSQL 16 ou mais novo**, defina
`CALM_DATABASE_URL=postgres://usuario:senha@servidor:5432/calm` (o banco precisa existir e o usuário ser o
dono dele). Faça backup do banco (`pg_dump`) e das imagens.

Para levar os dados do SQLite para um PostgreSQL vazio, pare a aplicação e rode:

```bash
docker compose run --rm -e CALM_DATABASE_URL=postgres://... api copy-to-postgres
```

A cópia é feita numa única transação, confere a contagem de cada tabela e não altera o SQLite.

## Imagens em S3

Por padrão as imagens ficam em `<diretório de dados>/media`. Para usar um bucket compatível com S3
(Garage, MinIO, AWS), defina `CALM_S3_ENDPOINT`, `CALM_S3_ACCESS_KEY_ID`, `CALM_S3_SECRET_ACCESS_KEY` e,
se precisar, `CALM_S3_BUCKET` (padrão `calm`) e `CALM_S3_REGION`. O bucket precisa existir. O navegador
continua buscando as imagens na API, então o bucket não precisa ser exposto.

Para enviar as imagens que já existem no disco (nada é apagado; pode repetir):

```bash
docker compose run --rm api copy-to-s3   # com as variáveis CALM_S3_* definidas
```

## Desenvolvimento

```bash
just local       # sobe a stack Docker (nginx + api) em http://localhost:8088 — testes locais só via Docker
just local-seed  # opcional: copia ./data para o volume Docker antes
just local-postgres # a mesma stack usando PostgreSQL
just test-postgres  # testes da API contra PostgreSQL, em containers
just local-s3       # PostgreSQL + imagens num bucket Garage, como no cluster
just test-s3        # testes das imagens contra um Garage descartável
just test        # go test -race -cover
just lint        # go vet + golangci-lint + oxlint + tsc
just scan        # gitleaks, trivy fs, govulncheck, npm audit (pula ferramentas ausentes)
just scan-images # build das duas imagens + trivy image
```

Requisitos: Go (versão do `go.mod`), Node 24, `just`, Docker. Opcionais: `golangci-lint`
(senão roda via Docker), `gitleaks`, `trivy`.

## Estrutura

- `api/` — REST (chi), SQLite (modernc, sem CGO). Schemas das coleções em `internal/collections`
  (alimentam validação, formulários, import/export e dashboards).
- `web/` — React + Vite + Tailwind + Recharts; tema próprio por coleção. Config do nginx em `web/nginx/`.
- `cli/` — `calm collections|list|get|add|edit|rm|stats|import|export|image|options`.

### Imagens dos itens

Cada item aceita `image_url` (remota, ex.: Discogs) ou upload. `calm image cache <coleção>`
(ou o botão "Salvar no servidor") baixa as remotas para o volume local, com thumbnails.

### Listas e cadastros

Nenhum valor de lista fica no código: países, gêneros, formatos, tags, tipos, editoras, universos,
marcas, categorias, lojas, selos, autores e artistas ficam **no banco**. Uma instalação nova começa
com as listas vazias; ao subir, a API preenche as listas com os valores que os itens já usam, e cada
item salvo/importado registra os valores novos.

- Gerencie pela aba **Listas** de cada coleção (adicionar, renomear — os itens são atualizados —
  e remover valores sem uso) ou pelas abas de lojas/selos/autores/artistas.
- Campos *estritos* (gêneros dos discos, tags de livros/HQs) só aceitam valores cadastrados.
- Carga em lote a partir de um JSON (idempotente: só adiciona o que falta):

```bash
./bin/calm options export --out listas.json   # todas as listas + cadastros
./bin/calm options import listas.json         # pode repetir sem duplicar
./bin/calm options list vinyl genres
```

Também em **Configurações → Importar e exportar → Listas e cadastros**. Formato:

```json
{
  "version": 1,
  "options": { "vinyl": { "genres": ["Rock", "Jazz"] }, "book": { "publisher": ["Uma Editora"] } },
  "stores":  [{ "name": "Uma Loja", "kind": "loja" }],
  "labels":  [{ "name": "Um Selo", "country": "Brasil" }],
  "authors": [{ "name": "Uma Autora" }],
  "artists": [{ "name": "Uma Banda" }]
}
```

### Import / Export

`.xlsx`, `.csv` e `.json`. O cabeçalho é detectado automaticamente (planilhas com colunas repetidas
viram listas). Itens já existentes (mesmo título + autor/artista/marca) são ignorados.
Use `--dry-run` na CLI ou "Pré-visualizar" na UI.

## CI/CD

| Workflow | Quando | O que faz |
|---|---|---|
| `ci.yml` | PR e push na `main` | golangci-lint, `go vet`, `go test -race -cover`, govulncheck; web: `npm ci`, oxlint, `tsc`, build, `npm audit`; hadolint; actionlint; gitleaks (histórico completo); Trivy fs (vuln/misconfig/secret, SARIF); dependency review (PR); build das duas imagens sem push + Trivy image |
| `codeql.yml` | PR, push na `main`, semanal | CodeQL para Go, JavaScript/TypeScript e Actions |
| `release.yml` | tag `v*` | valida a tag (semver, commit na `main`), Trivy como gate, build multi-arch e push no GHCR, SBOM + proveniência, assinatura cosign keyless, attestation, GitHub Release (workflow compartilhado do [github-pipelines](https://github.com/frankjuniorr/github-pipelines): resumo por IA + commits) |
| `scan-images.yml` | semanal | Trivy nas imagens `latest` publicadas |

Todas as actions estão fixadas por SHA de commit, com `permissions` mínimas por job.
A pipeline usa o `GITHUB_TOKEN`; o único secret é o `OPENROUTER_API_KEY`, opcional, para o resumo do release. Renovate atualiza Go,
npm, imagens base e actions semanalmente (agrupado).

## Release

```bash
just release 1.2.3
```

Exige semver e árvore limpa; muda para a `main` e sincroniza. Atualiza o `CHANGELOG.md`, commita, cria a
tag anotada `v1.2.3` e faz push; o workflow `release.yml` publica `calm-api` e `calm-web` com as tags `1.2.3`,
`1.2` e `latest`. Pré-releases (`1.3.0-rc.1`) não movem `latest`.

Verificar uma imagem (releases até a `v0.4.0` foram assinados pelo `release.yml` do próprio calm; neles,
use `--certificate-identity-regexp 'https://github.com/frankjuniorr/calm/.github/workflows/release.yml@refs/tags/v.*'`
e omita `--signer-workflow`):

```bash
cosign verify ghcr.io/frankjuniorr/calm-web:1.2.3 \
  --certificate-identity-regexp '^https://github\.com/frankjuniorr/github-pipelines/\.github/workflows/docker-publish\.yml@' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository frankjuniorr/calm
gh attestation verify oci://ghcr.io/frankjuniorr/calm-web:1.2.3 --repo frankjuniorr/calm \
  --signer-workflow frankjuniorr/github-pipelines/.github/workflows/docker-publish.yml
```

## Segurança

- Sem autenticação: use só em LAN/VPN, atrás de um reverse proxy (idealmente com auth na frente).
- Containers não-root, compatíveis com `read_only` + `cap_drop: [ALL]` + `no-new-privileges`.
- Para reportar vulnerabilidades: [SECURITY.md](SECURITY.md).

## Licença

[MIT](LICENSE) © 2026 Frank Junior
