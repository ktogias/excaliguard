#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
if ! command -v node >/dev/null; then
  echo "Install Node.js 22 or newer and try again." >&2
  exit 1
fi
exec node scripts/install.cjs "$@"
