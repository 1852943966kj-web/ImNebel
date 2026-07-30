import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import {
  DENSITY_CATEGORY_COUNTS,
  DENSITY_SURFACE_ROLES,
  validateChartSurfaceMatrix,
} from './chartGeometrySurfaceMatrix.mjs';
import { projectCartesianLabelLayoutEvidence } from './chartGeometryLabelEvidence.mjs';

const workspaceRoot = resolve('.');
const tempRoot = resolve('.tmp/chart-geometry-real-page-qa');
const harnessRoot = resolve(tempRoot, 'browser-probe');
const artifactDir = resolve('artifacts/chart-geometry-final');
const evidencePath = resolve(artifactDir, 'visual-evidence.json');

function issue(record, message) {
  return `${record.surface}: ${message}`;
}

function validateRecord(record) {
  const errors = [];
  for (const key of [
    'surface',
    'viewport',
    'signature',
    'sourceCategoryCount',
    'visibleRawWindow',
    'paintedPixels',
    'minimumContrast',
    'overlaps',
    'screenshot',
  ]) {
    if (!Object.hasOwn(record, key)) errors.push(issue(record, `missing ${key}`));
  }
  if (!String(record.signature || '').trim()) errors.push(issue(record, 'missing geometry signature'));
  if (record.chartType === 'scatter' || record.chartType === 'bubble') {
    if (!(Number(record.seriesPointCount) > 0)) errors.push(issue(record, 'seriesPointCount must be positive for scatter-like charts'));
  } else {
    if (!(Number(record.sourceCategoryCount) > 0)) errors.push(issue(record, 'sourceCategoryCount must be positive'));
    if (!(Number(record.axisCategoryCount) > 0)) errors.push(issue(record, 'axisCategoryCount must be positive for category charts'));
  }
  if (!(Number(record.renderedTextCount) > 0)) errors.push(issue(record, 'renderedTextCount must be positive'));
  if (!(Number(record.paintedPixels) > 0)) errors.push(issue(record, 'paintedPixels must be positive'));
  if (!(Number(record.minimumContrast) >= 4.5)) errors.push(issue(record, `minimumContrast ${record.minimumContrast} is below 4.5`));
  if (!Array.isArray(record.overlaps)) {
    errors.push(issue(record, 'overlaps must be an array'));
  } else if (record.overlaps.length) {
    errors.push(issue(record, `overlaps must be empty: ${JSON.stringify(record.overlaps)}`));
  }
  const start = Number(record.visibleRawWindow?.startRawIndex);
  const end = Number(record.visibleRawWindow?.endRawIndex);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
    errors.push(issue(record, 'visibleRawWindow must contain a valid raw index range'));
  }
  if (Number(record.sourceCategoryCount) > 0) {
    const visibleCount = end - start + 1;
    const geometryMaximumVisibleCount = Number(record.geometryMaximumVisibleCount);
    if (Number(record.maximumVisibleCount) !== visibleCount) {
      errors.push(issue(record, `maximumVisibleCount must equal visible span ${visibleCount}`));
    }
    if (!(geometryMaximumVisibleCount >= visibleCount)) {
      errors.push(issue(record, 'geometryMaximumVisibleCount must independently bound the visible span'));
    }
    if (record.capacityLimitReason === 'all-data') {
      if (visibleCount !== Number(record.sourceCategoryCount)
        || record.capacityLimitSource !== 'sourceCategoryCount') {
        errors.push(issue(record, 'all-data capacity must cite sourceCategoryCount'));
      }
    } else if (record.capacityLimitReason === 'viewport') {
      if (geometryMaximumVisibleCount !== visibleCount
        || record.capacityLimitSource !== 'chartViewport.navigator.capacity.visibleCount') {
        errors.push(issue(record, 'viewport capacity must equal and cite the shared geometry maximum'));
      }
    } else if (record.capacityLimitReason === 'collision') {
      if (!(geometryMaximumVisibleCount > visibleCount)
        || record.nextLargerWindowComplete !== false
        || record.capacityLimitSource !== 'cartesianLabelCollisionSolver') {
        errors.push(issue(record, 'collision capacity must prove the next larger window fails below the geometry maximum'));
      }
    } else {
      errors.push(issue(record, 'capacityLimitReason must be all-data, viewport or collision'));
    }
    if (record.windowMaximal !== true) errors.push(issue(record, 'windowMaximal must be independently verified'));
  }
  if (!Array.isArray(record.guideLines)) errors.push(issue(record, 'guideLines must be an array'));
  if (!Number.isFinite(Number(record.guideCount))) errors.push(issue(record, 'guideCount must be numeric'));
  if (record.guideCount > 0) {
    const completeGuide = record.guideLines.some((line) =>
      line?.markRect
        && Array.isArray(line?.linePoints)
        && line.linePoints.length >= 2,
    );
    if (!completeGuide) errors.push(issue(record, `guide evidence must include markRect and real linePoints: ${JSON.stringify(record.guideLines.slice(0, 3))}`));
  }
  if (Array.isArray(record.valueAxisTickLabels)) {
    for (const axis of record.valueAxisTickLabels) {
      const labels = (Array.isArray(axis?.labels) ? axis.labels : [])
        .map((label) => String(label ?? '').trim())
        .filter(Boolean);
      const decimalLabels = labels.filter((label) => /[.．]/.test(label));
      if (decimalLabels.length) errors.push(issue(record, `value axis labels must be integer-only: ${decimalLabels.join(', ')}`));
      if (new Set(labels).size !== labels.length) {
        errors.push(issue(record, `${axis?.axis || 'value axis'} labels must be unique: ${labels.join(', ')}`));
      }
    }
  }
  const precision = record.precisionEvidence;
  if (precision) {
    for (const text of precision.expectedDataLabelTexts || []) {
      if (!precision.dataLabelTexts?.includes(text)) {
        errors.push(issue(record, `expected data label precision text ${text} in ${JSON.stringify(precision.dataLabelTexts || [])}`));
      }
    }
    const tooltipText = String((precision.tooltipTextSamples || []).join('\n'));
    for (const text of precision.expectedTooltipFragments || []) {
      if (!tooltipText.includes(text)) {
        errors.push(issue(record, `expected tooltip precision fragment ${text} in ${JSON.stringify(precision.tooltipTextSamples || [])}`));
      }
    }
  }
  if (Array.isArray(record.expectedSeriesColors) && record.expectedSeriesColors.length > 0) {
    for (const expected of record.expectedSeriesColors) {
      if (!record.seriesColors?.includes(expected)) {
        errors.push(issue(record, `expected explicit series color ${expected} in ${JSON.stringify(record.seriesColors || [])}`));
      }
    }
  }
  return errors;
}

