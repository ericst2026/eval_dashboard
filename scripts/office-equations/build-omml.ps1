# Convert the UnicodeMath formulas of equation spec files into Office Math (OMML) with Microsoft Word,
# and cache the result next to each spec (equations.omml.json), so decks rebuild without Word afterwards.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\office-equations\build-omml.ps1 `
#       docs\lecture\build\equations.json docs\projects-lecture\build\equations.json
#
# Spec format (equations.json): { "<key>": { "lines": [ { "math": "<UnicodeMath>" } | { "text": "..." } ] } }
# Only formulas missing from the cache are converted (-Force converts all again).
#
# Note: on machines where WPS Office registered itself as "Word.Application", COM would start WPS, whose
# BuildUp does nothing. This script therefore starts Microsoft Word's WINWORD.EXE itself and attaches to
# the running instance, and refuses to continue if the attached application is not Microsoft Word.
param([Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$Spec, [switch]$Force)

$ErrorActionPreference = 'Stop'
$script:word = $null
$script:started = $false

function Get-MsWord {
  if ($null -ne $script:word) { return $script:word }
  $exe = @("$env:ProgramFiles\Microsoft Office\root\Office16\WINWORD.EXE", "${env:ProgramFiles(x86)}\Microsoft Office\root\Office16\WINWORD.EXE") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $exe) { throw 'Microsoft Word (WINWORD.EXE) not found' }
  if (-not (Get-Process WINWORD -ErrorAction SilentlyContinue)) {
    Start-Process $exe -ArgumentList '/automation', '-Embedding'
    $script:started = $true
    for ($i = 0; $i -lt 30 -and -not $script:word; $i++) {
      Start-Sleep -Milliseconds 500
      try { $script:word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application') } catch { }
    }
  } else {
    $script:word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
  }
  if (-not $script:word -or $script:word.Name -ne 'Microsoft Word') { throw "attached to '$($script:word.Name)', not Microsoft Word" }
  return $script:word
}

function Convert-Formula([string]$linear) {
  $w = Get-MsWord
  $doc = $w.Documents.Add()
  try {
    $doc.Content.InsertAfter($linear)                     # plain insert: no AutoFormat / AutoCorrect
    $range = $doc.Paragraphs.Item(1).Range
    $null = $doc.OMaths.Add($range)
    $doc.OMaths.Item(1).BuildUp()
    $xml = $doc.Content.WordOpenXML
    $m = [regex]::Match($xml, '<m:oMath>.*?</m:oMath>', 'Singleline')
    if (-not $m.Success) { throw "no m:oMath produced for: $linear" }
    return $m.Value
  } finally {
    $noSave = 0
    $doc.Close([ref]$noSave)
  }
}

try {
  foreach ($path in $Spec) {
    $full = (Resolve-Path $path).Path
    $cachePath = Join-Path (Split-Path $full) 'equations.omml.json'
    $data = Get-Content $full -Raw -Encoding UTF8 | ConvertFrom-Json
    $cache = @{}
    if ((Test-Path $cachePath) -and -not $Force) {
      $old = Get-Content $cachePath -Raw -Encoding UTF8 | ConvertFrom-Json
      foreach ($p in $old.PSObject.Properties) { $cache[$p.Name] = $p.Value }
    }
    $wanted = @{}
    foreach ($entry in $data.PSObject.Properties) {
      foreach ($line in $entry.Value.lines) { if ($line.math) { $wanted[$line.math] = $true } }
    }
    $done = 0
    foreach ($linear in $wanted.Keys) {
      if (-not $cache.ContainsKey($linear)) { $cache[$linear] = Convert-Formula $linear; $done++ }
    }
    foreach ($k in @($cache.Keys)) { if (-not $wanted.ContainsKey($k)) { $cache.Remove($k) } }   # drop formulas no longer used
    $json = $cache | ConvertTo-Json -Depth 3
    [IO.File]::WriteAllText($cachePath, $json, (New-Object Text.UTF8Encoding($false)))
    "{0}: {1} formulas, {2} converted now -> {3}" -f $path, $wanted.Count, $done, $cachePath
  }
} finally {
  if ($script:started -and $null -ne $script:word) {
    $noSave = 0
    try { $script:word.Quit([ref]$noSave) } catch { }
  }
}
