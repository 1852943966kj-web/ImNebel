import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

const outdir = new URL('../.tmp-chart-runtime2-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const typeCheckFile = new URL('visual-type-check.ts', outdir);
await writeFile(typeCheckFile, `
  import type { ChartVisualSpec } from '../packages/schemas/src/chart-runtime.js';
  const validVisual: ChartVisualSpec = { label: { visible: true } };
  const invalidVisual: ChartVisualSpec = { yFields: ['sales'] };
  void validVisual;
  void invalidVisual;
`);
const typeProgram = ts.createProgram([fileURLToPath(typeCheckFile)], {
  noEmit: true,
  strict: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
});
const typeDiagnostics = ts.getPreEmitDiagnostics(typeProgram);
assert.ok(
  typeDiagnostics.some((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n').includes('yFields')),
  'ChartVisualSpec 类型层必须拒绝 yFields 等查询语义字段',
);

const outfile = new URL('chartRuntime.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/chart-runtime.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const runtime = await import(pathToFileURL(fileURLToPath(outfile)).href);

const optionOutfile = new URL('chartRuntimeOption.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartRuntimeOption.ts'],
  outfile: fileURLToPath(optionOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const {
  buildRuntimeChartOption,
  resolveChartLabelVisibility,
  runtimeSpecToLegacyChartConfig,
} = await import(pathToFileURL(fileURLToPath(optionOutfile)).href);

const visualConfigOutfile = new URL('chartVisualConfig.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartVisualConfig.ts'],
  outfile: fileURLToPath(visualConfigOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const {
  barVisualOverridesFromViewConfig,
  mergeChartVisual,
  optionalBarMaxWidth,
  optionalPercentNumber,
  resolveBarWidthMode,
} = await import(pathToFileURL(fileURLToPath(visualConfigOutfile)).href);

assert.deepEqual(
  mergeChartVisual(
    {
      label: { visible: true, position: 'inside' },
      bar: { radius: 8, maxWidth: 72, fillMode: 'gradient' },
    },
    {
      label: { visible: false },
      bar: { gapPercent: 12, categoryGapPercent: 8 },
    },
  ),
  {
    label: { visible: false, position: 'inside' },
    bar: {
      radius: 8,
      maxWidth: 72,
      fillMode: 'gradient',
      gapPercent: 12,
      categoryGapPercent: 8,
    },
  },
  '视觉覆盖必须逐个嵌套域深合并，后层局部 bar 不能清空前层样式',
);
for (const emptyWidth of [undefined, null, '', ' ', 'bad', Number.POSITIVE_INFINITY]) {
  assert.equal(optionalBarMaxWidth(emptyWidth), undefined);
  assert.equal(resolveBarWidthMode(undefined, emptyWidth), 'auto');
}
assert.equal(optionalBarMaxWidth('24'), 24);
assert.equal(resolveBarWidthMode(undefined, '24'), 'fixed');
assert.equal(resolveBarWidthMode('auto', '24'), 'auto');
assert.equal(barVisualOverridesFromViewConfig({}), undefined);
const emptyBarOverrides = barVisualOverridesFromViewConfig({});
assert.equal(
  mergeChartVisual(
    { bar: { radius: 8, maxWidth: 72, fillMode: 'gradient' } },
    emptyBarOverrides ? { bar: emptyBarOverrides } : undefined,
  ).bar.maxWidth,
  72,
  '空 current view config 不得生成 auto override 覆盖已有 fixed ChartSpec',
);
for (const emptyPercent of [undefined, null, '', ' ', '%', ' % ']) {
  assert.equal(optionalPercentNumber(emptyPercent, 100), undefined);
  assert.equal(
    barVisualOverridesFromViewConfig({ barGap: emptyPercent, barCategoryGap: emptyPercent }),
    undefined,
  );
}
assert.deepEqual(
  barVisualOverridesFromViewConfig({
    barGap: '12%',
    barCategoryGap: '8%',
    barWidthMode: 'fixed',
    customStyle: { barMaxWidth: 72, barRadius: 6, barFillMode: 'glass' },
  }),
  {
    radius: 6,
    maxWidth: 72,
    gapPercent: 12,
    categoryGapPercent: 8,
    fillMode: 'glass',
  },
);
assert.deepEqual(
  barVisualOverridesFromViewConfig({ barWidthMode: 'auto' }),
  { maxWidth: 'auto' },
);

for (const [value, expected] of [
  [undefined, true],
  [null, true],
  [0, true],
  ['', true],
  [true, true],
  [false, false],
]) {
  assert.equal(
    resolveChartLabelVisibility(value),
    expected,
    `showLabel=${String(value)} 必须仅在严格 false 时关闭`,
  );
}

const ratioSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'ratio-chart',
  viewConfig: {
    chartType: 'combo',
    xField: ['店铺'],
    xAxisName: '店铺',
    leftYAxisName: '销售额（元）',
    rightYAxisName: '完成率（%）',
    yFields: [
      { field: '销售额', aggregation: 'SUM' },
      {
        field: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        numeratorAggregation: 'SUM',
        denominatorAggregation: 'SUM',
        ratioMultiplier: 100,
        unitSuffix: '%',
        decimalPlaces: 2,
      },
    ],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20', inputNodeId: 'node_a' },
});

assert.equal(ratioSpec.version, 2);
assert.equal(ratioSpec.chartType, 'combo');
assert.deepEqual(ratioSpec.encodings.line, ['完成率']);
assert.equal(ratioSpec.measures[1].kind, 'ratio');
assert.equal(ratioSpec.measures[1].numerator.field, '实际销售额');
assert.equal(ratioSpec.measures[1].denominator.field, '销售目标');
assert.equal(ratioSpec.measures[1].format.unitSuffix, '%', '显式比例后缀必须原样保留');
assert.deepEqual(ratioSpec.visual.axis, {
  showGrid: true,
  softenAxis: true,
  xLabelsVisible: undefined,
  xName: '店铺',
  leftYName: '销售额（元）',
  rightYName: '完成率（%）',
});
const ratioLegacyConfig = runtimeSpecToLegacyChartConfig(ratioSpec);
assert.equal(ratioLegacyConfig.xAxisName, '店铺');
assert.equal(ratioLegacyConfig.leftYAxisName, '销售额（元）');
assert.equal(ratioLegacyConfig.rightYAxisName, '完成率（%）');
assert.equal(ratioSpec.visual.bar.maxWidth, 'auto', '未配置柱宽时 ChartSpec 必须明确使用自动模式');
assert.equal(ratioLegacyConfig.barWidthMode, 'auto', '缺省 ChartSpec 回写后仍必须是自动柱宽');

const migratedBarGeometrySpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'legacy-bar-geometry',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    barGap: '12%',
    barCategoryGap: '8%',
    barWidthMode: 'fixed',
    customStyle: { barMaxWidth: 72 },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(migratedBarGeometrySpec.visual.bar.gapPercent, 12);
assert.equal(migratedBarGeometrySpec.visual.bar.categoryGapPercent, 8);
assert.equal(migratedBarGeometrySpec.visual.bar.maxWidth, 72);

const legacyBarGeometryConfig = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: {
      radius: 6,
      maxWidth: 72,
      gapPercent: 12,
      categoryGapPercent: 8,
      fillMode: 'glass',
    },
  },
});
assert.equal(legacyBarGeometryConfig.barGap, '12%');
assert.equal(legacyBarGeometryConfig.barCategoryGap, '8%');
assert.equal(legacyBarGeometryConfig.barWidthMode, 'fixed');
assert.equal(legacyBarGeometryConfig.customStyle.barMaxWidth, 72);
assert.equal(legacyBarGeometryConfig.customStyle.barRadius, 6);
assert.equal(legacyBarGeometryConfig.customStyle.barFillMode, 'glass');

const automaticBarGeometryConfig = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: { ...migratedBarGeometrySpec.visual.bar, maxWidth: 'auto' },
  },
});
assert.equal(automaticBarGeometryConfig.barWidthMode, 'auto');
assert.equal(automaticBarGeometryConfig.customStyle?.barMaxWidth, undefined);

