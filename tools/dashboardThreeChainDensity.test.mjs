import assert from 'node:assert/strict';
import { buildDashboardThreeChainDensityEvidence } from './dashboardThreeChainDensity.mjs';

const counts = [21, 25, 84, 163];

function chart(count, overrides = {}) {
  return {
    signature: `geometry-${count}`,
    chartType: 'bar',
    categories: Array.from({ length: count }, (_, index) => `类目${index + 1}`),
    seriesNames: ['收入', '成本'],
    seriesTypes: ['bar', 'bar'],
    seriesLengths: [count, count],
    categoryWindow: { present: true, startValue: 0, endValue: Math.min(14, count - 1), orient: 'horizontal', handleSize: 12 },
    logicalWidth: 720,
    logicalHeight: 360,
    labelLayoutSignature: `label-layout-${count}`,
    labelLayoutApplicable: true,
    labelLayoutComplete: true,
    labelCount: Math.min(15, count) * 2,
    overlapCount: 0,
    guideCount: 0,
    guideByLabelId: {},
    maximumVisibleCount: Math.min(15, count),
    windowMaximal: true,
    nextLargerWindowComplete: count > 15 ? false : null,
    axisLabelRotation: 45,
    barGap: '10%',
    barCategoryGap: '18%',
    ...overrides,
  };
}

const chartComponents = counts.map((count) => ({
  id: `chart-${count}`,
  analysisTableId: `analysis-${count}`,
  analysisStepId: `step-${count}`,
}));
const dashboardRecords = counts.map((count) => ({ componentId: `chart-${count}`, chart: chart(count) }));
const portalRecords = counts.map((count) => ({ componentId: `chart-${count}`, chart: chart(count) }));
const analysisRecords = counts.map((count) => ({
  analysisTableId: `analysis-${count}`,
  analysisStepId: `step-${count}`,
  componentId: `chart-${count}`,
  stepIndex: 1,
  chart: chart(count),
}));

const complete = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords,
  chartComponents,
});
assert.deepEqual(complete.failures, []);
assert.equal(complete.records.length, 12);

const missingAnalysis = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords: analysisRecords.filter((record) => record.chart.categories.length !== 84),
  chartComponents,
});
assert.ok(missingAnalysis.failures.some((message) => message.includes('84')));

const changedPortal = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords: portalRecords.map((record) => record.componentId === 'chart-25'
    ? { ...record, chart: chart(25, { signature: 'different' }) }
    : record),
  analysisRecords,
  chartComponents,
});
assert.ok(changedPortal.failures.some((message) => message.includes('signature')));

const adaptivePortalRecords = portalRecords.map((record) => ({
  ...record,
  layoutMode: 'adaptive',
  chart: chart(record.chart.categories.length, {
    signature: `portal-adaptive-${record.chart.categories.length}`,
    logicalWidth: 920,
    logicalHeight: 420,
    labelLayoutSignature: `portal-adaptive-layout-${record.chart.categories.length}`,
    categoryWindow: {
      ...record.chart.categoryWindow,
      endValue: 9,
    },
    axisLabelRotation: 0,
    labelCount: 20,
    maximumVisibleCount: 10,
    nextLargerWindowComplete: false,
  }),
}));
const adaptivePortalGeometry = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => ({ ...record, layoutMode: 'canvas' })),
  portalRecords: adaptivePortalRecords,
  analysisRecords,
  chartComponents,
});
assert.deepEqual(
  adaptivePortalGeometry.failures,
  [],
  'Portal adaptive 容器应重算窗口与标签几何，同时保持完整数据链和显式柱间距配置',
);

const adaptivePortalDataDrift = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => ({ ...record, layoutMode: 'canvas' })),
  portalRecords: adaptivePortalRecords.map((record) => record.componentId === 'chart-25'
    ? { ...record, chart: { ...record.chart, categories: [...record.chart.categories].reverse() } }
    : record),
  analysisRecords,
  chartComponents,
});
assert.ok(
  adaptivePortalDataDrift.failures.some((message) => message.includes('categories')),
  'Portal adaptive 仍必须保持分析源发布后的类目顺序',
);

