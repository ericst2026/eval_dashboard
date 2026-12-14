#!/usr/bin/env bash
# Stop the project's MongoDB on Linux (cleanly, so no recovery is needed at the next start).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$ROOT/.tools/linux/mongodb/bin:$PATH"
exec mongod --dbpath "$ROOT/runtime/mongo/data-linux" --shutdown
