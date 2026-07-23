param(
  [switch]$BackendOnly,
  [switch]$AdminOnly,
  [switch]$PortalOnly,
  [switch]$NoStop,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
$LogDir = Join-Path $Root 'logs'
$BackendPort = 3000
$AdminPort = 5173
$PortalPort = 5174

function Write-Step($Message) {
  Write-Host "==> $Message"
}

function Invoke-Step($Description, [scriptblock]$Action) {
  if ($DryRun) {
    Write-Host "[dry-run] $Description"
    return
  }
  & $Action
}

function Stop-WorkspaceAppProcessTree([string]$AppName, [int]$Port) {
  $processes = @(Get-CimInstance Win32_Process)
  $processById = @{}
  foreach ($process in $processes) { $processById[[int]$process.ProcessId] = $process }

  $rootPattern = [regex]::Escape([string]$Root)
  $workspacePackage = "@sanqingqi/$AppName"
  $seeds = [System.Collections.Generic.HashSet[int]]::new()
  $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($processId in @($connections | Select-Object -ExpandProperty OwningProcess -Unique)) {
    [void]$seeds.Add([int]$processId)
  }

  foreach ($process in $processes) {
    $commandLine = [string]$process.CommandLine
    if ($commandLine -notmatch $rootPattern) { continue }
    $matchesApp = $commandLine.Contains($workspacePackage)
    if ($AppName -eq 'backend') {
      $matchesApp = $matchesApp -or $commandLine.Contains('@nestjs\cli') -or $commandLine.Contains('apps\backend\dist\main')
    }
    if ($matchesApp) { [void]$seeds.Add([int]$process.ProcessId) }
  }

  if ($seeds.Count -eq 0) {
    Write-Host "No $AppName process tree found for port $Port."
    return
  }

  $treeIds = [System.Collections.Generic.HashSet[int]]::new()
  $queue = [System.Collections.Generic.Queue[int]]::new()
  foreach ($seed in $seeds) {
    if ($treeIds.Add($seed)) { $queue.Enqueue($seed) }
  }
  while ($queue.Count -gt 0) {
    $currentId = $queue.Dequeue()
    foreach ($child in $processes | Where-Object { [int]$_.ParentProcessId -eq $currentId }) {
      $childId = [int]$child.ProcessId
      if ($treeIds.Add($childId)) { $queue.Enqueue($childId) }
    }
  }

  foreach ($seed in @($seeds)) {
    $current = $processById[$seed]
    while ($current) {
      $parentId = [int]$current.ParentProcessId
      if ($parentId -le 0 -or $parentId -eq $PID -or -not $processById.ContainsKey($parentId)) { break }
      $parent = $processById[$parentId]
      $parentCommand = [string]$parent.CommandLine
      $parentBelongsToApp = $parentCommand.Contains($workspacePackage) -or $parentCommand -match $rootPattern
      if (-not $parentBelongsToApp) { break }
      [void]$treeIds.Add($parentId)
      $current = $parent
    }
  }

  $orderedIds = @($treeIds) | Sort-Object {
    $depth = 0
    $candidate = $processById[$_]
    while ($candidate -and $treeIds.Contains([int]$candidate.ParentProcessId)) {
      $depth++
      $candidate = $processById[[int]$candidate.ParentProcessId]
    }
    $depth
  } -Descending
  foreach ($processId in $orderedIds) {
    try {
      $process = Get-Process -Id $processId -ErrorAction Stop
      Write-Host "Stopping $AppName PID $processId ($($process.ProcessName))..."
      Stop-Process -Id $processId -Force
    } catch {
      Write-Warning "Could not stop $AppName PID ${processId}: $($_.Exception.Message)"
    }
  }
}

function Start-AppProcess([string]$Name, [string]$Arguments, [string]$LogPrefix) {
  Write-Host "Starting $Name..."
  $OutputLog = "$LogPrefix.out.log"
  $ErrorLog = "$LogPrefix.err.log"
  $process = Start-Process -FilePath 'npm.cmd' `
    -ArgumentList $Arguments `
    -WorkingDirectory $Root `
    -RedirectStandardOutput $OutputLog `
    -RedirectStandardError $ErrorLog `
    -WindowStyle Hidden `
    -PassThru
  Write-Host "$Name started. PID: $($process.Id). Logs: $OutputLog / $ErrorLog"
}

if (@($BackendOnly, $AdminOnly, $PortalOnly).Where({ $_ }).Count -gt 1) {
  throw 'BackendOnly, AdminOnly and PortalOnly cannot be used together.'
}

$HasExclusiveTarget = $BackendOnly -or $AdminOnly -or $PortalOnly
$StartBackend = -not $HasExclusiveTarget -or $BackendOnly
$StartAdmin = -not $HasExclusiveTarget -or $AdminOnly
$StartPortal = -not $HasExclusiveTarget -or $PortalOnly

Write-Step "Workspace: $Root"
Invoke-Step "Create log directory: $LogDir" { New-Item -ItemType Directory -Force -Path $LogDir | Out-Null }

if (-not $NoStop) {
  if ($StartBackend) { Invoke-Step "Stop backend process on port $BackendPort" { Stop-WorkspaceAppProcessTree 'backend' $BackendPort } }
  if ($StartAdmin) { Invoke-Step "Stop admin process on port $AdminPort" { Stop-WorkspaceAppProcessTree 'admin' $AdminPort } }
  if ($StartPortal) { Invoke-Step "Stop portal process on port $PortalPort" { Stop-WorkspaceAppProcessTree 'portal' $PortalPort } }
} else {
  Write-Step 'Skipping process stop because -NoStop was supplied.'
}

if ($StartBackend) {
  Invoke-Step 'Start backend dev server' {
    Start-AppProcess 'backend' '--workspace @sanqingqi/backend run start:dev' (Join-Path $LogDir 'backend')
  }
}

if ($StartAdmin) {
  Invoke-Step 'Start admin dev server' {
    Start-AppProcess 'admin' '--workspace @sanqingqi/admin run dev -- --host 0.0.0.0' (Join-Path $LogDir 'admin')
  }
}

if ($StartPortal) {
  Invoke-Step 'Start portal dev server' {
    Start-AppProcess 'portal' '--workspace @sanqingqi/portal run dev -- --host 0.0.0.0' (Join-Path $LogDir 'portal')
  }
}

Write-Host ''
Write-Host 'Backend: http://localhost:3000'
Write-Host 'Admin:   http://localhost:5173'
Write-Host 'Portal:  http://localhost:5174'
Write-Host "Logs:    $LogDir"
Write-Host ''
Write-Host 'Useful commands:'
Write-Host '  Get-Content -Wait logs/backend.out.log'
Write-Host '  Get-Content -Wait logs/backend.err.log'
Write-Host '  Get-Content -Wait logs/admin.out.log'
Write-Host '  Get-Content -Wait logs/admin.err.log'
Write-Host '  Get-Content -Wait logs/portal.out.log'
Write-Host '  Get-Content -Wait logs/portal.err.log'