for (const [barGap, categoryGap, expectedGap, expectedCategoryGap] of [
  ['-45%', '-100%', 0, 0],
  ['140%', '95%', 100, 80],
]) {
  const boundarySpec = runtime.migrateLegacyChartConfigToSpec({
    chartId: `bar-geometry-${barGap}-${categoryGap}`,
    viewConfig: {
      chartType: 'bar',
      xField: ['月份'],
      yFields: [{ field: '销售额', aggregation: 'SUM' }],
      barGap,
      barCategoryGap: categoryGap,
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  });
  assert.equal(boundarySpec.visual.bar.gapPercent, expectedGap);
  assert.equal(boundarySpec.visual.bar.categoryGapPercent, expectedCategoryGap);
}

const invalidBarGeometrySpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'invalid-bar-geometry',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    barGap: 'Infinity%',
    barCategoryGap: 'not-a-percent',
    customStyle: { barMaxWidth: Number.POSITIVE_INFINITY },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(invalidBarGeometrySpec.visual.bar.gapPercent, undefined);
assert.equal(invalidBarGeometrySpec.visual.bar.categoryGapPercent, undefined);
assert.equal(invalidBarGeometrySpec.visual.bar.maxWidth, undefined);
assert.doesNotMatch(JSON.stringify(invalidBarGeometrySpec), /Infinity|NaN/);

for (const emptyPercent of [undefined, null, '', ' ', '%', ' % ']) {
  const emptyPercentSpec = runtime.migrateLegacyChartConfigToSpec({
    chartId: `empty-bar-percent-${String(emptyPercent)}`,
    viewConfig: {
      chartType: 'bar',
      xField: ['月份'],
      yFields: [{ field: '销售额', aggregation: 'SUM' }],
      barGap: emptyPercent,
      barCategoryGap: emptyPercent,
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  });
  assert.equal(emptyPercentSpec.visual.bar.gapPercent, undefined);
  assert.equal(emptyPercentSpec.visual.bar.categoryGapPercent, undefined);
}

const clampedLegacyGeometry = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: {
      ...migratedBarGeometrySpec.visual.bar,
      gapPercent: -25,
      categoryGapPercent: 120,
      maxWidth: Number.POSITIVE_INFINITY,
    },
  },
});
assert.equal(clampedLegacyGeometry.barGap, '0%');
assert.equal(clampedLegacyGeometry.barCategoryGap, '80%');
assert.equal(clampedLegacyGeometry.customStyle?.barMaxWidth, undefined);
assert.doesNotMatch(JSON.stringify(clampedLegacyGeometry), /Infinity|NaN/);

