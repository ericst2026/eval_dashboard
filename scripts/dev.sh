#!/usr/bin/env bash
# Development on Linux: MongoDB (background, if needed), the API server in watch mode and the Vite dev
# server with hot reload.  API http://localhost:4000  -  UI http://localhost:5173.  Ctrl+C stops both.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$ROOT/.tools/linux/node/bin:$ROOT/.tools/linux/mongodb/bin:$PATH"
port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
if ! port_open 27017; then
  "$ROOT/scripts/start-mongo.sh" --fork
  for _ in $(seq 1 30); do port_open 27017 && break; sleep 1; done
fi
trap 'kill 0' EXIT INT TERM
npm --prefix "$ROOT/server" run dev &
npm --prefix "$ROOT/client" run dev &
echo "API http://localhost:4000  -  UI http://localhost:5173"
wait
