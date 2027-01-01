#!/usr/bin/env bash
# Downloads ONNX Runtime and the MoveNet pose model into vendor/, checking both.
set -euo pipefail
cd "$(dirname "$0")"
ORT=1.32.0
mkdir -p vendor/onnxruntime
get() { # url file sha256
  # Also when an older version is there.
  echo "$3  $2" | sha256sum -c --status 2>/dev/null || curl -fsSL -o "$2" "$1"
  echo "$3  $2" | sha256sum -c --quiet
}
get "https://github.com/microsoft/onnxruntime/releases/download/v$ORT/onnxruntime-linux-x64-$ORT.tgz" \
  vendor/onnxruntime.tgz bb169b7e374731730d2ae406fb39de7be4b315f413a9132efe896261c31bb503
get "https://raw.githubusercontent.com/Kazuhito00/MoveNet-Python-Example/main/onnx/movenet_singlepose_lightning_4.onnx" \
  vendor/movenet.onnx 402dadf6a184171f293bc2ef4edf2f96c4b3e0ed6d3b5890198d036a3087b623
tar xzf vendor/onnxruntime.tgz -C vendor/onnxruntime --strip-components=1
echo "Ready. Next: cargo build --release"
