#!/usr/bin/env bash
# Docker images used by eval_dashboard: download them, or move them to a machine without internet.
#
#   scripts/docker-images.sh pull [--gpu]          download the base images (+ vLLM with --gpu)
#   scripts/docker-images.sh save <file.tar> [--gpu]  write the built app image + base images into one tar
#   scripts/docker-images.sh load <file.tar>       load such a tar on the offline machine
#   scripts/docker-images.sh list [--gpu]          print the image names
#
# The app image itself (eval-dashboard:latest) is built locally: docker compose build
set -euo pipefail

BASE_IMAGES=(
  "docker/dockerfile:1.7"          # Dockerfile syntax frontend (BuildKit)
  "node:22-bookworm-slim"          # build stages: web UI, server dependencies, node binary
  "python:3.12-slim-bookworm"      # runtime stage: Python 3.12 for evalkit + lm_eval
  "mongo:8.0"                      # database service
)
GPU_IMAGES=("vllm/vllm-openai:${VLLM_IMAGE_TAG:-v0.34.0}")   # optional profile "gpu"
APP_IMAGE="eval-dashboard:latest"

cmd="${1:-}"; shift || true
gpu=0; args=()
for a in "$@"; do if [ "$a" = "--gpu" ]; then gpu=1; else args+=("$a"); fi; done
images=("${BASE_IMAGES[@]}"); [ "$gpu" = 1 ] && images+=("${GPU_IMAGES[@]}")

case "$cmd" in
  list)
    printf '%s\n' "${images[@]}" ;;
  pull)
    for i in "${images[@]}"; do echo "== $i"; docker pull "$i"; done
    docker images --format '{{.Repository}}:{{.Tag}}  {{.Size}}' | grep -E "^(docker/dockerfile|node|python|mongo|vllm/vllm-openai|eval-dashboard):" || true ;;
  save)
    out="${args[0]:?usage: save <file.tar> [--gpu]}"
    docker image inspect "$APP_IMAGE" >/dev/null 2>&1 || { echo "build $APP_IMAGE first: docker compose build" >&2; exit 1; }
    # the build-only images are not needed to run the stack, only to rebuild it
    docker save -o "$out" "$APP_IMAGE" "${images[@]}"
    ls -lh "$out" ;;
  load)
    docker load -i "${args[0]:?usage: load <file.tar>}" ;;
  *)
    sed -n '2,9p' "$0"; exit 2 ;;
esac
