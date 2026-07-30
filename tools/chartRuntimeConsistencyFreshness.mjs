import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

export const freshnessPath = 'artifacts/chart-runtime-consistency/source-freshness.json';

export const sourceFiles = [
  'apps/admin/src/components/chart/ChartBarGeometryControls.vue',
  'apps/admin/src/editor-components/canvas/EditorComponent.vue',
  'apps/admin/src/editor-components/chart/Attr.vue',
  'apps/admin/src/editor-components/chart/Component.vue',
  'apps/admin/src/stores/dashboardEditor.ts',
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardPreviewView.vue',
  'apps/backend/src/modules/analysis/analysis.service.spec.ts',
  'apps/backend/src/modules/analysis/analysis.service.ts',
  'apps/backend/src/modules/dashboard/dashboard.service.config.spec.ts',
  'apps/backend/src/modules/dashboard/dashboard.service.ts',
  'apps/backend/src/modules/publish/dashboard-publish-bundle.service.spec.ts',
  'apps/backend/src/modules/publish/dashboard-publish-bundle.service.ts',
  'apps/portal/src/App.vue',
  'apps/portal/src/services/api.ts',
  'apps/portal/src/views/portal/PortalDashboardView.vue',
  'apps/shared/apiError.ts',
  'apps/shared/cartesianLabelCollisionSolver.ts',
  'apps/shared/cartesianLabelLayout.ts',
  'apps/shared/categoryAxisLayout.ts',
  'apps/shared/categoryNavigator.ts',
  'apps/shared/chartConfig.ts',
  'apps/shared/chartGeometry.ts',
  'apps/shared/chartRenderedMeasurement.ts',
  'apps/shared/chartRuntimeOption.ts',
  'apps/shared/chartViewport.ts',
  'apps/shared/chartVisualConfig.ts',
  'apps/shared/components/DashboardReadingGrid.vue',
  'apps/shared/components/DashboardCanvasPresentationRenderer.vue',
  'apps/shared/components/MetricCardRenderer.vue',
  'apps/shared/components/RuntimeChartRenderer.vue',
  'apps/shared/dashboardInteractions.ts',
  'apps/shared/dashboardCanvasPresentation.ts',
  'apps/shared/dashboardLayoutVariants.ts',
  'apps/shared/dashboardPreviewLayout.ts',
  'apps/shared/dashboardReadingViewport.ts',
  'apps/shared/metricCard.ts',
  'packages/schemas/src/chart-runtime.ts',
  'packages/schemas/src/dashboard-sync.ts',
  'packages/schemas/src/dashboard-theme.ts',
  'tools/analysisChartAssetProducer.test.mjs',
  'tools/apiErrorCancellation.test.mjs',
  'tools/cartesianLabelCollisionSolver.test.mjs',
  'tools/cartesianLabelCollisionThreeSurfaceQa.mjs',
  'tools/cartesianLabelCollisionThreeSurfaceQa.test.mjs',
  'tools/cartesianChartReadability.test.mjs',
  'tools/chartConfig.test.mjs',
  'tools/chartGeometry.test.mjs',
  'tools/chartGeometryLabelEvidence.mjs',
  'tools/chartGeometryLabelEvidence.test.mjs',
  'tools/chartGeometryRealPageQa.mjs',
  'tools/chartGeometrySurfaceMatrix.mjs',
  'tools/chartGeometrySurfaceMatrix.test.mjs',
  'tools/chartOrderingRealPageQa.mjs',
  'tools/chartOrderingThreeSurfaceQa.cjs',
  'tools/chartRuntimeConsistencyAcceptance.test.mjs',
  'tools/chartRuntimeConsistencyFreshness.mjs',
  'tools/chartRuntime2.test.mjs',
  'tools/chartViewport.test.mjs',
  'tools/dashboardChartImport.test.mjs',
  'tools/dashboardCanvasPresentation.test.mjs',
  'tools/dashboardCanvasPresentationParity.mjs',
  'tools/dashboardCanvasPresentationParity.test.mjs',
  'tools/dashboardCanvasPresentationParityQa.mjs',
  'tools/dashboardEditorUsability.test.mjs',
  'tools/dashboardFinalVisualQaGeometry.mjs',
  'tools/dashboardFilterLinkage.test.mjs',
  'tools/dashboardInteractionRealPageQa.mjs',
  'tools/dashboardInteractionPointGeometry.mjs',
  'tools/dashboardInteractionPointGeometry.test.mjs',
  'tools/dashboardInteractionThreeSurfaceQa.mjs',
  'tools/dashboardInteractions.test.mjs',
  'tools/dashboardLayoutVariants.test.mjs',
  'tools/dashboardLinkageButtonContrastQa.mjs',
  'tools/dashboardNullCategoryInteractionQa.mjs',
  'tools/dashboardPrototypeReferenceParity.test.mjs',
  'tools/dashboardResponsivePerformance.test.mjs',
  'tools/dashboardRuntime.test.mjs',
  'tools/dashboardSelectionFeedback.test.mjs',
  'tools/dashboardThreeChainDensity.mjs',
  'tools/dashboardThreeChainDensity.test.mjs',
  'tools/metricCard.test.mjs',
  'tools/metricCardDomFit.test.mjs',
  'tools/metricCardRenderer.test.mjs',
  'tools/portalDashboardExperience.test.mjs',
  'tools/portalDashboardReadingQa.mjs',
  'tools/renderMetrics.test.mjs',
  'tools/sessionRecovery.test.mjs',
];

