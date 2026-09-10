param(
  [string]$PythonPath
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot

if (-not $PythonPath) {
  $PythonPath = $env:CALCULATION_PYTHON
}

if (-not $PythonPath) {
  if ($env:NODE_ENV -eq "production") {
    throw "CALCULATION_PYTHON must be configured in production before calculations are enabled."
  }
  $PythonPath = if ($IsWindows -or $env:OS -eq "Windows_NT") { "python" } else { "python3" }
}

Push-Location $projectRoot
try {
  & $PythonPath --version
  & $PythonPath -m pip check
  & $PythonPath calculations\preflight.py
}
finally {
  Pop-Location
}
