#!/usr/bin/env bash
# Start the project's MongoDB (Linux) with its data in runtime/mongo/data-linux, bound to localhost.
#   scripts/start-mongo.sh            in the foreground (Ctrl+C stops it)
#   scripts/start-mongo.sh --fork     in the background (log: runtime/mongo/mongod-linux.log)
#   PORT=27018 scripts/start-mongo.sh
# Uses .tools/linux/mongodb (scripts/setup.sh), else a mongod on PATH. The data folder is separate from
# the Windows bundle's runtime/mongo/data (MongoDB 4.4), so both can share one checkout (e.g. WSL).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PORT:-27017}"
DATA="$ROOT/runtime/mongo/data-linux"
LOG="$ROOT/runtime/mongo/mongod-linux.log"
export PATH="$ROOT/.tools/linux/node/bin:$ROOT/.tools/linux/mongodb/bin:$PATH"
command -v mongod >/dev/null || { echo "mongod not found: run scripts/setup.sh or install MongoDB" >&2; exit 1; }
mkdir -p "$DATA"
node "$ROOT/server/src/warmup.js" || { echo "runtime warmup failed (see above)" >&2; exit 1; }
if [ "${1:-}" = "--fork" ]; then
  exec mongod --dbpath "$DATA" --port "$PORT" --bind_ip 127.0.0.1 --logpath "$LOG" --logappend --fork
fi
exec mongod --dbpath "$DATA" --port "$PORT" --bind_ip 127.0.0.1 --logpath "$LOG" --logappend
