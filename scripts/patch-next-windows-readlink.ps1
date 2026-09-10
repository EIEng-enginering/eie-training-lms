param()

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot

function Apply-TextReplacement {
  param(
    [Parameter(Mandatory = $true)][string]$Content,
    [Parameter(Mandatory = $true)][string]$From,
    [Parameter(Mandatory = $true)][string]$To,
    [Parameter(Mandatory = $true)][string]$Description,
    [Parameter(Mandatory = $true)][string]$Path
  )

  if ($Content.Contains($To)) {
    Write-Host "Next.js Windows patch already applied ($Description): $Path"
    return $Content
  }

  if (-not $Content.Contains($From)) {
    throw "Could not find expected Next.js code for $Description in $Path"
  }

  Write-Host "Applied Next.js Windows patch ($Description): $Path"
  return $Content.Replace($From, $To)
}

$readlinkPatchPaths = @(
  (Join-Path $projectRoot "node_modules\next\dist\build\webpack\plugins\next-trace-entrypoints-plugin.js"),
  (Join-Path $projectRoot "node_modules\next\dist\esm\build\webpack\plugins\next-trace-entrypoints-plugin.js"),
  (Join-Path $projectRoot "node_modules\next\dist\build\collect-build-traces.js"),
  (Join-Path $projectRoot "node_modules\next\dist\esm\build\collect-build-traces.js")
)

foreach ($pluginPath in $readlinkPatchPaths) {
  if (-not (Test-Path -LiteralPath $pluginPath)) {
    continue
  }

  $content = Get-Content -LiteralPath $pluginPath -Raw
  $from = "e.code === 'EINVAL' || e.code === 'ENOENT' || e.code === 'UNKNOWN'"
  $to = "e.code === 'EINVAL' || e.code === 'EISDIR' || e.code === 'ENOENT' || e.code === 'UNKNOWN'"

  $updated = Apply-TextReplacement `
    -Content $content `
    -From $from `
    -To $to `
    -Description "readlink EISDIR guard" `
    -Path $pluginPath

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($pluginPath, $updated, $utf8NoBom)
}

$tracePatchPaths = @(
  (Join-Path $projectRoot "node_modules\next\dist\build\collect-build-traces.js"),
  (Join-Path $projectRoot "node_modules\next\dist\esm\build\collect-build-traces.js")
)

foreach ($tracePath in $tracePatchPaths) {
  if (-not (Test-Path -LiteralPath $tracePath)) {
    continue
  }

  $content = Get-Content -LiteralPath $tracePath -Raw

  if ($tracePath -like "*\dist\esm\*") {
    $content = Apply-TextReplacement `
      -Content $content `
      -From "const isMatch = picomatch(ignores, {" `
      -To "const normalisedIgnores = ignores.map((ignore)=>ignore.replace(/\\/g, '/'));
    const isMatch = picomatch(normalisedIgnores, {" `
      -Description "trace ignore glob slash normalisation" `
      -Path $tracePath

    $content = Apply-TextReplacement `
      -Content $content `
      -From "].map((exclude)=>path.join(dir, exclude));" `
      -To "].map((exclude)=>path.join(dir, exclude).replace(/\\/g, '/'));" `
      -Description "custom trace exclude slash normalisation" `
      -Path $tracePath

    $content = Apply-TextReplacement `
      -Content $content `
      -From "if (isMatch(path.join(pageDir, file))) {" `
      -To "if (isMatch(path.join(pageDir, file).replace(/\\/g, '/'))) {" `
      -Description "custom trace candidate slash normalisation" `
      -Path $tracePath
  }
  else {
    $content = Apply-TextReplacement `
      -Content $content `
      -From "const isMatch = (0, _picomatch.default)(ignores, {" `
      -To "const normalisedIgnores = ignores.map((ignore)=>ignore.replace(/\\/g, '/'));
    const isMatch = (0, _picomatch.default)(normalisedIgnores, {" `
      -Description "trace ignore glob slash normalisation" `
      -Path $tracePath

    $content = Apply-TextReplacement `
      -Content $content `
      -From "].map((exclude)=>_path.default.join(dir, exclude));" `
      -To "].map((exclude)=>_path.default.join(dir, exclude).replace(/\\/g, '/'));" `
      -Description "custom trace exclude slash normalisation" `
      -Path $tracePath

    $content = Apply-TextReplacement `
      -Content $content `
      -From "if (isMatch(_path.default.join(pageDir, file))) {" `
      -To "if (isMatch(_path.default.join(pageDir, file).replace(/\\/g, '/'))) {" `
      -Description "custom trace candidate slash normalisation" `
      -Path $tracePath
  }

  $content = Apply-TextReplacement `
    -Content $content `
    -From "return isMatch(pathname);" `
    -To "return isMatch(pathname.replace(/\\/g, '/'));" `
    -Description "general trace candidate slash normalisation" `
    -Path $tracePath

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($tracePath, $content, $utf8NoBom)
}
