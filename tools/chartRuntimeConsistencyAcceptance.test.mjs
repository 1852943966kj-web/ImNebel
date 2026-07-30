import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  currentGitHead,
  evidenceFiles as REQUIRED_FRESHNESS_EVIDENCE_FILES,
  gateFiles as REQUIRED_FRESHNESS_GATE_FILES,
  scopedChangedSourceFiles,
  sourceFiles as REQUIRED_FRESHNESS_SOURCE_FILES,
} from './chartRuntimeConsistencyFreshness.mjs';

const acceptancePath = new URL('../artifacts/chart-runtime-consistency/acceptance.json', import.meta.url);
const acceptance = JSON.parse(await readFile(acceptancePath, 'utf8'));
const runtimeArtifact = (name) => new URL(`../artifacts/chart-runtime-consistency/${name}`, import.meta.url);
const geometryArtifact = (name) => new URL(`../artifacts/chart-geometry-final/${name}`, import.meta.url);
const labelCollisionArtifact = (name) => new URL(`../artifacts/chart-label-collision/${name}`, import.meta.url);
const workspaceFile = (name) => new URL(`../${name}`, import.meta.url);
const readJson = async (url) => JSON.parse(await readFile(url, 'utf8'));
const REQUIRED_COLLISION_FIXTURE_SCREENSHOTS = [
  'separate-labels',
  'local-two-label-collision',
  'guide-required',
  'reference-dense-combo',
].flatMap((fixtureName) => [
  'dashboard-editor',
  'analysis-editor',
  'portal-dashboard',
].map((surfaceRole) => `artifacts/chart-geometry-final/collision-${fixtureName}-${surfaceRole}.png`));

const currentChangedScope = await scopedChangedSourceFiles();
assert.ok(
  currentChangedScope.includes('apps/shared/dashboardCanvasPresentation.ts'),
  'freshness 作用域必须包含未跟踪的共享运行时代码，不能只扫描未跟踪 tools',
);
for (const requiredSource of [
  'apps/shared/dashboardCanvasPresentation.ts',
  'apps/shared/components/DashboardCanvasPresentationRenderer.vue',
  'tools/dashboardCanvasPresentationParityQa.mjs',
  'tools/dashboardThreeChainDensity.mjs',
  'apps/shared/cartesianLabelCollisionSolver.ts',
  'tools/cartesianLabelCollisionThreeSurfaceQa.mjs',
]) {
  assert.ok(REQUIRED_FRESHNESS_SOURCE_FILES.includes(requiredSource), `freshness sourceFiles 缺少 ${requiredSource}`);
}
for (const requiredEvidence of [
  'artifacts/chart-runtime-consistency/dashboard-canvas-presentation-parity-qa.json',
  'artifacts/chart-runtime-consistency/portal-dashboard-reading-1280x720.png',
  'artifacts/chart-geometry-final/analysis-editor.png',
  'artifacts/chart-label-collision/three-surface-qa.json',
  'artifacts/chart-label-collision/dashboard-editor.png',
]) {
  assert.ok(REQUIRED_FRESHNESS_EVIDENCE_FILES.includes(requiredEvidence), `freshness evidenceFiles 缺少 ${requiredEvidence}`);
}
for (const requiredEvidence of REQUIRED_COLLISION_FIXTURE_SCREENSHOTS) {
  assert.ok(REQUIRED_FRESHNESS_EVIDENCE_FILES.includes(requiredEvidence), `freshness evidenceFiles 缺少 ${requiredEvidence}`);
}

const REQUIRED_ISSUES = [
  'linkageStateAndFeedback',
  'linkageButtonContrast',
  'threeSurfaceOrdering',
  'integerAxisFormatting',
  'collisionDrivenGuideLines',
  'barGapControls',
  'seriesColorPriority',
  'portalReadingMode',
  'adaptiveCartesianLabels',
];

const REQUIRED_EVIDENCE_FIELDS = [
  'unitEvidence',
  'integrationEvidence',
  'surfaceEvidence',
  'realPageEvidence',
  'reviewEvidence',
];

assert.equal(acceptance.schemaVersion, 2, 'acceptance ledger schemaVersion must be 2');
assert.ok(acceptance.issues && typeof acceptance.issues === 'object', 'acceptance ledger must contain issues');
assert.ok(acceptance.evidenceChecks && typeof acceptance.evidenceChecks === 'object', 'acceptance ledger must contain structured evidenceChecks');

const failures = [];
const evidenceFiles = [];

function requireFile(url, label) {
  evidenceFiles.push({ url, label });
  if (!existsSync(url)) failures.push(`${label}: evidence file is missing at ${url.pathname}`);
}

async function fileDigestAndMtime(path) {
  const url = workspaceFile(path);
  const [buffer, info] = await Promise.all([readFile(url), stat(url)]);
  return {
    path,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    mtimeMs: Number(info.mtimeMs),
  };
}

