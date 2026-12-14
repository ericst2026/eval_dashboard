#!/usr/bin/env bash
# Run the dashboard on Linux: MongoDB (background, if not already listening) + the API server, which
# also serves the built UI and the docs.  ->  http://localhost:4000   (PORT in .env changes it)
# Stop with Ctrl+C (MongoDB keeps running; stop it with scripts/stop-mongo.sh).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$ROOT/.tools/linux/node/bin:$ROOT/.tools/linux/mongodb/bin:$PATH"
command -v node >/dev/null || { echo "node not found: run scripts/setup.sh" >&2; exit 1; }
[ -f "$ROOT/client/dist/index.html" ] || echo "warning: client/dist is missing - build the UI: npm --prefix client install && npm --prefix client run build" >&2

port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
MONGO_PORT="${MONGO_PORT:-27017}"
if ! port_open "$MONGO_PORT"; then
  PORT="$MONGO_PORT" "$ROOT/scripts/start-mongo.sh" --fork
  for _ in $(seq 1 30); do port_open "$MONGO_PORT" && break; sleep 1; done
fi
cd "$ROOT/server"
exec node src/index.js
