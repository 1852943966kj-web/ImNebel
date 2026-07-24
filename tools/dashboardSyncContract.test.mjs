import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-sync-contract-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('contract.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-sync.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const themeOutfile = new URL('theme.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
  outfile: fileURLToPath(themeOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);
const themeContract = await import(pathToFileURL(fileURLToPath(themeOutfile)).href);
assert.equal(contract.DASHBOARD_PRESENTATION_POLICY_VERSION, 'adaptive-reading-v1');
assert.deepEqual(contract.DASHBOARD_PRESENTATION_POLICY, {
  pagePadding: 24,
  gap: 16,
  desktopColumns: 12,
  tabletColumns: 8,
  mobileColumns: 4,
  axisFontSize: 12,
  bodyFontSize: 14,
  horizontalRowHeight: 32,
  summaryTopN: {
    rankMin: 8,
    rankMax: 20,
    pie: 8,
  },
});
assert.match(
  contract.stableFingerprint(contract.DASHBOARD_PRESENTATION_POLICY),
  /^sha256:[0-9a-f]{64}$/,
);

const normalized = contract.normalizeAnalysisChartDefinition({
  analysisTableId: 'a1',
  analysisStepId: 'chart1',
  datasetId: 'd1',
  sourceRevision: '7',
  step: {
    nodeId: 'chart1',
    nodeType: 'chart',
    inputNodeId: 'sales_out',
    config: {
      chartType: 'bar',
      title: '销售额',
      roles: {
        dimension: 'region',
        measures: [{ field: 'sales', aggregation: 'SUM', decimalPlaces: 2 }],
      },
      filters: [{ field: 'year', operator: 'eq', value: 2026 }],
      showGridLines: false,
    },
  },
});

assert.equal(normalized.title, '销售额');
assert.deepEqual(normalized.xField, ['region']);
assert.deepEqual(normalized.yFields, [{ field: 'sales', aggregation: 'SUM', decimalPlaces: 2 }]);
assert.deepEqual(normalized.analysisFilters, [{ field: 'year', operator: 'eq', value: 2026 }]);
assert.equal(normalized.inputNodeId, 'sales_out');
assert.equal(normalized.sourceRevision, '7');

const ratioNormalized = contract.normalizeAnalysisChartDefinition({
  analysisTableId: 'a1',
  analysisStepId: 'ratio_chart',
  datasetId: 'd1',
  sourceRevision: '8',
  step: {
    nodeId: 'ratio_chart',
    nodeType: 'chart',
    inputNodeId: 'sales_out',
    config: {
      chartType: 'combo',
      title: '完成率',
      roles: {
        dimension: 'owner',
        barMeasures: [{ field: 'actual_sales', aggregation: 'SUM', unit: 'wan', decimalPlaces: 2 }],
        lineMeasures: [{
          field: 'completion_rate',
          aggregation: 'RATIO',
          metricKind: 'ratio',
          numeratorField: 'actual_sales',
          denominatorField: 'target_sales',
          numeratorAggregation: 'SUM',
          denominatorAggregation: 'SUM',
          ratioMultiplier: 100,
          unit: '%',
          decimalPlaces: 2,
        }],
      },
      customStyle: {
        axisColor: '#123456',
        labelDensity: 'none',
        readingPolicy: { categoryMode: 'topN' },
      },
      showLabel: true,
      labelPosition: 'top',
      showGridLines: false,
    },
  },
});

assert.deepEqual(ratioNormalized.lineMeasures, [{
  field: 'completion_rate',
  aggregation: 'RATIO',
  metricKind: 'ratio',
  numeratorField: 'actual_sales',
  denominatorField: 'target_sales',
  numeratorAggregation: 'SUM',
  denominatorAggregation: 'SUM',
  ratioMultiplier: 100,
  unit: '%',
  decimalPlaces: 2,
}]);
assert.deepEqual(ratioNormalized.analysisVisualDefaults, {
  axisColor: '#123456',
  showLabel: true,
  labelPosition: 'top',
  showGridLines: false,
});

const gaugeNormalized = contract.normalizeAnalysisChartDefinition({
  analysisTableId: 'a1',
  analysisStepId: 'gauge_chart',
  datasetId: 'd1',
  step: {
    nodeId: 'gauge_chart',
    nodeType: 'chart',
    inputNodeId: 'sales_out',
    config: {
      chartType: 'gaugeFull',
      title: '目标完成度',
      roles: {
        currentValue: { field: 'actual_sales', aggregation: 'SUM', unit: 'wan' },
        targetValue: { field: 'target_sales', aggregation: 'SUM', unit: 'wan' },
      },
      gaugeDisplayMode: 'both',
      gaugePercentLabel: '完成率',
      maxValue: 120,
    },
  },
});

assert.deepEqual(
  gaugeNormalized.yFields.map((item) => item.field),
  ['actual_sales', 'target_sales'],
  'gauge definitions must preserve current and target measures for dashboard rendering',
);
assert.equal(gaugeNormalized.analysisVisualDefaults.gaugeDisplayMode, 'both');
assert.equal(gaugeNormalized.analysisVisualDefaults.gaugePercentLabel, '完成率');
assert.equal(gaugeNormalized.analysisVisualDefaults.maxValue, 120);

const merged = contract.mergeResolvedDefinition(normalized, {
  analysisTableId: 'a1',
  analysisStepId: 'chart1',
  titleOverride: '华东销售',
  dashboardFilterBindings: [{ filterId: 'f1', targetField: 'region' }],
  dashboardOverrides: { visual: { showGridLines: true } },
  metricCardLayout: 'equal-pair',
  metricCardSchemaVersion: 2,
  title: 'forbidden',
  filters: ['forbidden'],
});

assert.equal(merged.title, '华东销售');
assert.deepEqual(merged.analysisFilters, normalized.analysisFilters);
assert.equal(merged.dashboardOverrides.visual.showGridLines, true);
assert.equal(merged.metricCardLayout, 'equal-pair');
assert.equal(merged.metricCardSchemaVersion, 2);
assert.equal('filters' in merged, false);
assert.equal(contract.stableFingerprint({ b: 2, a: 1 }), contract.stableFingerprint({ a: 1, b: 2 }));

const mergedWithLegacyVisualOverride = contract.mergeResolvedDefinition(normalized, {
  analysisTableId: 'a1',
  analysisStepId: 'chart1',
  dashboardVisualOverrides: { yFields: ['profit'] },
});
assert.equal(
  'dashboardVisualOverrides' in mergedWithLegacyVisualOverride,
  false,
  'legacy dashboardVisualOverrides must not bypass the typed dashboardOverrides contract',
);

const mergedWithStaleBinding = contract.mergeResolvedDefinition(normalized, {
  analysisTableId: 'a1',
  analysisStepId: 'chart1',
  sourceRevision: 'stale-revision',
  sourceFingerprint: 'stale-fingerprint',
});
assert.equal(
  mergedWithStaleBinding.sourceRevision,
  normalized.sourceRevision,
  'dashboard binding must not override the current analysis source revision',
);
assert.equal(
  mergedWithStaleBinding.sourceFingerprint,
  normalized.sourceFingerprint,
  'dashboard binding must not override the current analysis source fingerprint',
);
assert.equal(mergedWithStaleBinding.sourceRef.sourceRevision, normalized.sourceRevision);
assert.equal(mergedWithStaleBinding.sourceRef.sourceFingerprint, normalized.sourceFingerprint);

const invalidOverrides = contract.validateDashboardChartOverrides({
  titleOverride: '非法覆盖',
  visual: {
    label: { visible: true },
    yFields: ['sales'],
    aggregation: 'AVG',
  },
  formula: 'sales / target',
});
assert.equal(invalidOverrides.valid, false, 'dashboard visual overrides must reject query-shape fields');
assert.deepEqual(
  invalidOverrides.diagnostics.map((item) => item.code),
  [
    'DASHBOARD_OVERRIDE_UNKNOWN_KEY',
    'DASHBOARD_VISUAL_OVERRIDE_QUERY_FIELD',
    'DASHBOARD_VISUAL_OVERRIDE_QUERY_FIELD',
  ],
);
const nestedInvalidOverrides = contract.validateDashboardChartOverrides({
  visual: {
    series: {
      sales: { color: '#39f', aggregation: 'AVG' },
    },
  },
});
assert.equal(nestedInvalidOverrides.valid, false, 'nested visual overrides must not hide query-shape fields');
assert.deepEqual(
  nestedInvalidOverrides.diagnostics.map((item) => item.path),
  ['visual.series.sales.aggregation'],
);

const normalizedStoredOverrides = contract.normalizeStoredDashboardChartOverrides({
  themeRole: 'panel',
  layoutVariant: 'business',
  layoutSlot: 'staff',
  visual: {
    label: { density: 'auto', visible: true },
    showLabel: true,
    themeRole: 'panel',
    labelDensity: 'auto',
  },
});
assert.deepEqual(normalizedStoredOverrides, {
  themeRole: 'panel',
  layoutVariant: 'business',
  layoutSlot: 'staff',
  visual: {
    label: { visible: true },
    showLabel: true,
    themeRole: 'panel',
  },
}, 'stored chart overrides must retain supported label state and discard retired presentation fields');
assert.deepEqual(
  contract.validateDashboardChartOverrides(normalizedStoredOverrides),
  { valid: true, diagnostics: [] },
  'stored override normalization must produce a publishable canonical override',
);

const normalizedUnsafeOverrides = contract.normalizeStoredDashboardChartOverrides({
  visual: {
    legacyDisplay: { aggregation: 'AVG' },
  },
});
assert.equal(
  contract.validateDashboardChartOverrides(normalizedUnsafeOverrides).valid,
  false,
  'compatibility normalization must not hide nested query-shape overrides',
);

const normalizedLayoutOverrides = themeContract.normalizeDashboardVisualOverrides({
  layoutVariant: 'business',
  layoutSlot: 'store',
  layoutGeometryCustomized: true,
  layoutGeometries: {
    business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
    commandScreen: { x: 28, y: 0, sizeX: 38, sizeY: 16 },
  },
});
assert.deepEqual(normalizedLayoutOverrides, {
  layoutVariant: 'business',
  layoutSlot: 'store',
  layoutGeometryCustomized: true,
  layoutGeometries: {
    business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
    commandScreen: { x: 28, y: 0, sizeX: 38, sizeY: 16 },
  },
}, 'layout geometry ownership must survive visual override normalization');

const invalidLayoutNormalization = themeContract.normalizeDashboardVisualOverrides({
  layoutVariant: 'business',
  layoutSlot: 'store',
  layoutGeometryCustomized: 'true',
});
assert.equal(
  Object.hasOwn(invalidLayoutNormalization, 'layoutGeometryCustomized'),
  false,
  'non-boolean layout geometry markers must be ignored during normalization',
);

const validLayoutOverrides = contract.validateDashboardChartOverrides({
  layoutVariant: 'commandScreen',
  layoutSlot: 'category',
  layoutGeometryCustomized: true,
  layoutGeometries: {
    business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
    commandScreen: { x: 28, y: 0, sizeX: 38, sizeY: 16 },
  },
});
assert.deepEqual(validLayoutOverrides, { valid: true, diagnostics: [] });

const invalidLayoutOverrides = contract.validateDashboardChartOverrides({
  layoutVariant: 'print',
  layoutSlot: 12,
  layoutGeometryCustomized: 'yes',
});
assert.equal(invalidLayoutOverrides.valid, false);
assert.deepEqual(
  invalidLayoutOverrides.diagnostics.map((item) => [item.code, item.path]),
  [
    ['DASHBOARD_OVERRIDE_INVALID_VALUE', 'layoutVariant'],
    ['DASHBOARD_OVERRIDE_INVALID_VALUE', 'layoutSlot'],
    ['DASHBOARD_OVERRIDE_INVALID_VALUE', 'layoutGeometryCustomized'],
  ],
);

const invalidLayoutGeometryOverrides = contract.validateDashboardChartOverrides({
  layoutGeometries: {
    business: { x: '2', y: 3, sizeX: 40, sizeY: 18 },
  },
});
assert.equal(invalidLayoutGeometryOverrides.valid, false);
assert.deepEqual(
  invalidLayoutGeometryOverrides.diagnostics.map((item) => item.path),
  ['layoutGeometries.business'],
  'canonical layout geometry must use finite numeric fields without coercion',
);
assert.equal(
  Object.hasOwn(themeContract.normalizeDashboardVisualOverrides({
    layoutGeometries: { business: { x: '2', y: 3, sizeX: 40, sizeY: 18 } },
  }), 'layoutGeometries'),
  false,
  'legacy layout geometry normalization must drop non-numeric rectangles',
);

const longFingerprint = contract.stableFingerprint({
  dashboardId: '4',
  components: Array.from({ length: 12 }, (_, index) => ({
    id: `component-${index}`,
    title: '销售额趋势与区域结构分析'.repeat(20),
    fields: Array.from({ length: 10 }, (__, fieldIndex) => ({ field: `field_${fieldIndex}`, aggregation: 'SUM' })),
  })),
});
assert.match(longFingerprint, /^sha256:[0-9a-f]{64}$/);
assert.ok(longFingerprint.length <= 128, 'stable fingerprint must fit varchar(128) persistence columns');
assert.doesNotMatch(longFingerprint, /销售额趋势/, 'stable fingerprint must not persist serialized dashboard JSON');

console.log('dashboard sync contract tests passed');