function entryByPath(entries, path) {
  return (Array.isArray(entries) ? entries : []).find((entry) => entry?.path === path);
}

async function verifyFreshnessManifest(freshness) {
  if (freshness?.schemaVersion !== 1) failures.push('source freshness manifest: schemaVersion must be 1');
  if (freshness?.ok !== true) failures.push('source freshness manifest: ok must be true');
  if (!freshness?.gitHead || typeof freshness.gitHead !== 'string') failures.push('source freshness manifest: gitHead must be recorded');
  if (!freshness?.generatedAt || Number.isNaN(Date.parse(freshness.generatedAt))) failures.push('source freshness manifest: generatedAt must be an ISO timestamp');
  const currentHead = await currentGitHead().catch((error) => {
    failures.push(`source freshness manifest: cannot read current git HEAD: ${error?.message || error}`);
    return '';
  });
  if (freshness?.gitHead && currentHead && freshness.gitHead !== currentHead) {
    failures.push(`source freshness manifest: gitHead mismatch, manifest=${freshness.gitHead}, current=${currentHead}`);
  }
  const currentChangedSourceFiles = await scopedChangedSourceFiles().catch((error) => {
    failures.push(`source freshness manifest: cannot inspect changed source scope: ${error?.message || error}`);
    return [];
  });
  const manifestChangedSourceFiles = Array.isArray(freshness?.scope?.changedSourceFiles)
    ? freshness.scope.changedSourceFiles.map(String).sort((a, b) => a.localeCompare(b))
    : [];
  if (JSON.stringify(manifestChangedSourceFiles) !== JSON.stringify(currentChangedSourceFiles)) {
    failures.push('source freshness manifest: changed source scope does not match current git diff/untracked tools');
  }
  const sourceFileSet = new Set(REQUIRED_FRESHNESS_SOURCE_FILES);
  const missingCurrentSourceFiles = currentChangedSourceFiles.filter((path) => !sourceFileSet.has(path));
  if (missingCurrentSourceFiles.length > 0) {
    failures.push(`source freshness manifest: current changed source files missing from sourceFiles: ${missingCurrentSourceFiles.join(', ')}`);
  }
  const manifestMissingSourceFiles = Array.isArray(freshness?.scope?.missingSourceFiles) ? freshness.scope.missingSourceFiles : [];
  if (manifestMissingSourceFiles.length > 0) {
    failures.push(`source freshness manifest: manifest reports missing source files: ${manifestMissingSourceFiles.join(', ')}`);
  }

  const groups = [
    ['sourceFiles', REQUIRED_FRESHNESS_SOURCE_FILES],
    ['evidenceFiles', REQUIRED_FRESHNESS_EVIDENCE_FILES],
    ['gateFiles', REQUIRED_FRESHNESS_GATE_FILES],
  ];
  const currentGroups = {};
  for (const [groupName, requiredPaths] of groups) {
    currentGroups[groupName] = [];
    for (const path of requiredPaths) {
      const manifestEntry = entryByPath(freshness?.[groupName], path);
      if (!manifestEntry) {
        failures.push(`source freshness manifest: missing ${groupName}.${path}`);
        continue;
      }
      let current;
      try {
        current = await fileDigestAndMtime(path);
      } catch (error) {
        failures.push(`source freshness manifest: cannot read ${path}: ${error?.message || error}`);
        continue;
      }
      currentGroups[groupName].push(current);
      if (manifestEntry.sha256 !== current.sha256) {
        failures.push(`source freshness manifest: ${path} sha256 mismatch`);
      }
      if (Math.abs(Number(manifestEntry.mtimeMs) - current.mtimeMs) > 2) {
        failures.push(`source freshness manifest: ${path} mtime mismatch`);
      }
    }
  }

  for (const path of REQUIRED_FRESHNESS_GATE_FILES.filter((item) => item.endsWith('.exit'))) {
    const exitText = await readFile(workspaceFile(path), 'utf8').catch(() => '');
    if (String(exitText).trim() !== '0') {
      failures.push(`source freshness manifest: gate ${path} must record exit code 0, received ${JSON.stringify(String(exitText).trim())}`);
    }
  }

  const sourceMtimes = currentGroups.sourceFiles?.map((item) => item.mtimeMs) || [];
  const evidenceMtimes = currentGroups.evidenceFiles?.map((item) => item.mtimeMs) || [];
  const gateMtimes = currentGroups.gateFiles?.map((item) => item.mtimeMs) || [];
  const maxSourceMtime = Math.max(...sourceMtimes, 0);
  const minEvidenceMtime = Math.min(...evidenceMtimes, Number.POSITIVE_INFINITY);
  const minGateMtime = Math.min(...gateMtimes, Number.POSITIVE_INFINITY);
  if (!(minEvidenceMtime >= maxSourceMtime - 2)) {
    failures.push(`source freshness manifest: evidence files must be regenerated after source changes (maxSourceMtime=${maxSourceMtime}, minEvidenceMtime=${minEvidenceMtime})`);
  }
  if (!(minGateMtime >= maxSourceMtime - 2)) {
    failures.push(`source freshness manifest: gate logs must be regenerated after source changes (maxSourceMtime=${maxSourceMtime}, minGateMtime=${minGateMtime})`);
  }
}

