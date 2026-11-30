#!/bin/sh
# Picks the gateway layout at start-up: PPX_GATEWAY_MODE=production or staging.
set -eu
mode="${PPX_GATEWAY_MODE:-production}"
src="/etc/nginx/ppx/$mode.conf"
[ -f "$src" ] || { echo "PPX_GATEWAY_MODE must be production or staging (got $mode)" >&2; exit 1; }
cp "$src" /etc/nginx/conf.d/default.conf
cp /etc/nginx/ppx/common.inc /etc/nginx/conf.d/ppx-common.inc
echo "ppx gateway: $mode layout"
