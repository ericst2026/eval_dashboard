# Stop every eval_dashboard service cleanly, e.g. before copying the project folder for a backup.
#   powershell -ExecutionPolicy Bypass -File scripts\stop-services.ps1            # Windows server + MongoDB, then the Docker stack
#   powershell -ExecutionPolicy Bypass -File scripts\stop-services.ps1 -NoDocker  # Windows only
# Refuses while an evaluation is running or queued (pass -Force to stop anyway: running evaluations keep running, since
# main.py does not depend on the dashboard, and the dashboard follows them again when it starts; stop them in the
# dashboard first if they must end).
# MongoDB is shut down through its own command, so its data files are consistent for a file copy.
param([switch]$NoDocker, [switch]$Force)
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

# 1. no running or queued evaluations (Windows and Docker databases)
if (-not $Force) {
  foreach ($port in 27017, 27018) {
    if (-not (Test-Port $port)) { continue }
    $js = "require('mongodb').MongoClient.connect('mongodb://127.0.0.1:$port/eval_dashboard',{serverSelectionTimeoutMS:4000}).then(async c=>{const n=await c.db().collection('evaluations').countDocuments({`$or:[{status:'running'},{status:'pending',queued:true}]});console.log(n);await c.close()}).catch(()=>console.log(0))"
    Push-Location (Join-Path $root 'server')
    $busy = [int](& $node -e $js)
    Pop-Location
    if ($busy -gt 0) { throw "port ${port}: $busy evaluation(s) running or queued - wait, or use -Force" }
  }
}

# 2. Windows dashboard server: its supervisor first (it would start the server again), then the process on PORT
foreach ($s in (Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -match 'src[\\/]supervisor\.js' })) {
  Stop-Process -Id $s.ProcessId -Confirm:$false -ErrorAction SilentlyContinue; "dashboard supervisor stopped"
}
Start-Sleep -Milliseconds 500
$port = 4000
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) { $m = Select-String -Path $envFile -Pattern '^PORT=(\d+)' | Select-Object -First 1; if ($m) { $port = [int]$m.Matches[0].Groups[1].Value } }
$c = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($c) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId = $($c.OwningProcess)"
  if ($p.CommandLine -match 'src[\\/]index\.js') { Stop-Process -Id $p.ProcessId -Confirm:$false; "dashboard server stopped (port $port)" }
  else { "port $port is used by another program ($($p.Name)) - left alone" }
} else { "dashboard server: not running" }

# 3. Windows MongoDB: clean shutdown
if (Test-Port 27017) {
  & (Join-Path $root '.tools\mongodb\bin\mongo.exe') --quiet --port 27017 --eval "db.getSiblingDB('admin').shutdownServer()" 2>&1 | Out-Null
  for ($i = 0; $i -lt 40 -and (Test-Port 27017); $i++) { Start-Sleep -Milliseconds 500 }
  if (Test-Port 27017) { throw 'MongoDB did not stop (see runtime\mongo\mongod.log)' } else { 'MongoDB stopped cleanly (27017)' }
} else { 'MongoDB (27017): not running' }

# 4. Docker stack (containers stopped, data and volumes kept)
if (-not $NoDocker -and (Get-Command docker -ErrorAction SilentlyContinue)) {
  Push-Location $root
  try {
    $dargs = @('compose'); if (Test-Path '.env.docker') { $dargs += @('--env-file', '.env.docker') }; $dargs += 'stop'
    $ok = Invoke-Docker $dargs
    if ($ok -eq $true) { 'Docker stack stopped (containers kept; start again with start-services.ps1 or docker compose up -d)' }
  } finally { Pop-Location }
}
'done. Ports 4001 / 27018 may still show as listening: that is Docker Desktop''s relay, with no service behind it.'
