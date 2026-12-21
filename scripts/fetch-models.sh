#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/models"
mkdir -p "$DEST/homr-rs" "$DEST/homr-web"

fetch() {
  local url="$1"
  local out="$2"
  if [[ -f "$out" ]]; then
    echo "have $out"
    return
  fi
  echo "get $url"
  curl -fL --retry 4 --retry-delay 2 -o "$out" "$url"
}

# GitHub release assets are zip archives that contain the .onnx file.
fetch_zip_onnx() {
  local zip_url="$1"
  local out="$2"
  if [[ -f "$out" ]]; then
    echo "have $out"
    return
  fi
  local tmp
  tmp="$(mktemp -d)"
  echo "get $zip_url"
  curl -fL --retry 4 --retry-delay 2 -o "$tmp/model.zip" "$zip_url"
  unzip -o -q "$tmp/model.zip" -d "$tmp"
  local found
  found="$(find "$tmp" -name '*.onnx' | head -1)"
  if [[ -z "$found" ]]; then
    echo "no onnx in $zip_url" >&2
    rm -rf "$tmp"
    exit 1
  fi
  mkdir -p "$(dirname "$out")"
  mv "$found" "$out"
  rm -rf "$tmp"
}

HF="https://huggingface.co/hyperraccoon/homr-web/resolve/main"
GH="https://github.com/liebharc/homr/releases/download/onnx_checkpoints"

# homr-rs / homr 1.0 models
fetch "$HF/segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx" "$DEST/homr-rs/segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx" \
  || fetch_zip_onnx "$GH/segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.zip" "$DEST/homr-rs/segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx"
fetch "$HF/encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx" "$DEST/homr-rs/encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx" \
  || fetch_zip_onnx "$GH/encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.zip" "$DEST/homr-rs/encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx"
fetch "$HF/decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx" "$DEST/homr-rs/decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx" \
  || fetch_zip_onnx "$GH/decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.zip" "$DEST/homr-rs/decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx"
fetch "$HF/staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx" "$DEST/homr-rs/staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx" \
  || fetch_zip_onnx "$GH/staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.zip" "$DEST/homr-rs/staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx"
fetch "$HF/staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx" "$DEST/homr-rs/staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx" \
  || fetch_zip_onnx "$GH/staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.zip" "$DEST/homr-rs/staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx"

# homr-web 0.6.3 layout: sha256/filename
fetch_web() {
  local sha="$1"
  local name="$2"
  local zip_name="$3"
  mkdir -p "$DEST/homr-web/$sha"
  fetch_zip_onnx "$GH/$zip_name" "$DEST/homr-web/$sha/$name"
  local actual
  actual="$(sha256sum "$DEST/homr-web/$sha/$name" | awk '{print $1}')"
  if [[ "$actual" != "$sha" ]]; then
    echo "hash mismatch for $name: $actual != $sha" >&2
    exit 1
  fi
}

fetch_web "60f495496cb41473c0521d0811d8f44b9d5cff892d287974a8aebb3eaee2fa83" "segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f_fp16.onnx" "segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f_fp16.zip"
fetch_web "9db62d5a6a13c8df2df321af3bcf72c7f81a95d4f876d4f0c202b28f8658087e" "encoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903_fp16.onnx" "encoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903_fp16.zip"
fetch_web "6ed36640db4ef5d223098b6d5efe4eda97c66b24a2c72faab8a018c749003a8d" "segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.onnx" "segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.zip"
fetch_web "4c16df852b3789f2676b0d49f0545dab0740e4005f7b472c5252add642f5d5eb" "encoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903.onnx" "encoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903.zip"
fetch_web "3e10fd5ae52d0b86792721922fcd954c283a7ed365de7446425bdabe38f3e57d" "decoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903.onnx" "decoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903.zip"

echo "Models downloaded under $DEST"
ls -lh "$DEST/homr-rs" || true
