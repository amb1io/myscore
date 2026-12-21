#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/models/ort"
# Keep oversized ONNX Runtime WASM out of Workers Assets (25 MiB limit).
find "$ROOT/dist/assets" -name 'ort-wasm*.wasm' -o -name 'ort-wasm*.mjs' | while read -r file; do
  cp "$file" "$ROOT/models/ort/$(basename "$file")"
  rm -f "$file"
done
# Also stage the hashed copies that the runtime requests by original name if present.
ORT_DIST=$(find "$ROOT/node_modules" -path '*onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm' | head -1)
if [[ -n "$ORT_DIST" ]]; then
  DIR=$(dirname "$ORT_DIST")
  cp "$DIR"/ort-wasm*.wasm "$ROOT/models/ort/" 2>/dev/null || true
  cp "$DIR"/ort-wasm*.mjs "$ROOT/models/ort/" 2>/dev/null || true
fi
ls -lh "$ROOT/models/ort"