function evidenceText(issueId, field, value) {
  const text = String(value || '').trim();
  if (!text) failures.push(`${issueId}: ${field} is empty`);
  if (/\bnot\s+required\b/i.test(text)) failures.push(`${issueId}: ${field} contains placeholder "Not required" instead of verifiable evidence`);
  if (/\bTODO\b|待补|占位|placeholder/i.test(text)) failures.push(`${issueId}: ${field} contains placeholder wording`);
}

function requireNumberAtLeast(actual, minimum, label) {
  if (!(Number(actual) >= Number(minimum))) failures.push(`${label}: expected >= ${minimum}, received ${actual}`);
}

function requireNumberAtMost(actual, maximum, label) {
  if (!(Number(actual) <= Number(maximum))) failures.push(`${label}: expected <= ${maximum}, received ${actual}`);
}

function collectSurfaceUnexpectedFailures(surface) {
  const recorded = Array.isArray(surface?.unexpectedFailures) ? surface.unexpectedFailures : [];
  const failedResponses = Array.isArray(surface?.failedResponses) ? surface.failedResponses : [];
  const requestFailures = Array.isArray(surface?.requestFailures) ? surface.requestFailures : [];
  const pageErrors = Array.isArray(surface?.pageErrors) ? surface.pageErrors : [];
  const legacyConsoleHttpFailures = (Array.isArray(surface?.consoleMessages) ? surface.consoleMessages : [])
    .filter((message) => message?.type === 'error' && /\b(?:4\d\d|5\d\d)\b|Failed to load resource|Internal Server Error/i.test(String(message?.text || '')))
    .map((message) => ({
      source: 'console',
      type: message.type,
      text: message.text,
    }));
  return [
    ...recorded,
    ...failedResponses.filter((item) => Number(item?.status) >= 400),
    ...requestFailures,
    ...pageErrors,
    ...legacyConsoleHttpFailures,
  ];
}

for (const issueId of REQUIRED_ISSUES) {
  const issue = acceptance.issues[issueId];
  if (!issue) {
    failures.push(`${issueId}: missing issue entry`);
    continue;
  }

  if (issue.status !== 'passed') {
    failures.push(`${issueId}: status is ${JSON.stringify(issue.status)}, expected "passed"`);
  }

  for (const field of REQUIRED_EVIDENCE_FIELDS) {
    const value = issue[field];
    if (typeof value !== 'string' || value.trim() === '') {
      failures.push(`${issueId}: ${field} is empty`);
    } else {
      evidenceText(issueId, field, value);
    }
  }
}

const extraIssues = Object.keys(acceptance.issues).filter((issueId) => !REQUIRED_ISSUES.includes(issueId));
for (const issueId of extraIssues) {
  failures.push(`${issueId}: unexpected issue entry`);
}

requireFile(runtimeArtifact('dashboard-interaction-real-page-qa.json'), 'linkage real-page QA');
requireFile(runtimeArtifact('dashboard-interaction-three-surface-qa.json'), 'three-surface linkage QA');
requireFile(runtimeArtifact('dashboard-null-category-interaction-qa.json'), 'null-category linkage QA');
requireFile(runtimeArtifact('dashboard-linkage-button-contrast-qa.json'), 'button contrast QA');
requireFile(runtimeArtifact('three-surface-ordering-qa.json'), 'service ordering QA');
requireFile(runtimeArtifact('three-surface-ordering-real-page-qa.json'), 'real-page ordering QA');
requireFile(runtimeArtifact('portal-dashboard-reading-qa.json'), 'portal reading QA');
requireFile(runtimeArtifact('source-freshness.json'), 'source freshness manifest');
requireFile(geometryArtifact('visual-evidence.json'), 'geometry visual evidence');
requireFile(labelCollisionArtifact('three-surface-qa.json'), 'adaptive Cartesian label three-surface QA');
for (const screenshotPath of REQUIRED_COLLISION_FIXTURE_SCREENSHOTS) {
  requireFile(workspaceFile(screenshotPath), `adaptive Cartesian fixture screenshot ${screenshotPath}`);
}

