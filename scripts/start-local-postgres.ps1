$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$pgRoot = Join-Path $projectRoot ".local-postgres"
$pgCtl = Join-Path $pgRoot "portable\pgsql\bin\pg_ctl.exe"
$dataDir = Join-Path $pgRoot "data"
$logFile = Join-Path $pgRoot "postgres.log"

if (-not (Test-Path -LiteralPath $pgCtl)) {
  throw "Portable PostgreSQL was not found at $pgCtl"
}

if (-not (Test-Path -LiteralPath $dataDir)) {
  throw "Portable PostgreSQL data directory was not found at $dataDir"
}

& $pgCtl -D $dataDir -l $logFile -o "-p 5432" start
