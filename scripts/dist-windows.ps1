[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$artifactRoot = Join-Path $repoRoot "dist\dm-forge-win-x64"
$cacheRoot = Join-Path $repoRoot ".runtime-cache"
$downloads = Join-Path $cacheRoot "downloads"
$versions = Get-Content -Raw (Join-Path $repoRoot "packaging\runtime-versions.json") | ConvertFrom-Json
$package = Get-Content -Raw (Join-Path $repoRoot "package.json") | ConvertFrom-Json

function Assert-Success([string]$step) {
  if ($LASTEXITCODE -ne 0) { throw "$step failed with exit code $LASTEXITCODE." }
}

function Reset-Directory([string]$path) {
  $fullPath = [IO.Path]::GetFullPath($path)
  if (-not $fullPath.StartsWith($repoRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to reset a directory outside the repository: $fullPath"
  }
  if (Test-Path -LiteralPath $fullPath) { Remove-Item -LiteralPath $fullPath -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $fullPath | Out-Null
}

function Get-VerifiedDownload([object]$component, [string]$filename) {
  New-Item -ItemType Directory -Force -Path $downloads | Out-Null
  $destination = Join-Path $downloads $filename
  if (-not (Test-Path -LiteralPath $destination)) {
    Write-Host "Downloading $filename (build-time only)..."
    & curl.exe -fL --retry 3 --output $destination $component.url
    Assert-Success "Download of $filename"
  }
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $destination).Hash.ToLowerInvariant()
  if ($actual -ne $component.sha256.ToLowerInvariant()) {
    throw "SHA-256 mismatch for $filename. Expected $($component.sha256), received $actual."
  }
  return $destination
}

function Copy-DirectoryContents([string]$source, [string]$destination) {
  New-Item -ItemType Directory -Force -Path $destination | Out-Null
  Get-ChildItem -Force -LiteralPath $source | Copy-Item -Destination $destination -Recurse -Force
}

function Copy-LicenseFiles([string]$sourceRoot, [string]$destinationRoot, [string]$prefix) {
  if (-not (Test-Path -LiteralPath $sourceRoot)) { return }
  New-Item -ItemType Directory -Force -Path $destinationRoot | Out-Null
  Get-ChildItem -LiteralPath $sourceRoot -Recurse -File | Where-Object {
    $_.Name -match '^(LICENSE|LICENCE|COPYING|NOTICE|COPYRIGHT)(\..*)?$'
  } | ForEach-Object {
    $relative = $_.FullName.Substring($sourceRoot.Length).TrimStart('\', '/')
    $safeName = ($prefix + "-" + $relative) -replace '[@\\/: ]', '_'
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $destinationRoot $safeName) -Force
  }
}

Set-Location $repoRoot
New-Item -ItemType Directory -Force -Path $cacheRoot | Out-Null
Reset-Directory $artifactRoot
$appDestination = Join-Path $artifactRoot "app"
$runtimeDestination = Join-Path $artifactRoot "runtime"
$licensesDestination = Join-Path $artifactRoot "licenses"
New-Item -ItemType Directory -Force -Path $appDestination, $runtimeDestination, $licensesDestination | Out-Null

$env:NEXT_TELEMETRY_DISABLED = "1"
$env:DMFORGE_VERSION = $package.version
Write-Host "Building Next.js standalone production server..."
& pnpm build
Assert-Success "Next.js build"
Copy-DirectoryContents (Join-Path $repoRoot ".next\standalone") $appDestination
# Next file tracing can conservatively include ignored development storage when
# a route resolves it dynamically. Private user data is never a program asset.
$tracedPrivateStorage = Join-Path $appDestination "storage\private"
if (Test-Path -LiteralPath $tracedPrivateStorage) {
  Remove-Item -LiteralPath $tracedPrivateStorage -Recurse -Force
}
$tracedPnpmDependencies = Join-Path $repoRoot ".next\standalone\node_modules\.pnpm\node_modules"
if (Test-Path -LiteralPath $tracedPnpmDependencies) {
  # Next's Windows standalone output keeps pnpm junctions that point back to the
  # development checkout. Materialize the already-traced transitive packages so
  # the copied distribution remains resolvable on a different machine.
  Copy-DirectoryContents $tracedPnpmDependencies (Join-Path $appDestination "node_modules")
  Remove-Item -LiteralPath (Join-Path $appDestination "node_modules\.pnpm") -Recurse -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $appDestination ".next") | Out-Null
Copy-Item -LiteralPath (Join-Path $repoRoot ".next\static") -Destination (Join-Path $appDestination ".next\static") -Recurse -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "data\srd-5.1") -Destination (Join-Path $appDestination "data\srd-5.1") -Recurse -Force

Write-Host "Bundling idempotent SRD bootstrap..."
& pnpm exec esbuild scripts/import-srd.ts --bundle --platform=node --format=esm --target=node24 --packages=external --outfile="$appDestination\bootstrap-srd.mjs"
Assert-Success "SRD bootstrap bundle"

Write-Host "Preparing production Prisma migration CLI..."
& pnpm install --dir packaging/prisma-cli --prod --frozen-lockfile --ignore-scripts
Assert-Success "Prisma runtime install"
$prismaEngineRoot = Join-Path $repoRoot "packaging\prisma-cli\node_modules\@prisma\engines"
$prismaEngine = Join-Path $prismaEngineRoot "schema-engine-windows.exe"
if (-not (Test-Path -LiteralPath $prismaEngine)) {
  Push-Location $prismaEngineRoot
  try {
    & node scripts/postinstall.js
    Assert-Success "Prisma schema-engine acquisition"
  }
  finally {
    Pop-Location
  }
}
$prismaEngineHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $prismaEngine).Hash.ToLowerInvariant()
if ($prismaEngineHash -ne $versions.prisma.schemaEngineWindowsSha256.ToLowerInvariant()) {
  throw "SHA-256 mismatch for the Prisma schema engine. Expected $($versions.prisma.schemaEngineWindowsSha256), received $prismaEngineHash."
}
$prismaCliDestination = Join-Path $artifactRoot "prisma-cli"
New-Item -ItemType Directory -Force -Path $prismaCliDestination | Out-Null
Copy-Item -LiteralPath (Join-Path $repoRoot "packaging\prisma-cli\package.json") -Destination $prismaCliDestination -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "packaging\prisma-cli\node_modules") -Destination (Join-Path $prismaCliDestination "node_modules") -Recurse -Force
$prismaDestination = Join-Path $artifactRoot "prisma"
New-Item -ItemType Directory -Force -Path $prismaDestination | Out-Null
Copy-Item -LiteralPath (Join-Path $repoRoot "prisma\schema.prisma") -Destination $prismaDestination -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "prisma\migrations") -Destination (Join-Path $prismaDestination "migrations") -Recurse -Force
Copy-Item -LiteralPath (Join-Path $repoRoot "prisma.config.ts") -Destination (Join-Path $prismaDestination "prisma.config.ts") -Force

