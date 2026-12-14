# One-time setup: download portable Node 22 + MongoDB 4.4 into .tools/ (checksums verified),
# then install the npm packages of server/ and client/. Safe to run again.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root ".tools"
$nodeVersion = "v22.23.5"
$mongoVersion = "4.4.32"
New-Item -ItemType Directory -Force $tools | Out-Null

function Get-Verified($url, $file, $expected) {
    Invoke-WebRequest $url -OutFile $file
    $hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $expected.ToLower()) { throw "checksum mismatch for $file" }
}

if (-not (Test-Path "$tools\node\node.exe")) {
    $zip = "$tools\node.zip"
    $sums = (Invoke-WebRequest "https://nodejs.org/dist/$nodeVersion/SHASUMS256.txt").Content
    $expected = ($sums -split "`n" | Where-Object { $_ -match "node-$nodeVersion-win-x64.zip" }).Split(" ")[0]
    Get-Verified "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip" $zip $expected
    Expand-Archive $zip $tools; Rename-Item "$tools\node-$nodeVersion-win-x64" "node"; Remove-Item $zip
}
if (-not (Test-Path "$tools\mongodb\bin\mongod.exe")) {
    $zip = "$tools\mongodb.zip"
    $base = "https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-$mongoVersion.zip"
    $expected = ((Invoke-WebRequest "$base.sha256").Content -split " ")[0]
    Get-Verified $base $zip $expected
    Expand-Archive $zip $tools; Rename-Item "$tools\mongodb-win32-x86_64-windows-$mongoVersion" "mongodb"; Remove-Item $zip
}
$env:Path = "$tools\node;$tools\mongodb\bin;" + $env:Path
npm --prefix "$root\server" install
npm --prefix "$root\client" install
if (-not (Test-Path "$root\.env")) { Copy-Item "$root\.env.example" "$root\.env" }
node "$root\server\src\warmup.js"
Write-Host "done: node $(node --version); next: scripts\start-mongo.ps1 and scripts\dev.ps1"
