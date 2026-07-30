import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildExpectedChartSource,
  buildExpectedSeriesContract,
  compareDashboardSurfaceParity,
} from './dashboardCanvasPresentationParity.mjs';

function chartRecord(overrides = {}) {
  return {
    componentId: 'chart_1',
    logicalFrame: { left: 40, top: 20, width: 600, height: 320 },
    chart: {
      signature: 'geometry-a',
      chartType: 'bar',
      categories: ['A', 'B', 'C'],
      seriesNames: ['销售额'],
      seriesIds: ['measure:%E9%94%80%E5%94%AE%E9%A2%9D'],
      seriesTypes: ['bar'],
      seriesLengths: [3],
      seriesData: [[10, 20, 30]],
      categoryWindow: {
        present: true,
        startValue: 0,
        endValue: 2,
        orient: 'horizontal',
        handleSize: 12,
      },
      logicalWidth: 600,
      logicalHeight: 320,
      labelLayoutSignature: 'label-layout-a',
      labelLayoutApplicable: true,
      labelLayoutComplete: true,
      labelCount: 3,
      overlapCount: 0,
      guideCount: 0,
      guideByLabelId: {},
      maximumVisibleCount: 3,
      windowMaximal: true,
      nextLargerWindowComplete: null,
      axisLabelRotation: 0,
      barGap: '20%',
      barCategoryGap: '30%',
    },
    ...overrides,
  };
}

function gaugeRecord(chartOverrides = {}) {
  return {
    componentId: 'gauge_1',
    logicalFrame: { left: 40, top: 20, width: 600, height: 320 },
    chart: {
      signature: 'gauge-geometry-a',
      chartType: 'gaugeFull',
      categories: [],
      seriesNames: ['销售额'],
      seriesIds: ['measure:sales'],
      seriesTypes: ['gauge'],
      seriesLengths: [1],
      seriesData: [[120]],
      gaugeProjection: {
        valueMeasureId: 'sales',
        valueSeriesId: 'measure:sales',
        valueSourceName: 'sales_raw',
        valueDisplayName: '销售额',
        targetMeasureId: 'target',
        targetSeriesId: 'measure:target',
        targetSourceName: 'target_raw',
        targetDisplayName: '销售目标',
        rawValue: 120,
        rawTarget: 100,
        rawMax: 100,
        displayValue: 120,
        displayMax: 120,
        percent: 120,
      },
      categoryWindow: null,
      labelLayoutApplicable: false,
      axisLabelRotation: 0,
      barGap: null,
      barCategoryGap: null,
      ...chartOverrides,
    },
  };
}

const expectedGaugeSource = {
  categories: [],
  sourceSeriesNames: ['sales_raw', 'target_raw'],
  seriesNames: ['销售额'],
  seriesIds: ['measure:sales'],
  seriesData: [[120]],
  gaugeProjection: gaugeRecord().chart.gaugeProjection,
};

function compareGauge(chartOverrides = {}) {
  const record = gaugeRecord(chartOverrides);
  return compareDashboardSurfaceParity({
    editor: [record],
    'admin-preview': [record],
    portal: [record],
  }, {
    expectedChartIds: ['gauge_1'],
    expectedChartSources: { gauge_1: expectedGaugeSource },
  });
}

const identical = compareDashboardSurfaceParity({
  editor: [chartRecord()],
  'admin-preview': [chartRecord()],
  portal: [chartRecord()],
});
assert.deepEqual(identical.failures, []);
assert.equal(identical.comparisons.length, 1);

assert.deepEqual(
  buildExpectedSeriesContract(
    [{ name: '实际销售额' }, { name: '人员销售完成率' }],
    {
      measures: [
        { id: '实际销售额', kind: 'value', field: '实际销售额', aggregation: 'SUM', displayName: '销售额' },
        { id: '人员销售完成率', kind: 'ratio', displayName: '目标完成率' },
      ],
      encodings: { y: ['实际销售额', '人员销售完成率'] },
    },
  ),
  {
    sourceSeriesNames: ['实际销售额', '人员销售完成率'],
    seriesNames: ['销售额', '目标完成率'],
    seriesIds: [
      'measure:%E5%AE%9E%E9%99%85%E9%94%80%E5%94%AE%E9%A2%9D',
      'measure:%E4%BA%BA%E5%91%98%E9%94%80%E5%94%AE%E5%AE%8C%E6%88%90%E7%8E%87',
    ],
  },
  '独立后端系列必须通过 chartSpec 映射为稳定身份和用户可见名称',
);

