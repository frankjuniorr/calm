# syntax=docker/dockerfile:1

# ---- build ----------------------------------------------------------------
# dist/ is platform-independent: always build on the native builder platform
FROM --platform=$BUILDPLATFORM node:26.14.0-alpine3.25@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---- runtime: nginx as non-root (uid 10101), listening on 8080 ------------
# Plain Alpine + its nginx package: same pinned base as the API image and it
# receives Alpine security fixes faster than the nginx.org-based images.
FROM alpine:3.25.0@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc
# busybox: CVE-2026-124747, fixed in the repository before a new base image ships it
# hadolint ignore=DL3018
RUN apk add --no-cache nginx gettext-envsubst \
 && apk add --no-cache --upgrade busybox busybox-binsh ssl_client \
 && adduser -D -H -u 10101 -s /sbin/nologin calmweb \
 && rm -rf /etc/nginx/http.d /var/www
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=0755 nginx/entrypoint.sh /usr/local/bin/calm-web-entrypoint
COPY --from=build /src/dist /usr/share/nginx/html
# CALM_API_UPSTREAM: where /api, /media and /healthz are proxied to.
# NGINX_RESOLVER: DNS used to (re)resolve the upstream; 127.0.0.11 = Docker embedded DNS.
ENV CALM_API_UPSTREAM=http://api:8080 NGINX_RESOLVER=127.0.0.11
USER 10101:10101
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/web-healthz"]
ENTRYPOINT ["calm-web-entrypoint"]