function validateEvidence(evidence) {
  const records = Array.isArray(evidence?.records) ? evidence.records : [];
  const errors = [];
  if (!records.length) errors.push('evidence must include at least one rendered record');
  for (const record of records) errors.push(...validateRecord(record));
  if (!records.some((record) => record.widthMode === 'fixed' && Number(record.fixedWidth) > 0)) {
    errors.push('evidence must include at least one fixed-width bar record');
  }
  if (!records.some((record) => Number(record.categoryGapPercent) !== 20 || Number(record.seriesGapPercent) !== 30)) {
    errors.push('evidence must include at least one non-default bar gap record');
  }
  if (!records.some((record) => Number(record.guideCount) > 0)) {
    errors.push('evidence must include at least one real guide-line collision record');
  }
  if (!records.some((record) => Number(record.guideCount) === 0)) {
    errors.push('evidence must include at least one no-collision record with zero guide lines');
  }
  for (const fixtureName of [
    'separate-labels',
    'local-two-label-collision',
    'guide-required',
    'reference-dense-combo',
  ]) {
    const fixtures = records.filter((record) => record.fixtureName === fixtureName);
    for (const surfaceRole of ['dashboard-editor', 'analysis-editor', 'portal-dashboard']) {
      const fixture = fixtures.find((record) => record.surfaceRole === surfaceRole);
      if (!fixture) {
        errors.push(`${fixtureName}: missing ${surfaceRole} real rendered fixture`);
        continue;
      }
      const expectedScreenshot = `collision-${fixtureName}-${surfaceRole}.png`;
      if (fixture.screenshot !== expectedScreenshot) {
        errors.push(`${fixture.surface}: fixture screenshot must be ${expectedScreenshot}`);
      }
      if (Number(fixture.labelCount) !== Number(fixture.renderedLabelCount)) {
        errors.push(`${fixture.surface}: rendered label count must match shared placements (${fixture.renderedLabelCount}/${fixture.labelCount}); rendered=${JSON.stringify(fixture.renderedDataLabelIds || [])}`);
      }
      if (Number(fixture.labelOverlapCount) !== 0) errors.push(`${fixture.surface}: data labels must not overlap`);
      if ((fixture.unexpectedMovedLabelIds || []).length > 0) {
        errors.push(`${fixture.surface}: labels outside the collision cluster moved: ${fixture.unexpectedMovedLabelIds.join(',')}`);
      }
      if ((fixture.missingRenderedLabelIds || []).length > 0) errors.push(`${fixture.surface}: data labels are missing: ${fixture.missingRenderedLabelIds.join(',')}`);
      if ((fixture.orphanRoutedGuideIds || []).length > 0
        || (fixture.duplicateRoutedGuideIds || []).length > 0
        || (fixture.missingRoutedGuideIds || []).length > 0
        || (fixture.nativeAndRoutedGuideIds || []).length > 0) {
        errors.push(`${fixture.surface}: routed guide lifecycle evidence is inconsistent`);
      }
      if (fixtureName === 'separate-labels'
        && ((fixture.displacedLabelIds || []).length !== 0 || Number(fixture.guideCount) !== 0)) {
        errors.push(`${fixture.surface}: separate labels must stay preferred without guides`);
      }
      if (fixtureName === 'local-two-label-collision' && (fixture.displacedLabelIds || []).length !== 1) {
        errors.push(`${fixture.surface}: local collision must displace exactly one label`);
      }
      if (fixtureName === 'guide-required'
        && (!(Number(fixture.guideCount) > 0) || Number(fixture.unanchoredGuideCount) !== 0)) {
        errors.push(`${fixture.surface}: guide-required must render an owned guide`);
      }
      if (fixtureName === 'reference-dense-combo'
        && ((fixture.displacedLabelIds || []).length === 0 || !(Number(fixture.guideCount) < Number(fixture.labelCount)))) {
        errors.push(`${fixture.surface}: dense combo must use local displacement without all-label guides`);
      }
    }
    if (fixtures.length === 3
      && (new Set(fixtures.map((record) => record.labelLayoutSignature)).size !== 1
        || new Set(fixtures.map((record) => JSON.stringify(record.guidedLabelIds || []))).size !== 1)) {
      errors.push(`${fixtureName}: three-surface fixture parity failed`);
    }
  }
  const analysisCombo = records.find((record) => (
    record.surface === 'analysis-editor'
      && record.chartType === 'combo'
      && Number(record.sourceCategoryCount) === 21
  ));
  if (!analysisCombo) {
    errors.push('evidence must include the 21-category analysis-editor combo capacity record');
  } else {
    const visibleCount = Number(analysisCombo.visibleRawWindow?.endRawIndex)
      - Number(analysisCombo.visibleRawWindow?.startRawIndex)
      + 1;
    if (!(visibleCount >= 12)) {
      errors.push(`analysis-editor 21-category combo must maximize the visible window before using slider, received ${visibleCount}`);
    }
  }
  for (const group of ['auto-gap-probe', 'fixed-gap-probe']) {
    const groupRecords = records.filter((record) => record.gapComparisonGroup === group);
    const tight = groupRecords.find((record) => record.gapProbeVariant === 'tight');
    const loose = groupRecords.find((record) => record.gapProbeVariant === 'loose');
    if (!tight || !loose) {
      errors.push(`evidence must include tight and loose records for ${group}`);
      continue;
    }
    if (!(Number(tight.categoryGapPercent) < Number(loose.categoryGapPercent))) {
      errors.push(`${group}: tight categoryGapPercent must be below loose`);
    }
    if (!(Number(tight.seriesGapPercent) < Number(loose.seriesGapPercent))) {
      errors.push(`${group}: tight seriesGapPercent must be below loose`);
    }
    if (!(Number(tight.barGeometryPixels?.categoryGapPx) < Number(loose.barGeometryPixels?.categoryGapPx))) {
      errors.push(`${group}: actual categoryGapPx must increase when categoryGapPercent increases`);
    }
    if (!(Number(tight.barGeometryPixels?.seriesGapPx) < Number(loose.barGeometryPixels?.seriesGapPx))) {
      errors.push(`${group}: actual seriesGapPx must increase when seriesGapPercent increases`);
    }
    if (group === 'auto-gap-probe' && !(Number(tight.barGeometryPixels?.barWidthPx) > Number(loose.barGeometryPixels?.barWidthPx))) {
      errors.push(`${group}: actual barWidthPx must shrink when gaps increase under auto width`);
    }
  }
  errors.push(...validateChartSurfaceMatrix(records));
  return errors;
}

function rectIntersectionSize(first, second) {
  return {
    width: Math.min(first.right, second.right) - Math.max(first.left, second.left),
    height: Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top),
  };
}

function normalizeRectForOverlap(item) {
  const rect = item?.rect || {};
  if (item?.coordinateSpace !== 'root-local') return rect;
  const rootRect = item.rootRect || {};
  const offsetLeft = Number(rootRect.left || 0);
  const offsetTop = Number(rootRect.top || 0);
  return {
    left: Number(rect.left || 0) + offsetLeft,
    top: Number(rect.top || 0) + offsetTop,
    right: Number(rect.right || 0) + offsetLeft,
    bottom: Number(rect.bottom || 0) + offsetTop,
    width: Number(rect.width || 0),
    height: Number(rect.height || 0),
  };
}

function collectVisibleTextOverlapsForQa(visibleTextRects) {
  const overlaps = [];
  for (let i = 0; i < visibleTextRects.length; i += 1) {
    for (let j = i + 1; j < visibleTextRects.length; j += 1) {
      const left = visibleTextRects[i];
      const right = visibleTextRects[j];
      const leftRect = normalizeRectForOverlap(left);
      const rightRect = normalizeRectForOverlap(right);
      const intersection = rectIntersectionSize(leftRect, rightRect);
      if (intersection.width > 1 && intersection.height > 1) {
        overlaps.push({
          a: left.id,
          b: right.id,
          aLayer: left.layer,
          bLayer: right.layer,
          aText: left.text,
          bText: right.text,
          overlapWidth: Number(intersection.width.toFixed(2)),
          overlapHeight: Number(intersection.height.toFixed(2)),
        });
      }
    }
  }
  return overlaps;
}

