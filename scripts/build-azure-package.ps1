param(
  [string]$OutputZipPath = ".azure-artifacts\\app\\eie-training-app.zip",
  [switch]$SkipBuild,
  [string]$PrismaDatabaseUrl
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$stageRoot = Join-Path $projectRoot ".azure-artifacts\\app\\stage"
$outputZip = Join-Path $projectRoot $OutputZipPath

Push-Location $projectRoot
try {
  if ($PrismaDatabaseUrl) {
    $env:DATABASE_URL = $PrismaDatabaseUrl
    .\node_modules\.bin\prisma.cmd generate
  }

  if (-not $SkipBuild) {
    npm.cmd run build
  }
}
finally {
  Pop-Location
}

if (Test-Path $stageRoot) {
  Remove-Item -LiteralPath $stageRoot -Recurse -Force
}

New-Item -ItemType Directory -Path $stageRoot -Force | Out-Null

$standaloneRoot = Join-Path $projectRoot ".next\\standalone"
Get-ChildItem -LiteralPath $standaloneRoot -Force | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $stageRoot -Recurse -Force
}

$staticSource = Join-Path $projectRoot ".next\\static"
$staticTarget = Join-Path $stageRoot ".next\\static"
New-Item -ItemType Directory -Path $staticTarget -Force | Out-Null
Get-ChildItem -LiteralPath $staticSource -Force | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $staticTarget -Recurse -Force
}

$envFile = Join-Path $stageRoot ".env"
if (Test-Path $envFile) {
  Remove-Item -LiteralPath $envFile -Force
}

$storageDir = Join-Path $stageRoot "storage"
if (Test-Path $storageDir) {
  Remove-Item -LiteralPath $storageDir -Recurse -Force
}

$serverPath = Join-Path $stageRoot "server.js"
$serverSource = Get-Content -LiteralPath $serverPath -Raw
$serverPatched = $serverSource.Replace(
  "const currentPort = parseInt(process.env.PORT, 10) || 3000",
  @"
const requestedPort = process.env.PORT || '3000'
const parsedPort = parseInt(requestedPort, 10)
const isNamedPipePort = Number.isNaN(parsedPort)
const currentPort = isNamedPipePort ? requestedPort : parsedPort
"@
).Replace(
  "const hostname = process.env.HOSTNAME || '0.0.0.0'",
  "const hostname = isNamedPipePort ? undefined : (process.env.WEBSITE_HOSTNAME ? '0.0.0.0' : (process.env.HOSTNAME || '0.0.0.0'))"
)
Set-Content -LiteralPath $serverPath -Value $serverPatched -Encoding UTF8

$webConfig = @"
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <system.webServer>
    <webSocket enabled="true" />
    <handlers>
      <add name="iisnode" path="server.js" verb="*" modules="iisnode" />
    </handlers>
    <rewrite>
      <rules>
        <rule name="NextJsApp" stopProcessing="true">
          <match url=".*" />
          <action type="Rewrite" url="server.js" />
        </rule>
      </rules>
    </rewrite>
    <httpErrors existingResponse="PassThrough" />
    <iisnode nodeProcessCommandLine="%ProgramFiles%\nodejs\%WEBSITE_NODE_DEFAULT_VERSION%\node.exe"
             watchedFiles="web.config;server.js"
             loggingEnabled="true"
             devErrorsEnabled="false"
             flushResponse="true" />
  </system.webServer>
</configuration>
"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $stageRoot "web.config"), $webConfig, $utf8NoBom)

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

Write-Host "Created Azure App Service package at $outputZip"
