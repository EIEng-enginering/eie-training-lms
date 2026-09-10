param(
  [string]$PythonPath
)

# Starts the standalone FDS CFD worker process (calculations/fds/eie_fds/worker.py).
# This is a separate long-running process from the Next.js web app -- do not
# run FDS inside an HTTP request (see docs/fds/ARCHITECTURE.md). Stop it with
# Ctrl+C; it polls for QUEUED jobs and exits only on error or interruption.
#
# Required before running:
#   - DATABASE_URL      (already required by the web app; read from .env)
#   - FDS_EXECUTABLE_PATH  the official NIST FDS 6.11.1 executable (fds.exe)
#   - EIE_FDS_JOB_ROOT     isolated local directory for job input/output files
#   - EIE_FDS_POLICY_FILE  calculations/fds/policy.json
#
# The worker's Python interpreter needs psycopg[binary] in addition to the
# stdlib -- see calculations/fds/requirements.txt. It can be the same
# interpreter as CALCULATION_PYTHON if psycopg is installed there, or a
# dedicated one.

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot

if (-not $PythonPath) {
  $PythonPath = $env:CALCULATION_PYTHON
}
if (-not $PythonPath) {
  $PythonPath = if ($IsWindows -or $env:OS -eq "Windows_NT") { "python" } else { "python3" }
}

if (-not $env:DATABASE_URL) { throw "DATABASE_URL is not set." }
if (-not $env:FDS_EXECUTABLE_PATH) { throw "FDS_EXECUTABLE_PATH is not set. Point it at the installed fds.exe." }

$env:EIE_FDS_EXECUTABLE = $env:FDS_EXECUTABLE_PATH
if (-not $env:EIE_FDS_JOB_ROOT) { $env:EIE_FDS_JOB_ROOT = Join-Path $projectRoot "storage\fds-jobs" }
if (-not $env:EIE_FDS_POLICY_FILE) { $env:EIE_FDS_POLICY_FILE = Join-Path $projectRoot "calculations\fds\policy.json" }

New-Item -ItemType Directory -Force -Path $env:EIE_FDS_JOB_ROOT | Out-Null

$fdsPackageRoot = Join-Path $projectRoot "calculations\fds"
$env:PYTHONPATH = $fdsPackageRoot

Push-Location $fdsPackageRoot
try {
  & $PythonPath --version
  & $PythonPath -c "import psycopg" 2>$null
  if ($LASTEXITCODE -ne 0) {
    throw "psycopg is not installed in this interpreter. Run: $PythonPath -m pip install -r requirements.txt"
  }
  & $PythonPath -m eie_fds.worker
}
finally {
  Pop-Location
}