Write-Host "Acquiring pinned Node.js $($versions.node.version)..."
$nodeArchive = Get-VerifiedDownload $versions.node "node-v$($versions.node.version)-win-x64.zip"
$nodeCache = Join-Path $cacheRoot "node-$($versions.node.version)"
New-Item -ItemType Directory -Force -Path $nodeCache | Out-Null
if (-not (Test-Path (Join-Path $nodeCache "node-v$($versions.node.version)-win-x64\node.exe"))) {
  & tar.exe -xf $nodeArchive -C $nodeCache "node-v$($versions.node.version)-win-x64/node.exe" "node-v$($versions.node.version)-win-x64/LICENSE"
  Assert-Success "Node.js extraction"
}
$nodeSource = Join-Path $nodeCache "node-v$($versions.node.version)-win-x64"
$nodeDestination = Join-Path $runtimeDestination "node"
New-Item -ItemType Directory -Force -Path $nodeDestination | Out-Null
Copy-Item -LiteralPath (Join-Path $nodeSource "node.exe") -Destination $nodeDestination -Force
Copy-Item -LiteralPath (Join-Path $nodeSource "LICENSE") -Destination (Join-Path $licensesDestination "Node.js-LICENSE.txt") -Force

Write-Host "Acquiring pinned PostgreSQL $($versions.postgresql.version)..."
$postgresArchive = Get-VerifiedDownload $versions.postgresql "postgresql-$($versions.postgresql.version)-windows-x64-binaries.zip"
$postgresCache = Join-Path $cacheRoot "postgresql-$($versions.postgresql.version)"
New-Item -ItemType Directory -Force -Path $postgresCache | Out-Null
if (-not (Test-Path (Join-Path $postgresCache "pgsql\share"))) {
  & tar.exe -xf $postgresArchive -C $postgresCache pgsql/bin pgsql/lib pgsql/share pgsql/server_license.txt
  Assert-Success "PostgreSQL extraction"
}
$postgresSource = Join-Path $postgresCache "pgsql"
$postgresDestination = Join-Path $runtimeDestination "postgres"
New-Item -ItemType Directory -Force -Path $postgresDestination | Out-Null
Copy-Item -LiteralPath (Join-Path $postgresSource "bin") -Destination (Join-Path $postgresDestination "bin") -Recurse -Force
Copy-Item -LiteralPath (Join-Path $postgresSource "lib") -Destination (Join-Path $postgresDestination "lib") -Recurse -Force
Copy-Item -LiteralPath (Join-Path $postgresSource "share") -Destination (Join-Path $postgresDestination "share") -Recurse -Force
Copy-Item -LiteralPath (Join-Path $postgresSource "server_license.txt") -Destination (Join-Path $licensesDestination "PostgreSQL-LICENSE.txt") -Force