const resizedAnalysis = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords: analysisRecords.map((record) => ({
    ...record,
    chart: chart(record.chart.categories.length, {
      signature: `analysis-760x420-${record.chart.categories.length}`,
      logicalWidth: 760,
      logicalHeight: 420,
      labelLayoutSignature: `analysis-layout-${record.chart.categories.length}`,
      categoryWindow: {
        ...record.chart.categoryWindow,
        endValue: Math.min(20, record.chart.categories.length - 1),
      },
      labelCount: Math.min(21, record.chart.categories.length) * 2,
      maximumVisibleCount: Math.min(21, record.chart.categories.length),
      nextLargerWindowComplete: record.chart.categories.length > 21 ? false : null,
      axisLabelRotation: 0,
    }),
  })),
  chartComponents,
});
assert.deepEqual(
  resizedAnalysis.failures,
  [],
  '分析编辑器逻辑容器与发布组件不同，真实链路不得把预期的几何差异误判为业务配置漂移',
);

const truncatedAnalysis = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 163
    ? {
        ...record,
        chart: chart(163, {
          categories: record.chart.categories.slice(0, 25),
          seriesLengths: [25, 25],
        }),
      }
    : record),
  chartComponents,
});
assert.ok(
  truncatedAnalysis.failures.some((message) => message.includes('163')),
  '真实分析链路截断类目或系列时必须失败',
);

const exactSourceWithUnrelatedPeer = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords: [
    ...analysisRecords,
    {
      ...analysisRecords[0],
      analysisStepId: 'unrelated-step',
      componentId: 'unrelated-component',
    },
  ],
  chartComponents,
});
assert.deepEqual(
  exactSourceWithUnrelatedPeer.failures,
  [],
  '同一分析表存在同类型同类目数图表时，必须按发布 analysisStepId 精确回溯来源',
);

const unownedGapMismatch = buildDashboardThreeChainDensityEvidence({
  dashboardRecords,
  portalRecords,
  analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
    ? { ...record, chart: chart(21, { barCategoryGap: '20%' }) }
    : record),
  chartComponents,
});
assert.ok(
  unownedGapMismatch.failures.some((message) => message.includes('barCategoryGap')),
  '没有显式看板覆盖时，分析源与看板的类目组间距漂移必须失败',
);

const categoryGapOverrideComponents = chartComponents.map((component) => component.id === 'chart-21'
  ? {
      ...component,
      dashboardBarOverrides: { categoryGapPercent: 5 },
      dashboardBarOverrideSource: 'dashboardOverrides.visual.bar',
    }
  : component);
const explicitGapOverride = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
    : record),
  portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
    : record),
  analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
    ? { ...record, chart: chart(21, { barCategoryGap: '20%' }) }
    : record),
  chartComponents: categoryGapOverrideComponents,
});
assert.deepEqual(
  explicitGapOverride.failures,
  [],
  '显式看板 categoryGapPercent 覆盖允许与分析源不同，但看板三端仍须消费同一最终值',
);
assert.deepEqual(
  explicitGapOverride.records.find((record) => record.surface === 'actual-dashboard-editor-21')
    ?.dashboardBarOverrides,
  { categoryGapPercent: 5 },
  '真实证据必须保留显式看板柱形覆盖，便于审查区分覆盖与漂移',
);
assert.deepEqual(
  explicitGapOverride.records.find((record) => record.surface === 'actual-dashboard-editor-21')
    ?.dashboardBarOverrideEvidence?.barCategoryGap,
  {
    source: 'dashboardOverrides.visual.bar',
    rawValue: 5,
    normalizedValue: 5,
    renderedValue: 5,
    applies: true,
  },
  '豁免证据必须记录受信来源、规范化值以及对应的最终渲染值',
);

const overriddenPortalGapMismatch = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
    : record),
  portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '8%' }) }
    : record),
  analysisRecords,
  chartComponents: categoryGapOverrideComponents,
});
assert.ok(
  overriddenPortalGapMismatch.failures.some((message) => (
    message.includes('dashboard-editor 与 portal-dashboard')
    && message.includes('barCategoryGap')
  )),
  '即使存在显式看板覆盖，用户端未消费相同最终间距仍必须失败',
);

