param(
  [string]$TargetPrivateDir,
  [string]$TargetCertificateDir,
  [string]$OutputZipPath = ".azure-artifacts\\storage\\eie-training-storage.zip",
  [switch]$IncludeOfflineSourceStorage
)

$ErrorActionPreference = "Stop"

if (-not $TargetPrivateDir) {
  throw "TargetPrivateDir is required."
}

if (-not $TargetCertificateDir) {
  throw "TargetCertificateDir is required."
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$sourcePrivateDir = [System.IO.Path]::GetFullPath((Join-Path $projectRoot "storage\\private"))
$sourceCertificateDir = [System.IO.Path]::GetFullPath((Join-Path $projectRoot "storage\\certificates"))
$stageRoot = Join-Path $projectRoot ".azure-artifacts\\storage\\stage"
$outputZip = Join-Path $projectRoot $OutputZipPath

if (Test-Path $stageRoot) {
  Remove-Item -LiteralPath $stageRoot -Recurse -Force
}

New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null

$privateStageDir = Join-Path $stageRoot "private"
$certificateStageDir = Join-Path $stageRoot "certificates"
New-Item -ItemType Directory -Path $privateStageDir -Force | Out-Null
New-Item -ItemType Directory -Path $certificateStageDir -Force | Out-Null

if (Test-Path $sourcePrivateDir) {
  if ($IncludeOfflineSourceStorage) {
    Get-ChildItem -LiteralPath $sourcePrivateDir -Force | ForEach-Object {
      Copy-Item -LiteralPath $_.FullName -Destination $privateStageDir -Recurse -Force
    }
  }
  else {
    @("modules", "course-books", "seed") | ForEach-Object {
      $sourceRuntimeDir = Join-Path $sourcePrivateDir $_
      if (Test-Path $sourceRuntimeDir) {
        Copy-Item -LiteralPath $sourceRuntimeDir -Destination $privateStageDir -Recurse -Force
      }
    }
  }
}

if (Test-Path $sourceCertificateDir) {
  Get-ChildItem -LiteralPath $sourceCertificateDir -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $certificateStageDir -Recurse -Force
  }
}

Get-ChildItem -LiteralPath $privateStageDir -Recurse -Filter *.json | ForEach-Object {
  $content = Get-Content -LiteralPath $_.FullName -Raw
  $escapedSourcePrivateDir = $sourcePrivateDir.Replace("\", "\\")
  $escapedTargetPrivateDir = $TargetPrivateDir.Replace("\", "\\")
  $escapedSourceCertificateDir = $sourceCertificateDir.Replace("\", "\\")
  $escapedTargetCertificateDir = $TargetCertificateDir.Replace("\", "\\")
  $updated = $content.
    Replace($sourcePrivateDir, $TargetPrivateDir).
    Replace($sourceCertificateDir, $TargetCertificateDir).
    Replace($escapedSourcePrivateDir, $escapedTargetPrivateDir).
    Replace($escapedSourceCertificateDir, $escapedTargetCertificateDir)

  if ($updated -ne $content) {
    $utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($_.FullName, $updated, $utf8WithoutBom)
  }
}

$outputDirectory = Split-Path -Parent $outputZip
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null

if (Test-Path $outputZip) {
  Remove-Item -LiteralPath $outputZip -Force
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $stageRoot,
  $outputZip,
  [System.IO.Compression.CompressionLevel]::Optimal,
  $false
)

Write-Host "Created Azure storage package at $outputZip"
if (-not $IncludeOfflineSourceStorage) {
  Write-Host "Packaged runtime private storage only. Offline source folders such as imports and offline-backup were excluded."
}
