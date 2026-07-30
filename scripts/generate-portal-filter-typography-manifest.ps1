$ErrorActionPreference = 'Stop'

$workspace = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Import-Module -Force (Join-Path $PSScriptRoot 'verification-log-metadata.psm1')
$manifestRelativePath = 'artifacts/portal-filter-typography-consistency/verification-manifest.json'
$manifestPath = Join-Path $workspace $manifestRelativePath
$scopePaths = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)

function Add-ScopePath([string]$RelativePath) {
  [void]$scopePaths.Add($RelativePath.Replace('\', '/'))
}

function Add-ScopeTree([string]$RelativeRoot, [string[]]$Extensions) {
  $absoluteRoot = Join-Path $workspace $RelativeRoot
  foreach ($item in Get-ChildItem -LiteralPath $absoluteRoot -Recurse -File) {
    if ($Extensions.Count -gt 0 -and $Extensions -notcontains $item.Extension) { continue }
    Add-ScopePath ([IO.Path]::GetRelativePath($workspace, $item.FullName))
  }
}

$declaredFiles = @(
  'apps/admin/src/services/dashboardCenter.ts'
  'apps/admin/src/stores/dashboardEditor.ts'
  'apps/admin/src/types/dashboard-center.ts'
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue'
  'apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue'
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue'
  'apps/admin/src/views/dashboard-center/DashboardPreviewView.vue'
  'artifacts/chart-runtime-consistency/dashboard-canvas-presentation-parity-qa.json'
  'artifacts/chart-runtime-consistency/three-surface-ordering-qa.json'
  'docs/superpowers/plans/2026-07-29-portal-filter-typography-consistency-remediation.md'
  'scripts/generate-portal-filter-typography-manifest.ps1'
  'scripts/invoke-verification-command.ps1'
  'scripts/run-portal-filter-typography-focused-contracts.ps1'
  'scripts/verification-log-metadata.psm1'
)
foreach ($path in $declaredFiles) {
  Add-ScopePath $path
}

$declaredTrees = @(
  @{ path = 'apps/admin/src/components/chart'; extensions = @('.ts', '.vue') }
  @{ path = 'apps/admin/src/editor-components'; extensions = @('.ts', '.vue') }
  @{ path = 'apps/backend/src/modules/analysis'; extensions = @('.ts') }
  @{ path = 'apps/backend/src/modules/dashboard-resolution'; extensions = @('.ts') }
  @{ path = 'apps/backend/src/modules/dashboard'; extensions = @('.ts') }
  @{ path = 'apps/backend/src/modules/data'; extensions = @('.ts') }
  @{ path = 'apps/backend/src/modules/portal'; extensions = @('.ts') }
  @{ path = 'apps/backend/src/modules/publish'; extensions = @('.ts') }
  @{ path = 'apps/portal/src'; extensions = @('.ts', '.vue') }
  @{ path = 'apps/shared'; extensions = @('.ts', '.vue') }
  @{ path = 'packages/schemas/src'; extensions = @('.ts') }
)
foreach ($tree in $declaredTrees) {
  Add-ScopeTree $tree.path $tree.extensions
}

$toolNamePattern = '^(boundedAsyncPool|cartesian|chart|dashboard|gauge|horizontalBar|metricCard|portal).+\.(mjs|cjs)$'
foreach ($item in Get-ChildItem -LiteralPath (Join-Path $workspace 'tools') -File) {
  if ($item.Name -match $toolNamePattern) {
    Add-ScopePath ([IO.Path]::GetRelativePath($workspace, $item.FullName))
  }
}

$evidenceDirectoryRelative = 'artifacts/portal-filter-typography-consistency'
$evidenceDirectory = Join-Path $workspace $evidenceDirectoryRelative
foreach ($item in Get-ChildItem -LiteralPath $evidenceDirectory -File) {
  if ($item.Name -ne 'verification-manifest.json') {
    Add-ScopePath ([IO.Path]::GetRelativePath($workspace, $item.FullName))
  }
}

$requiredEvidenceFiles = @(
  'acceptance.json'
  'phase-a-data-revision-atomic.json'
  'phase-a-publish-activation.json'
  'filter-three-surface.json'
  'typography-three-surface.json'
)
foreach ($requiredName in $requiredEvidenceFiles) {
  $requiredPath = Join-Path $evidenceDirectory $requiredName
  if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) {
    throw "Missing required evidence file: $evidenceDirectoryRelative/$requiredName"
  }
}
$screenshotCount = @(Get-ChildItem -LiteralPath $evidenceDirectory -File -Filter '*.png').Count
if ($screenshotCount -le 0) {
  throw "Missing rendered .png screenshot evidence in $evidenceDirectoryRelative"
}

$files = foreach ($relativePath in ($scopePaths | Sort-Object)) {
  $absolutePath = Join-Path $workspace $relativePath
  if (-not (Test-Path -LiteralPath $absolutePath -PathType Leaf)) {
    continue
  }
  $item = Get-Item -LiteralPath $absolutePath
  [pscustomobject]@{
    path = $relativePath
    sha256 = (Get-FileHash -LiteralPath $absolutePath -Algorithm SHA256).Hash.ToLowerInvariant()
    bytes = $item.Length
  }
}

function Get-Sha256Text([string]$Value) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($Value)
  $hash = [Security.Cryptography.SHA256]::HashData($bytes)
  return [Convert]::ToHexString($hash).ToLowerInvariant()
}

