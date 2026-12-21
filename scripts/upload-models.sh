#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [[ ! -d models ]]; then
  echo "models/ missing; run scripts/fetch-models.sh first" >&2
  exit 1
fi
find models -type f | while read -r file; do
  key="${file#models/}"
  echo "upload $key"
  npx wrangler r2 object put "myscore-models/$key" --file "$file" --remote
done