for (const invalidValue of [null, '']) {
  const invalidOverride = buildDashboardThreeChainDensityEvidence({
    dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
      ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
      : record),
    portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
      ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
      : record),
    analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
      ? { ...record, chart: chart(21, { barCategoryGap: '20%' }) }
      : record),
    chartComponents: chartComponents.map((component) => component.id === 'chart-21'
      ? {
          ...component,
          dashboardBarOverrides: { categoryGapPercent: invalidValue },
          dashboardBarOverrideSource: 'dashboardOverrides.visual.bar',
        }
      : component),
  });
  assert.ok(
    invalidOverride.failures.some((message) => message.includes('无效显式覆盖')),
    `${JSON.stringify(invalidValue)} 不得被 Number(...) 转换后触发 gap 豁免`,
  );
}

for (const overrideSource of [undefined, 'unknown.bar.source']) {
  const untrustedOverrideSource = buildDashboardThreeChainDensityEvidence({
    dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
      ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
      : record),
    portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
      ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
      : record),
    analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
      ? { ...record, chart: chart(21, { barCategoryGap: '20%' }) }
      : record),
    chartComponents: chartComponents.map((component) => component.id === 'chart-21'
      ? {
          ...component,
          dashboardBarOverrides: { categoryGapPercent: 5 },
          ...(overrideSource ? { dashboardBarOverrideSource: overrideSource } : {}),
        }
      : component),
  });
  assert.ok(
    untrustedOverrideSource.failures.some((message) => message.includes('来源不受信')),
    `${overrideSource || '缺失来源'} 时不得触发 gap 豁免`,
  );
}

const percentStringOverride = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
    : record),
  portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '5%' }) }
    : record),
  analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
    ? { ...record, chart: chart(21, { barCategoryGap: '20%' }) }
    : record),
  chartComponents: chartComponents.map((component) => component.id === 'chart-21'
    ? {
        ...component,
        dashboardBarOverrides: { categoryGapPercent: '5%' },
        dashboardBarOverrideSource: 'dashboardOverrides.visual.bar',
      }
    : component),
});
assert.deepEqual(
  percentStringOverride.failures,
  [],
  '合法百分号字符串必须按共享 schema 百分比语义规范化后触发豁免',
);

const overrideRenderedMismatch = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '6%' }) }
    : record),
  portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: chart(21, { barCategoryGap: '6%' }) }
    : record),
  analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
    ? { ...record, chart: chart(21, { barCategoryGap: '20%' }) }
    : record),
  chartComponents: categoryGapOverrideComponents,
});
assert.ok(
  overrideRenderedMismatch.failures.some((message) => message.includes('与最终 barCategoryGap 不一致')),
  '声明覆盖值与看板最终渲染值不符时不得触发 gap 豁免',
);

const singleBarSeriesChart = chart(21, {
  seriesNames: ['收入', '趋势'],
  seriesTypes: ['bar', 'line'],
  seriesLengths: [21, 21],
  barGap: '0%',
});
const inactiveSingleBarSeriesGap = buildDashboardThreeChainDensityEvidence({
  dashboardRecords: dashboardRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: singleBarSeriesChart }
    : record),
  portalRecords: portalRecords.map((record) => record.componentId === 'chart-21'
    ? { ...record, chart: singleBarSeriesChart }
    : record),
  analysisRecords: analysisRecords.map((record) => record.chart.categories.length === 21
    ? { ...record, chart: singleBarSeriesChart }
    : record),
  chartComponents: chartComponents.map((component) => component.id === 'chart-21'
    ? {
        ...component,
        dashboardBarOverrides: { seriesGapPercent: 30 },
        dashboardBarOverrideSource: 'dashboardOverrides.visual.bar',
      }
    : component),
});
assert.deepEqual(
  inactiveSingleBarSeriesGap.failures,
  [],
  '只有一个柱系列时不存在组内柱间距，运行时归零不得误判为显式覆盖失效',
);
assert.deepEqual(
  inactiveSingleBarSeriesGap.records.find((record) => record.surface === 'actual-dashboard-editor-21')
    ?.dashboardBarOverrideEvidence?.barGap,
  {
    source: 'dashboardOverrides.visual.bar',
    rawValue: 30,
    normalizedValue: 30,
    renderedValue: 0,
    applies: false,
    inactiveReason: 'fewer-than-two-bar-series',
  },
  '单柱系列的 series gap 证据必须明确记录为什么不参与豁免',
);

console.log('dashboardThreeChainDensity tests passed');
