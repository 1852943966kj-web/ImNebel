$ErrorActionPreference = 'Stop'

$commands = @(
  @{ Executable = 'node'; Arguments = @('tools/portalPublishRevisionSync.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardFilterLinkage.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardFilterControlValue.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardEditorUsability.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/portalDashboardExperience.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/chartConfig.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/chartGeometry.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/chartRenderedMeasurement.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/chartRuntime2.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/gaugeDisplay.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/portalChartPresentation.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/portalDataRevisionAtomicQa.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/portalPublishActivationQa.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardCanvasPresentationParity.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardThreeChainDensity.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardTypographyThreeSurfaceQa.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardTypographyRenderedText.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardFilterThreeSurfaceQa.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/dashboardFilterResultEvidence.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/boundedAsyncPool.test.mjs') }
  @{ Executable = 'node'; Arguments = @('tools/portalFilterTypographyManifest.test.mjs') }
)

foreach ($command in $commands) {
  $display = "$($command.Executable) $($command.Arguments -join ' ')"
  Write-Output "COMMAND $display"
  & $command.Executable @($command.Arguments)
  $exitCode = $LASTEXITCODE
  Write-Output "COMMAND_EXIT_CODE $exitCode"
  if ($exitCode -ne 0) {
    throw "Focused contract failed: $display"
  }
}

Write-Output "FOCUSED_CONTRACT_COUNT $($commands.Count)"