Write-Host "Building the Python PDF worker with PyInstaller..."
$buildPythonVersion = (& python -c "import platform; print(platform.python_version())").Trim()
Assert-Success "Python version check"
if ($buildPythonVersion -ne $versions.python.version) {
  throw "Expected Python $($versions.python.version) for the reproducible worker build, found $buildPythonVersion."
}
$workerVenv = Join-Path $cacheRoot "pdf-worker-venv"
$workerPython = Join-Path $workerVenv "Scripts\python.exe"
if (-not (Test-Path -LiteralPath $workerPython)) {
  & python -m venv $workerVenv
  Assert-Success "PDF worker virtual environment creation"
}
& $workerPython -m pip install --disable-pip-version-check --requirement tools/pdf_import/requirements-build.txt
Assert-Success "PDF worker dependency installation"
$workerDist = Join-Path $cacheRoot "pdf-worker-dist"
$workerBuild = Join-Path $cacheRoot "pdf-worker-build"
$workerSpec = Join-Path $cacheRoot "pdf-worker-spec"
Reset-Directory $workerDist
Reset-Directory $workerBuild
Reset-Directory $workerSpec
& $workerPython -m PyInstaller --noconfirm --clean --onefile --noupx --name dmforge-pdf-worker --paths $repoRoot --distpath $workerDist --workpath $workerBuild --specpath $workerSpec tools/pdf_import/process.py
Assert-Success "PDF worker PyInstaller build"
$workerDestination = Join-Path $runtimeDestination "pdf-worker"
New-Item -ItemType Directory -Force -Path $workerDestination | Out-Null
Copy-Item -LiteralPath (Join-Path $workerDist "dmforge-pdf-worker.exe") -Destination $workerDestination -Force
$pythonBase = & $workerPython -c "import sys; print(sys.base_prefix)"
$pythonLicense = Join-Path $pythonBase.Trim() "LICENSE.txt"
if (Test-Path -LiteralPath $pythonLicense) {
  Copy-Item -LiteralPath $pythonLicense -Destination (Join-Path $licensesDestination "Python-LICENSE.txt") -Force
}
$sitePackages = & $workerPython -c "import sysconfig; print(sysconfig.get_paths()['purelib'])"
Copy-LicenseFiles $sitePackages.Trim() (Join-Path $licensesDestination "pdf-worker") "python"

Write-Host "Staging private Tesseract OCR $($versions.tesseract.version)..."
$tesseractSource = $env:DMFORGE_TESSERACT_SOURCE
if ([string]::IsNullOrWhiteSpace($tesseractSource)) {
  $tesseractCommand = Get-Command tesseract.exe -ErrorAction SilentlyContinue
  if ($null -ne $tesseractCommand) { $tesseractSource = Split-Path $tesseractCommand.Source }
}
if ([string]::IsNullOrWhiteSpace($tesseractSource) -or -not (Test-Path (Join-Path $tesseractSource "tesseract.exe"))) {
  throw "Tesseract $($versions.tesseract.version) is a documented build input. Install the pinned UB Mannheim build or set DMFORGE_TESSERACT_SOURCE to its extracted directory."
}
$tesseractVersionOutput = (& (Join-Path $tesseractSource "tesseract.exe") --version 2>&1 | Select-Object -First 1)
if ($tesseractVersionOutput -notmatch [regex]::Escape($versions.tesseract.version)) {
  throw "Expected Tesseract $($versions.tesseract.version), found: $tesseractVersionOutput"
}
$tesseractStage = Join-Path $cacheRoot "tesseract-$($versions.tesseract.version)"
Reset-Directory $tesseractStage
New-Item -ItemType Directory -Force -Path (Join-Path $tesseractStage "tessdata") | Out-Null
Copy-Item -LiteralPath (Join-Path $tesseractSource "tesseract.exe") -Destination $tesseractStage -Force
Get-ChildItem -LiteralPath $tesseractSource -Filter "*.dll" -File | Copy-Item -Destination $tesseractStage -Force
foreach ($language in @("eng", "spa", "osd")) {
  $trainedData = Get-VerifiedDownload $versions.tesseract.languages.$language "$language.traineddata"
  Copy-Item -LiteralPath $trainedData -Destination (Join-Path $tesseractStage "tessdata") -Force
}
$tesseractDestination = Join-Path $runtimeDestination "tesseract"
Copy-Item -LiteralPath $tesseractStage -Destination $tesseractDestination -Recurse -Force
$tesseractLicense = Join-Path $downloads "Tesseract-LICENSE.txt"
if (-not (Test-Path -LiteralPath $tesseractLicense)) {
  & curl.exe -fsSL --retry 3 --output $tesseractLicense "https://raw.githubusercontent.com/tesseract-ocr/tesseract/5.4.0/LICENSE"
  Assert-Success "Tesseract license download"
}
Copy-Item -LiteralPath $tesseractLicense -Destination $licensesDestination -Force
Copy-Item -LiteralPath $tesseractLicense -Destination (Join-Path $licensesDestination "Tesseract-language-data-LICENSE.txt") -Force

