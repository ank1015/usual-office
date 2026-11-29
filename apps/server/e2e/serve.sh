#!/bin/sh
# The Worker for the browser tests, on the port given: `wrangler dev` on the built app
# (../web/dist), with a local D1 database made afresh by the migrations, and the test hook that
# returns codes instead of sending them.
set -eu
cd "$(dirname "$0")/.."
port=$1
# A database per port, so that checkouts testing at once (PREVIEW_PORT) do not share one.
state=.wrangler/e2e-$port
rm -rf "$state"
wrangler d1 migrations apply DB --local --persist-to "$state" >/dev/null
exec wrangler dev --port "$port" --persist-to "$state" --var DEV_CODES:on \
  --show-interactive-dev-session=false