assert.deepEqual(
  buildExpectedSeriesContract(
    [
      { name: 'sales_raw', data: [120] },
      { name: 'target_raw', data: [100] },
    ],
    {
      chartType: 'gaugeFull',
      measures: [
        { id: 'sales', kind: 'value', field: 'sales_raw', aggregation: 'SUM', displayName: '销售额', format: { unit: 'none', decimalPlaces: 0 } },
        { id: 'target', kind: 'value', field: 'target_raw', aggregation: 'SUM', displayName: '销售目标', format: { unit: 'none', decimalPlaces: 0 } },
      ],
      encodings: { y: ['sales', 'target'], value: 'sales', target: 'target' },
    },
  ),
  expectedGaugeSource,
  '仪表盘独立基准必须明确投影 value/target 身份、显示名、原始值、显示值和百分比',
);

assert.deepEqual(
  buildExpectedChartSource({
    categories: ['不应进入仪表盘投影'],
    sourceSeries: [
      { name: 'sales_raw', data: [1_722_635.97] },
      { name: 'target_raw', data: [492_759] },
    ],
    chartSpec: {
      chartType: 'gaugeFull',
      measures: [
        { id: 'sales', kind: 'value', field: 'sales_raw', aggregation: 'SUM', displayName: '销售额', format: { unit: '万', decimalPlaces: 2 } },
        { id: 'target', kind: 'value', field: 'target_raw', aggregation: 'SUM', displayName: '销售目标', format: { unit: '万', decimalPlaces: 2 } },
      ],
      encodings: { y: ['sales', 'target'], value: 'sales', target: 'target' },
    },
  }).seriesData,
  [[172.26]],
  '仪表盘独立基准必须保留单位换算后的展示序列，不能被后端原始值覆盖',
);

for (const [label, overrides, expectedField] of [
  ['value seriesId', { seriesIds: ['measure:wrong'] }, 'seriesIds'],
  ['value displayName', { seriesNames: ['错误名称'] }, 'seriesNames'],
  ['value projection', { gaugeProjection: { ...expectedGaugeSource.gaugeProjection, rawValue: 999 } }, 'gaugeProjection'],
  ['target seriesId', { gaugeProjection: { ...expectedGaugeSource.gaugeProjection, targetSeriesId: 'measure:wrong-target' } }, 'gaugeProjection'],
  ['target projection', { gaugeProjection: { ...expectedGaugeSource.gaugeProjection, rawTarget: 999 } }, 'gaugeProjection'],
]) {
  const result = compareGauge(overrides);
  assert.ok(
    result.failures.some((message) => message.includes(expectedField) && message.includes('原始后端结果')),
    `gauge ${label} 漂移即使三端一致也必须被独立后端基准拒绝`,
  );
}

const changedPortal = chartRecord({
  logicalFrame: { left: 40, top: 20, width: 580, height: 320 },
  chart: {
    ...chartRecord().chart,
    categoryWindow: {
      ...chartRecord().chart.categoryWindow,
      endValue: 1,
    },
  },
});
const changed = compareDashboardSurfaceParity({
  editor: [chartRecord()],
  'admin-preview': [chartRecord()],
  portal: [changedPortal],
});
assert.ok(changed.failures.some((message) => message.includes('logicalFrame')));
assert.ok(changed.failures.some((message) => message.includes('categoryWindow')));

const missing = compareDashboardSurfaceParity({
  editor: [chartRecord()],
  'admin-preview': [chartRecord()],
  portal: [],
});
assert.ok(missing.failures.some((message) => message.includes('portal 缺少组件 chart_1')));

const invalidFrame = compareDashboardSurfaceParity({
  editor: [chartRecord({ logicalFrame: null })],
  'admin-preview': [chartRecord({ logicalFrame: null })],
  portal: [chartRecord({ logicalFrame: null })],
});
assert.ok(invalidFrame.failures.some((message) => message.includes('logicalFrame 无效')));

const invalidChart = chartRecord({
  chart: {
    chartType: '',
    categories: null,
    seriesNames: [],
    seriesTypes: [],
    seriesLengths: [],
    categoryWindow: null,
    axisLabelRotation: Number.NaN,
    barGap: null,
    barCategoryGap: null,
  },
});
const invalidChartResult = compareDashboardSurfaceParity({
  editor: [invalidChart],
  'admin-preview': [invalidChart],
  portal: [invalidChart],
}, { expectedChartIds: ['chart_1'] });
assert.ok(invalidChartResult.failures.some((message) => message.includes('signature 无效')));
assert.ok(invalidChartResult.failures.some((message) => message.includes('chartType 无效')));
assert.ok(invalidChartResult.failures.some((message) => message.includes('categories 无效')));
assert.ok(invalidChartResult.failures.some((message) => message.includes('seriesNames 无效')));
assert.ok(invalidChartResult.failures.some((message) => message.includes('axisLabelRotation 无效')));