export const evidenceFiles = [
  'artifacts/chart-runtime-consistency/acceptance.json',
  'artifacts/chart-runtime-consistency/dashboard-canvas-presentation-parity-qa.json',
  'artifacts/chart-runtime-consistency/dashboard-interaction-real-page-qa.json',
  'artifacts/chart-runtime-consistency/dashboard-interaction-three-surface-qa.json',
  'artifacts/chart-runtime-consistency/dashboard-linkage-button-contrast-qa.json',
  'artifacts/chart-runtime-consistency/dashboard-null-category-interaction-qa.json',
  'artifacts/chart-runtime-consistency/portal-dashboard-reading-qa.json',
  'artifacts/chart-runtime-consistency/portal-dashboard-reading-1280x720.png',
  'artifacts/chart-runtime-consistency/portal-dashboard-reading-1440x900.png',
  'artifacts/chart-runtime-consistency/portal-dashboard-reading-1920x1080.png',
  'artifacts/chart-runtime-consistency/three-surface-ordering-qa.json',
  'artifacts/chart-runtime-consistency/three-surface-ordering-real-page-qa.json',
  'artifacts/chart-geometry-final/visual-evidence.json',
  'artifacts/chart-geometry-final/analysis-editor.png',
  'artifacts/chart-geometry-final/dashboard-editor.png',
  'artifacts/chart-geometry-final/portal-dashboard.png',
  'artifacts/chart-geometry-final/collision-separate-labels-dashboard-editor.png',
  'artifacts/chart-geometry-final/collision-separate-labels-analysis-editor.png',
  'artifacts/chart-geometry-final/collision-separate-labels-portal-dashboard.png',
  'artifacts/chart-geometry-final/collision-local-two-label-collision-dashboard-editor.png',
  'artifacts/chart-geometry-final/collision-local-two-label-collision-analysis-editor.png',
  'artifacts/chart-geometry-final/collision-local-two-label-collision-portal-dashboard.png',
  'artifacts/chart-geometry-final/collision-guide-required-dashboard-editor.png',
  'artifacts/chart-geometry-final/collision-guide-required-analysis-editor.png',
  'artifacts/chart-geometry-final/collision-guide-required-portal-dashboard.png',
  'artifacts/chart-geometry-final/collision-reference-dense-combo-dashboard-editor.png',
  'artifacts/chart-geometry-final/collision-reference-dense-combo-analysis-editor.png',
  'artifacts/chart-geometry-final/collision-reference-dense-combo-portal-dashboard.png',
  'artifacts/chart-label-collision/three-surface-qa.json',
  'artifacts/chart-label-collision/dashboard-editor.png',
  'artifacts/chart-label-collision/analysis-editor.png',
  'artifacts/chart-label-collision/portal-dashboard.png',
];

export const gateFiles = [
  'artifacts/chart-runtime-consistency/full-gates/npm-test-final.out.log',
  'artifacts/chart-runtime-consistency/full-gates/npm-test-final.err.log',
  'artifacts/chart-runtime-consistency/full-gates/npm-test-final.exit',
  'artifacts/chart-runtime-consistency/full-gates/npm-build.out.log',
  'artifacts/chart-runtime-consistency/full-gates/npm-build.err.log',
  'artifacts/chart-runtime-consistency/full-gates/npm-build.exit',
  'artifacts/chart-runtime-consistency/full-gates/npm-lint.out.log',
  'artifacts/chart-runtime-consistency/full-gates/npm-lint.err.log',
  'artifacts/chart-runtime-consistency/full-gates/npm-lint.exit',
  'artifacts/chart-runtime-consistency/full-gates/check-encoding.out.log',
  'artifacts/chart-runtime-consistency/full-gates/check-encoding.err.log',
  'artifacts/chart-runtime-consistency/full-gates/check-encoding.exit',
  'artifacts/chart-runtime-consistency/full-gates/git-diff-check.out.log',
  'artifacts/chart-runtime-consistency/full-gates/git-diff-check.err.log',
  'artifacts/chart-runtime-consistency/full-gates/git-diff-check.exit',
];