$scopeTreeMaterial = ($files | ForEach-Object { "$($_.path)`0$($_.sha256)`0$($_.bytes)" }) -join "`n"
$scopeTreeSha256 = Get-Sha256Text $scopeTreeMaterial

$patchPath = Join-Path $workspace '.tmp\portal-filter-typography-verification.patch'
New-Item -ItemType Directory -Path (Split-Path -Parent $patchPath) -Force | Out-Null
Push-Location $workspace
try {
  git diff --binary --full-index HEAD --output=$patchPath
  if ($LASTEXITCODE -ne 0) {
    throw 'git diff failed while generating verification manifest'
  }
} finally {
  Pop-Location
}
$trackedPatchSha256 = (Get-FileHash -LiteralPath $patchPath -Algorithm SHA256).Hash.ToLowerInvariant()
Remove-Item -LiteralPath $patchPath -Force

$logDefinitions = @(
  @{ name = 'publish-activation'; path = 'artifacts/portal-filter-typography-consistency/publish-activation.log'; command = "pwsh -NoLogo -NoProfile -Command 'node tools/portalPublishActivationQa.mjs'"; environment = @{} }
  @{ name = 'data-revision-atomic'; path = 'artifacts/portal-filter-typography-consistency/data-revision-atomic.log'; command = "pwsh -NoLogo -NoProfile -Command 'node tools/portalDataRevisionAtomicQa.mjs'"; environment = @{} }
  @{ name = 'filter-three-surface'; path = 'artifacts/portal-filter-typography-consistency/filter-three-surface.log'; command = "pwsh -NoLogo -NoProfile -Command 'Remove-Item Env:QA_SKIP_CONTRACTS -ErrorAction SilentlyContinue; Remove-Item Env:QA_SCENARIO -ErrorAction SilentlyContinue; Remove-Item Env:QA_SURFACE -ErrorAction SilentlyContinue; node tools/dashboardFilterThreeSurfaceQa.mjs'"; environment = @{} }
  @{ name = 'typography-three-surface'; path = 'artifacts/portal-filter-typography-consistency/typography-three-surface.log'; command = "pwsh -NoLogo -NoProfile -Command 'node tools/dashboardTypographyThreeSurfaceQa.mjs'"; environment = @{} }
  @{ name = 'canvas-presentation-parity'; path = 'artifacts/portal-filter-typography-consistency/canvas-presentation-parity.log'; command = "pwsh -NoLogo -NoProfile -Command 'node tools/dashboardCanvasPresentationParityQa.mjs'"; environment = @{} }
  @{ name = 'ordering-parity'; path = 'artifacts/portal-filter-typography-consistency/ordering-parity.log'; command = "pwsh -NoLogo -NoProfile -Command 'node tools/chartOrderingThreeSurfaceQa.cjs'"; environment = @{} }
  @{ name = 'focused-contracts'; path = 'artifacts/portal-filter-typography-consistency/focused-contracts.log'; command = "pwsh -NoLogo -NoProfile -Command '& scripts/run-portal-filter-typography-focused-contracts.ps1'"; environment = @{} }
  @{ name = 'backend-focused-tests'; path = 'artifacts/portal-filter-typography-consistency/backend-focused-tests.log'; command = "pwsh -NoLogo -NoProfile -Command 'npm --workspace @sanqingqi/backend test -- --runInBand modules/analysis/analysis.service.spec.ts modules/dashboard/dashboard.controller.filter-options.spec.ts modules/dashboard/dashboard.service.row-permission.spec.ts modules/portal/portal.service.real-data.spec.ts modules/publish/dashboard-publish-bundle.service.spec.ts'"; environment = @{} }
  @{ name = 'schemas-build'; path = 'artifacts/portal-filter-typography-consistency/schemas-build.log'; command = "pwsh -NoLogo -NoProfile -Command 'npm --workspace @sanqingqi/schemas run build'"; environment = @{} }
  @{ name = 'admin-build'; path = 'artifacts/portal-filter-typography-consistency/admin-build.log'; command = "pwsh -NoLogo -NoProfile -Command 'npm --workspace @sanqingqi/admin run build'"; environment = @{} }
  @{ name = 'portal-build'; path = 'artifacts/portal-filter-typography-consistency/portal-build.log'; command = "pwsh -NoLogo -NoProfile -Command 'npm --workspace @sanqingqi/portal run build'"; environment = @{} }
  @{ name = 'backend-build'; path = 'artifacts/portal-filter-typography-consistency/backend-build.log'; command = "pwsh -NoLogo -NoProfile -Command 'npm --workspace @sanqingqi/backend run build'"; environment = @{} }
)