const blankLegacyGeometry = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: { gapPercent: null, categoryGapPercent: '', maxWidth: null },
  },
});
assert.equal(blankLegacyGeometry.barGap, undefined);
assert.equal(blankLegacyGeometry.barCategoryGap, undefined);
assert.equal(blankLegacyGeometry.barWidthMode, 'auto');
assert.equal(blankLegacyGeometry.customStyle, undefined);

function migrateSingleRatioMeasure(overrides = {}) {
  return runtime.migrateLegacyChartConfigToSpec({
    chartId: 'ratio-format-contract',
    viewConfig: {
      chartType: 'combo',
      xField: ['店铺'],
      yFields: [{
        field: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        numeratorAggregation: 'SUM',
        denominatorAggregation: 'SUM',
        ...overrides,
      }],
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  }).measures[0];
}

const defaultPercentRatio = migrateSingleRatioMeasure();
assert.equal(defaultPercentRatio.multiplier, 100);
assert.equal(defaultPercentRatio.format.unitSuffix, '%', '缺省 multiplier=100 且无显式单位时应补百分号');

const nullishRatioFormats = [null, ''].map((ratioMultiplier) => (
  migrateSingleRatioMeasure({ ratioMultiplier, unit: '   ', unitSuffix: '   ' })
));
assert.deepEqual(
  nullishRatioFormats.map((measure) => ({
    multiplier: measure.multiplier,
    unit: measure.format.unit,
    unitSuffix: measure.format.unitSuffix,
  })),
  [
    { multiplier: 100, unit: undefined, unitSuffix: '%' },
    { multiplier: 100, unit: undefined, unitSuffix: '%' },
  ],
  'schema 迁移必须把 null、空字符串和空白单位统一为 ratio 缺省格式',
);

const scalarRatio = migrateSingleRatioMeasure({ ratioMultiplier: 1 });
assert.equal(scalarRatio.multiplier, 1);

const explicitlyUnitizedRatio = migrateSingleRatioMeasure({ ratioMultiplier: 100, unit: '倍' });
assert.equal(explicitlyUnitizedRatio.format.unit, '倍');
assert.deepEqual(
  {
    scalarSuffix: scalarRatio.format.unitSuffix,
    explicitUnitSuffix: explicitlyUnitizedRatio.format.unitSuffix,
  },
  {
    scalarSuffix: undefined,
    explicitUnitSuffix: undefined,
  },
  'multiplier=1 或显式 unit 存在时不得自动追加百分号',
);

const explicitlySuffixedRatio = migrateSingleRatioMeasure({ ratioMultiplier: 1, unitSuffix: 'pp' });
assert.equal(explicitlySuffixedRatio.format.unitSuffix, 'pp', '显式 unitSuffix 必须原样保留');
const zeroMultiplierRatio = migrateSingleRatioMeasure({ ratioMultiplier: 0 });
assert.equal(zeroMultiplierRatio.multiplier, 0, '显式数值 0 不能被空值规则覆盖');
assert.equal(zeroMultiplierRatio.format.unitSuffix, undefined, 'multiplier=0 不得获得默认百分号');

const richerRoleMeasureSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'richer-role-measure-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [
      { field: 'rate', displayName: '完成率', aggregation: 'AVG' },
      { field: 'sales', displayName: '销售额', aggregation: 'SUM' },
    ],
    barMeasures: [
      { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' },
      { field: 'rate', displayName: '完成率', aggregation: 'AVG' },
    ],
    lineMeasures: [{
      field: 'rate',
      displayName: '完成率',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: '实际销售额',
      denominatorField: '销售目标',
      ratioMultiplier: 100,
      unitSuffix: '%',
    }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const richerRateMeasure = richerRoleMeasureSpec.measures.find((measure) => measure.id === 'rate');
const richerSalesMeasure = richerRoleMeasureSpec.measures.find((measure) => measure.id === 'sales');
assert.deepEqual(
  {
    measureIds: richerRoleMeasureSpec.measures.map((measure) => measure.id),
    rateKind: richerRateMeasure?.kind,
    rateNumerator: richerRateMeasure?.kind === 'ratio' ? richerRateMeasure.numerator.field : undefined,
    rateSuffix: richerRateMeasure?.format?.unitSuffix,
    salesUnit: richerSalesMeasure?.format?.unit,
    y: richerRoleMeasureSpec.encodings.y,
    bar: richerRoleMeasureSpec.encodings.bar,
    line: richerRoleMeasureSpec.encodings.line,
  },
  {
    measureIds: ['rate', 'sales'],
    rateKind: 'ratio',
    rateNumerator: '实际销售额',
    rateSuffix: '%',
    salesUnit: 'wan',
    y: ['rate', 'sales'],
    bar: ['sales'],
    line: ['rate'],
  },
  '显式 role measure 必须覆盖 generic yFields 元数据，并保持唯一 series role',
);

const stringRoleReferenceSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'string-role-reference-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [
      {
        field: 'rate',
        displayName: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        ratioMultiplier: 100,
        unitSuffix: '%',
      },
      { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' },
    ],
    barMeasures: ['sales', 'rate'],
    lineMeasures: ['rate', 'orphan_rate'],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const referencedRateMeasure = stringRoleReferenceSpec.measures.find((measure) => measure.id === 'rate');
const orphanRoleMeasure = stringRoleReferenceSpec.measures.find((measure) => measure.id === 'orphan_rate');
assert.deepEqual(
  {
    measureIds: stringRoleReferenceSpec.measures.map((measure) => measure.id),
    rateKind: referencedRateMeasure?.kind,
    rateSuffix: referencedRateMeasure?.format?.unitSuffix,
    orphanKind: orphanRoleMeasure?.kind,
    orphanField: orphanRoleMeasure?.kind === 'value' ? orphanRoleMeasure.field : undefined,
    y: stringRoleReferenceSpec.encodings.y,
    bar: stringRoleReferenceSpec.encodings.bar,
    line: stringRoleReferenceSpec.encodings.line,
  },
  {
    measureIds: ['rate', 'sales', 'orphan_rate'],
    rateKind: 'ratio',
    rateSuffix: '%',
    orphanKind: 'value',
    orphanField: 'orphan_rate',
    y: ['rate', 'sales', 'orphan_rate'],
    bar: ['sales'],
    line: ['rate', 'orphan_rate'],
  },
  '字符串 role 只声明归属，不得覆盖已有 rich measure；未知引用仍须创建可查询 measure',
);

const objectRoleReferenceSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'object-role-reference-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [
      {
        field: 'rate',
        displayName: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        ratioMultiplier: 100,
        unitSuffix: '%',
      },
      { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' },
    ],
    barMeasures: [{ field: 'sales' }, { id: 'rate-role', field: 'rate' }],
    lineMeasures: [{ field: 'rate' }, { id: 'orphan_rate' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const objectReferencedRate = objectRoleReferenceSpec.measures.find((measure) => measure.id === 'rate');
const objectReferencedSales = objectRoleReferenceSpec.measures.find((measure) => measure.id === 'sales');
const objectOrphanMeasure = objectRoleReferenceSpec.measures.find((measure) => measure.id === 'orphan_rate');
assert.deepEqual(
  {
    measureIds: objectRoleReferenceSpec.measures.map((measure) => measure.id),
    rateKind: objectReferencedRate?.kind,
    rateSuffix: objectReferencedRate?.format?.unitSuffix,
    salesUnit: objectReferencedSales?.format?.unit,
    orphanKind: objectOrphanMeasure?.kind,
    orphanField: objectOrphanMeasure?.kind === 'value' ? objectOrphanMeasure.field : undefined,
    y: objectRoleReferenceSpec.encodings.y,
    bar: objectRoleReferenceSpec.encodings.bar,
    line: objectRoleReferenceSpec.encodings.line,
  },
  {
    measureIds: ['rate', 'sales', 'orphan_rate'],
    rateKind: 'ratio',
    rateSuffix: '%',
    salesUnit: 'wan',
    orphanKind: 'value',
    orphanField: 'orphan_rate',
    y: ['rate', 'sales', 'orphan_rate'],
    bar: ['sales'],
    line: ['rate', 'orphan_rate'],
  },
  'field/id-only role 对象必须等同引用；未知 id 引用仍须创建可查询 measure',
);

const partialRoleMetadataSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'partial-role-metadata-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [{
      field: 'rate',
      displayName: '完成率',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: '实际销售额',
      denominatorField: '销售目标',
      numeratorAggregation: 'SUM',
      denominatorAggregation: 'SUM',
      ratioMultiplier: 100,
      unitSuffix: '%',
      decimalPlaces: 2,
    }],
    lineMeasures: [{ field: 'rate', color: '#16a085' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const partiallyOverriddenRate = partialRoleMetadataSpec.measures.find((measure) => measure.id === 'rate');
assert.deepEqual(
  {
    kind: partiallyOverriddenRate?.kind,
    numerator: partiallyOverriddenRate?.kind === 'ratio' ? partiallyOverriddenRate.numerator.field : undefined,
    denominator: partiallyOverriddenRate?.kind === 'ratio' ? partiallyOverriddenRate.denominator.field : undefined,
    multiplier: partiallyOverriddenRate?.kind === 'ratio' ? partiallyOverriddenRate.multiplier : undefined,
    format: partiallyOverriddenRate?.format,
    displayName: partiallyOverriddenRate?.displayName,
    color: partiallyOverriddenRate?.color,
  },
  {
    kind: 'ratio',
    numerator: '实际销售额',
    denominator: '销售目标',
    multiplier: 100,
    format: { unit: undefined, unitSuffix: '%', decimalPlaces: 2 },
    displayName: '完成率',
    color: '#16a085',
  },
  'role 只显式覆盖 color 时，必须逐字段保留 generic ratio 的查询和格式元数据',
);

const validation = runtime.validateChartSpec(ratioSpec);
assert.equal(validation.state, 'valid');
assert.deepEqual(validation.diagnostics, []);

const plan = runtime.buildChartQueryPlan(ratioSpec, {
  filters: [{ field: '区域', operator: 'eq', value: '华东' }],
  sort: { field: '排序值', direction: 'desc' },
});
assert.deepEqual(plan.dimensions.map((item) => item.field), ['店铺']);
assert.deepEqual(
  plan.requiredFields.sort(),
  ['区域', '实际销售额', '店铺', '排序值', '销售目标', '销售额'].sort(),
);
assert.deepEqual(plan.sort, { field: '排序值', direction: 'desc' });
assert.equal(plan.measures[1].kind, 'ratio');
assert.equal(plan.measures[1].numerator.field, '实际销售额');
assert.equal(plan.measures[1].denominator.field, '销售目标');

const result = runtime.buildChartDataResult(ratioSpec, [
  { 店铺: 'A店', 实际销售额: 80, 销售目标: 100, 销售额: 80 },
  { 店铺: '零目标店', 实际销售额: 80, 销售目标: 0, 销售额: 80, 完成率: 9999 },
  { 店铺: '缺目标店', 实际销售额: 80, 销售目标: null, 销售额: 80, 完成率: 8888 },
]);
assert.equal(result.state, 'ready');
assert.equal(result.rows[0]['完成率'], 80);
assert.equal(result.rows[1]['完成率'], null, '零分母比例必须返回 null，不能回退到预计算字段或异常大数');
assert.equal(result.rows[2]['完成率'], null, '缺失分母比例必须返回 null，不能回退到预计算字段或异常大数');
assert.deepEqual(result.categories, ['A店', '零目标店', '缺目标店']);
assert.deepEqual(result.series[1].data, [80, null, null]);
assert.ok(
  result.diagnostics.some((item) => item.code === 'RATIO_DENOMINATOR_ZERO'),
  '零分母比例必须给出明确 diagnostic',
);
assert.ok(
  result.diagnostics.some((item) => item.code === 'RATIO_DENOMINATOR_MISSING'),
  '缺失分母比例必须给出明确 diagnostic',
);

const precomputedRatioResult = runtime.buildChartDataResult(ratioSpec, [
  { 店铺: 'B店', 销售额: 87.5, 完成率: 87.5 },
]);
assert.equal(precomputedRatioResult.rows[0]['完成率'], 87.5);

const partiallyProjectedRatioResult = runtime.buildChartDataResult(ratioSpec, [
  { 店铺: 'C店', 实际销售额: 80, 销售额: 87.5, 完成率: 87.5 },
]);
assert.equal(
  partiallyProjectedRatioResult.rows[0]['完成率'],
  87.5,
  '服务端已返回 ratio alias 时，不得因另一个指标复用了分子字段而误判缺失分母',
);
assert.ok(
  partiallyProjectedRatioResult.diagnostics.every((item) => item.code !== 'RATIO_DENOMINATOR_MISSING'),
  '服务端预计算 ratio 不应产生缺分母 diagnostic',
);

const aliasedValueSpec = {
  ...ratioSpec,
  id: 'aliased-value-chart',
  chartType: 'bar',
  measures: [{ id: 'sales-total', kind: 'value', field: '销售额', aggregation: 'SUM' }],
  encodings: { x: ['店铺'], y: ['sales-total'], bar: ['sales-total'], line: [] },
};
const aliasedValueResult = runtime.buildChartDataResult(aliasedValueSpec, [{ 店铺: 'C店', 销售额: 42 }]);
assert.equal(aliasedValueResult.series[0].data[0], 42);

const emptyResult = runtime.buildChartDataResult(ratioSpec, []);
assert.equal(emptyResult.state, 'empty');
assert.deepEqual(emptyResult.rows, []);

const invalidRatio = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'bad-ratio',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '完成率', aggregation: 'RATIO', metricKind: 'ratio' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const invalidValidation = runtime.validateChartSpec(invalidRatio);
assert.equal(invalidValidation.state, 'invalid-config');
assert.match(invalidValidation.diagnostics[0].message, /分子|分母/);

const invalidResult = runtime.buildChartDataResult(invalidRatio, [
  { 月份: '1月', 完成率: 0 },
]);
assert.equal(invalidResult.state, 'invalid-config');
assert.deepEqual(invalidResult.rows, []);

const gaugeSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'gauge-chart',
  viewConfig: {
    chartType: 'gaugeFull',
    yFields: [
      { field: '实际销售额', aggregation: 'SUM' },
      { field: '销售目标', aggregation: 'SUM' },
    ],
    gaugeDisplayMode: 'both',
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(gaugeSpec.encodings.value, '实际销售额');
assert.equal(gaugeSpec.encodings.target, '销售目标');

const sharedRuntimeTokens = {
  text: { primary: '#FFF7EE', secondary: '#D9B8C5', muted: '#967887' },
  border: { subtle: 'rgba(255, 177, 74, 0.24)' },
  surface: { component: 'rgba(42, 18, 38, 0.84)', plot: 'transparent' },
  chart: {
    axis: '#8E7583',
    grid: 'rgba(255, 177, 74, 0.12)',
    palette: ['#35D0C3', '#FFB14A'],
    barRadius: 4,
    bar: {
      radius: 8,
      maxWidth: 26,
      fillMode: 'gradient',
      gradientStops: ['#35D0C3', '#176C69'],
      glow: 'rgba(53, 208, 195, 0.32)',
    },
    line: { width: 3, glow: 'rgba(255, 177, 74, 0.34)', areaOpacity: 0.18, symbolSize: 7 },
    label: { color: '#D9B8C5', fontSize: 12, density: 'auto' },
    legend: { color: '#D9B8C5', inactiveColor: '#7F6572', itemWidth: 14, itemHeight: 8 },
  },
  gauge: { track: 'rgba(255, 177, 74, 0.16)', progress: ['#35D0C3', '#FFB14A', '#FF6B45'], pointer: '#FFF7EE' },
  tooltip: { background: '#21111C', text: '#FFF7EE', border: 'rgba(255, 177, 74, 0.3)' },
};
const runtimeOptionInput = {
  spec: ratioSpec,
  result,
  renderTokens: sharedRuntimeTokens,
  container: { width: 520, height: 300, role: 'panel', density: 'normal' },
};

function stableOptionProjection(value) {
  if (typeof value === 'function') return `[Function:${value.name || 'anonymous'}]`;
  if (Array.isArray(value)) return value.map(stableOptionProjection);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableOptionProjection(value[key])]),
  );
}

const runtimeOption = buildRuntimeChartOption(runtimeOptionInput);
assert.deepEqual(
  stableOptionProjection(runtimeOption),
  stableOptionProjection(buildRuntimeChartOption(structuredClone(runtimeOptionInput))),
  '同一图表来源、结果、主题和容器输入必须生成稳定一致的运行 option',
);
assert.equal(runtimeOption.backgroundColor, 'transparent');
assert.equal(runtimeOption.series[0].itemStyle.color.type, 'linear');
assert.deepEqual(
  runtimeOption.series[0].itemStyle.color.colorStops.map((stop) => stop.color),
  ['#35D0C3', '#176C69'],
);
assert.equal(
  runtimeOption.series[0].barMaxWidth > sharedRuntimeTokens.chart.bar.maxWidth,
  true,
  '缺省自动柱宽不得继续被主题 token 的固定 maxWidth 卡住',
);

const invalidRatioRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  selection: undefined,
});
const selectedInvalidRatioRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  selection: { field: '店铺', value: '零目标店' },
});
assert.deepEqual(
  {
    lineData: invalidRatioRuntimeOption.series[1].data,
    nullLabel: invalidRatioRuntimeOption.series[1].label.formatter({ value: null, dataIndex: 1 }),
    nullTooltip: invalidRatioRuntimeOption.tooltip.formatter([{
      axisValueLabel: '零目标店',
      marker: '●',
      seriesName: '完成率',
      seriesIndex: 1,
      value: null,
      data: null,
    }]),
    selectedNullValue: selectedInvalidRatioRuntimeOption.series[1].data[1].value,
  },
  {
    lineData: [80, null, null],
    nullLabel: '--',
    nullTooltip: '零目标店<br/>●完成率: --',
    selectedNullValue: null,
  },
  '不可计算比例必须以 ECharts 兼容的 null 贯穿 series 与选中态，并显示非数值占位符',
);

