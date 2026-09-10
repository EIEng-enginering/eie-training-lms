param(
  [Parameter(Mandatory=$true)][string]$StageRoot,
  [string]$ExpectedPythonRuntimeRelativePath
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path -LiteralPath $StageRoot).Path

function Require-Path([string]$Relative) {
  $target = Join-Path $root $Relative
  if (-not (Test-Path -LiteralPath $target)) {
    throw "Required staged asset missing: $Relative"
  }
  Write-Host "OK required: $Relative"
}

function Forbid-Path([string]$Relative) {
  $target = Join-Path $root $Relative
  if (Test-Path -LiteralPath $target) {
    throw "Forbidden staged asset present: $Relative"
  }
  Write-Host "OK absent: $Relative"
}

Require-Path "server.js"
Require-Path "web.config"
Require-Path "calculations\run_module.py"
Require-Path "calculations\requirements.txt"
Require-Path "calculations\preflight.py"
Forbid-Path ".env"
Forbid-Path "storage"
Forbid-Path "calculations\.env"
Forbid-Path "calculations\.venv"
Forbid-Path "calculations\venv"
Forbid-Path "calculations\.test-venv"
Forbid-Path "calculations\storage"

if ($ExpectedPythonRuntimeRelativePath) {
  Require-Path (Join-Path $ExpectedPythonRuntimeRelativePath "python.exe")
  Require-Path (Join-Path $ExpectedPythonRuntimeRelativePath "Lib\site-packages\numpy")
  Require-Path (Join-Path $ExpectedPythonRuntimeRelativePath "Lib\site-packages\scipy")
  Require-Path (Join-Path $ExpectedPythonRuntimeRelativePath "Lib\site-packages\pyproj")
  Require-Path (Join-Path $ExpectedPythonRuntimeRelativePath "Lib\site-packages\shapely")
  Require-Path (Join-Path $ExpectedPythonRuntimeRelativePath "Lib\site-packages\CoolProp")
}

$badPython = Get-ChildItem -LiteralPath $root -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match '\.py[co]$' -or $_.FullName -match '__pycache__' }
if ($badPython) {
  $badPython | ForEach-Object { Write-Host $_.FullName }
  throw "Generated Python bytecode/cache files are present in the staged package."
}

Write-Host "Azure stage structural verification passed." -ForegroundColor Green