const consistentlyTruncatedSeries = chartRecord({
  chart: {
    ...chartRecord().chart,
    seriesLengths: [2],
  },
});
const truncatedAcrossAllSurfaces = compareDashboardSurfaceParity({
  editor: [consistentlyTruncatedSeries],
  'admin-preview': [consistentlyTruncatedSeries],
  portal: [consistentlyTruncatedSeries],
});
assert.ok(
  truncatedAcrossAllSurfaces.failures.some((message) => message.includes('seriesLengths')),
  '三端即使一致地截断系列，也必须因系列长度小于类目数而失败',
);

const consistentlyTruncatedCategoriesAndSeries = chartRecord({
  chart: {
    ...chartRecord().chart,
    categories: ['A', 'B'],
    seriesLengths: [2],
    seriesData: [[10, 20]],
  },
});
const synchronizedTruncation = compareDashboardSurfaceParity({
  editor: [consistentlyTruncatedCategoriesAndSeries],
  'admin-preview': [consistentlyTruncatedCategoriesAndSeries],
  portal: [consistentlyTruncatedCategoriesAndSeries],
}, {
  expectedChartSources: {
    chart_1: {
      categories: ['A', 'B', 'C'],
      seriesNames: ['销售额'],
      seriesData: [[10, 20, 30]],
    },
  },
});
assert.ok(
  synchronizedTruncation.failures.some((message) => message.includes('原始后端结果')),
  'categories 与 series 即使在三端同步截断，也必须因偏离独立后端基准而失败',
);

const configuredDisplayName = compareDashboardSurfaceParity({
  editor: [chartRecord()],
  'admin-preview': [chartRecord()],
  portal: [chartRecord()],
}, {
  expectedChartSources: {
    chart_1: {
      categories: ['A', 'B', 'C'],
      sourceSeriesNames: ['实际销售额'],
      seriesNames: ['销售额'],
      seriesIds: ['measure:%E9%94%80%E5%94%AE%E9%A2%9D'],
      seriesData: [[10, 20, 30]],
    },
  },
});
assert.deepEqual(
  configuredDisplayName.failures,
  [],
  '后端原始字段名允许按 chartSpec displayName 映射，但完整数据与稳定 seriesId 必须保持一致',
);

const driftedSeriesIdentity = compareDashboardSurfaceParity({
  editor: [chartRecord({ chart: { ...chartRecord().chart, seriesIds: ['measure:wrong'] } })],
  'admin-preview': [chartRecord({ chart: { ...chartRecord().chart, seriesIds: ['measure:wrong'] } })],
  portal: [chartRecord({ chart: { ...chartRecord().chart, seriesIds: ['measure:wrong'] } })],
}, {
  expectedChartSources: {
    chart_1: {
      categories: ['A', 'B', 'C'],
      sourceSeriesNames: ['实际销售额'],
      seriesNames: ['销售额'],
      seriesIds: ['measure:%E9%94%80%E5%94%AE%E9%A2%9D'],
      seriesData: [[10, 20, 30]],
    },
  },
});
assert.ok(
  driftedSeriesIdentity.failures.some((message) => message.includes('seriesIds') && message.includes('原始后端结果')),
  '三端即使一致使用了错误系列，也必须因稳定 measure 身份偏离独立后端基准而失败',
);

const missingExpectedChart = compareDashboardSurfaceParity({
  editor: [chartRecord({ chart: null })],
  'admin-preview': [chartRecord({ chart: null })],
  portal: [chartRecord({ chart: null })],
}, { expectedChartIds: ['chart_1'] });
assert.ok(missingExpectedChart.failures.some((message) => message.includes('缺少图表签名')));

const changedGeometrySignature = compareDashboardSurfaceParity({
  editor: [chartRecord()],
  'admin-preview': [chartRecord()],
  portal: [chartRecord({ chart: { ...chartRecord().chart, signature: 'geometry-b' } })],
});
assert.ok(changedGeometrySignature.failures.some((message) => message.includes('signature')));

