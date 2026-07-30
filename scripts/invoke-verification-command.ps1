param(
  [Parameter(Mandatory = $true)]
  [string]$LogPath,

  [Parameter(Mandatory = $true)]
  [string]$CommandText,

  [string]$WorkingDirectory = (Get-Location).Path,

  [hashtable]$Environment = @{}
)

$ErrorActionPreference = 'Stop'
$resolvedWorkingDirectory = (Resolve-Path -LiteralPath $WorkingDirectory).Path
$resolvedLogPath = if ([System.IO.Path]::IsPathRooted($LogPath)) {
  $LogPath
} else {
  Join-Path $resolvedWorkingDirectory $LogPath
}

$logDirectory = Split-Path -Parent $resolvedLogPath
if ($logDirectory) {
  New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
}

$previousEnvironment = @{}
foreach ($entry in $Environment.GetEnumerator()) {
  $previousEnvironment[$entry.Key] = [Environment]::GetEnvironmentVariable($entry.Key, 'Process')
  [Environment]::SetEnvironmentVariable($entry.Key, [string]$entry.Value, 'Process')
}

$startedAt = Get-Date
$outputLines = [System.Collections.Generic.List[string]]::new()
$exitCode = 0
Push-Location $resolvedWorkingDirectory
try {
  $scriptBlock = [ScriptBlock]::Create($CommandText)
  & $scriptBlock 2>&1 | ForEach-Object {
    $line = $_.ToString()
    $outputLines.Add($line)
    Write-Output $line
  }
  if ($null -ne $LASTEXITCODE) {
    $exitCode = [int]$LASTEXITCODE
  }
} catch {
  $exitCode = 1
  $line = $_.Exception.ToString()
  $outputLines.Add($line)
  Write-Output $line
} finally {
  Pop-Location
  foreach ($entry in $Environment.GetEnumerator()) {
    [Environment]::SetEnvironmentVariable($entry.Key, $previousEnvironment[$entry.Key], 'Process')
  }
}

$finishedAt = Get-Date
$durationSeconds = [Math]::Round(($finishedAt - $startedAt).TotalSeconds, 3)
$environmentJson = if ($Environment.Count -eq 0) {
  '{}'
} else {
  $Environment | ConvertTo-Json -Compress
}
$logLines = @(
  "COMMAND pwsh -NoLogo -NoProfile -Command '$CommandText'"
  "CWD $resolvedWorkingDirectory"
  "ENV $environmentJson"
  "STARTED_AT $($startedAt.ToString('o'))"
  "FINISHED_AT $($finishedAt.ToString('o'))"
  "DURATION_SECONDS $durationSeconds"
) + $outputLines + "EXIT_CODE $exitCode"
$logLines | Set-Content -LiteralPath $resolvedLogPath -Encoding utf8

exit $exitCode