if (failures.length === 0) {
  const [
    linkage,
    threeSurfaceLinkage,
    nullCategoryLinkage,
    buttonContrast,
    ordering,
    realOrdering,
    portalReading,
    freshness,
    geometry,
    adaptiveCartesianLabels,
  ] = await Promise.all([
    readJson(runtimeArtifact('dashboard-interaction-real-page-qa.json')),
    readJson(runtimeArtifact('dashboard-interaction-three-surface-qa.json')),
    readJson(runtimeArtifact('dashboard-null-category-interaction-qa.json')),
    readJson(runtimeArtifact('dashboard-linkage-button-contrast-qa.json')),
    readJson(runtimeArtifact('three-surface-ordering-qa.json')),
    readJson(runtimeArtifact('three-surface-ordering-real-page-qa.json')),
    readJson(runtimeArtifact('portal-dashboard-reading-qa.json')),
    readJson(runtimeArtifact('source-freshness.json')),
    readJson(geometryArtifact('visual-evidence.json')),
    readJson(labelCollisionArtifact('three-surface-qa.json')),
  ]);

  await verifyFreshnessManifest(freshness);

  if (linkage.ok !== true) failures.push('linkage real-page QA: ok must be true');
  const bAttempts = Array.isArray(linkage.bAttempts)
    ? linkage.bAttempts
    : linkage.bAttempts ? [linkage.bAttempts] : [];
  if (!bAttempts.some((item) =>
    (item?.ok === true || item?.waitError === '')
      && Number(item?.timing?.paintMs) <= 34
      && Number(item?.businessResponse?.status) < 400,
  )) {
    failures.push('linkage real-page QA: must include at least one successful B attempt');
  }
  if (!linkage.targetDataEvidence || typeof linkage.targetDataEvidence !== 'object') {
    failures.push('linkage real-page QA: targetDataEvidence must not be empty');
  } else {
    for (const key of ['bTargetData', 'afterDelayedATargetData', 'clearTargetData', 'finalTargetData']) {
      if (!linkage.targetDataEvidence[key]) failures.push(`linkage real-page QA: targetDataEvidence.${key} is missing`);
    }
    if (!Array.isArray(linkage.targetDataEvidence.successfulAResponsesAfterB)) {
      failures.push('linkage real-page QA: successfulAResponsesAfterB must be recorded');
    }
  }

  const linkageSurfaces = Array.isArray(threeSurfaceLinkage.surfaces) ? threeSurfaceLinkage.surfaces : [];
  for (const surfaceName of ['admin-editor', 'portal']) {
    const surface = linkageSurfaces.find((item) => item?.name === surfaceName);
    if (!surface) {
      failures.push(`three-surface linkage QA: missing ${surfaceName}`);
      continue;
    }
    if (surface.ok !== true) failures.push(`three-surface linkage QA: ${surfaceName} ok must be true`);
    if (!(Number(surface.visibleHitPointCount) >= 2)) failures.push(`three-surface linkage QA: ${surfaceName} must have at least two real hit-tested points`);
    if (surface.switchVerified !== true) failures.push(`three-surface linkage QA: ${surfaceName} switchVerified must be true`);
    if (!surface.candidate?.pointB) failures.push(`three-surface linkage QA: ${surfaceName} candidate.pointB must be recorded`);
    if (!(Number(surface.timings?.selectionPaintBms) <= 34)) failures.push(`three-surface linkage QA: ${surfaceName} selectionPaintBms must be <= 34ms`);
  }

  const contrastStates = Array.isArray(buttonContrast.states)
    ? buttonContrast.states
    : Array.isArray(buttonContrast.records) ? buttonContrast.records : [];
  for (const stateName of ['default', 'hover', 'active', 'focus-visible', 'loading', 'disabled']) {
    const state = contrastStates.find((item) => item?.state === stateName || item?.name === stateName);
    if (!state) {
      failures.push(`button contrast QA: missing ${stateName} state`);
      continue;
    }
    if (!(Number(state.contrast) >= 4.5)) failures.push(`button contrast QA: ${stateName} contrast must be >= 4.5`);
  }

  if (ordering.ok !== true) failures.push('service ordering QA: ok must be true');
  if (realOrdering.ok !== true) failures.push('real-page ordering QA: ok must be true');
  const orderingComparisons = Object.values(realOrdering.comparisons || {}).flatMap((value) => Array.isArray(value) ? value : [value]);
  if (!orderingComparisons.some((item) => item?.categoriesEqual === true && item?.seriesEqual === true && Number(item?.left?.categoryCount) >= 80)) {
    failures.push('real-page ordering QA: must include a large category comparison with equal categories and series');
  }
  const orderingComparable = Array.isArray(realOrdering.comparisons?.dashboardPreviewToPortal)
    ? realOrdering.comparisons.dashboardPreviewToPortal.filter((item) => item?.orderComparable !== false)
    : [];
  const orderingMissing = Array.isArray(realOrdering.comparisonScope?.dashboardPortalMissingComponentIds)
    ? realOrdering.comparisonScope.dashboardPortalMissingComponentIds.map(String)
    : [];
  const orderingCheck = acceptance.evidenceChecks?.threeSurfaceOrderingRealPageQa || {};
  if (Object.prototype.hasOwnProperty.call(orderingCheck, 'dashboardPortalComparableCount') && Number(orderingComparable.length) !== Number(orderingCheck.dashboardPortalComparableCount)) {
    failures.push(`real-page ordering QA: dashboardPortalComparableCount expected ${orderingCheck.dashboardPortalComparableCount}, received ${orderingComparable.length}`);
  }
  if (Array.isArray(orderingCheck.dashboardPortalMissingComponentIds)) {
    const expectedMissing = orderingCheck.dashboardPortalMissingComponentIds.map(String).sort((a, b) => a.localeCompare(b));
    const actualMissing = orderingMissing.sort((a, b) => a.localeCompare(b));
    if (JSON.stringify(actualMissing) !== JSON.stringify(expectedMissing)) {
      failures.push(`real-page ordering QA: dashboardPortalMissingComponentIds expected ${JSON.stringify(expectedMissing)}, received ${JSON.stringify(actualMissing)}`);
    }
  }
  if (orderingComparable.some((item) => item?.ok !== true || item?.categoriesEqual !== true || item?.seriesEqual !== true)) {
    failures.push('real-page ordering QA: every comparable dashboard/portal chart must have identical categories and series');
  }

  const portalRecords = Array.isArray(portalReading.records) ? portalReading.records : [];
  if (!portalRecords.length) failures.push('portal reading QA: records must not be empty');
  for (const record of portalRecords) {
    if (Array.isArray(record.disallowedScrollOwners) && record.disallowedScrollOwners.length > 0) {
      failures.push(`portal reading QA: disallowed scroll owners in ${record.viewport?.width}x${record.viewport?.height}`);
    }
    if (!(Number(record.canvasVisibleRatio) >= 1)) failures.push(`portal reading QA: canvasVisibleRatio must be complete for ${record.viewport?.width}x${record.viewport?.height}`);
    if (!(Number(record.minimumTextContrast) >= 4.5)) failures.push(`portal reading QA: text contrast must be >= 4.5 for ${record.viewport?.width}x${record.viewport?.height}`);
  }

  const linkageCheck = acceptance.evidenceChecks?.dashboardInteractionThreeSurfaceQa || {};
  const linkageSurfaceChecks = linkageCheck.surfaces || {};
  for (const [surfaceName, expected] of Object.entries(linkageSurfaceChecks)) {
    const surface = linkageSurfaces.find((item) => item?.name === surfaceName);
    if (!surface) {
      failures.push(`structured evidenceChecks.dashboardInteractionThreeSurfaceQa: missing surface ${surfaceName}`);
      continue;
    }
    if (expected.ok === true && surface.ok !== true) {
      failures.push(`structured evidenceChecks.dashboardInteractionThreeSurfaceQa.${surfaceName}: ok must be true`);
    }
    requireNumberAtLeast(
      surface.visibleHitPointCount,
      expected.visibleHitPointCountMin,
      `structured evidenceChecks.dashboardInteractionThreeSurfaceQa.${surfaceName}.visibleHitPointCount`,
    );
    if (expected.switchVerified === true && surface.switchVerified !== true) {
      failures.push(`structured evidenceChecks.dashboardInteractionThreeSurfaceQa.${surfaceName}: switchVerified must be true`);
    }
    requireNumberAtMost(
      surface.timings?.selectionPaintBms,
      expected.selectionPaintBmsMax,
      `structured evidenceChecks.dashboardInteractionThreeSurfaceQa.${surfaceName}.selectionPaintBms`,
    );
    requireNumberAtMost(
      surface.timings?.clearPaintMs,
      expected.clearPaintMsMax,
      `structured evidenceChecks.dashboardInteractionThreeSurfaceQa.${surfaceName}.clearPaintMs`,
    );
  }

  if (nullCategoryLinkage.ok !== true) failures.push('null-category linkage QA: ok must be true');
  const nullSurfaces = Array.isArray(nullCategoryLinkage.surfaces) ? nullCategoryLinkage.surfaces : [];
  const nullCategoryCheck = acceptance.evidenceChecks?.dashboardNullCategoryInteractionQa || {};
  const nullField = String(nullCategoryLinkage.fixture?.field || '');
  if (!nullField) failures.push('null-category linkage QA: fixture.field must be recorded');
  for (const [surfaceName, expected] of Object.entries(nullCategoryCheck.surfaces || {})) {
    const surface = nullSurfaces.find((item) => item?.name === surfaceName);
    if (!surface) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa: missing surface ${surfaceName}`);
      continue;
    }
    if (expected.ok === true && surface.ok !== true) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: ok must be true`);
    }
    if (!Array.isArray(surface.unexpectedFailures)) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: unexpectedFailures must be recorded`);
    }
    const unexpectedFailures = collectSurfaceUnexpectedFailures(surface);
    if (Object.prototype.hasOwnProperty.call(expected, 'unexpectedFailureCount') && Number(unexpectedFailures.length) !== Number(expected.unexpectedFailureCount)) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: unexpectedFailureCount expected ${expected.unexpectedFailureCount}, received ${unexpectedFailures.length}`);
    }
    if (unexpectedFailures.length > 0) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: unexpected page/network failures must be empty, received ${JSON.stringify(unexpectedFailures.slice(0, 5))}`);
    }
    if (surface.nullEvidence?.requestSummary?.kind !== expected.nullFilterKind) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: nullFilterKind expected ${expected.nullFilterKind}, received ${surface.nullEvidence?.requestSummary?.kind}`);
    }
    requireNumberAtLeast(
      surface.nullEvidence?.requestSummary?.nullValueCount,
      expected.nullValueCountMin,
      `structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}.nullValueCount`,
    );
    if (Number(surface.nullEvidence?.responseRowCount) !== Number(expected.responseRowCount)) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: responseRowCount expected ${expected.responseRowCount}, received ${surface.nullEvidence?.responseRowCount}`);
    }
    if (surface.nullEvidence?.responseRows?.[0]?.[nullField] !== null) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: response first row must preserve null ${nullField}`);
    }
    if (!surface.nullPoint?.domTarget || Number(surface.nullPoint?.dataIndex) !== Number(nullCategoryLinkage.fixture?.nullDataIndex)) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: must record a real DOM-backed null hit point at fixture nullDataIndex`);
    }
    const selectedIndexes = (surface.nullState?.highlights || []).map((item) => Number(item?.dataIndex));
    for (const expectedIndex of expected.selectedIndexesAfterNull || []) {
      if (!selectedIndexes.includes(Number(expectedIndex))) {
        failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: selectedIndexesAfterNull missing ${expectedIndex}`);
      }
    }
    for (const forbiddenIndex of expected.forbiddenSelectedIndexesAfterNull || []) {
      if (selectedIndexes.includes(Number(forbiddenIndex))) {
        failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: selectedIndexesAfterNull must not include ${forbiddenIndex}`);
      }
    }
    const clearHighlightCount = Array.isArray(surface.clearState?.highlights) ? surface.clearState.highlights.length : NaN;
    if (Number(clearHighlightCount) !== Number(expected.clearHighlightCount)) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: clearHighlightCount expected ${expected.clearHighlightCount}, received ${clearHighlightCount}`);
    }
    if (surface.clearEvidence?.requestSummary?.emptyInteractionFilters !== true) {
      failures.push(`structured evidenceChecks.dashboardNullCategoryInteractionQa.${surfaceName}: clear request must carry empty interactionFilters`);
    }
  }

  const portalCheck = acceptance.evidenceChecks?.portalDashboardReadingQa || {};
  if (Number(portalCheck.viewportCount) !== portalRecords.length) {
    failures.push(`structured evidenceChecks.portalDashboardReadingQa.viewportCount expected ${portalCheck.viewportCount}, received ${portalRecords.length}`);
  }
  for (const record of portalRecords) {
    const viewportLabel = `${record.viewport?.width}x${record.viewport?.height}`;
    requireNumberAtLeast(record.canvasVisibleRatio, portalCheck.canvasVisibleRatioMin, `structured evidenceChecks.portalDashboardReadingQa.${viewportLabel}.canvasVisibleRatio`);
    requireNumberAtLeast(record.minimumTextContrast, portalCheck.minimumTextContrastMin, `structured evidenceChecks.portalDashboardReadingQa.${viewportLabel}.minimumTextContrast`);
    const expectedChip = portalCheck.portalFilterChipLayout || {};
    for (const [key, expectedValue] of Object.entries(expectedChip)) {
      if (Number(record.portalFilterChipLayout?.[key]) !== Number(expectedValue)) {
        failures.push(`structured evidenceChecks.portalDashboardReadingQa.${viewportLabel}.portalFilterChipLayout.${key} expected ${expectedValue}, received ${record.portalFilterChipLayout?.[key]}`);
      }
    }
    const expectedHeader = portalCheck.portalHeaderInlineTextLayout || {};
    for (const [key, expectedValue] of Object.entries(expectedHeader)) {
      if (key === 'requiredTexts') continue;
      if (Number(record.portalHeaderInlineTextLayout?.[key]) !== Number(expectedValue)) {
        failures.push(`structured evidenceChecks.portalDashboardReadingQa.${viewportLabel}.portalHeaderInlineTextLayout.${key} expected ${expectedValue}, received ${record.portalHeaderInlineTextLayout?.[key]}`);
      }
    }
    const headerTexts = (record.portalHeaderInlineTextLayout?.items || [])
      .map((item) => String(item?.text || ''))
      .join('\n');
    for (const text of expectedHeader.requiredTexts || []) {
      if (!headerTexts.includes(text)) {
        failures.push(`structured evidenceChecks.portalDashboardReadingQa.${viewportLabel}.portalHeaderInlineTextLayout missing text ${JSON.stringify(text)}`);
      }
    }
  }

  const geometryRecords = Array.isArray(geometry.records) ? geometry.records : [];
  if (!geometryRecords.length) failures.push('geometry evidence: records must not be empty');
  if (!geometryRecords.some((record) => record.widthMode === 'fixed' && Number(record.fixedWidth) > 0)) {
    failures.push('geometry evidence: must include at least one real rendered fixed-width bar record');
  }
  if (!geometryRecords.some((record) => Number(record.categoryGapPercent) !== 20 || Number(record.seriesGapPercent) !== 30)) {
    failures.push('geometry evidence: must include non-default category/series gap records');
  }
  if (!geometryRecords.some((record) => Number(record.guideCount) > 0 && Array.isArray(record.guideLines) && record.guideLines.length > 0)) {
    failures.push('geometry evidence: must include a real collision record with guide lines');
  }
  if (!geometryRecords.some((record) => Number(record.guideCount) === 0)) {
    failures.push('geometry evidence: must include a no-collision record with zero guide lines');
  }
  const geometryCheck = acceptance.evidenceChecks?.chartGeometryRealPageQa || {};
  for (const [group, expected] of Object.entries(geometryCheck.gapComparisonGroups || {})) {
    const tight = geometryRecords.find((record) => record.surface === expected.tightSurface);
    const loose = geometryRecords.find((record) => record.surface === expected.looseSurface);
    if (!tight || !loose) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.${group}: missing tight/loose surfaces`);
      continue;
    }
    if (!(Number(tight.categoryGapPercent) < Number(loose.categoryGapPercent))) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.${group}: categoryGapPercent must increase`);
    }
    if (!(Number(tight.seriesGapPercent) < Number(loose.seriesGapPercent))) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.${group}: seriesGapPercent must increase`);
    }
    if (!(Number(tight.barGeometryPixels?.categoryGapPx) < Number(loose.barGeometryPixels?.categoryGapPx))) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.${group}: categoryGapPx must increase`);
    }
    if (!(Number(tight.barGeometryPixels?.seriesGapPx) < Number(loose.barGeometryPixels?.seriesGapPx))) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.${group}: seriesGapPx must increase`);
    }
    if (expected.requireBarWidthShrink === true && !(Number(tight.barGeometryPixels?.barWidthPx) > Number(loose.barGeometryPixels?.barWidthPx))) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.${group}: barWidthPx must shrink`);
    }
  }
  const precisionRecord = geometryRecords.find((record) => record.surface === geometryCheck.precisionSurface);
  if (!precisionRecord) {
    failures.push(`structured evidenceChecks.chartGeometryRealPageQa: missing precision surface ${geometryCheck.precisionSurface}`);
  } else {
    const tickLabels = (precisionRecord.valueAxisTickLabels || [])
      .flatMap((axis) => Array.isArray(axis?.labels) ? axis.labels : [])
      .map((label) => String(label ?? '').trim())
      .filter(Boolean);
    if (tickLabels.some((label) => /[.．]/.test(label))) {
      failures.push('structured evidenceChecks.chartGeometryRealPageQa: precision surface value axis labels must stay integer-only');
    }
    if (new Set(tickLabels).size !== tickLabels.length) {
      failures.push('structured evidenceChecks.chartGeometryRealPageQa: precision surface value axis labels must be unique');
    }
    for (const text of geometryCheck.expectedDataLabelTexts || []) {
      if (!precisionRecord.precisionEvidence?.dataLabelTexts?.includes(text)) {
        failures.push(`structured evidenceChecks.chartGeometryRealPageQa: missing precision data label ${text}`);
      }
    }
    const tooltipText = String((precisionRecord.precisionEvidence?.tooltipTextSamples || []).join('\n'));
    for (const text of geometryCheck.expectedTooltipFragments || []) {
      if (!tooltipText.includes(text)) {
        failures.push(`structured evidenceChecks.chartGeometryRealPageQa: missing precision tooltip fragment ${text}`);
      }
    }
  }
  for (const [surface, expectedColors] of Object.entries(geometryCheck.colorSurfaces || {})) {
    const record = geometryRecords.find((item) => item.surface === surface);
    if (!record) {
      failures.push(`structured evidenceChecks.chartGeometryRealPageQa.colorSurfaces: missing ${surface}`);
      continue;
    }
    for (const color of expectedColors || []) {
      if (!record.seriesColors?.includes(color)) {
        failures.push(`structured evidenceChecks.chartGeometryRealPageQa.colorSurfaces.${surface}: missing ${color} in ${JSON.stringify(record.seriesColors || [])}`);
      }
    }
  }

  const adaptiveCheck = acceptance.evidenceChecks?.adaptiveCartesianLabels || {};
  const adaptiveRecords = Array.isArray(adaptiveCartesianLabels?.records) ? adaptiveCartesianLabels.records : [];
  const collisionFixtures = Array.isArray(adaptiveCartesianLabels?.collisionFixtures)
    ? adaptiveCartesianLabels.collisionFixtures
    : [];
  if (adaptiveCartesianLabels?.ok !== true) failures.push('structured evidenceChecks.adaptiveCartesianLabels: QA ok must be true');
  if ((adaptiveCartesianLabels?.failures || []).length > 0) failures.push('structured evidenceChecks.adaptiveCartesianLabels: failures must be empty');
  if (Number(adaptiveCartesianLabels?.http429Count) !== 0) failures.push('structured evidenceChecks.adaptiveCartesianLabels: http429Count must be zero');
  requireNumberAtLeast(adaptiveRecords.length, adaptiveCheck.recordCountMin, 'structured evidenceChecks.adaptiveCartesianLabels.recordCount');
  requireNumberAtLeast(collisionFixtures.length, adaptiveCheck.fixtureRecordCountMin, 'structured evidenceChecks.adaptiveCartesianLabels.fixtureRecordCount');
  for (const fixtureName of adaptiveCheck.requiredFixtures || []) {
    const fixtureRecords = collisionFixtures.filter((record) => record?.fixtureName === fixtureName);
    if (new Set(fixtureRecords.map((record) => record?.surfaceRole)).size !== 3) {
      failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${fixtureName} must cover three surfaces`);
    }
    if (new Set(fixtureRecords.map((record) => record?.labelLayoutSignature)).size !== 1) {
      failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${fixtureName} signature must match across three surfaces`);
    }
    for (const surfaceRole of ['dashboard-editor', 'analysis-editor', 'portal-dashboard']) {
      const fixture = fixtureRecords.find((record) => record?.surfaceRole === surfaceRole);
      const expectedScreenshot = `collision-${fixtureName}-${surfaceRole}.png`;
      if (fixture?.screenshot !== expectedScreenshot) {
        failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${fixtureName} ${surfaceRole} screenshot must be ${expectedScreenshot}`);
      }
    }
  }
  for (const record of adaptiveRecords.filter((item) => item?.labelLayoutApplicable === true)) {
    if (Number(record.labelCount) !== Number(record.expectedVisibleFiniteLabelCount)
      || Number(record.renderedLabelCount) !== Number(record.labelCount)) {
      failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} label completeness mismatch`);
    }
    if (Number(record.labelOverlapCount) !== 0
      || Number(record.guideCrossingLabelCount) !== 0
      || Number(record.unanchoredGuideCount) !== 0
      || (record.orphanRoutedGuideIds || []).length > 0
      || (record.duplicateRoutedGuideIds || []).length > 0
      || (record.missingRoutedGuideIds || []).length > 0
      || (record.nativeAndRoutedGuideIds || []).length > 0) {
      failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} geometry/lifecycle failure`);
    }
  }
  for (const record of adaptiveRecords) {
    const span = Number(record?.categoryWindow?.endValue) - Number(record?.categoryWindow?.startValue) + 1;
    const geometryMaximum = Number(record?.geometryMaximumVisibleCount);
    if (record?.windowMaximal !== true || Number(record?.maximumVisibleCount) !== span) {
      failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} window maximality mismatch`);
    }
    if (record?.capacityLimitReason === 'viewport') {
      if (geometryMaximum !== span || record?.capacityLimitSource !== 'chartViewport.navigator.capacity.visibleCount') {
        failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} viewport maximum is not independently proven`);
      }
    } else if (record?.capacityLimitReason === 'collision') {
      if (!(geometryMaximum > span)
        || record?.nextLargerWindowComplete !== false
        || record?.capacityLimitSource !== 'cartesianLabelCollisionSolver') {
        failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} collision maximum is not independently proven`);
      }
    } else if (record?.capacityLimitReason === 'all-data') {
      if (span !== Number(record?.sourceCategoryCount) || record?.capacityLimitSource !== 'sourceCategoryCount') {
        failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} all-data maximum is inconsistent`);
      }
    } else {
      failures.push(`structured evidenceChecks.adaptiveCartesianLabels: ${record.surfaceRole} ${record.sourceCategoryCount} capacity limit reason is missing`);
    }
  }
}

if (failures.length > 0) {
  throw new assert.AssertionError({
    message: `chart runtime consistency acceptance is not complete:\n${failures.map((failure) => `- ${failure}`).join('\n')}`,
    actual: failures,
    expected: [],
    operator: 'deepStrictEqual',
  });
}

console.log('chart runtime consistency acceptance passed');