Write-Host "Publishing the self-contained .NET launcher..."
$dotnetSdkVersion = (& dotnet --version).Trim()
Assert-Success ".NET SDK version check"
if ($dotnetSdkVersion -ne $versions.dotnet.sdk) {
  throw "Expected .NET SDK $($versions.dotnet.sdk), found $dotnetSdkVersion."
}
$launcherPublish = Join-Path $cacheRoot "launcher-publish"
Reset-Directory $launcherPublish
& dotnet publish launcher/DMForge.Launcher.csproj --configuration Release --runtime win-x64 --self-contained true --output $launcherPublish -p:PublishSingleFile=true -p:Version=$($package.version)
Assert-Success "Launcher publish"
Copy-Item -LiteralPath (Join-Path $launcherPublish "DMForge.exe") -Destination $artifactRoot -Force
$dotnetLicense = Join-Path $downloads "dotnet-runtime-LICENSE.txt"
if (-not (Test-Path -LiteralPath $dotnetLicense)) {
  & curl.exe -fsSL --retry 3 --output $dotnetLicense "https://raw.githubusercontent.com/dotnet/runtime/v8.0.6/LICENSE.TXT"
  Assert-Success ".NET runtime license download"
}
Copy-Item -LiteralPath $dotnetLicense -Destination $licensesDestination -Force

Copy-Item -LiteralPath (Join-Path $repoRoot "THIRD_PARTY_NOTICES.md") -Destination $licensesDestination -Force
Copy-LicenseFiles (Join-Path $appDestination "node_modules") (Join-Path $licensesDestination "javascript") "next"
Copy-LicenseFiles (Join-Path $prismaCliDestination "node_modules") (Join-Path $licensesDestination "javascript") "prisma"
Set-Content -LiteralPath (Join-Path $artifactRoot "VERSION") -Value $package.version -Encoding ascii
Copy-Item -LiteralPath (Join-Path $repoRoot "packaging\runtime-versions.json") -Destination (Join-Path $artifactRoot "runtime-versions.json") -Force

Get-ChildItem -LiteralPath $artifactRoot -Recurse -File -Filter "*.map" | Remove-Item -Force
Get-ChildItem -LiteralPath $artifactRoot -Recurse -Force | Where-Object { $_.Name -like ".env*" } | Remove-Item -Force

$componentSizes = [ordered]@{
  "Next runtime" = (Get-ChildItem $appDestination -Recurse -File | Measure-Object Length -Sum).Sum
  "Node" = (Get-ChildItem $nodeDestination -Recurse -File | Measure-Object Length -Sum).Sum
  "PostgreSQL" = (Get-ChildItem $postgresDestination -Recurse -File | Measure-Object Length -Sum).Sum
  "PDF worker" = (Get-ChildItem $workerDestination -Recurse -File | Measure-Object Length -Sum).Sum
  "Tesseract" = (Get-ChildItem $tesseractDestination -Recurse -File | Measure-Object Length -Sum).Sum
  "Total distribution" = (Get-ChildItem $artifactRoot -Recurse -File | Measure-Object Length -Sum).Sum
}
$sizeReport = $componentSizes.GetEnumerator() | ForEach-Object { "{0}: {1:N1} MiB" -f $_.Key, ($_.Value / 1MB) }
Set-Content -LiteralPath (Join-Path $artifactRoot "SIZE_REPORT.txt") -Value $sizeReport -Encoding utf8

Write-Host "Validating distribution structure..."
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot "scripts\dist-check.ps1") -ArtifactPath $artifactRoot
Assert-Success "Distribution check"
Write-Host "DM Forge standalone distribution created at $artifactRoot"
$sizeReport | ForEach-Object { Write-Host $_ }
