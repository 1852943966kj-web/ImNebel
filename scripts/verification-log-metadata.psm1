Set-StrictMode -Version Latest

function Read-SingleVerificationLogField {
  param(
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string[]]$Lines,

    [Parameter(Mandatory = $true)]
    [string]$Prefix,

    [Parameter(Mandatory = $true)]
    [string]$LogPath
  )

  $matches = @($Lines | Where-Object { $_.StartsWith("$Prefix ", [StringComparison]::Ordinal) })
  if ($matches.Count -ne 1) {
    throw "$Prefix header must occur exactly once in $LogPath"
  }
  return $matches[0].Substring($Prefix.Length + 1)
}

function ConvertTo-CanonicalVerificationValue {
  param([AllowNull()]$Value)

  if ($null -eq $Value) { return $null }
  if ($Value -is [string] -or $Value -is [ValueType]) { return $Value }
  if ($Value -is [Collections.IDictionary]) {
    $ordered = [ordered]@{}
    foreach ($key in @($Value.Keys | ForEach-Object { [string]$_ } | Sort-Object)) {
      $ordered[$key] = ConvertTo-CanonicalVerificationValue $Value[$key]
    }
    return [pscustomobject]$ordered
  }
  if ($Value -is [Collections.IEnumerable]) {
    return @($Value | ForEach-Object { ConvertTo-CanonicalVerificationValue $_ })
  }
  $object = [ordered]@{}
  foreach ($property in @($Value.PSObject.Properties | Sort-Object Name)) {
    $object[$property.Name] = ConvertTo-CanonicalVerificationValue $property.Value
  }
  return [pscustomobject]$object
}

function ConvertFrom-VerificationEnvironmentJson {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Json,

    [Parameter(Mandatory = $true)]
    [string]$FieldName,

    [Parameter(Mandatory = $true)]
    [string]$LogPath
  )

  try {
    $value = $Json | ConvertFrom-Json
  } catch {
    throw "$FieldName must be valid JSON in $LogPath"
  }
  if ($null -eq $value -or $value -isnot [pscustomobject]) {
    throw "$FieldName must be a JSON object in $LogPath"
  }
  return ConvertTo-CanonicalVerificationValue $value
}

function Normalize-VerificationWorkingDirectory {
  param([Parameter(Mandatory = $true)][string]$Path)

  $fullPath = [IO.Path]::GetFullPath($Path.Trim())
  return $fullPath.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
}

function Read-VerificationLogMetadata {
  [CmdletBinding()]
  param(
    [Parameter(Mandatory = $true)]
    [string]$LogPath,

    [Parameter(Mandatory = $true)]
    [string]$ExpectedCommand,

    [Parameter(Mandatory = $true)]
    [string]$ExpectedWorkingDirectory,

    [Parameter(Mandatory = $true)]
    [string]$ExpectedEnvironmentJson
  )

  $lines = @(Get-Content -LiteralPath $LogPath)
  $startedHeaders = @($lines | Where-Object { $_.StartsWith('STARTED_AT ', [StringComparison]::Ordinal) })
  if ($startedHeaders.Count -ne 1) {
    throw "STARTED_AT header must occur exactly once in $LogPath"
  }
  $startedIndex = [Array]::IndexOf($lines, $startedHeaders[0])
  if ($startedIndex -lt 0) { throw "Missing STARTED_AT in $LogPath" }
  $headerLines = if ($startedIndex -eq 0) { @() } else { @($lines[0..($startedIndex - 1)]) }

  $command = Read-SingleVerificationLogField $headerLines 'COMMAND' $LogPath
  $cwd = Read-SingleVerificationLogField $headerLines 'CWD' $LogPath
  $environmentText = Read-SingleVerificationLogField $headerLines 'ENV' $LogPath
  $startedAtText = Read-SingleVerificationLogField $lines 'STARTED_AT' $LogPath
  $finishedAtText = Read-SingleVerificationLogField $lines 'FINISHED_AT' $LogPath
  $durationText = Read-SingleVerificationLogField $lines 'DURATION_SECONDS' $LogPath
  $exitText = Read-SingleVerificationLogField $lines 'EXIT_CODE' $LogPath

  if ($command.Trim() -cne $ExpectedCommand.Trim()) {
    throw "COMMAND mismatch in $LogPath"
  }
  $normalizedCwd = Normalize-VerificationWorkingDirectory $cwd
  $normalizedExpectedCwd = Normalize-VerificationWorkingDirectory $ExpectedWorkingDirectory
  if (-not $normalizedCwd.Equals($normalizedExpectedCwd, [StringComparison]::OrdinalIgnoreCase)) {
    throw "CWD mismatch in $LogPath"
  }

  $environment = ConvertFrom-VerificationEnvironmentJson $environmentText 'ENV' $LogPath
  $expectedEnvironment = ConvertFrom-VerificationEnvironmentJson $ExpectedEnvironmentJson 'Expected ENV' $LogPath
  $environmentCanonical = $environment | ConvertTo-Json -Depth 100 -Compress
  $expectedEnvironmentCanonical = $expectedEnvironment | ConvertTo-Json -Depth 100 -Compress
  if ($environmentCanonical -cne $expectedEnvironmentCanonical) {
    throw "ENV mismatch in $LogPath"
  }

  $startedAt = [DateTimeOffset]::Parse($startedAtText, [Globalization.CultureInfo]::InvariantCulture)
  $finishedAt = [DateTimeOffset]::Parse($finishedAtText, [Globalization.CultureInfo]::InvariantCulture)
  if ($finishedAt -lt $startedAt) {
    throw "FINISHED_AT must not precede STARTED_AT in $LogPath"
  }
  $durationSeconds = 0.0
  $durationParsed = [double]::TryParse(
    $durationText,
    [Globalization.NumberStyles]::Float,
    [Globalization.CultureInfo]::InvariantCulture,
    [ref]$durationSeconds
  )
  if (-not $durationParsed -or $durationSeconds -lt 0) {
    throw "DURATION_SECONDS must be a non-negative number in $LogPath"
  }
  $observedDuration = ($finishedAt - $startedAt).TotalSeconds
  if ([Math]::Abs($durationSeconds - $observedDuration) -gt 0.01) {
    throw "DURATION_SECONDS mismatch in $LogPath"
  }
  $exitCode = 0
  if (-not [int]::TryParse($exitText, [ref]$exitCode)) {
    throw "EXIT_CODE must be an integer in $LogPath"
  }

  return [pscustomobject]@{
    command = $command
    cwd = $normalizedCwd
    environment = $environment
    exitCode = $exitCode
    startedAt = $startedAtText
    finishedAt = $finishedAtText
    durationSeconds = $durationSeconds
  }
}

Export-ModuleMember -Function Read-VerificationLogMetadata