const visualOverrideProbeSpec = {
  ...ratioSpec,
  id: 'visual-override-probe',
  visual: {
    ...ratioSpec.visual,
    chartType: 'bar',
    yFields: [{ field: 'poison-y', aggregation: 'SUM' }],
    barMeasures: [{ field: 'poison-bar', aggregation: 'SUM' }],
    lineMeasures: [],
    readingPolicy: { categoryMode: 'topN' },
    labelDensity: 'none',
  },
};
const visualOverrideProjectedConfig = runtimeSpecToLegacyChartConfig(visualOverrideProbeSpec);
const visualOverrideOption = buildRuntimeChartOption({
  spec: visualOverrideProbeSpec,
  result,
  renderTokens: sharedRuntimeTokens,
  container: { width: 520, height: 300, role: 'panel', density: 'normal' },
});
assert.deepEqual(
  {
    chartType: visualOverrideProjectedConfig.chartType,
    yFields: visualOverrideProjectedConfig.yFields.map((measure) => measure.field),
    barMeasures: visualOverrideProjectedConfig.barMeasures.map((measure) => measure.field),
    lineMeasures: visualOverrideProjectedConfig.lineMeasures.map((measure) => measure.field),
    hasReadingPolicy: Object.hasOwn(visualOverrideProjectedConfig, 'readingPolicy'),
    hasLabelDensity: Object.hasOwn(visualOverrideProjectedConfig, 'labelDensity'),
    seriesRoles: visualOverrideOption.series.map((series) => [series.type, series.yAxisIndex]),
  },
  {
    chartType: 'combo',
    yFields: ['销售额', '完成率'],
    barMeasures: ['销售额'],
    lineMeasures: ['完成率'],
    hasReadingPolicy: false,
    hasLabelDensity: false,
    seriesRoles: [['bar', 0], ['line', 1]],
  },
  'visual 历史 JSON 不得覆盖 chartType、查询 measures 或 encoding 派生角色',
);

const typedVisualSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'typed-visual-chart',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    showLabel: true,
    labelPosition: 'inside',
    showXAxisLabels: false,
    showGridLines: false,
    roundedBars: true,
    barRadius: 8,
    lineSmooth: true,
  },
  dataSource: { kind: 'analysis', analysisTableId: '20', inputNodeId: 'node_visual' },
});
assert.deepEqual(typedVisualSpec.visual.label, {
  visible: true,
  position: 'inside',
});
assert.deepEqual(typedVisualSpec.visual.axis, {
  showGrid: false,
  softenAxis: true,
  xLabelsVisible: false,
});
assert.equal(typedVisualSpec.visual.bar.radius, 8);
assert.equal(typedVisualSpec.visual.line.smooth, true);
assert.equal(typedVisualSpec.visual.themeRole, 'panel');
assert.equal(typedVisualSpec.visual.showLabel, true, '旧版 showLabel 仍需保留，避免现有渲染链断裂');

const [chartAttrSource, chartComponentSource] = await Promise.all([
  readFile('apps/admin/src/editor-components/chart/Attr.vue', 'utf8'),
  readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8'),
]);
assert.match(chartAttrSource, /类目组间距/);
assert.match(chartAttrSource, /组内系列间距/);
assert.match(chartAttrSource, /柱宽模式/);
assert.match(chartAttrSource, /value:\s*["']auto["'][\s\S]*label:\s*["']自动["']/);
assert.match(chartAttrSource, /value:\s*["']fixed["'][\s\S]*label:\s*["']固定["']/);
assert.match(chartAttrSource, /barWidthMode\s*===\s*["']fixed["']/);
assert.match(chartAttrSource, /:min=["']0["'][^>]*:max=["']100["'][^>]*@change=["']setBarGapPercent["']/);
assert.match(chartAttrSource, /:min=["']0["'][^>]*:max=["']80["'][^>]*@change=["']setBarCategoryGapPercent["']/);
assert.match(chartAttrSource, /:min=["']8["'][^>]*:max=["']96["'][^>]*addon-after=["']px["']/);
assert.doesNotMatch(chartAttrSource, /@change=["']setBarGapPercent["'][\s\S]{0,160}:min=["']-100["']/);
assert.match(chartComponentSource, /mergeChartVisual/);
assert.match(chartComponentSource, /barVisualOverridesFromViewConfig/);
assert.match(chartAttrSource, /optionalPercentNumber/);

const nestedVisualOnlySpec = {
  ...typedVisualSpec,
  id: 'nested-visual-only-chart',
  visual: {
    themeRole: 'panel',
    label: { visible: true, position: 'inside' },
    axis: { showGrid: false, softenAxis: true },
    bar: { radius: 8, maxWidth: 22, fillMode: 'gradient' },
  },
};
const nestedVisualOnlyOption = buildRuntimeChartOption({
  spec: nestedVisualOnlySpec,
  result: runtime.buildChartDataResult(nestedVisualOnlySpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(
  nestedVisualOnlyOption.series[0].label.show,
  true,
  'ChartSpec.visual.label.visible 必须映射到运行时 showLabel，不能只支持旧 viewConfig.showLabel',
);
assert.equal(
  nestedVisualOnlyOption.series[0].label.position,
  'inside',
  'ChartSpec.visual.label.position 必须映射到运行时标签位置',
);
assert.equal(
  nestedVisualOnlyOption.yAxis.splitLine.show,
  false,
  'ChartSpec.visual.axis.showGrid 必须映射到运行时网格线开关',
);
assert.equal(
  nestedVisualOnlyOption.xAxis.axisLabel.show,
  true,
  '运行时图表必须显式打开横轴标签，不能依赖 ECharts 默认值导致主题或展示层吞标签',
);
assert.equal(
  nestedVisualOnlyOption.yAxis.axisLabel.show,
  true,
  '运行时图表必须显式打开纵轴标签，不能依赖 ECharts 默认值导致主题或展示层吞标签',
);

const hiddenDataLabelsSpec = {
  ...nestedVisualOnlySpec,
  id: 'hidden-data-labels-chart',
  visual: {
    ...nestedVisualOnlySpec.visual,
    showLabel: true,
    label: { ...nestedVisualOnlySpec.visual.label, visible: false },
  },
};
const hiddenDataLabelsOption = buildRuntimeChartOption({
  spec: hiddenDataLabelsSpec,
  result: runtime.buildChartDataResult(hiddenDataLabelsSpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(
  hiddenDataLabelsOption.series[0].label.show,
  false,
  'ChartSpec.visual.label.visible=false 必须在运行时关闭数据标签，并优先于旧版 showLabel',
);

const legacyHiddenDataLabelsSpec = {
  ...nestedVisualOnlySpec,
  id: 'legacy-hidden-data-labels-chart',
  visual: {
    ...nestedVisualOnlySpec.visual,
    label: undefined,
    showLabel: false,
  },
};
const legacyHiddenDataLabelsOption = buildRuntimeChartOption({
  spec: legacyHiddenDataLabelsSpec,
  result: runtime.buildChartDataResult(legacyHiddenDataLabelsSpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(
  legacyHiddenDataLabelsOption.series[0].label.show,
  false,
  '旧版 showLabel=false 在缺少嵌套标签可见性时必须继续生效',
);

const hiddenXAxisLabelsSpec = {
  ...nestedVisualOnlySpec,
  id: 'hidden-x-axis-labels-chart',
  visual: {
    ...nestedVisualOnlySpec.visual,
    axis: { ...nestedVisualOnlySpec.visual.axis, xLabelsVisible: false },
  },
};
const hiddenXAxisLabelsOption = buildRuntimeChartOption({
  spec: hiddenXAxisLabelsSpec,
  result: runtime.buildChartDataResult(hiddenXAxisLabelsSpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(hiddenXAxisLabelsOption.xAxis.axisLabel.show, true, '历史横轴隐藏值必须被运行时兼容为全量显示');
assert.equal(hiddenXAxisLabelsOption.series[0].label.show, true, '历史横轴隐藏值不得连带关闭数据标签');

const invalidGauge = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'bad-gauge',
  viewConfig: { chartType: 'gaugeFull', yFields: [] },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const invalidGaugeValidation = runtime.validateChartSpec(invalidGauge);
assert.equal(invalidGaugeValidation.state, 'invalid-config');
assert.match(invalidGaugeValidation.diagnostics[0].message, /当前值|value/i);
