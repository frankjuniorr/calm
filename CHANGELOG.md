# Changelog

## 0.6.0 - 2026-12-24

### Features

- **vinyl:** register the arrival of a record with undo (4879c92)
- **web:** add the About page (272b484)
- **web:** add the presentation mode of each collection (69f8ea8)
- **vinyl:** add the Now Playing screen (d1cf77c)

### Bug fixes

- **security:** patch busybox and golang.org/x/net vulnerabilities (e646ead)
- **security:** refuse private network addresses in image downloads (2110c3a)
- **api:** remove the temporary file left by large imports (e7ff2a1)
- **web:** fit every screen on phones and tablets (8032ccf)
- **web:** accept only known collections in the presentation route (b13ffc5)

### Build and CI

- deploy each release to the cluster through the homelab chart (e13cebb)

## 0.5.0 - 2026-12-13

### Features

- **api:** support PostgreSQL besides SQLite (3a9086e)
- **api:** store pictures in an S3 bucket (3829762)

### Bug fixes

- **api:** validate picture paths and update klauspost/compress (b8728ad)

### Documentation

- document the database options (f05ae06)
- document the S3 picture storage (0c79a88)

### Build and CI

- **release:** use the shared release workflow (#13) (3637154)
- use the shared lint and security workflows (#14) (2e5eb6c)
- build and publish images with the shared docker-publish workflow (#15) (388e68c)

### Chores

- run and test the PostgreSQL stack (c9286a0)
- run and test the pictures on Garage (6828897)
- drop go.work.sum committed by mistake (1b447ad)

## 0.4.0 - 2026-12-12

### Features

- **book:** add book boxes and the redesigned book pages (95d8911)
- **web:** open a dialog with the items when clicking a chart bar (902c1b1)
- **web:** number the ranked bar lists (01, 02…) (579277c)
- **just:** make `just release` run the whole release flow (41eee5c)

### Bug fixes

- **book:** address CodeQL alerts in boxes and photo preview (f4a3e28)
- **web:** escape markup characters in the photo preview URL (b9855ce)

### Chores

- local tests only through Docker (ce02dd2)

## 0.3.0 - 2026-12-11

### Features

- **api:** add versioned database migrations (0634fa4)
- **book:** show real spine photos on the shelf (6ed4bd0)

### Bug fixes

- **spotify:** respect Retry-After and stop calling while blocked (938454c)

### Build and CI

- replace Dependabot with Renovate (f67459b)
- **deps:** bump Go from 1.27.4 to 1.27.5 (570a36d)

## 0.2.0 - 2026-12-10

### Features

- add dev-sync and dev-clean recipes (6db5970)
- **web:** add keyboard shortcuts, themed dropdowns and registry photos (ca71da1)
- add optional Spotify integration for vinyl records (18dba40)
- **web:** remove the redundant home item from the top navigation (283361b)
- **web:** show the latest books and comics on the home page (84c9590)

### Bug fixes

- **api:** satisfy golangci-lint in the Spotify integration (1fb051b)

### Refactoring

- rename the "Ajustes" screen to "Configurações" (358c362)

### Build and CI

- **docker:** Bump node (#1) (20d24ba)

## 0.1.0 - 2026-12-09

### Features

- initial public release of CALM (f566eff)

