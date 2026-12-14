# Start the bundled MongoDB 4.4 with its data inside runtime/mongo (localhost only).
param([int]$Port = 27017)
$root = Split-Path -Parent $PSScriptRoot
$data = Join-Path $root "runtime\mongo\data"
$log = Join-Path $root "runtime\mongo\mongod.log"
# Prepare runtime/ (folders, write check, leftovers) before mongod uses it.
& "$root\.tools\node\node.exe" "$root\server\src\warmup.js"
if ($LASTEXITCODE -ne 0) { throw "runtime warmup failed (see above)" }
& "$root\.tools\mongodb\bin\mongod.exe" --dbpath $data --port $Port --bind_ip 127.0.0.1 --logpath $log --logappend
