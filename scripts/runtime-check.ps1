[CmdletBinding()]
param(
  [string]$ArtifactPath = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
if ([string]::IsNullOrWhiteSpace($ArtifactPath)) {
  $ArtifactPath = Join-Path $repoRoot "dist\dm-forge-win-x64"
}
$dataRoot = Join-Path $repoRoot ".runtime-cache\runtime-check-data"
& (Join-Path $ArtifactPath "DMForge.exe") --runtime-check --data-root $dataRoot --no-browser
if ($LASTEXITCODE -ne 0) { throw "Runtime diagnostics failed with exit code $LASTEXITCODE." }