$verificationLogs = foreach ($definition in $logDefinitions) {
  $absolutePath = Join-Path $workspace $definition.path
  $expectedEnvironmentJson = $definition.environment | ConvertTo-Json -Depth 100 -Compress
  $metadata = Read-VerificationLogMetadata `
    -LogPath $absolutePath `
    -ExpectedCommand $definition.command `
    -ExpectedWorkingDirectory $workspace `
    -ExpectedEnvironmentJson $expectedEnvironmentJson
  [pscustomobject]@{
    name = $definition.name
    command = $metadata.command
    cwd = $metadata.cwd
    environment = $metadata.environment
    exitCode = $metadata.exitCode
    startedAt = $metadata.startedAt
    finishedAt = $metadata.finishedAt
    durationSeconds = $metadata.durationSeconds
    rawLogPath = $definition.path
    sha256 = (Get-FileHash -LiteralPath $absolutePath -Algorithm SHA256).Hash.ToLowerInvariant()
    bytes = (Get-Item -LiteralPath $absolutePath).Length
  }
}

$manifest = [ordered]@{
  generatedAt = (Get-Date).ToString('o')
  branch = (git -C $workspace branch --show-current).Trim()
  head = (git -C $workspace rev-parse HEAD).Trim()
  trackedPatchSha256 = $trackedPatchSha256
  scopeTreeSha256 = $scopeTreeSha256
  declaredScope = [ordered]@{
    files = $declaredFiles
    trees = @($declaredTrees | ForEach-Object { [ordered]@{ path = $_.path; extensions = $_.extensions } })
    toolNamePattern = $toolNamePattern
    evidenceDirectory = $evidenceDirectoryRelative
    excluded = @($manifestRelativePath)
    requiredEvidenceFiles = $requiredEvidenceFiles
    screenshotCount = $screenshotCount
  }
  fileCount = @($files).Count
  files = @($files)
  verificationLogs = @($verificationLogs)
}

$manifest | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $manifestPath -Encoding utf8
Write-Output ($manifest | ConvertTo-Json -Depth 5)