function absolute(path) {
  return resolve(root, path);
}

async function fileRecord(path) {
  const filePath = absolute(path);
  const [buffer, info] = await Promise.all([readFile(filePath), stat(filePath)]);
  return {
    path,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    mtimeMs: Number(info.mtimeMs),
    size: Number(info.size),
  };
}

async function git(args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd: root,
    windowsHide: true,
    maxBuffer: 20 * 1024 * 1024,
  });
  return String(stdout || '').trim();
}

export async function currentGitHead() {
  return git(['rev-parse', 'HEAD']);
}

export async function scopedChangedSourceFiles() {
  const [tracked, untracked] = await Promise.all([
    git(['diff', '--name-only', '--', 'apps', 'packages/schemas', 'tools']),
    git(['ls-files', '--others', '--exclude-standard', '--', 'apps', 'packages/schemas', 'tools']),
  ]);
  return [...new Set([
    ...tracked.split(/\r?\n/),
    ...untracked.split(/\r?\n/),
  ]
    .map((path) => path.trim().replace(/\\/g, '/'))
    .filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
}

async function gateExitRecords() {
  const exitFiles = gateFiles.filter((path) => path.endsWith('.exit'));
  return Promise.all(exitFiles.map(async (path) => ({
    path,
    exitCode: Number(String(await readFile(absolute(path), 'utf8')).trim()),
  })));
}

export async function buildFreshnessSnapshot() {
  const [gitHead, changedSourceFiles, sourceRecords, evidenceRecords, gateRecords, gateExits] = await Promise.all([
    currentGitHead(),
    scopedChangedSourceFiles(),
    Promise.all(sourceFiles.map(fileRecord)),
    Promise.all(evidenceFiles.map(fileRecord)),
    Promise.all(gateFiles.map(fileRecord)),
    gateExitRecords(),
  ]);
  const maxSourceMtimeMs = Math.max(...sourceRecords.map((record) => record.mtimeMs), 0);
  const minEvidenceMtimeMs = Math.min(...evidenceRecords.map((record) => record.mtimeMs), Number.POSITIVE_INFINITY);
  const minGateMtimeMs = Math.min(...gateRecords.map((record) => record.mtimeMs), Number.POSITIVE_INFINITY);
  const failedGates = gateExits.filter((record) => record.exitCode !== 0);
  const sourceFileSet = new Set(sourceFiles);
  const missingSourceFiles = changedSourceFiles.filter((path) => !sourceFileSet.has(path));
  return {
    schemaVersion: 1,
    ok: failedGates.length === 0
      && missingSourceFiles.length === 0
      && minEvidenceMtimeMs >= maxSourceMtimeMs - 2
      && minGateMtimeMs >= maxSourceMtimeMs - 2,
    generatedAt: new Date().toISOString(),
    gitHead,
    scope: {
      changedSourceFiles,
      missingSourceFiles,
      sourceFileCount: sourceFiles.length,
      changedSourceFileCount: changedSourceFiles.length,
    },
    sourceFiles: sourceRecords,
    evidenceFiles: evidenceRecords,
    gateFiles: gateRecords,
    gateExits,
    freshness: {
      maxSourceMtimeMs,
      minEvidenceMtimeMs,
      minGateMtimeMs,
      evidenceAfterSource: minEvidenceMtimeMs >= maxSourceMtimeMs - 2,
      gatesAfterSource: minGateMtimeMs >= maxSourceMtimeMs - 2,
    },
  };
}

export async function writeFreshnessSnapshot(outputPath = freshnessPath) {
  const snapshot = await buildFreshnessSnapshot();
  const target = absolute(outputPath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return { snapshot, target };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { snapshot, target } = await writeFreshnessSnapshot();
  console.log(JSON.stringify({
    ok: snapshot.ok,
    target,
    gitHead: snapshot.gitHead,
    scope: snapshot.scope,
    freshness: snapshot.freshness,
    failedGates: snapshot.gateExits.filter((record) => record.exitCode !== 0),
  }, null, 2));
  if (!snapshot.ok) process.exitCode = 1;
}
