[CmdletBinding()]
param(
  [string]$ArtifactPath = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($ArtifactPath)) {
  $ArtifactPath = Join-Path $repoRoot "dist\dm-forge-win-x64"
}
$launcher = Join-Path $ArtifactPath "DMForge.exe"
if (-not (Test-Path -LiteralPath $launcher)) { throw "Build the distribution before running its smoke test." }
$schemaEngine = Join-Path $ArtifactPath "prisma-cli\node_modules\@prisma\engines\schema-engine-windows.exe"
$engineTimestamp = (Get-Item -LiteralPath $schemaEngine).LastWriteTimeUtc
$engineHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $schemaEngine).Hash
$env:PRISMA_ENGINES_MIRROR = "http://127.0.0.1:1/dmforge-offline-smoke"
$smokeRoot = Join-Path $repoRoot ".runtime-cache\smoke-data"
if (Test-Path -LiteralPath $smokeRoot) { Remove-Item -LiteralPath $smokeRoot -Recurse -Force }

$first = Measure-Command {
  & $launcher --data-root $smokeRoot --no-browser --exit-after-ready
  if ($LASTEXITCODE -ne 0) { throw "First runtime start failed with exit code $LASTEXITCODE." }
}
$configPath = Join-Path $smokeRoot "config\dmforge.json"
$configBefore = Get-Content -Raw $configPath | ConvertFrom-Json
$pgVersion = Join-Path $smokeRoot "data\postgres\PG_VERSION"
$pgVersionTimestamp = (Get-Item -LiteralPath $pgVersion).LastWriteTimeUtc
$marker = Join-Path $smokeRoot "storage\private\documents\preservation.marker"
Set-Content -LiteralPath $marker -Value "DM Forge persistence smoke marker" -Encoding ascii

$second = Measure-Command {
  & $launcher --data-root $smokeRoot --no-browser --exit-after-ready
  if ($LASTEXITCODE -ne 0) { throw "Second runtime start failed with exit code $LASTEXITCODE." }
}
$configAfter = Get-Content -Raw $configPath | ConvertFrom-Json
if ($configBefore.databasePort -ne $configAfter.databasePort -or $configBefore.applicationPort -ne $configAfter.applicationPort) {
  throw "The second start changed persisted ports."
}
if ((Get-Item -LiteralPath $pgVersion).LastWriteTimeUtc -ne $pgVersionTimestamp) {
  throw "The second start reinitialized PostgreSQL."
}
if (-not (Test-Path -LiteralPath $marker)) { throw "User data did not survive the second start." }
if ((Get-Item -LiteralPath $schemaEngine).LastWriteTimeUtc -ne $engineTimestamp -or
  (Get-FileHash -Algorithm SHA256 -LiteralPath $schemaEngine).Hash -ne $engineHash) {
  throw "The smoke test mutated or downloaded the packaged Prisma schema engine."
}

$workerSmokeRoot = Join-Path $repoRoot ".runtime-cache\pdf-worker-smoke"
if (Test-Path -LiteralPath $workerSmokeRoot) {
  Remove-Item -LiteralPath $workerSmokeRoot -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $workerSmokeRoot | Out-Null
$fixtureFactory = Join-Path $repoRoot "tools\pdf_import\tests\fixture_factory.py"
$worker = Join-Path $ArtifactPath "runtime\pdf-worker\dmforge-pdf-worker.exe"
$tesseractRoot = Join-Path $ArtifactPath "runtime\tesseract"
$env:DMFORGE_TESSERACT_EXE = Join-Path $tesseractRoot "tesseract.exe"
$env:TESSDATA_PREFIX = Join-Path $tesseractRoot "tessdata"

function Invoke-WorkerSmoke([string]$mode, [string]$expectedStat) {
  $document = Join-Path $workerSmokeRoot "$mode.pdf"
  $output = Join-Path $workerSmokeRoot "$mode-output"
  & python $fixtureFactory $document --mode $mode
  if ($LASTEXITCODE -ne 0) { throw "Could not create the fictional $mode PDF fixture." }
  & $worker --document $document --job "packaged-$mode" --output $output --language ENGLISH --timeout 60 --content-type MONSTERS
  if ($LASTEXITCODE -ne 0) { throw "The packaged worker failed to process the $mode PDF." }
  $result = Get-Content -Raw (Join-Path $output "result.json") | ConvertFrom-Json
  if ($result.stats.$expectedStat -ne 1 -or $result.candidates.Count -lt 1) {
    throw "The packaged worker did not produce the expected $mode extraction result."
  }
}

Invoke-WorkerSmoke "native" "nativePages"
Invoke-WorkerSmoke "scanned" "ocrPages"
$idleRam = Select-String -LiteralPath (Join-Path $smokeRoot "logs\launcher.log") -Pattern "Approximate idle RAM" |
  Select-Object -Last 1 |
  ForEach-Object { $_.Line -replace '^.*Approximate idle RAM \(launcher \+ Node \+ PostgreSQL\): ', '' }

$report = @(
  "First startup: $([math]::Round($first.TotalSeconds, 2)) seconds",
  "Second startup: $([math]::Round($second.TotalSeconds, 2)) seconds",
  "Persisted database port: $($configAfter.databasePort)",
  "Persisted application port: $($configAfter.applicationPort)",
  "PostgreSQL cluster reused: yes",
  "Prisma migrations with network mirror blocked: passed",
  "Private storage marker preserved: yes",
  "Approximate idle RAM (launcher + Node + PostgreSQL): $idleRam",
  "Packaged native PDF: passed",
  "Packaged scanned PDF with bundled OCR: passed"
)
Set-Content -LiteralPath (Join-Path $ArtifactPath "SMOKE_REPORT.txt") -Value $report -Encoding utf8
$report | ForEach-Object { Write-Host $_ }
Write-Host "Distribution smoke test passed."
