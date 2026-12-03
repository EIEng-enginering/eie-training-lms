param(
  [string]$PythonPath
)

# Runs the FDS module's Python test suite (calculations/fds/tests). This is
# the unit-test gate only -- it does not launch the real FDS solver. See
# docs/fds/TEST_AND_ACCEPTANCE_PLAN.md for the real-FDS acceptance tests
# (Test A-F), which require FDS_EXECUTABLE_PATH to be configured and are run
# separately, deliberately not part of this quick check.

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot

if (-not $PythonPath) {
  $PythonPath = $env:CALCULATION_PYTHON
}
if (-not $PythonPath) {
  $PythonPath = if ($IsWindows -or $env:OS -eq "Windows_NT") { "python" } else { "python3" }
}

$fdsPackageRoot = Join-Path $projectRoot "calculations\fds"

Push-Location $fdsPackageRoot
try {
  & $PythonPath --version
  & $PythonPath -m pytest tests -v
}
finally {
  Pop-Location
}
