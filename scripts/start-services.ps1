# Start every eval_dashboard service in the background (they keep running after the terminal closes).
#   powershell -ExecutionPolicy Bypass -File scripts\start-services.ps1            # MongoDB + server on Windows, then the Docker stack
#   powershell -ExecutionPolicy Bypass -File scripts\start-services.ps1 -NoDocker  # Windows only
# Windows: runtime warmup, MongoDB 4.4 on 27017 (data runtime\mongo\data, log runtime\mongo\mongod.log), dashboard on PORT
# (default 4000) under its supervisor (server\src\supervisor.js: starts the server again after a crash; log
# runtime\logs\server.log, kept across restarts). Docker: docker compose up -d with .env.docker.
# MongoDB and the supervisor are created through WMI, outside the process tree of whoever runs this script:
# closing that terminal, editor or remote session does not stop them (a child process would be ended with it).
# Services already running are left as they are.
param([switch]$NoDocker)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = Join-Path $root '.tools\node\node.exe'
function Invoke-Docker([string[]]$dargs, [int]$seconds = 180) {
  # docker can hang when Docker Desktop freezes: give up after $seconds and say how to recover
  $p = Start-Process -FilePath docker -ArgumentList $dargs -NoNewWindow -PassThru
  $null = $p.Handle   # without this, ExitCode stays empty for processes started with -PassThru
  if (-not $p.WaitForExit($seconds * 1000)) {
    try { $p.Kill() } catch { }
    Write-Host "docker did not answer within $seconds s (Docker Desktop frozen?): run 'docker desktop restart', then this script again"
    return $false
  }
  return ($p.ExitCode -eq 0)
}
function Test-Port([int]$port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }
function Start-Detached([string]$commandLine, [string]$directory) {
  # hidden, and not a child of this shell (Win32_Process.Create): it survives the end of the calling session
  $startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
  $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $commandLine; CurrentDirectory = $directory; ProcessStartupInformation = $startup }
  if ($r.ReturnValue -ne 0) { throw "could not start: $commandLine (Win32_Process.Create returned $($r.ReturnValue))" }
  return $r.ProcessId
}
function Wait-Health([string]$url) {
  for ($i = 0; $i -lt 80; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $url; if ($r.StatusCode -eq 200) { return $r.Content } } catch { }; Start-Sleep -Milliseconds 750 }
  return $null
}

$port = 4000
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) { $m = Select-String -Path $envFile -Pattern '^PORT=(\d+)' | Select-Object -First 1; if ($m) { $port = [int]$m.Matches[0].Groups[1].Value } }

# 1. MongoDB
if (Test-Port 27017) { 'MongoDB (27017): already running' } else {
  & $node (Join-Path $root 'server\src\warmup.js')
  if ($LASTEXITCODE -ne 0) { throw 'runtime warmup failed (see above)' }
  $data = Join-Path $root 'runtime\mongo\data'; $log = Join-Path $root 'runtime\mongo\mongod.log'
  $mongod = Join-Path $root '.tools\mongodb\bin\mongod.exe'
  $null = Start-Detached "`"$mongod`" --dbpath `"$data`" --port 27017 --bind_ip 127.0.0.1 --logpath `"$log`" --logappend" $root
  for ($i = 0; $i -lt 40 -and -not (Test-Port 27017); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Test-Port 27017)) { throw 'MongoDB did not start (see runtime\mongo\mongod.log)' }
  'MongoDB started (27017)'
}

# 2. dashboard server
if (Test-Port $port) { "dashboard (port $port): already running" } else {
  $logs = Join-Path $root 'runtime\logs'; New-Item -ItemType Directory -Force $logs | Out-Null
  $sup = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -match 'src[\\/]supervisor\.js' }
  if (-not $sup) { $null = Start-Detached "`"$node`" src\supervisor.js" (Join-Path $root 'server') }
  $h = Wait-Health "http://localhost:$port/api/health"
  if (-not $h) { throw "dashboard did not answer on port $port (see runtime\logs\server.log)" }
  "dashboard started: http://localhost:$port  $h"
}

# 3. Docker stack
if (-not $NoDocker -and (Get-Command docker -ErrorAction SilentlyContinue)) {
  Push-Location $root
  try {
    $dport = 4001
    if (Test-Path '.env.docker') { $m = Select-String -Path '.env.docker' -Pattern '^DASHBOARD_PORT=(\d+)' | Select-Object -First 1; if ($m) { $dport = [int]$m.Matches[0].Groups[1].Value } }
    $dargs = @('compose'); if (Test-Path '.env.docker') { $dargs += @('--env-file', '.env.docker') }; $dargs += @('up', '-d')
    $ok = Invoke-Docker $dargs
    if ($ok -ne $true) { return }
    $h = Wait-Health "http://localhost:$dport/api/health"
    if ($h) { "Docker dashboard: http://localhost:$dport  $h" } else { "Docker dashboard not answering on port $dport yet - check 'docker compose ps'; if docker hangs: docker desktop restart" }
  } finally { Pop-Location }
}
