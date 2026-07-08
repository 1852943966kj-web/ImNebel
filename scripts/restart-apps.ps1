param(
  [switch]$BackendOnly,
  [switch]$AdminOnly,
  [switch]$NoStop,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
$LogDir = Join-Path $Root 'logs'
$BackendPort = 3000
$AdminPort = 5173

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

function Stop-PortProcess([int]$Port) {
  $connections = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  $processIds = @($connections | Select-Object -ExpandProperty OwningProcess -Unique)
  if ($processIds.Count -eq 0) {
    Write-Host "Port $Port has no listening process."
    return
  }

  foreach ($processId in $processIds) {
    try {
      $process = Get-Process -Id $processId -ErrorAction Stop
      Write-Host "Stopping PID $processId ($($process.ProcessName)) on port $Port..."
      Stop-Process -Id $processId -Force
    } catch {
      Write-Warning "Could not stop PID $processId on port ${Port}: $($_.Exception.Message)"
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

if ($BackendOnly -and $AdminOnly) {
  throw 'BackendOnly and AdminOnly cannot be used together.'
}

$StartBackend = -not $AdminOnly
$StartAdmin = -not $BackendOnly

Write-Step "Workspace: $Root"
Invoke-Step "Create log directory: $LogDir" { New-Item -ItemType Directory -Force -Path $LogDir | Out-Null }

if (-not $NoStop) {
  if ($StartBackend) { Invoke-Step "Stop backend process on port $BackendPort" { Stop-PortProcess $BackendPort } }
  if ($StartAdmin) { Invoke-Step "Stop admin process on port $AdminPort" { Stop-PortProcess $AdminPort } }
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

Write-Host ''
Write-Host 'Backend: http://localhost:3000'
Write-Host 'Admin:   http://localhost:5173'
Write-Host "Logs:    $LogDir"
Write-Host ''
Write-Host 'Useful commands:'
Write-Host '  Get-Content -Wait logs/backend.out.log'
Write-Host '  Get-Content -Wait logs/backend.err.log'
Write-Host '  Get-Content -Wait logs/admin.out.log'
Write-Host '  Get-Content -Wait logs/admin.err.log'