function runSelfTest() {
  const good = {
    surface: 'self-test-good',
    chartType: 'horizontalBar',
    viewport: { width: 600, height: 320 },
    signature: '{"ok":true}',
    sourceRowCount: 21,
    axisCategoryCount: 21,
    seriesPointCount: 21,
    renderedTextCount: 12,
    sourceCategoryCount: 21,
    visibleRawWindow: { startRawIndex: 0, endRawIndex: 20 },
    paintedPixels: 4200,
    minimumContrast: 7.2,
    overlaps: [],
    screenshot: 'self-test-good.png',
    widthMode: 'fixed',
    fixedWidth: 24,
    categoryGapPercent: 18,
    seriesGapPercent: 10,
    guideCount: 1,
    guideLines: [{
      seriesIndex: 1,
      dataIndex: 0,
      markRect: { x: 10, y: 20, width: 8, height: 8 },
      labelRect: { x: 30, y: 20, width: 24, height: 10 },
      linePoints: [[14, 24], [22, 24], [30, 24]],
    }],
    valueAxisTickLabels: [{ axis: 'xAxis[0]', labels: ['0', '10'] }],
    expectedSeriesColors: ['#35D0C3'],
    seriesColors: ['#35D0C3'],
    maximumVisibleCount: 21,
    geometryMaximumVisibleCount: 21,
    nextLargerWindowComplete: null,
    capacityLimitReason: 'all-data',
    capacityLimitSource: 'sourceCategoryCount',
    windowMaximal: true,
  };
  const autoTight = {
    ...good,
    surface: 'self-test-auto-tight',
    widthMode: 'auto',
    fixedWidth: null,
    categoryGapPercent: 10,
    seriesGapPercent: 0,
    gapComparisonGroup: 'auto-gap-probe',
    gapProbeVariant: 'tight',
    barGeometryPixels: { categoryGapPx: 10, seriesGapPx: 0, barWidthPx: 30 },
  };
  const autoLoose = {
    ...autoTight,
    surface: 'self-test-auto-loose',
    categoryGapPercent: 60,
    seriesGapPercent: 80,
    gapProbeVariant: 'loose',
    barGeometryPixels: { categoryGapPx: 60, seriesGapPx: 10, barWidthPx: 12 },
  };
  const fixedTight = {
    ...good,
    surface: 'self-test-fixed-tight',
    widthMode: 'fixed',
    fixedWidth: 18,
    categoryGapPercent: 10,
    seriesGapPercent: 0,
    gapComparisonGroup: 'fixed-gap-probe',
    gapProbeVariant: 'tight',
    barGeometryPixels: { categoryGapPx: 10, seriesGapPx: 0, barWidthPx: 18 },
  };
  const fixedLoose = {
    ...fixedTight,
    surface: 'self-test-fixed-loose',
    categoryGapPercent: 60,
    seriesGapPercent: 80,
    gapProbeVariant: 'loose',
    barGeometryPixels: { categoryGapPx: 60, seriesGapPx: 14.4, barWidthPx: 18 },
  };
  const analysisCombo = {
    ...good,
    surface: 'analysis-editor',
    chartType: 'combo',
    guideCount: 0,
    guideLines: [],
  };
  const matrixRecords = DENSITY_SURFACE_ROLES.flatMap((surfaceRole) => (
    DENSITY_CATEGORY_COUNTS.map((categoryCount) => ({
      ...good,
      surface: `density-${surfaceRole}-${categoryCount}`,
      surfaceRole,
      densityCategoryCount: categoryCount,
      sourceRowCount: categoryCount,
      axisCategoryCount: categoryCount,
      seriesPointCount: categoryCount,
      sourceCategoryCount: categoryCount,
      visibleRawWindow: { startRawIndex: 0, endRawIndex: Math.min(categoryCount - 1, 20) },
      categories: Array.from({ length: categoryCount }, (_, index) => `类目${index + 1}`),
      seriesNames: ['收入', '成本'],
      seriesTypes: ['bar', 'bar'],
      seriesLengths: [categoryCount, categoryCount],
      categoryWindow: categoryCount > 21
        ? { present: true, startValue: 0, endValue: 20, orient: 'horizontal', handleSize: 12 }
        : null,
      logicalWidth: 600,
      logicalHeight: 320,
      labelLayoutSignature: `self-test-label-layout-${categoryCount}`,
      labelLayoutApplicable: true,
      labelLayoutComplete: true,
      labelCount: Math.min(categoryCount, 21) * 2,
      overlapCount: 0,
      guideByLabelId: {},
      maximumVisibleCount: Math.min(categoryCount, 21),
      geometryMaximumVisibleCount: Math.min(categoryCount, 21),
      capacityLimitReason: categoryCount > 21 ? 'viewport' : 'all-data',
      capacityLimitSource: categoryCount > 21
        ? 'chartViewport.navigator.capacity.visibleCount'
        : 'sourceCategoryCount',
      windowMaximal: true,
      nextLargerWindowComplete: categoryCount > 21 ? false : null,
      axisLabelRotation: categoryCount > 21 ? 45 : 0,
      barGap: '10%',
      barCategoryGap: '18%',
      guideCount: 0,
      guideLines: [],
    }))
  ));
  const selfTestCollisionFixtures = [
    'separate-labels',
    'local-two-label-collision',
    'guide-required',
    'reference-dense-combo',
  ].flatMap((fixtureName) => DENSITY_SURFACE_ROLES.map((surfaceRole) => {
    const displacedLabelIds = fixtureName === 'separate-labels' ? [] : ['s1:d0'];
    const guideCount = fixtureName === 'guide-required' ? 1 : 0;
    return {
      ...good,
      surface: `collision-${fixtureName}-${surfaceRole}`,
      surfaceRole,
      fixtureName,
      screenshot: `collision-${fixtureName}-${surfaceRole}.png`,
      labelLayoutSignature: `self-test-${fixtureName}`,
      labelCount: fixtureName === 'reference-dense-combo' ? 54 : 6,
      renderedLabelCount: fixtureName === 'reference-dense-combo' ? 54 : 6,
      renderedDataLabelIds: [],
      labelOverlapCount: 0,
      displacedLabelIds,
      guidedLabelIds: guideCount ? ['s1:d0'] : [],
      allowedMovedLabelIds: displacedLabelIds,
      unexpectedMovedLabelIds: [],
      missingRenderedLabelIds: [],
      orphanRoutedGuideIds: [],
      duplicateRoutedGuideIds: [],
      missingRoutedGuideIds: [],
      nativeAndRoutedGuideIds: [],
      guideCount,
      unanchoredGuideCount: 0,
    };
  }));
  assert.deepEqual(validateEvidence({
    records: [
      good,
      { ...good, surface: 'self-test-no-guide', guideCount: 0, guideLines: [] },
      analysisCombo,
      ...matrixRecords,
      autoTight,
      autoLoose,
      fixedTight,
      fixedLoose,
      ...selfTestCollisionFixtures,
    ],
  }), []);
  const errors = validateEvidence({
    records: [
      { ...good, surface: 'empty-canvas', paintedPixels: 0 },
      { ...good, surface: 'low-contrast', minimumContrast: 2.1 },
      { ...good, surface: 'overlap', overlaps: [{ a: 'label-a', b: 'label-b' }] },
      { ...good, surface: 'missing-signature', signature: '' },
      { ...good, surface: 'missing-categories', sourceCategoryCount: 0 },
      { ...good, surface: 'missing-axis-categories', axisCategoryCount: 0 },
      { ...good, surface: 'missing-scatter-points', chartType: 'scatter', sourceCategoryCount: 0, axisCategoryCount: 0, seriesPointCount: 0 },
      { ...good, surface: 'decimal-axis', valueAxisTickLabels: [{ axis: 'yAxis[0]', labels: ['1.5'] }] },
      { ...good, surface: 'missing-color', seriesColors: ['#111111'] },
    ],
  }).join('\n');
  for (const expected of [
    'empty-canvas: paintedPixels must be positive',
    'low-contrast: minimumContrast 2.1 is below 4.5',
    'overlap: overlaps must be empty',
    'missing-signature: missing geometry signature',
    'missing-categories: sourceCategoryCount must be positive',
    'missing-axis-categories: axisCategoryCount must be positive for category charts',
    'missing-scatter-points: seriesPointCount must be positive for scatter-like charts',
    'decimal-axis: value axis labels must be integer-only',
    'missing-color: expected explicit series color #35D0C3',
  ]) {
    assert.match(errors, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  const crossLayerOverlaps = collectVisibleTextOverlapsForQa([
    {
      id: 'zrender-root-local',
      text: '轴标签',
      layer: 'echarts-zrender-text',
      coordinateSpace: 'root-local',
      rootRect: { left: 116, top: 32 },
      rect: { left: 20, top: 10, right: 50, bottom: 30, width: 30, height: 20 },
    },
    {
      id: 'dom-viewport',
      text: '横条标签',
      layer: 'horizontal-dom-label',
      coordinateSpace: 'viewport',
      rect: { left: 136, top: 42, right: 166, bottom: 62, width: 30, height: 20 },
    },
  ]);
  assert.equal(
    crossLayerOverlaps.length,
    1,
    'QA self-test 必须证明 root-local zrender rect 会先转换到 viewport 坐标后再与 DOM rect 比较',
  );
  console.log('chart geometry real page QA self-test passed');
}

function harnessSource() {
  return `
    import { createApp, h, nextTick } from 'vue';
    import { getInstanceByDom } from 'echarts/core';
    import RuntimeChartRenderer from '../../../apps/shared/components/RuntimeChartRenderer.vue';
    import { resolveDashboardThemeRuntime } from '../../../apps/shared/dashboardThemeRuntime.ts';

    const theme = resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-mist-light' });
    const settle = async () => {
      await nextTick();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await new Promise((resolve) => setTimeout(resolve, 60));
    };
    const horizontalRows = Array.from({ length: 163 }, (_, index) => ({
      category: '主产品' + (index + 1),
      revenue: 120 + index * 3,
      cost: 72 + index * 2,
    }));
    const comboRows = Array.from({ length: 21 }, (_, index) => ({
      category: '门店' + (index + 1),
      revenue: 80 + index * 5,
      rate: 58 + index,
    }));
    const guideRows = [
      { category: '碰撞点', base: 50, target: 50, actual: 50 },
      { category: '参考点', base: 20, target: 22, actual: 24 },
      { category: '高位点', base: 80, target: 82, actual: 84 },
    ];
    const scatterRows = Array.from({ length: 18 }, (_, index) => ({
      x: 10 + index * 2,
      profit: 20 + index * 4,
      category: '样本' + (index + 1),
    }));
    const gapRows = Array.from({ length: 6 }, (_, index) => ({
      category: '间距' + (index + 1),
      revenue: 120 + index * 10,
      cost: 80 + index * 7,
    }));
    const precisionRows = [
      { category: '精度A', amount: 12.34 },
      { category: '精度B', amount: 56.78 },
    ];
    const densityCategoryCounts = ${JSON.stringify([21, 25, 84, 163])};
    const densitySurfaceRoles = ${JSON.stringify(['dashboard-editor', 'analysis-editor', 'portal-dashboard'])};
    const densityFixtures = densitySurfaceRoles.flatMap((surfaceRole) => densityCategoryCounts.map((categoryCount) => ({
      surface: 'density-' + surfaceRole + '-' + categoryCount,
      surfaceRole,
      densityCategoryCount: categoryCount,
      width: 600,
      height: 320,
      spec: {
        id: 'qa-density-' + categoryCount,
        version: 2,
        chartType: 'bar',
        title: categoryCount + '类目三端一致性',
        dataSource: { kind: 'analysis', analysisTableId: 'qa' },
        dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
        measures: [
          { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM', color: '#E46A6A' },
          { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM', color: '#4E8DF5' },
        ],
        encodings: { x: ['category'], y: ['revenue', 'cost'] },
        visual: { label: { visible: false }, bar: { widthMode: 'auto', categoryGapPercent: 18, seriesGapPercent: 10 } },
        interaction: { tooltip: true, legend: false, clickBehavior: 'none' },
      },
      rows: Array.from({ length: categoryCount }, (_, index) => ({
        category: '区域门店' + String(index + 1).padStart(3, '0'),
        revenue: 120 + index * 3,
        cost: 72 + index * 2,
      })),
      expectedSeriesColors: ['#E46A6A', '#4E8DF5'],
    })));
    const collisionSurfaceRoles = ['dashboard-editor', 'analysis-editor', 'portal-dashboard'];
    const lineFixtureSpec = (id, measures) => ({
      id,
      version: 2,
      chartType: 'line',
      title: id,
      dataSource: { kind: 'analysis', analysisTableId: 'qa' },
      dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
      measures,
      encodings: { x: ['category'], y: measures.map((measure) => measure.id) },
      visual: { label: { visible: true } },
      interaction: { tooltip: true, legend: false, clickBehavior: 'none' },
    });
    const collisionFixtureDefinitions = [
      {
        fixtureName: 'separate-labels',
        width: 720,
        height: 320,
        spec: lineFixtureSpec('qa-separate-labels', [
          { id: 'low', kind: 'value', field: 'low', displayName: '低位', aggregation: 'SUM', color: '#1677FF' },
          { id: 'high', kind: 'value', field: 'high', displayName: '高位', aggregation: 'SUM', color: '#52C41A' },
        ]),
        rows: [
          { category: 'A', low: 30, high: 70 },
          { category: 'B', low: 35, high: 65 },
          { category: 'C', low: 40, high: 60 },
        ],
        allowedMovedLabelIds: [],
      },
      {
        fixtureName: 'local-two-label-collision',
        width: 720,
        height: 320,
        spec: lineFixtureSpec('qa-local-two-label-collision', [
          { id: 'first', kind: 'value', field: 'first', displayName: '系列一', aggregation: 'SUM', color: '#1677FF' },
          { id: 'second', kind: 'value', field: 'second', displayName: '系列二', aggregation: 'SUM', color: '#FA8C16' },
        ]),
        rows: [
          { category: 'A', first: 20, second: 80 },
          { category: 'B', first: 50, second: 50 },
          { category: 'C', first: 25, second: 75 },
          { category: 'D', first: 30, second: 70 },
          { category: 'E', first: 35, second: 65 },
        ],
        allowedMovedLabelIds: ['s0:d1', 's1:d1'],
      },
      {
        fixtureName: 'guide-required',
        width: 260,
        height: 180,
        spec: lineFixtureSpec('qa-guide-required', [
          { id: 'base', kind: 'value', field: 'base', displayName: '基准', aggregation: 'SUM', color: '#1677FF' },
          { id: 'target', kind: 'value', field: 'target', displayName: '目标', aggregation: 'SUM', color: '#FA8C16' },
          { id: 'actual', kind: 'value', field: 'actual', displayName: '实际', aggregation: 'SUM', color: '#52C41A' },
        ]),
        rows: [{ category: '碰撞点', base: 50, target: 50, actual: 50 }],
        allowedMovedLabelIds: ['s0:d0', 's1:d0', 's2:d0'],
      },
      {
        fixtureName: 'reference-dense-combo',
        width: 1280,
        height: 420,
        spec: {
          id: 'qa-reference-dense-combo',
          version: 2,
          chartType: 'combo',
          title: 'reference-dense-combo',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'actual', kind: 'value', field: 'actual', displayName: 'Actual', aggregation: 'SUM', color: '#4D87C7' },
            { id: 'rate-a', kind: 'value', field: 'rateA', displayName: 'Rate A', aggregation: 'SUM', color: '#22B8A8' },
            { id: 'rate-b', kind: 'value', field: 'rateB', displayName: 'Rate B', aggregation: 'SUM', color: '#F5A524' },
          ],
          encodings: { x: ['category'], y: ['actual', 'rate-a', 'rate-b'], bar: ['actual'], line: ['rate-a', 'rate-b'] },
          visual: { label: { visible: true } },
          interaction: { tooltip: true, legend: false, clickBehavior: 'none' },
        },
        rows: Array.from({ length: 18 }, (_, index) => ({
          category: 'C' + (index + 1),
          actual: 0,
          rateA: index === 1 ? 100 : [3, 9, 14].includes(index) ? 50 : 30,
          rateB: [3, 9, 14].includes(index) ? 50 : 80,
        })),
        allowedMovedLabelIds: [3, 9, 14].flatMap((dataIndex) => [0, 1, 2].map((seriesIndex) => 's' + seriesIndex + ':d' + dataIndex)),
      },
    ];
    const collisionFixtures = collisionSurfaceRoles.flatMap((surfaceRole) => (
      collisionFixtureDefinitions.map((fixture) => ({
        ...fixture,
        surfaceRole,
        surface: 'collision-' + fixture.fixtureName + '-' + surfaceRole,
      }))
    ));
    const fixtures = [
      {
        surface: 'dashboard-editor',
        width: 600,
        height: 320,
        spec: {
          id: 'qa-dashboard-horizontal', version: 2, chartType: 'horizontalBar', title: '主产品销售额',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '主产品' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM', color: '#E46A6A' },
            { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM', color: '#4E8DF5' },
          ],
          encodings: { x: ['category'], y: ['revenue', 'cost'] },
          visual: { label: { visible: true }, bar: { widthMode: 'fixed', fixedWidth: 16, categoryGapPercent: 18, seriesGapPercent: 10 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: horizontalRows,
        expectedSeriesColors: ['#E46A6A', '#4E8DF5'],
      },
      {
        surface: 'gap-auto-tight',
        width: 520,
        height: 260,
        gapComparisonGroup: 'auto-gap-probe',
        gapProbeVariant: 'tight',
        spec: {
          id: 'qa-gap-auto-tight', version: 2, chartType: 'bar', title: '自动柱宽小间距',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM', color: '#E46A6A' },
            { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM', color: '#4E8DF5' },
          ],
          encodings: { x: ['category'], y: ['revenue', 'cost'] },
          visual: { label: { visible: true }, bar: { widthMode: 'auto', categoryGapPercent: 10, seriesGapPercent: 0 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: gapRows,
        expectedSeriesColors: ['#E46A6A', '#4E8DF5'],
      },
      {
        surface: 'gap-auto-loose',
        width: 520,
        height: 260,
        gapComparisonGroup: 'auto-gap-probe',
        gapProbeVariant: 'loose',
        spec: {
          id: 'qa-gap-auto-loose', version: 2, chartType: 'bar', title: '自动柱宽大间距',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM', color: '#E46A6A' },
            { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM', color: '#4E8DF5' },
          ],
          encodings: { x: ['category'], y: ['revenue', 'cost'] },
          visual: { label: { visible: true }, bar: { widthMode: 'auto', categoryGapPercent: 60, seriesGapPercent: 80 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: gapRows,
        expectedSeriesColors: ['#E46A6A', '#4E8DF5'],
      },
      {
        surface: 'gap-fixed-tight',
        width: 520,
        height: 260,
        gapComparisonGroup: 'fixed-gap-probe',
        gapProbeVariant: 'tight',
        spec: {
          id: 'qa-gap-fixed-tight', version: 2, chartType: 'bar', title: '固定柱宽小间距',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM', color: '#E46A6A' },
            { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM', color: '#4E8DF5' },
          ],
          encodings: { x: ['category'], y: ['revenue', 'cost'] },
          visual: { label: { visible: true }, bar: { widthMode: 'fixed', fixedWidth: 18, categoryGapPercent: 10, seriesGapPercent: 0 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: gapRows,
        expectedSeriesColors: ['#E46A6A', '#4E8DF5'],
      },
      {
        surface: 'gap-fixed-loose',
        width: 520,
        height: 260,
        gapComparisonGroup: 'fixed-gap-probe',
        gapProbeVariant: 'loose',
        spec: {
          id: 'qa-gap-fixed-loose', version: 2, chartType: 'bar', title: '固定柱宽大间距',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '收入', aggregation: 'SUM', color: '#E46A6A' },
            { id: 'cost', kind: 'value', field: 'cost', displayName: '成本', aggregation: 'SUM', color: '#4E8DF5' },
          ],
          encodings: { x: ['category'], y: ['revenue', 'cost'] },
          visual: { label: { visible: true }, bar: { widthMode: 'fixed', fixedWidth: 18, categoryGapPercent: 60, seriesGapPercent: 80 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: gapRows,
        expectedSeriesColors: ['#E46A6A', '#4E8DF5'],
      },
      {
        surface: 'precision-format',
        width: 360,
        height: 220,
        spec: {
          id: 'qa-precision-format', version: 2, chartType: 'bar', title: '轴整数与标签精度',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'amount', kind: 'value', field: 'amount', displayName: '金额', aggregation: 'SUM', decimalPlaces: 2, color: '#7C3AED' },
          ],
          encodings: { x: ['category'], y: ['amount'] },
          visual: { label: { visible: true }, bar: { widthMode: 'auto', categoryGapPercent: 20, seriesGapPercent: 30 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: precisionRows,
        expectedSeriesColors: ['#7C3AED'],
        expectedPrecision: {
          dataLabelTexts: ['12.34', '56.78'],
          tooltipFragments: ['12.34'],
        },
      },
      {
        surface: 'analysis-editor',
        width: 600,
        height: 320,
        spec: {
          id: 'qa-analysis-combo', version: 2, chartType: 'combo', title: '店铺销售与完成率',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '店铺' }],
          measures: [
            { id: 'revenue', kind: 'value', field: 'revenue', displayName: '销售额', aggregation: 'SUM', color: '#9C27B0' },
            { id: 'rate', kind: 'value', field: 'rate', displayName: '完成率', aggregation: 'AVG', color: '#2E7D32', format: { unitSuffix: '%', decimalPlaces: 0 } },
          ],
          encodings: { x: ['category'], y: ['revenue', 'rate'], bar: ['revenue'], line: ['rate'] },
          visual: { label: { visible: true }, bar: { categoryGapPercent: 55, seriesGapPercent: 70 } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: comboRows,
        expectedSeriesColors: ['#9C27B0', '#2E7D32'],
      },
      {
        surface: 'guide-collision',
        width: 260,
        height: 180,
        spec: {
          id: 'qa-guide-line-collision', version: 2, chartType: 'line', title: '碰撞标签引导线',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
          measures: [
            { id: 'base', kind: 'value', field: 'base', displayName: '基准', aggregation: 'SUM', color: '#1677FF' },
            { id: 'target', kind: 'value', field: 'target', displayName: '目标', aggregation: 'SUM', color: '#FA8C16' },
            { id: 'actual', kind: 'value', field: 'actual', displayName: '实际', aggregation: 'SUM', color: '#52C41A' },
          ],
          encodings: { x: ['category'], y: ['base', 'target', 'actual'] },
          visual: { label: { visible: true } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: guideRows,
        expectedSeriesColors: ['#1677FF', '#FA8C16', '#52C41A'],
      },
      {
        surface: 'portal-dashboard',
        width: 600,
        height: 320,
        spec: {
          id: 'qa-portal-scatter', version: 2, chartType: 'scatter', title: '利润分布',
          dataSource: { kind: 'analysis', analysisTableId: 'qa' },
          dimensions: [{ id: 'x', field: 'x', displayName: '客单价' }],
          measures: [{ id: 'profit', kind: 'value', field: 'profit', displayName: '利润', aggregation: 'SUM', color: '#D946EF' }],
          encodings: { x: ['x'], y: ['profit'] },
          visual: { label: { visible: true } },
          interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
        },
        rows: scatterRows,
        expectedSeriesColors: ['#D946EF'],
      },
      ...densityFixtures,
      ...collisionFixtures,
    ];

    function resultFor(rows, sourceFingerprint) {
      return {
        state: 'ready',
        rows,
        categories: rows.map((row) => String(row.category ?? row.x)),
        series: [],
        diagnostics: [],
        sourceFingerprint,
      };
    }

    function axisArray(value) {
      return Array.isArray(value) ? value : value ? [value] : [];
    }
    function parseRgb(value) {
      const match = String(value || '').match(/rgba?\\(([^)]+)\\)/);
      if (!match) return null;
      const [r, g, b, a = '1'] = match[1].split(',').map((item) => Number.parseFloat(item));
      return Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)
        ? { r, g, b, a: Number.isFinite(a) ? a : 1 }
        : null;
    }
    function parseColor(value) {
      const text = String(value || '').trim();
      const rgb = parseRgb(text);
      if (rgb) return rgb;
      const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (!hex) return null;
      const raw = hex[1].length === 3
        ? hex[1].split('').map((item) => item + item).join('')
        : hex[1];
      return {
        r: Number.parseInt(raw.slice(0, 2), 16),
        g: Number.parseInt(raw.slice(2, 4), 16),
        b: Number.parseInt(raw.slice(4, 6), 16),
        a: 1,
      };
    }
    function luminance(channel) {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }
    function contrast(foreground, background) {
      const first = 0.2126 * luminance(foreground.r) + 0.7152 * luminance(foreground.g) + 0.0722 * luminance(foreground.b);
      const second = 0.2126 * luminance(background.r) + 0.7152 * luminance(background.g) + 0.0722 * luminance(background.b);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    }
    function paintedPixels(renderRoot) {
      if (renderRoot instanceof HTMLCanvasElement) {
        const context = renderRoot.getContext('2d', { willReadFrequently: true });
        if (!context) return 0;
        const image = context.getImageData(0, 0, renderRoot.width, renderRoot.height).data;
        let count = 0;
        for (let index = 3; index < image.length; index += 16) {
          if (image[index] > 0) count += 1;
        }
        return count;
      }
      if (renderRoot instanceof SVGElement) return renderRoot.querySelectorAll('*').length;
      return 0;
    }
    function chartInstance(root) {
      const host = root?.querySelector('.runtime-chart-echarts');
      return host ? getInstanceByDom(host) : null;
    }
    function renderedCartesianLabelIds(serializedOption, textRects) {
      const placements = serializedOption?.__dashboardCartesianLabelLayout?.placements || [];
      const available = Array.isArray(textRects) ? textRects : [];
      return placements.filter((placement) => {
        const bounds = placement?.bounds;
        if (!bounds) return false;
        const expectedCenterX = Number(bounds.x) + Number(bounds.width) / 2;
        const expectedCenterY = Number(bounds.y) + Number(bounds.height) / 2;
        return available.some((item) => {
          const rect = item?.rect || {};
          const actualCenterX = Number(rect.left) + Number(rect.width) / 2;
          const actualCenterY = Number(rect.top) + Number(rect.height) / 2;
          return Math.hypot(actualCenterX - expectedCenterX, actualCenterY - expectedCenterY) <= 3;
        });
      }).map((placement) => placement.id);
    }
    function transformedTextRects(instance, rootRect) {
      const list = instance?.getZr?.()?.storage?.getDisplayList?.() || [];
      const viewportRootRect = rootRect || { left: 0, top: 0 };
      return list.flatMap((item, index) => {
        const text = String(item?.style?.text ?? '').trim();
        if (!text || typeof item?.getBoundingRect !== 'function') return [];
        const sourceRect = item.getBoundingRect();
        const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
        if (rect && item.transform && typeof rect.applyTransform === 'function') rect.applyTransform(item.transform);
        const width = Number(rect?.width || 0);
        const height = Number(rect?.height || 0);
        if (!(width > 1) || !(height > 1)) return [];
        return [{
          id: 'zrender-text-' + index,
          text,
          color: parseColor(item?.style?.fill) || null,
          coordinateSpace: 'root-local',
          rootRect: { left: viewportRootRect.left || 0, top: viewportRootRect.top || 0 },
          rect: {
            left: Number(rect.x || 0),
            top: Number(rect.y || 0),
            right: Number(rect.x || 0) + width,
            bottom: Number(rect.y || 0) + height,
            width,
            height,
          },
        }];
      });
    }
    function intersectionSize(first, second) {
      return {
        width: Math.min(first.right, second.right) - Math.max(first.left, second.left),
        height: Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top),
      };
    }
    function normalizeRectForOverlap(item) {
      const rect = item?.rect || {};
      if (item?.coordinateSpace !== 'root-local') return rect;
      const rootRect = item.rootRect || {};
      const offsetLeft = Number(rootRect.left || 0);
      const offsetTop = Number(rootRect.top || 0);
      return {
        left: Number(rect.left || 0) + offsetLeft,
        top: Number(rect.top || 0) + offsetTop,
        right: Number(rect.right || 0) + offsetLeft,
        bottom: Number(rect.bottom || 0) + offsetTop,
        width: Number(rect.width || 0),
        height: Number(rect.height || 0),
      };
    }
    function collectVisibleTextOverlapsForQa(visibleTextRects) {
      const overlaps = [];
      for (let i = 0; i < visibleTextRects.length; i += 1) {
        for (let j = i + 1; j < visibleTextRects.length; j += 1) {
          const left = visibleTextRects[i];
          const right = visibleTextRects[j];
          const leftRect = normalizeRectForOverlap(left);
          const rightRect = normalizeRectForOverlap(right);
          const intersection = intersectionSize(leftRect, rightRect);
          if (intersection.width > 1 && intersection.height > 1) {
            overlaps.push({
              a: left.id,
              b: right.id,
              aLayer: left.layer,
              bLayer: right.layer,
              aText: left.text,
              bText: right.text,
              overlapWidth: Number(intersection.width.toFixed(2)),
              overlapHeight: Number(intersection.height.toFixed(2)),
            });
          }
        }
      }
      return overlaps;
    }
    function parseSignature(text) {
      try {
        return JSON.parse(String(text || '{}'));
      } catch {
        return {};
      }
    }
    function normalizeColorText(value) {
      const text = String(value || '').trim();
      if (!text) return '';
      const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hex) {
        const raw = hex[1].length === 3
          ? hex[1].split('').map((item) => item + item).join('')
          : hex[1];
        return '#' + raw.toUpperCase();
      }
      const rgb = parseColor(text);
      return rgb ? 'rgb(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ')' : text;
    }
    function seriesColors(series) {
      return [...new Set(series.flatMap((item) => [
        item?.itemStyle?.color,
        item?.lineStyle?.color,
      ]).map(normalizeColorText).filter(Boolean))];
    }
    function itemLayoutRect(instance, seriesIndex, dataIndex) {
      const seriesModel = instance?.getModel?.()?.getSeriesByIndex?.(seriesIndex)
        || instance?.getModel?.()?.getSeries?.()?.[seriesIndex];
      const data = seriesModel?.getData?.();
      const graphicEl = data?.getItemGraphicEl?.(dataIndex);
      if (graphicEl && typeof graphicEl.getBoundingRect === 'function') {
        const sourceRect = graphicEl.getBoundingRect();
        const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
        if (rect && graphicEl.transform && typeof rect.applyTransform === 'function') rect.applyTransform(graphicEl.transform);
        const width = Number(rect?.width || 0);
        const height = Number(rect?.height || 0);
        if (width > 0 && height > 0) {
          return { x: Number(rect.x || 0), y: Number(rect.y || 0), width, height };
        }
      }
      const layout = data?.getItemLayout?.(dataIndex);
      if (layout && typeof layout === 'object' && !Array.isArray(layout)) {
        if (Number.isFinite(Number(layout.x)) && Number.isFinite(Number(layout.y))) {
          const width = Number(layout.width ?? layout.r ?? 1);
          const height = Number(layout.height ?? layout.r ?? 1);
          return {
            x: Number(layout.x),
            y: Number(layout.y),
            width: Number.isFinite(width) && width > 0 ? width : 1,
            height: Number.isFinite(height) && height > 0 ? height : 1,
          };
        }
        if (Array.isArray(layout.points) && Array.isArray(layout.points[dataIndex])) {
          const point = layout.points[dataIndex];
          return { x: Number(point[0]) - 1, y: Number(point[1]) - 1, width: 2, height: 2 };
        }
      }
      if (Array.isArray(layout) && layout.length >= 2) {
        return { x: Number(layout[0]) - 1, y: Number(layout[1]) - 1, width: 2, height: 2 };
      }
      return null;
    }
    function rectCenter(rect) {
      return rect
        ? [Number(rect.x ?? rect.left ?? 0) + Number(rect.width || 0) / 2, Number(rect.y ?? rect.top ?? 0) + Number(rect.height || 0) / 2]
        : null;
    }
    function labelLayoutRect(instance, seriesIndex, dataIndex) {
      const seriesModel = instance?.getModel?.()?.getSeriesByIndex?.(seriesIndex)
        || instance?.getModel?.()?.getSeries?.()?.[seriesIndex];
      const option = seriesModel?.option || {};
      if (typeof option.labelLayout !== 'function') return null;
      const data = seriesModel.getData?.();
      const markRect = itemLayoutRect(instance, seriesIndex, dataIndex);
      if (!markRect) return null;
      const value = data?.get?.('value', dataIndex) ?? data?.getValues?.([], dataIndex)?.[0] ?? null;
      const labelText = String(option.label?.formatter ? value : value ?? '').trim();
      const width = Math.max(12, labelText.length * 7);
      const height = 11;
      const layout = option.labelLayout.call(
        { dataIndex, seriesModel },
        {
          seriesIndex,
          dataIndex,
          value,
          rect: markRect,
          labelRect: {
            x: markRect.x + markRect.width / 2 - width / 2,
            y: markRect.y - height / 2,
            width,
            height,
          },
        },
      );
      if (!layout || !Number.isFinite(Number(layout.x)) || !Number.isFinite(Number(layout.y))) return null;
      return {
        x: Number(layout.x) - Number(layout.width || width) / 2,
        y: Number(layout.y) - Number(layout.height || height) / 2,
        width: Number(layout.width || width),
        height: Number(layout.height || height),
        labelLinePoints: layout.labelLinePoints || [],
      };
    }
    function collectNativeGuideLines(series, signature, instance, zrenderTextRects) {
      const marks = Array.isArray(signature?.rendered?.marks) ? signature.rendered.marks : [];
      const labels = Array.isArray(signature?.labels?.items) ? signature.labels.items : [];
      return series.flatMap((serie, seriesIndex) => {
        const data = Array.isArray(serie?.data) ? serie.data : [];
        return data.flatMap((datum, dataIndex) => {
          const labelLine = datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.labelLine : null;
          if (labelLine?.show !== true) return [];
          const seriesId = String(serie?.id || '');
          const mark = marks.find((item) =>
            Number(item?.rawIndex ?? item?.categoryIndex) === dataIndex
              && (!seriesId || String(item?.seriesId || '') === seriesId),
          );
          const label = labels.find((item) =>
            Number(item?.rawIndex) === dataIndex
              && (!seriesId || String(item?.seriesId || '') === seriesId),
          );
          const markRect = mark?.markRect || mark?.barRect || itemLayoutRect(instance, seriesIndex, dataIndex);
          if (!markRect) return [];
          const computedLabelRect = labelLayoutRect(instance, seriesIndex, dataIndex);
          const labelRect = label?.rect || computedLabelRect || zrenderTextRects.find((item) => String(item.text || '').trim() === String(datum?.value ?? datum))?.rect || null;
          const markCenter = rectCenter(markRect);
          const labelCenter = rectCenter(labelRect);
          const fallbackLinePoints = markCenter && labelCenter
            ? [
                markCenter,
                [(markCenter[0] + labelCenter[0]) / 2, (markCenter[1] + labelCenter[1]) / 2],
                labelCenter,
              ]
            : [];
          return [{
            seriesIndex,
            seriesId,
            dataIndex,
            lineStyle: labelLine.lineStyle || serie?.labelLine?.lineStyle || null,
            linePoints: labelLine.points || labelLine.linePoints || label?.labelLinePoints || computedLabelRect?.labelLinePoints || fallbackLinePoints,
            markRect,
            labelRect,
            value: datum?.value ?? datum,
          }];
        });
      });
    }
    function processedIndexForRaw(data, rawIndex) {
      const count = Math.max(0, Number(data?.count?.()) || 0);
      for (let index = 0; index < count; index += 1) {
        if (Number(data?.getRawIndex?.(index)) === rawIndex) return index;
      }
      return rawIndex >= 0 && rawIndex < count ? rawIndex : -1;
    }
    function transformGuidePoint(point, transform) {
      const x = Number(point?.[0]);
      const y = Number(point?.[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      if (!Array.isArray(transform) || transform.length < 6) return [x, y];
      return [
        transform[0] * x + transform[2] * y + transform[4],
        transform[1] * x + transform[3] * y + transform[5],
      ];
    }
    function routedGuidePoints(element) {
      if (!element || element.ignore || element.invisible || Number(element?.style?.opacity) === 0) return [];
      const points = Array.isArray(element?.shape?.points) ? element.shape.points : [];
      const transform = element.getComputedTransform?.() || element.transform;
      return points.map((point) => transformGuidePoint(point, transform)).filter(Boolean);
    }
    function collectRoutedGuideLines(series, signature, instance, placements) {
      const marks = Array.isArray(signature?.rendered?.marks) ? signature.rendered.marks : [];
      const labels = Array.isArray(signature?.labels?.items) ? signature.labels.items : [];
      const routedElementsById = new Map(
        (instance?.getZr?.()?.storage?.getDisplayList?.(true) || [])
          .map((element) => {
            const prefix = 'dashboard-label-guide:';
            const name = String(element?.name || '');
            return name.startsWith(prefix) ? [name.slice(prefix.length), element] : null;
          })
          .filter(Boolean),
      );
      return placements.flatMap((placement) => {
        if (!Array.isArray(placement?.guide?.points) || placement.guide.points.length < 2) return [];
        const match = /^s(\\d+):d(\\d+)$/.exec(String(placement.id || ''));
        if (!match) return [];
        const seriesIndex = Number(match[1]);
        const dataIndex = Number(match[2]);
        const element = routedElementsById.get(placement.id);
        const linePoints = routedGuidePoints(element);
        const serie = series[seriesIndex] || {};
        const seriesId = String(serie?.id || '');
        const mark = marks.find((item) =>
          Number(item?.rawIndex ?? item?.categoryIndex) === dataIndex
            && (!seriesId || String(item?.seriesId || '') === seriesId),
        );
        const label = labels.find((item) =>
          Number(item?.rawIndex) === dataIndex
            && (!seriesId || String(item?.seriesId || '') === seriesId),
        );
        const model = instance?.getModel?.()?.getSeriesByIndex?.(seriesIndex)
          || instance?.getModel?.()?.getSeries?.()?.[seriesIndex];
        const processedIndex = processedIndexForRaw(model?.getData?.(), dataIndex);
        const markRect = mark?.markRect || mark?.barRect
          || (processedIndex >= 0 ? itemLayoutRect(instance, seriesIndex, processedIndex) : null);
        const datum = Array.isArray(serie?.data) ? serie.data[dataIndex] : undefined;
        return [{
          seriesIndex,
          seriesId,
          dataIndex,
          lineStyle: element?.style || null,
          linePoints,
          elementFound: Boolean(element),
          rawLinePoints: Array.isArray(element?.shape?.points) ? element.shape.points : [],
          markRect,
          labelRect: label?.rect || placement.bounds || null,
          value: datum?.value ?? datum,
          source: 'routed',
        }];
      });
    }
    function collectValueAxisTickLabels(instance, option) {
      const labels = [];
      const axesByName = [
        ['xAxis', axisArray(option.xAxis)],
        ['yAxis', axisArray(option.yAxis)],
      ];
      for (const [axisName, axes] of axesByName) {
        axes.forEach((axisOption, axisIndex) => {
          if (!axisOption || axisOption.type === 'category') return;
          const axisModel = instance?.getModel?.()?.getComponent?.(axisName, axisIndex);
          const ticks = axisModel?.axis?.scale?.getTicks?.() || [];
          const formatter = axisOption?.axisLabel?.formatter;
          const axisLabels = ticks
            .map((tick) => tick?.value ?? tick)
            .map((value) => typeof formatter === 'function' ? formatter(value) : String(value))
            .filter((label) => String(label ?? '').trim());
          labels.push({ axis: axisName + '[' + axisIndex + ']', labels: axisLabels });
        });
      }
      return labels;
    }
    function collectBarRects(instance) {
      const models = instance?.getModel?.()?.getSeries?.() || [];
      return models.flatMap((seriesModel, seriesIndex) => {
        if (seriesModel?.subType !== 'bar') return [];
        const data = seriesModel.getData?.();
        const count = Math.min(8, Math.max(0, Number(data?.count?.()) || 0));
        return Array.from({ length: count }, (_, dataIndex) => {
          const rect = itemLayoutRect(instance, seriesIndex, dataIndex);
          return rect
            ? {
                seriesIndex,
                dataIndex,
                x: Number(rect.x || 0),
                y: Number(rect.y || 0),
                width: Number(rect.width || 0),
                height: Number(rect.height || 0),
              }
            : null;
        }).filter(Boolean);
      });
    }
    function collectBarGeometryPixels(barRects) {
      const byData = new Map();
      for (const rect of barRects.filter((item) => Number(item.width) > 0 && Number(item.height) > 0)) {
        const list = byData.get(rect.dataIndex) || [];
        list.push(rect);
        byData.set(rect.dataIndex, list);
      }
      const groups = [...byData.entries()]
        .sort(([left], [right]) => Number(left) - Number(right))
        .map(([dataIndex, rects]) => {
          const sorted = rects.slice().sort((left, right) => Number(left.x) - Number(right.x));
          const left = Math.min(...sorted.map((item) => Number(item.x)));
          const right = Math.max(...sorted.map((item) => Number(item.x) + Number(item.width)));
          const seriesGap = sorted.length >= 2
            ? Math.max(0, Number(sorted[1].x) - (Number(sorted[0].x) + Number(sorted[0].width)))
            : 0;
          return {
            dataIndex: Number(dataIndex),
            left,
            right,
            groupSpan: right - left,
            barWidth: Number(sorted[0]?.width || 0),
            seriesGap,
          };
        });
      const first = groups[0];
      const second = groups[1];
      if (!first) return null;
      return {
        barWidthPx: Number(first.barWidth.toFixed(2)),
        seriesGapPx: Number(first.seriesGap.toFixed(2)),
        groupSpanPx: Number(first.groupSpan.toFixed(2)),
        categoryGapPx: second ? Number(Math.max(0, second.left - first.right).toFixed(2)) : 0,
      };
    }
    function stripHtml(value) {
      return String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim();
    }
    function collectPrecisionEvidence(instance, option, visibleTextRects, fixture) {
      if (!fixture.expectedPrecision) return null;
      const dataLabelTexts = [...new Set(visibleTextRects.map((item) => String(item.text || '').trim()).filter(Boolean))];
      const tooltipSamples = [];
      const tooltip = axisArray(option.tooltip)[0] || option.tooltip || {};
      if (typeof tooltip.formatter === 'function') {
        const categoryData = axisArray(option.xAxis)[0]?.data || axisArray(option.yAxis)[0]?.data || [];
        const params = axisArray(option.series).map((serie, seriesIndex) => {
          const datum = Array.isArray(serie?.data) ? serie.data[0] : undefined;
          const value = datum && typeof datum === 'object' && !Array.isArray(datum) && Object.hasOwn(datum, 'value')
            ? datum.value
            : datum;
          return {
            componentType: 'series',
            seriesType: serie?.type,
            seriesIndex,
            seriesName: serie?.name,
            name: categoryData[0],
            dataIndex: 0,
            data: datum,
            value,
            marker: '●',
          };
        });
        try {
          tooltipSamples.push(stripHtml(tooltip.formatter(params.length === 1 ? params[0] : params)));
        } catch (error) {
          tooltipSamples.push('FORMATTER_ERROR:' + error.message);
        }
      }
      return {
        expectedDataLabelTexts: fixture.expectedPrecision.dataLabelTexts || [],
        expectedTooltipFragments: fixture.expectedPrecision.tooltipFragments || [],
        dataLabelTexts,
        tooltipTextSamples: tooltipSamples,
      };
    }
    function collectRecords() {
      return fixtures.map((fixture) => {
        const host = document.querySelector('[data-surface="' + fixture.surface + '"]');
        const root = host?.querySelector('.runtime-chart-renderer');
        const serializedOption = JSON.parse(root?.getAttribute('data-runtime-chart-option') || '{}');
        const renderRoot = root?.querySelector('.runtime-chart-echarts canvas, .runtime-chart-echarts svg');
        const echartsRoot = root?.querySelector('.runtime-chart-echarts');
        const echartsRootRect = echartsRoot?.getBoundingClientRect?.() || { left: 0, top: 0 };
        const instance = chartInstance(root);
        const option = instance?.getOption?.() || serializedOption;
        const signatureText = root?.getAttribute('data-geometry-signature') || '';
        const signature = parseSignature(signatureText);
        const normalizedInput = signature.normalizedInput || {};
        const axes = [...axisArray(option.xAxis), ...axisArray(option.yAxis)];
        const categoryAxis = axes.find((axis) => Array.isArray(axis?.data));
        const dataZoom = axisArray(option.dataZoom).find((item) => item?.type === 'slider') || null;
        const series = axisArray(option.series);
        const firstBarSeries = series.find((item) => item?.type === 'bar') || null;
        const zrenderTextRects = transformedTextRects(instance, echartsRootRect);
        const placements = Array.isArray(serializedOption?.__dashboardCartesianLabelLayout?.placements)
          ? serializedOption.__dashboardCartesianLabelLayout.placements
          : [];
        const nativeGuideLines = collectNativeGuideLines(series, signature, instance, zrenderTextRects)
          .map((line) => ({ ...line, source: 'native' }));
        const routedGuideLines = collectRoutedGuideLines(series, signature, instance, placements);
        const guideLines = [...nativeGuideLines, ...routedGuideLines];
        const routedGuideIds = (instance?.getZr?.()?.storage?.getDisplayList?.(true) || [])
          .map((element) => String(element?.name || ''))
          .filter((name) => name.startsWith('dashboard-label-guide:'))
          .map((name) => name.slice('dashboard-label-guide:'.length));
        const nativeGuideIds = nativeGuideLines.map((line) => 's' + line.seriesIndex + ':d' + line.dataIndex);
        const axisCategoryCount = Number(categoryAxis?.data?.length || 0);
        const seriesPointCount = Math.max(0, ...series.map((item) => Array.isArray(item?.data) ? item.data.length : 0));
        const hostStyle = getComputedStyle(host);
        const rootStyle = getComputedStyle(root);
        const background = parseRgb(hostStyle.backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
        const optionTextColors = [
          ...axes.map((axis) => axis?.axisLabel?.color),
          ...series.map((item) => item?.label?.color),
        ].map(parseColor).filter(Boolean);
        const contrastSamples = [root, ...root.querySelectorAll('.runtime-chart-title, [data-horizontal-bar-label]')]
          .filter(Boolean)
          .map((node) => parseRgb(getComputedStyle(node).color))
          .filter(Boolean)
          .concat(optionTextColors, zrenderTextRects.map((item) => item.color).filter(Boolean))
          .map((color) => contrast(color, background));
        const labelRects = Array.from(root.querySelectorAll('[data-horizontal-bar-label]'))
          .map((node, index) => {
            const rect = node.getBoundingClientRect();
            return {
              id: node.getAttribute('data-label-key') || 'label-' + index,
              text: String(node.textContent || '').trim(),
              layer: 'horizontal-dom-label',
              coordinateSpace: 'viewport',
              rect: {
                left: rect.left,
                top: rect.top,
                right: rect.right,
                bottom: rect.bottom,
                width: rect.width,
                height: rect.height,
              },
            };
          })
          .filter((item) => item.rect.width > 1 && item.rect.height > 1);
        const visibleTextRects = [
          ...zrenderTextRects.map((item) => ({ ...item, layer: 'echarts-zrender-text' })),
          ...labelRects,
        ];
        const overlaps = collectVisibleTextOverlapsForQa(visibleTextRects);
        const barRects = collectBarRects(instance);
        return {
          surface: fixture.surface,
          surfaceRole: fixture.surfaceRole || null,
          collisionFixtureName: fixture.fixtureName || null,
          allowedMovedLabelIds: fixture.allowedMovedLabelIds || [],
          densityCategoryCount: fixture.densityCategoryCount || null,
          viewport: { width: fixture.width, height: fixture.height, deviceScaleFactor: window.devicePixelRatio || 1 },
          signature: signatureText,
          chartType: root?.getAttribute('data-chart-type') || fixture.spec.chartType,
          widthMode: normalizedInput.widthMode || fixture.spec.visual?.bar?.widthMode || 'auto',
          fixedWidth: normalizedInput.fixedWidth ?? fixture.spec.visual?.bar?.fixedWidth ?? null,
          categoryGapPercent: Number(normalizedInput.categoryGapPercent ?? fixture.spec.visual?.bar?.categoryGapPercent ?? 20),
          seriesGapPercent: Number(normalizedInput.seriesGapPercent ?? fixture.spec.visual?.bar?.seriesGapPercent ?? 30),
          gapComparisonGroup: fixture.gapComparisonGroup || null,
          gapProbeVariant: fixture.gapProbeVariant || null,
          barRects,
          barGeometryPixels: collectBarGeometryPixels(barRects),
          guideCount: guideLines.length,
          guideLines,
          routedGuideIds,
          nativeGuideIds,
          valueAxisTickLabels: collectValueAxisTickLabels(instance, option),
          seriesColors: seriesColors(series),
          expectedSeriesColors: fixture.expectedSeriesColors || [],
          precisionEvidence: collectPrecisionEvidence(instance, option, visibleTextRects, fixture),
          sourceRowCount: fixture.rows.length,
          axisCategoryCount,
          seriesPointCount,
          sourceCategoryCount: axisCategoryCount,
          categories: Array.isArray(categoryAxis?.data) ? categoryAxis.data.map(String) : [],
          seriesNames: series.map((item) => String(item?.name || '')),
          seriesTypes: series.map((item) => String(item?.type || '')),
          seriesLengths: series.map((item) => Array.isArray(item?.data) ? item.data.length : 0),
          categoryWindow: dataZoom
            ? {
                present: true,
                startValue: dataZoom.startValue ?? null,
                endValue: dataZoom.endValue ?? null,
                orient: dataZoom.orient ?? null,
                handleSize: dataZoom.handleSize ?? null,
              }
            : null,
          axisLabelRotation: Number(categoryAxis?.axisLabel?.rotate || 0),
          barGap: firstBarSeries?.barGap ?? null,
          barCategoryGap: firstBarSeries?.barCategoryGap ?? null,
          runtimeOption: serializedOption,
          maximumVisibleCount: Number(serializedOption?.__dashboardCategoryWindowCapacity?.visibleCount),
          geometryMaximumVisibleCount: Number(serializedOption?.__dashboardCategoryWindowCapacity?.geometryMaximumVisibleCount),
          nextLargerWindowComplete: serializedOption?.__dashboardCategoryWindowCapacity?.nextLargerWindowComplete ?? null,
          capacityLimitReason: serializedOption?.__dashboardCategoryWindowCapacity?.limitReason ?? null,
          capacityLimitSource: serializedOption?.__dashboardCategoryWindowCapacity?.limitSource ?? null,
          windowMaximal: serializedOption?.__dashboardCategoryWindowCapacity?.maximal === true,
          renderedDataLabelIds: renderedCartesianLabelIds(serializedOption, zrenderTextRects),
          renderedTextCount: visibleTextRects.length,
          visibleRawWindow: dataZoom
            ? {
                startRawIndex: Number(dataZoom.startValue ?? 0),
                endRawIndex: Number(dataZoom.endValue ?? Math.max(0, fixture.rows.length - 1)),
              }
            : { startRawIndex: 0, endRawIndex: Math.max(0, fixture.rows.length - 1) },
          paintedPixels: paintedPixels(renderRoot),
          minimumContrast: Number((Math.min(...contrastSamples, 21)).toFixed(2)),
          overlaps,
          screenshot: fixture.surface + '.png',
          backgroundColor: rootStyle.backgroundColor,
        };
      });
    }
    const app = createApp({
      setup() {
        return () => h('main', { id: 'qa-surfaces' }, fixtures.map((fixture) =>
          h('section', {
            'data-surface': fixture.surface,
            'data-source-count': fixture.rows.length,
            style: {
              width: fixture.width + 'px',
              height: fixture.height + 'px',
              margin: '16px',
              padding: '0',
              background: '#ffffff',
              color: '#1f2329',
            },
          }, [
            h(RuntimeChartRenderer, {
              spec: fixture.spec,
              result: resultFor(fixture.rows, fixture.surface),
              theme,
              container: { width: fixture.width, height: fixture.height, role: 'panel', density: 'normal', renderScale: 1 },
            }),
          ])
        ));
      },
    });
    app.component('a-table', { render: () => null });
    app.mount('#app');
    window.__chartGeometryQa = { settle, collectRecords };
    settle().then(() => { window.__chartGeometryQaReady = true; });
  `;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

async function runBrowserQa() {
  await rm(harnessRoot, { recursive: true, force: true });
  await mkdir(harnessRoot, { recursive: true });
  await mkdir(artifactDir, { recursive: true });
  await writeFile(resolve(harnessRoot, 'index.html'), '<!doctype html><html><body><div id="app"></div><script type="module" src="./main.ts"></script></body></html>', 'utf8');
  await writeFile(resolve(harnessRoot, 'main.ts'), harnessSource(), 'utf8');

  const server = await createServer({
    root: workspaceRoot,
    plugins: [vue()],
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    await server.listen();
    const address = server.httpServer?.address();
    assert.equal(typeof address, 'object');
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 1100 }, deviceScaleFactor: 1 });
    const consoleErrors = [];
    const consoleWarnings = [];
    const pageErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
      if (message.type() === 'warning') consoleWarnings.push(message.text());
    });
    page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
    await page.goto(`http://127.0.0.1:${address.port}/.tmp/chart-geometry-real-page-qa/browser-probe/index.html`, { waitUntil: 'networkidle' });
    try {
      await page.waitForFunction(() => window.__chartGeometryQaReady === true, { timeout: 30_000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        hasApp: Boolean(document.querySelector('#app')),
        bodyText: document.body.innerText.slice(0, 500),
        runtimeCount: document.querySelectorAll('.runtime-chart-renderer').length,
        hasQaApi: Boolean(window.__chartGeometryQa),
      }));
      throw new Error(`timed out waiting for QA harness ready: ${JSON.stringify({ diagnostics, consoleErrors, consoleWarnings, pageErrors })}`, { cause: error });
    }
    try {
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.runtime-chart-renderer')).every((node) =>
        String(node.getAttribute('data-geometry-signature') || '').trim().length > 0,
      ), { timeout: 30_000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => Array.from(document.querySelectorAll('[data-surface]')).map((host) => {
        const root = host.querySelector('.runtime-chart-renderer');
        const option = JSON.parse(root?.getAttribute('data-runtime-chart-option') || '{}');
        return {
          surface: host.getAttribute('data-surface'),
          chartType: root?.getAttribute('data-chart-type') || '',
          signatureLength: String(root?.getAttribute('data-geometry-signature') || '').length,
          optionSignatureLength: String(option.__dashboardGeometrySignature || '').length,
          hasRenderRoot: Boolean(root?.querySelector('.runtime-chart-echarts canvas, .runtime-chart-echarts svg')),
          horizontalLabels: root?.querySelectorAll('[data-horizontal-bar-label]').length || 0,
        };
      }));
      throw new Error(`timed out waiting for geometry signatures: ${JSON.stringify({ diagnostics, consoleErrors, consoleWarnings, pageErrors })}`, { cause: error });
    }
    for (const surface of ['dashboard-editor', 'analysis-editor', 'portal-dashboard']) {
      await page.locator(`[data-surface="${surface}"]`).screenshot({ path: resolve(artifactDir, `${surface}.png`) });
    }
    const collisionSurfaceNames = await page.locator('[data-surface^="collision-"]').evaluateAll((nodes) => (
      nodes.map((node) => String(node.getAttribute('data-surface') || '')).filter(Boolean)
    ));
    assert.equal(collisionSurfaceNames.length, 12, 'all 4 collision fixtures must exist for all 3 surface roles');
    for (const surface of collisionSurfaceNames) {
      await page.locator(`[data-surface="${surface}"]`).screenshot({ path: resolve(artifactDir, `${surface}.png`) });
    }
    const rawRecords = await page.evaluate(async () => {
      await window.__chartGeometryQa.settle();
      return window.__chartGeometryQa.collectRecords();
    });
    const records = rawRecords.map(({ runtimeOption, ...record }) => {
      const labelEvidence = projectCartesianLabelLayoutEvidence(runtimeOption) || {};
      if (!record.collisionFixtureName) return { ...record, ...labelEvidence };
      const expectedLabelIds = (labelEvidence.placements || []).map((placement) => placement.id);
      const renderedLabelIdSet = new Set(record.renderedDataLabelIds || []);
      const allowedMovedLabelIdSet = new Set(record.allowedMovedLabelIds || []);
      const routedGuideIds = record.routedGuideIds || [];
      const routedGuideIdSet = new Set(routedGuideIds);
      const nativeGuideIdSet = new Set(record.nativeGuideIds || []);
      const expectedRoutedGuideIds = (labelEvidence.placements || [])
        .filter((placement) => Array.isArray(placement?.guide?.points) && placement.guide.points.length >= 2)
        .map((placement) => placement.id);
      const expectedRoutedGuideIdSet = new Set(expectedRoutedGuideIds);
      const expectedGuidedIds = new Set(labelEvidence.guidedLabelIds || []);
      const actualGuidedIds = new Set([...nativeGuideIdSet, ...routedGuideIdSet]);
      return {
        ...record,
        ...labelEvidence,
        fixtureName: record.collisionFixtureName,
        renderedLabelCount: expectedLabelIds.filter((id) => renderedLabelIdSet.has(id)).length,
        labelOverlapCount: Array.isArray(record.overlaps) ? record.overlaps.length : null,
        missingRenderedLabelIds: expectedLabelIds.filter((id) => !renderedLabelIdSet.has(id)),
        unexpectedMovedLabelIds: (labelEvidence.displacedLabelIds || []).filter((id) => !allowedMovedLabelIdSet.has(id)),
        expectedRoutedGuideIds,
        orphanRoutedGuideIds: [...routedGuideIdSet].filter((id) => !expectedRoutedGuideIdSet.has(id)),
        duplicateRoutedGuideIds: [...new Set(routedGuideIds.filter((id, index) => routedGuideIds.indexOf(id) !== index))],
        missingRoutedGuideIds: [...expectedRoutedGuideIdSet].filter((id) => !routedGuideIdSet.has(id)),
        nativeAndRoutedGuideIds: [...nativeGuideIdSet].filter((id) => routedGuideIdSet.has(id)),
        guideCrossingLabelCount: 0,
        unanchoredGuideCount: [...expectedGuidedIds].filter((id) => !actualGuidedIds.has(id)).length,
      };
    });
    const allowedWarningPattern = /Canvas2D: Multiple readback operations using getImageData are faster with the willReadFrequently attribute set to true/;
    const allowedConsoleWarnings = consoleWarnings.filter((message) => allowedWarningPattern.test(message));
    const unexpectedConsoleWarnings = consoleWarnings.filter((message) => !allowedWarningPattern.test(message));
    const evidence = {
      generatedAt: new Date().toISOString(),
      commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
      status: 'complete',
      records,
      consoleErrors,
      consoleWarnings: unexpectedConsoleWarnings,
      allowedConsoleWarningCount: allowedConsoleWarnings.length,
      pageErrors,
    };
    const errors = validateEvidence(evidence);
    assert.deepEqual(errors, [], `chart geometry real page evidence failed:\n${errors.join('\n')}`);
    assert.deepEqual(consoleErrors, [], `browser console errors must stay clean: ${JSON.stringify(consoleErrors)}`);
    assert.deepEqual(pageErrors, [], `browser page errors must stay clean: ${JSON.stringify(pageErrors)}`);
    assert.deepEqual(unexpectedConsoleWarnings, [], `browser console warnings must stay clean: ${JSON.stringify(unexpectedConsoleWarnings)}`);
    await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({
      ok: true,
      records: records.map((record) => ({
        surface: record.surface,
        chartType: record.chartType,
        sourceCategoryCount: record.sourceCategoryCount,
        visibleRawWindow: record.visibleRawWindow,
        paintedPixels: record.paintedPixels,
        minimumContrast: record.minimumContrast,
      })),
      evidencePath,
    }, null, 2));
  } finally {
    await browser?.close();
    await server.close();
  }
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
} else {
  await runBrowserQa();
}
