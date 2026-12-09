#!/bin/sh
# Renders the server block from env vars and starts nginx in the foreground.
set -eu
mkdir -p /tmp/nginx/conf.d
# shellcheck disable=SC2016 # literal variable names for envsubst's allow-list
envsubst '${CALM_API_UPSTREAM} ${NGINX_RESOLVER}' \
  < /etc/nginx/templates/default.conf.template \
  > /tmp/nginx/conf.d/default.conf
exec nginx -g 'daemon off;'
