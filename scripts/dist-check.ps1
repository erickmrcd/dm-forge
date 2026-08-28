[CmdletBinding()]
param(
  [string]$ArtifactPath = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($ArtifactPath)) {
  $ArtifactPath = Join-Path $repoRoot "dist\dm-forge-win-x64"
}
$artifact = [IO.Path]::GetFullPath($ArtifactPath)
if (-not (Test-Path -LiteralPath $artifact -PathType Container)) {
  throw "Distribution artifact does not exist: $artifact"
}

$required = @(
  "DMForge.exe",
  "VERSION",
  "runtime-versions.json",
  "app\server.js",
  "app\.next\static",
  "app\bootstrap-srd.mjs",
  "runtime\node\node.exe",
  "runtime\postgres\bin\postgres.exe",
  "runtime\postgres\bin\initdb.exe",
  "runtime\postgres\bin\pg_ctl.exe",
  "runtime\postgres\bin\psql.exe",
  "runtime\pdf-worker\dmforge-pdf-worker.exe",
  "runtime\tesseract\tesseract.exe",
  "runtime\tesseract\tessdata\eng.traineddata",
  "runtime\tesseract\tessdata\spa.traineddata",
  "runtime\tesseract\tessdata\osd.traineddata",
  "prisma\schema.prisma",
  "prisma\migrations",
  "prisma-cli\node_modules\prisma\build\index.js",
  "prisma-cli\node_modules\@prisma\engines\schema-engine-windows.exe",
  "licenses\THIRD_PARTY_NOTICES.md",
  "licenses\Node.js-LICENSE.txt",
  "licenses\PostgreSQL-LICENSE.txt",
  "licenses\Tesseract-LICENSE.txt",
  "licenses\Python-LICENSE.txt",
  "licenses\dotnet-runtime-LICENSE.txt"
)
$missing = $required | Where-Object { -not (Test-Path -LiteralPath (Join-Path $artifact $_)) }
if ($missing.Count -gt 0) { throw "Distribution is missing: $($missing -join ', ')" }

$versions = Get-Content -Raw (Join-Path $artifact "runtime-versions.json") | ConvertFrom-Json
$engineHash = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $artifact "prisma-cli\node_modules\@prisma\engines\schema-engine-windows.exe")).Hash.ToLowerInvariant()
if ($engineHash -ne $versions.prisma.schemaEngineWindowsSha256.ToLowerInvariant()) {
  throw "The bundled Prisma schema engine does not match the pinned build manifest."
}

$forbidden = Get-ChildItem -LiteralPath $artifact -Recurse -Force | Where-Object {
  $_.Name -eq ".git" -or
  $_.Name -like ".env*" -or
  $_.Extension -eq ".pdf" -or
  $_.FullName -match '[\\/]storage[\\/]private([\\/]|$)' -or
  $_.Extension -eq ".map"
}
if ($forbidden.Count -gt 0) {
  throw "Distribution contains forbidden files: $($forbidden.FullName -join ', ')"
}

$links = Get-ChildItem -LiteralPath $artifact -Recurse -Force | Where-Object {
  $_.Attributes -band [IO.FileAttributes]::ReparsePoint
}
if ($links.Count -gt 0) {
  throw "Distribution contains non-portable links: $($links.FullName -join ', ')"
}

$developmentPackages = @("eslint", "typescript", "vitest", "tsx", "tailwindcss")
$unexpected = $developmentPackages | Where-Object {
  Test-Path -LiteralPath (Join-Path $artifact "app\node_modules\$_")
}
if ($unexpected.Count -gt 0) {
  throw "Standalone app contains development-only packages: $($unexpected -join ', ')"
}

$pdfLicenses = Get-ChildItem -LiteralPath (Join-Path $artifact "licenses\pdf-worker") -File -ErrorAction SilentlyContinue
foreach ($component in @("pymupdf", "Pillow", "numpy", "opencv", "pytesseract", "pyinstaller")) {
  if (-not ($pdfLicenses.Name -match [regex]::Escape($component))) {
    throw "Distribution is missing the packaged $component license notice."
  }
}

$checkData = Join-Path $repoRoot ".runtime-cache\dist-check-data"
& (Join-Path $artifact "DMForge.exe") --runtime-check --data-root $checkData --no-browser
if ($LASTEXITCODE -ne 0) { throw "Packaged runtime diagnostics failed with exit code $LASTEXITCODE." }
Write-Host "Distribution check passed: $artifact"
