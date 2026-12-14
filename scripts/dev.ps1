# Start MongoDB (if not running), the API server (watch mode) and the Vite dev server.
$root = Split-Path -Parent $PSScriptRoot
$env:Path = "$root\.tools\node;$root\.tools\mongodb\bin;" + $env:Path
if (-not (Get-NetTCPConnection -LocalPort 27017 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process powershell -ArgumentList "-NoExit", "-File", "$root\scripts\start-mongo.ps1" -WindowStyle Minimized
}
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:Path='$env:Path'; npm --prefix '$root\server' run dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$env:Path='$env:Path'; npm --prefix '$root\client' run dev"
Write-Host "API http://localhost:4000  -  UI http://localhost:5173"
