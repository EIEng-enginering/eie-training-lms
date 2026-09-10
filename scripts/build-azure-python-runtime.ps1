param(
  [string]$PythonPath = $env:CALCULATION_PYTHON,
  [string]$OutputRoot = ".azure-artifacts\python-runtime\stage",
  [string]$OutputZipPath = ".azure-artifacts\python-runtime\eie-training-python312.zip",
  [switch]$SkipZip
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeArtifactsRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot ".azure-artifacts\python-runtime"))
$outputRootFull = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputRoot))
$outputZipFull = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputZipPath))

if (-not $outputRootFull.StartsWith($runtimeArtifactsRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "OutputRoot must stay under .azure-artifacts\python-runtime."
}

if (-not $SkipZip -and -not $outputZipFull.StartsWith($runtimeArtifactsRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "OutputZipPath must stay under .azure-artifacts\python-runtime."
}

if (-not $PythonPath) {
  throw "Set CALCULATION_PYTHON or pass -PythonPath pointing at the verified Python 3.12 calculation environment."
}

$pythonExe = (Resolve-Path -LiteralPath $PythonPath).Path
$probeCode = @'
import json
import sys
import sysconfig

print(json.dumps({
    "base_prefix": sys.base_prefix,
    "executable": sys.executable,
    "major": sys.version_info.major,
    "minor": sys.version_info.minor,
    "prefix": sys.prefix,
    "purelib": sysconfig.get_paths()["purelib"],
    "version": sys.version,
}))
'@

$probeFile = Join-Path $runtimeArtifactsRoot "_probe_runtime.py"
New-Item -ItemType Directory -Path $runtimeArtifactsRoot -Force | Out-Null
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($probeFile, $probeCode, $utf8NoBom)

try {
  $probeJson = & $pythonExe $probeFile
  if ($LASTEXITCODE -ne 0) {
    throw "Could not inspect Python runtime at $pythonExe."
  }
}
finally {
  if (Test-Path -LiteralPath $probeFile) {
    Remove-Item -LiteralPath $probeFile -Force
  }
}

$probe = $probeJson | ConvertFrom-Json
if ($probe.major -ne 3 -or $probe.minor -ne 12) {
  throw "Azure calculation runtime must be Python 3.12; found $($probe.version)."
}

$baseRoot = (Resolve-Path -LiteralPath $probe.base_prefix).Path
$sitePackages = (Resolve-Path -LiteralPath $probe.purelib).Path
$venvShare = Join-Path $probe.prefix "share"

function Copy-Tree([string]$Source, [string]$Destination) {
  New-Item -ItemType Directory -Path $Destination -Force | Out-Null
  robocopy $Source $Destination /E /MT:32 /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /XD __pycache__ .pytest_cache .mypy_cache /XF *.pyc *.pyo | Out-Null
  if ($LASTEXITCODE -gt 7) {
    throw "robocopy failed from $Source to $Destination with exit code $LASTEXITCODE."
  }
}

function Remove-PythonCaches([string]$Root) {
  Get-ChildItem -LiteralPath $Root -Recurse -Directory -Filter "__pycache__" -ErrorAction SilentlyContinue |
    Remove-Item -Recurse -Force
  Get-ChildItem -LiteralPath $Root -Recurse -File -Include "*.pyc", "*.pyo" -ErrorAction SilentlyContinue |
    Remove-Item -Force
}

if (Test-Path -LiteralPath $outputRootFull) {
  Remove-Item -LiteralPath $outputRootFull -Recurse -Force
}

New-Item -ItemType Directory -Path $outputRootFull -Force | Out-Null
Copy-Tree $baseRoot $outputRootFull

$targetSitePackages = Join-Path $outputRootFull "Lib\site-packages"
if (Test-Path -LiteralPath $targetSitePackages) {
  Remove-Item -LiteralPath $targetSitePackages -Recurse -Force
}
Copy-Tree $sitePackages $targetSitePackages

if (Test-Path -LiteralPath $venvShare) {
  Copy-Tree $venvShare (Join-Path $outputRootFull "share")
}

$runtimePython = Join-Path $outputRootFull "python.exe"
Push-Location $projectRoot
try {
  & $runtimePython --version
  & $runtimePython -m pip check
  & $runtimePython calculations\preflight.py
}
finally {
  Pop-Location
}

Remove-PythonCaches $outputRootFull

if (-not $SkipZip) {
  $zipParent = Split-Path -Parent $outputZipFull
  New-Item -ItemType Directory -Path $zipParent -Force | Out-Null

  if (Test-Path -LiteralPath $outputZipFull) {
    Remove-Item -LiteralPath $outputZipFull -Force
  }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $outputRootFull,
    $outputZipFull,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  Write-Host "Created Azure Python runtime package at $outputZipFull"
}

Write-Host "Azure Python runtime staged at $outputRootFull"
