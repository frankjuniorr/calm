# Security Policy

## Supported versions

Only the latest release (and the `latest` image tags) receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private vulnerability reporting instead:
**Security → Report a vulnerability** on this repository
(<https://github.com/frankjuniorr/calm/security/advisories/new>).

Include, if possible:

- affected component (`calm-api`, `calm-web`, CLI) and version/image digest;
- steps to reproduce or a proof of concept;
- impact you observed or expect.

You should get an acknowledgement within a few days. Fixes are released as a new
tag; the advisory is published once a fixed image is available.

## Scope and known limitations

CALM is designed for a **trusted network** (LAN / VPN) behind a reverse proxy.
It has **no built-in authentication**: anyone who can reach the web UI can read and
change the catalog and replace the integration tokens (stored tokens are never
returned by the API). Do not expose it
to the internet without an authenticating proxy in front of it. Reports that only
restate this limitation are out of scope.

## Supply chain

- Images are built in GitHub Actions only, from a tagged commit on `main`.
- Each image is scanned with Trivy before publishing, signed with cosign (keyless) and
  ships an SBOM and SLSA build provenance.
- The pipeline uses only the ephemeral `GITHUB_TOKEN`; no long-lived secrets.

Verify an image:

```sh
cosign verify ghcr.io/frankjuniorr/calm-web:<version> \
  --certificate-identity-regexp 'https://github.com/frankjuniorr/calm/.github/workflows/release.yml@refs/tags/v.*' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/frankjuniorr/calm-web:<version> --repo frankjuniorr/calm
```
