# Dot-source in a PowerShell window to use the project's portable Node 22 and MongoDB 4.4:
#   . .\scripts\env.ps1
$root = Split-Path -Parent $PSScriptRoot
$env:Path = "$root\.tools\node;$root\.tools\mongodb\bin;" + $env:Path
Write-Host "node $(node --version), mongod $((mongod --version | Select-Object -First 1))"
