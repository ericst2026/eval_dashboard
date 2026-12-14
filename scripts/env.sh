# Source in a Linux shell to use the project's portable Node 22 and MongoDB 8.0:
#   source scripts/env.sh
_EVD_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$_EVD_ROOT/.tools/linux/node/bin:$_EVD_ROOT/.tools/linux/mongodb/bin:$PATH"
echo "node $(node --version 2>/dev/null || echo missing), $(mongod --version 2>/dev/null | head -1 || echo 'mongod missing')"
unset _EVD_ROOT
