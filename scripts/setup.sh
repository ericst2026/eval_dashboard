#!/usr/bin/env bash
# One-time setup on Linux (Ubuntu 20.04 / 22.04 / 24.04, x86_64): download portable Node 22 and
# MongoDB 8.0 into .tools/linux/ (checksums verified; taken from .tools/dist when present = offline),
# install the npm packages (from .tools/npm-cache when present), build the UI, create
# .env and prepare runtime/. Safe to run again. Needs: bash, curl, tar, xz-utils, sha256sum.
#
#   scripts/setup.sh              full setup
#   scripts/setup.sh --no-client  skip "npm install + build" of the web UI (use the existing client/dist)
#   scripts/setup.sh --no-npm     only the tools and .env (no npm at all)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="$ROOT/.tools/linux"
NODE_VERSION="v22.23.5"
MONGO_VERSION="8.0.17"
DO_NPM=1; DO_CLIENT=1
for a in "$@"; do
  case "$a" in
    --no-npm) DO_NPM=0; DO_CLIENT=0 ;;
    --no-client) DO_CLIENT=0 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done

[ "$(uname -s)" = "Linux" ] || { echo "this script is for Linux; on Windows use scripts\\setup.ps1" >&2; exit 1; }
[ "$(uname -m)" = "x86_64" ] || { echo "only x86_64 is scripted; install Node 22 and MongoDB 8 yourself (see docs)" >&2; exit 1; }
for c in tar sha256sum xz; do command -v "$c" >/dev/null || { echo "missing '$c' (sudo apt install tar coreutils xz-utils)" >&2; exit 1; }; done

# MongoDB build for this Ubuntu release (MongoDB 4.4 of the Windows bundle no longer runs on current Ubuntu)
DISTRO="ubuntu2404"
if [ -r /etc/os-release ]; then
  . /etc/os-release
  case "${VERSION_ID:-}" in
    20.04) DISTRO="ubuntu2004" ;;
    22.04) DISTRO="ubuntu2204" ;;
    24.04|*) DISTRO="ubuntu2404" ;;
  esac
  [ "${ID:-}" = "ubuntu" ] || echo "note: ${PRETTY_NAME:-this distribution} is not Ubuntu; trying the $DISTRO MongoDB build" >&2
fi
mkdir -p "$TOOLS"

verify() { # file expected-sha256
  local got; got="$(sha256sum "$1" | cut -d' ' -f1)"
  [ "$got" = "$2" ] || { echo "checksum mismatch for $1" >&2; rm -f "$1"; exit 1; }
}

# fetch <file> <url> <sha256-url> <sha-extract-cmd>: use .tools/dist/<file> (offline kit, checksum
# in <file>.sha256) when present, else download it and verify the published checksum
DIST="$ROOT/.tools/dist"
fetch() {
  local f="$1" url="$2" shaurl="$3" pick="$4"
  if [ -f "$DIST/$f" ] && [ -f "$DIST/$f.sha256" ]; then
    echo "using $DIST/$f (offline kit)"
    cp "$DIST/$f" "$TOOLS/$f"
    verify "$TOOLS/$f" "$(cut -d' ' -f1 "$DIST/$f.sha256")"
  else
    command -v curl >/dev/null || { echo "missing '$f' in .tools/dist and no curl to download it" >&2; exit 1; }
    echo "downloading $f"
    curl -fsSL "$url" -o "$TOOLS/$f"
    verify "$TOOLS/$f" "$(curl -fsSL "$shaurl" | eval "$pick")"
  fi
}

if [ ! -x "$TOOLS/node/bin/node" ]; then
  f="node-$NODE_VERSION-linux-x64.tar.xz"
  fetch "$f" "https://nodejs.org/dist/$NODE_VERSION/$f" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" "awk -v f=$f '\$2 == f {print \$1}'"
  tar --no-same-owner -xJf "$TOOLS/$f" -C "$TOOLS" && rm -f "$TOOLS/$f"
  mv "$TOOLS/node-$NODE_VERSION-linux-x64" "$TOOLS/node"
fi
if [ ! -x "$TOOLS/mongodb/bin/mongod" ]; then
  f="mongodb-linux-x86_64-$DISTRO-$MONGO_VERSION.tgz"
  fetch "$f" "https://fastdl.mongodb.org/linux/$f" "https://fastdl.mongodb.org/linux/$f.sha256" "cut -d' ' -f1"
  tar --no-same-owner -xzf "$TOOLS/$f" -C "$TOOLS" && rm -f "$TOOLS/$f"
  mv "$TOOLS/mongodb-linux-x86_64-$DISTRO-$MONGO_VERSION" "$TOOLS/mongodb"
fi
export PATH="$TOOLS/node/bin:$TOOLS/mongodb/bin:$PATH"

# npm packages: from the offline cache (.tools/npm-cache, filled by scripts/offline-npm-cache.mjs) when it exists
NPM_ARGS=(--no-audit --no-fund)
if [ -d "$ROOT/.tools/npm-cache/_cacache" ]; then NPM_ARGS+=(--offline --cache "$ROOT/.tools/npm-cache"); echo "npm: offline cache .tools/npm-cache"; fi
if [ "$DO_NPM" = 1 ]; then
  (cd "$ROOT/server" && npm ci "${NPM_ARGS[@]}")
  if [ "$DO_CLIENT" = 1 ]; then
    (cd "$ROOT/client" && npm ci "${NPM_ARGS[@]}")
    npm --prefix "$ROOT/client" run build
  fi
fi

if [ ! -f "$ROOT/.env" ]; then
  # Linux defaults: python3, eval_project next to eval_dashboard
  sed -e "s#^EVAL_PROJECT=.*#EVAL_PROJECT=$(dirname "$ROOT")/eval_project#" \
      -e "s#^IMPORT_JOB_DIRS=.*#IMPORT_JOB_DIRS=$(dirname "$ROOT")/eval_project/outputs/jobs#" \
      -e "s#^PYTHON=.*#PYTHON=python3#" "$ROOT/.env.example" > "$ROOT/.env"
  echo "created .env - check EVAL_PROJECT and PYTHON (the python that has evalkit's requirements)"
fi
node "$ROOT/server/src/warmup.js"
echo "done: node $(node --version), $(mongod --version | head -1)"
echo "next: scripts/start.sh   (or scripts/dev.sh for development)"
