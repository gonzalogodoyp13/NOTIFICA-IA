#!/usr/bin/env bash
set -euo pipefail

status_file=$(mktemp)
trap 'rm -f "$status_file"' EXIT

# Prisma 5 exits 1 when the database is simply behind. Drift and failed
# migrations must still stop the release before any writes.
if ! npx prisma migrate status | tee "$status_file"; then
  grep -Eq '^Following migrations? have not yet been applied:' "$status_file" || exit 1
fi
npx prisma migrate deploy
npx prisma generate