const adaptivePortalRecord = chartRecord({
  layoutMode: 'adaptive',
  logicalFrame: { left: 0, top: 0, width: 920, height: 360 },
  chart: {
    ...chartRecord().chart,
    signature: 'geometry-adaptive',
    categoryWindow: {
      ...chartRecord().chart.categoryWindow,
      endValue: 1,
    },
    logicalWidth: 920,
    logicalHeight: 360,
    labelLayoutSignature: 'label-layout-adaptive',
    labelCount: 2,
    maximumVisibleCount: 2,
  },
});
const adaptiveGeometry = compareDashboardSurfaceParity({
  editor: [chartRecord({ layoutMode: 'canvas' })],
  'admin-preview': [chartRecord({ layoutMode: 'canvas' })],
  portal: [adaptivePortalRecord],
});
assert.deepEqual(
  adaptiveGeometry.failures,
  [],
  'adaptive 阅读态应保留同一数据/配置，但允许按实际容器重新计算窗口与标签几何',
);

const adaptiveDataDrift = compareDashboardSurfaceParity({
  editor: [chartRecord({ layoutMode: 'canvas' })],
  'admin-preview': [chartRecord({ layoutMode: 'canvas' })],
  portal: [{
    ...adaptivePortalRecord,
    chart: {
      ...adaptivePortalRecord.chart,
      categories: ['C', 'B', 'A'],
    },
  }],
});
assert.ok(
  adaptiveDataDrift.failures.some((message) => message.includes('categories')),
  'adaptive 阅读态仍必须与编辑端保持相同的类目顺序',
);

const qaSource = readFileSync('tools/dashboardCanvasPresentationParityQa.mjs', 'utf8');
const paritySource = readFileSync('tools/dashboardCanvasPresentationParity.mjs', 'utf8');
assert.match(qaSource, /name: 'editor'/);
assert.match(qaSource, /name: 'admin-preview'/);
assert.match(qaSource, /name: 'portal'/);
assert.match(qaSource, /data-dashboard-logical-frame/);
assert.match(qaSource, /compareDashboardSurfaceParity/);
assert.match(qaSource, /buildDashboardThreeChainDensityEvidence/);
assert.match(qaSource, /collectAnalysisChartSignatures/);
assert.match(qaSource, /fetchExpectedChartSources/);
assert.match(qaSource, /expectedChartSources/);
assert.match(qaSource, /seriesData/);
assert.match(qaSource, /seriesIds/);
assert.match(qaSource, /buildExpectedChartSource/);
assert.match(paritySource, /sourceSeriesNames/);
assert.doesNotMatch(
  qaSource,
  /expectedCategoryCount:\s*dashboardById/,
  '分析表完整性不得再以已渲染看板结果作为循环基准',
);
assert.match(qaSource, /projectCartesianLabelLayoutEvidence/);
assert.match(qaSource, /\/analysis\/tables\/\$\{analysisTableId\}\/editor/);
assert.match(qaSource, /analysisStepId/);
assert.match(qaSource, /function structuralOptionSignature/);
assert.match(qaSource, /geometry\?\.phase === 'final'/);
assert.doesNotMatch(qaSource, /networkidle/);
assert.match(qaSource, /filter\(\(component\) => component\?\.innerType === 'chart'\)/);

const analysisEditorSource = readFileSync('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
assert.match(
  analysisEditorSource,
  /:data-step-id="step\.stepId"/,
  '真实三链验收必须能按发布 analysisStepId 精确选择来源图表，不能靠标题或顺序猜测',
);

const runtimeRendererSource = readFileSync('apps/shared/components/RuntimeChartRenderer.vue', 'utf8');
assert.match(
  runtimeRendererSource,
  /dataZoom:[\s\S]*handleSize:\s*item\?\.handleSize/,
  '运行时验收快照必须保留滑动轴 handleSize，不能把实际可拖动性证据丢掉',
);

const dashboardChartSource = readFileSync('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const dashboardEditorSource = readFileSync('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const dashboardPreviewSource = readFileSync('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const portalDashboardSource = readFileSync('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
for (const [surface, source] of [
  ['dashboard-editor', dashboardEditorSource],
  ['admin-preview', dashboardPreviewSource],
  ['analysis-editor', analysisEditorSource],
  ['portal-dashboard', portalDashboardSource],
]) {
  assert.doesNotMatch(source, /cartesianLabelCollisionSolver/, `${surface} 不得直接导入碰撞求解器`);
  assert.doesNotMatch(source, /\blabelLayout\b/, `${surface} 不得定义私有 labelLayout`);
  assert.doesNotMatch(source, /\blabelLine\b/, `${surface} 不得修改私有 labelLine`);
}
assert.match(dashboardChartSource, /<RuntimeChartRenderer\b/);
assert.match(analysisEditorSource, /<RuntimeChartRenderer\b/);
assert.match(portalDashboardSource, /<RuntimeChartRenderer\b/);

console.log('dashboardCanvasPresentationParity tests passed');
