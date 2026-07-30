import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as echarts from 'echarts';
import { measureText as measureZrenderText } from 'zrender/lib/contain/text.js';
import { collectRenderedTextBoundsViolations } from './dashboardTypographyRenderedText.mjs';

const outdir = new URL('../.tmp-chart-config-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('chartConfig.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartConfig.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const chartConfigModule = await import(pathToFileURL(fileURLToPath(outfile)).href);
const {
  normalizeChartViewConfig,
  chartMeasuresForQuery,
  buildAxisChartOption,
  buildDashboardChartOption,
} = chartConfigModule;

assert.equal(
  typeof chartConfigModule.buildCartesianLabelGuideGraphics,
  'function',
  'chart config must expose the shared routed-guide renderer contract',
);
const routedGuideGraphics = chartConfigModule.buildCartesianLabelGuideGraphics([
  {
    id: 's1:d1',
    guide: { color: '#1677ff', points: [[20, 20], [20, 80], [90, 40]] },
  },
  {
    id: 's1:d2',
    guide: { color: '#52c41a', points: [[120, 20], [140, 40]] },
  },
  { id: 's1:d3', guide: null },
]);
assert.equal(routedGuideGraphics.length, 2, 'every solver-owned guide must render from its exact shared points');
assert.equal(routedGuideGraphics[0].id, 'dashboard-label-guide:s1:d1');
assert.equal(routedGuideGraphics[0].name, 'dashboard-label-guide:s1:d1');
assert.deepEqual(routedGuideGraphics[0].shape.points, [[20, 20], [20, 80], [90, 40]]);
assert.equal(routedGuideGraphics[1].id, 'dashboard-label-guide:s1:d2');
assert.equal(routedGuideGraphics[1].name, 'dashboard-label-guide:s1:d2');
assert.deepEqual(routedGuideGraphics[1].shape.points, [[120, 20], [140, 40]]);
const routedGuideChart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 180, height: 120 });
try {
  routedGuideChart.setOption({ graphic: routedGuideGraphics });
  const renderedByName = new Map(
    routedGuideChart.getZr().storage.getDisplayList()
      .filter((element) => String(element.name || '').startsWith('dashboard-label-guide:'))
      .map((element) => [element.name, element]),
  );
  assert.deepEqual(
    renderedByName.get('dashboard-label-guide:s1:d1')?.shape?.points,
    [[20, 20], [20, 80], [90, 40]],
    'multi-segment guide must preserve the solver route in ZRender',
  );
  assert.deepEqual(
    renderedByName.get('dashboard-label-guide:s1:d2')?.shape?.points,
    [[120, 20], [140, 40]],
    'two-point guide must preserve the solver route in ZRender',
  );
} finally {
  routedGuideChart.dispose();
}

const geometryOutfile = new URL('chartGeometry.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartGeometry.ts'],
  outfile: fileURLToPath(geometryOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { CHART_FONT_FAMILY, resolveChartGeometry } = await import(
  pathToFileURL(fileURLToPath(geometryOutfile)).href,
);

function collectTypographyNodes(value, result = []) {
  if (!value || typeof value !== 'object') return result;
  if (typeof value.fontSize === 'number' || typeof value.fontFamily === 'string') result.push(value);
  for (const nested of Object.values(value)) collectTypographyNodes(nested, result);
  return result;
}

const semanticGaugeOption = buildDashboardChartOption({
  config: { chartType: 'gauge', xField: [], yFields: [{ field: 'value' }] },
  rows: [{ value: 75 }],
  size: { width: 360, height: 240 },
});
const semanticGaugeSeries = semanticGaugeOption.series[0];
assert.equal(semanticGaugeSeries.axisLabel.fontSize, 12, 'gauge axis labels must use the shared normal axis role');
assert.equal(semanticGaugeSeries.axisLabel.fontFamily, CHART_FONT_FAMILY);
assert.ok(
  collectTypographyNodes(semanticGaugeOption).every((style) => !style.fontFamily || style.fontFamily === CHART_FONT_FAMILY),
  'nested chart text styles must not fall back to a different font family',
);

const semanticRows = [
  { category: '甲', value: 75, value2: 48, x: 1, y: 3 },
  { category: '乙', value: 62, value2: 41, x: 2, y: 5 },
];
const semanticFamilyOptions = [
  ['bar', buildDashboardChartOption({
    config: { chartType: 'bar', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
  ['horizontalBar', buildDashboardChartOption({
    config: { chartType: 'horizontalBar', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
  ['line', buildDashboardChartOption({
    config: { chartType: 'line', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
  ['combo', buildDashboardChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      yFields: [{ field: 'value' }, { field: 'value2' }],
      barMeasures: [{ field: 'value' }],
      lineMeasures: [{ field: 'value2' }],
    },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
  ['scatter', buildDashboardChartOption({
    config: { chartType: 'scatter', xField: ['x'], yFields: [{ field: 'y' }] },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
  ['pie', buildDashboardChartOption({
    config: { chartType: 'pie', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
  ['funnel', buildDashboardChartOption({
    config: { chartType: 'funnel', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: semanticRows,
    size: { width: 360, height: 240 },
  })],
];
for (const [chartType, option] of semanticFamilyOptions) {
  for (const axis of [...(Array.isArray(option.xAxis) ? option.xAxis : option.xAxis ? [option.xAxis] : []),
    ...(Array.isArray(option.yAxis) ? option.yAxis : option.yAxis ? [option.yAxis] : [])]) {
    assert.equal(axis.axisLabel.fontSize, 12, `${chartType} axis labels must use the shared normal axis role`);
  }
  for (const legend of Array.isArray(option.legend) ? option.legend : option.legend ? [option.legend] : []) {
    if (legend.show !== false) assert.equal(legend.textStyle.fontSize, 12, `${chartType} legends must use the shared normal legend role`);
  }
  for (const series of Array.isArray(option.series) ? option.series : [option.series]) {
    if (series?.label) assert.equal(series.label.fontSize, 12, `${chartType} data labels must use the shared normal data-label role`);
  }
}

const renderedMeasurementOutfile = new URL('chartRenderedMeasurement.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartRenderedMeasurement.ts'],
  outfile: fileURLToPath(renderedMeasurementOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { collectChartRenderedTextBounds } = await import(
  pathToFileURL(fileURLToPath(renderedMeasurementOutfile)).href,
);

function renderedOptionTextViolations(chartType, option, size) {
  const chart = echarts.init(null, null, {
    renderer: 'svg',
    ssr: true,
    width: size.width,
    height: size.height,
  });
  try {
    chart.setOption(option);
    return collectRenderedTextBoundsViolations([{
      surface: 'unit-svg',
      zoom: 100,
      pageName: `${size.width}x${size.height}`,
      componentId: `unit-${chartType}`,
      chartType,
      option,
      renderedTextBounds: collectChartRenderedTextBounds(chart),
    }]);
  } finally {
    chart.dispose();
  }
}

const compactTextRows = [
  { category: '三青漆旗舰店', x: 1, actual: 127862400, target: 37264500, rate: 343.12 },
  { category: '三青旗舰店', x: 2, actual: 36060600, target: 10871400, rate: 331.7 },
  { category: '三青漆优庭专卖店', x: 3, actual: 8340600, target: 1140000, rate: 731.63 },
];
const compactAmountMeasure = {
  id: 'actual',
  field: 'actual',
  displayName: '实际销售额',
  unit: '万',
  decimalPlaces: 2,
};
const compactTargetMeasure = {
  id: 'target',
  field: 'target',
  displayName: '销售目标',
  unit: '万',
  decimalPlaces: 2,
};
const compactRatioMeasure = {
  id: 'rate',
  kind: 'ratio',
  metricKind: 'ratio',
  aggregation: 'RATIO',
  displayName: '完成率',
  decimalPlaces: 2,
};
const compactTextOptions = [
  ['combo', buildDashboardChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      yFields: [compactAmountMeasure, compactTargetMeasure, compactRatioMeasure],
      barMeasures: [compactAmountMeasure, compactTargetMeasure],
      lineMeasures: [compactRatioMeasure],
    },
    rows: compactTextRows,
    size: { width: 200, height: 125 },
  })],
  ['funnel', buildDashboardChartOption({
    config: { chartType: 'funnel', xField: ['category'], yFields: [compactAmountMeasure] },
    rows: compactTextRows,
    size: { width: 200, height: 125 },
  })],
  ['scatter', buildDashboardChartOption({
    config: {
      chartType: 'scatter',
      xField: ['x', 'category'],
      yFields: [compactAmountMeasure, compactTargetMeasure],
    },
    rows: compactTextRows,
    size: { width: 200, height: 125 },
  })],
  ['bubble', buildDashboardChartOption({
    config: {
      chartType: 'bubble',
      xField: ['x', 'category'],
      yFields: [compactAmountMeasure, compactTargetMeasure, { id: 'rate', field: 'rate' }],
      bubbleSizeField: 'rate',
    },
    rows: compactTextRows,
    size: { width: 200, height: 125 },
  })],
];
for (const [chartType, option] of compactTextOptions) {
  assert.deepEqual(
    renderedOptionTextViolations(chartType, option, { width: 200, height: 125 }),
    [],
    `${chartType} compact SVG must keep every enabled series label captured, inside the canvas, and non-overlapping: ${JSON.stringify(option.__dashboardCartesianLabelLayout || null)}`,
  );
}

const mediumInsideAxisComboOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['category'],
    yFields: [
      compactAmountMeasure,
      compactTargetMeasure,
      { id: 'rate', field: 'rate', displayName: '完成率', aggregation: 'AVG', unit: '%', decimalPlaces: 2 },
    ],
    barMeasures: [compactAmountMeasure, compactTargetMeasure],
    lineMeasures: [
      { id: 'rate', field: 'rate', displayName: '完成率', aggregation: 'AVG', unit: '%', decimalPlaces: 2 },
    ],
  }),
  rows: compactTextRows,
  size: { width: 360, height: 240 },
});
assert.equal(mediumInsideAxisComboOption.yAxis[0].axisLabel.inside, true);
assert.equal(mediumInsideAxisComboOption.yAxis[1].axisLabel.inside, true);
const mediumInsideAxisLabelLayout = mediumInsideAxisComboOption.__dashboardCartesianLabelLayout;
const mediumInsideAxisSafePlot = mediumInsideAxisLabelLayout?.labelSafePlotBounds;
assert.ok(mediumInsideAxisSafePlot, '内置双值轴必须向共享标签求解器公开唯一的标签安全绘图区');
const mediumInsideAxisFullPlot = {
  x: mediumInsideAxisComboOption.grid.left,
  y: mediumInsideAxisComboOption.grid.top,
  width: 360 - mediumInsideAxisComboOption.grid.left - mediumInsideAxisComboOption.grid.right,
  height: 240 - mediumInsideAxisComboOption.grid.top - mediumInsideAxisComboOption.grid.bottom,
};
assert.ok(
  mediumInsideAxisSafePlot.x > mediumInsideAxisFullPlot.x
    && mediumInsideAxisSafePlot.x + mediumInsideAxisSafePlot.width
      < mediumInsideAxisFullPlot.x + mediumInsideAxisFullPlot.width,
  '内置左右值轴必须同时从数据标签可用宽度中扣除，不能让标签覆盖轴刻度',
);
for (const axisIndex of [0, 1]) {
  const axis = mediumInsideAxisComboOption.yAxis[axisIndex];
  const tickLabels = formattedValueAxisTickLabels(
    mediumInsideAxisComboOption,
    'yAxis',
    axisIndex,
    { width: 360, height: 240 },
  );
  const browserSafeAxisWidth = Math.max(
    ...tickLabels.map((label) => measureZrenderText(
      label,
      `${axis.axisLabel.fontSize}px ${axis.axisLabel.fontFamily}`,
    ).width),
  ) + axis.axisLabel.fontSize * 1.2;
  const reservedAxisWidth = axis.axisLabel.margin + browserSafeAxisWidth;
  if (axisIndex === 0) {
    assert.ok(
      mediumInsideAxisSafePlot.x + 0.01
        >= mediumInsideAxisFullPlot.x + reservedAxisWidth,
      '左内置值轴安全区必须覆盖浏览器宋体宽度偏差',
    );
  } else {
    assert.ok(
      mediumInsideAxisSafePlot.x + mediumInsideAxisSafePlot.width
        <= mediumInsideAxisFullPlot.x + mediumInsideAxisFullPlot.width - reservedAxisWidth + 0.01,
      '右内置值轴安全区必须覆盖浏览器宋体宽度偏差',
    );
  }
}
assert.equal(
  mediumInsideAxisLabelLayout.placements.every((placement) => (
    placement.bounds.x >= mediumInsideAxisSafePlot.x - 0.01
      && placement.bounds.x + placement.bounds.width
        <= mediumInsideAxisSafePlot.x + mediumInsideAxisSafePlot.width + 0.01
  )),
  true,
  '共享碰撞求解器的每个组合图标签都必须落在轴标签安全绘图区内',
);
assert.equal(
  mediumInsideAxisComboOption.__dashboardCategoryWindowCapacity.visibleCount,
  compactTextRows.length,
  '360px 组合图能容纳 3 类目时必须全部显示，不能因轴安全带过度切片',
);

const mediumScatterBrowserWidthOption = buildDashboardChartOption({
  config: {
    chartType: 'scatter',
    xField: ['x', 'category'],
    yFields: [compactAmountMeasure, compactTargetMeasure],
  },
  rows: compactTextRows,
  size: { width: 360, height: 240 },
});
const mediumScatterPlotWidth = 360
  - mediumScatterBrowserWidthOption.grid.left
  - mediumScatterBrowserWidthOption.grid.right;
const mediumScatterPlacementById = new Map(
  mediumScatterBrowserWidthOption.__dashboardCartesianLabelLayout.placements
    .map((placement) => [placement.id, placement]),
);
for (const [seriesIndex, series] of mediumScatterBrowserWidthOption.series.entries()) {
  for (let dataIndex = 0; dataIndex < compactTextRows.length; dataIndex += 1) {
    const text = series.label.formatter({ dataIndex });
    const fontSize = Number(series.label.fontSize);
    const browserSafeWidth = Math.min(
      mediumScatterPlotWidth,
      measureZrenderText(text, `${fontSize}px ${CHART_FONT_FAMILY}`).width + fontSize * 1.2,
    );
    const placement = mediumScatterPlacementById.get(`s${seriesIndex}:d${dataIndex}`);
    assert.ok(placement, `scatter 标签必须有共享 placement: s${seriesIndex}:d${dataIndex}`);
    assert.ok(
      placement.bounds.width + 0.01 >= browserSafeWidth,
      `scatter 标签预留宽度必须覆盖浏览器字体测量安全量: ${text}`,
    );
  }
}

const runtimeOutfile = new URL('chartRuntimeOption.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartRuntimeOption.ts'],
  outfile: fileURLToPath(runtimeOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { buildRuntimeChartOption } = await import(
  pathToFileURL(fileURLToPath(runtimeOutfile)).href
);

const presentationOutfile = new URL('chartPresentation.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartPresentation.ts'],
  outfile: fileURLToPath(presentationOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { buildChartPresentationResult } = await import(
  pathToFileURL(fileURLToPath(presentationOutfile)).href
);

const deterministicSeriesIdOption = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['category'],
    yFields: [
      { id: 'business-unique', field: 'revenue', aggregation: 'SUM' },
      { id: 'business-duplicate', field: 'cost', aggregation: 'SUM' },
      { id: 'business-duplicate', field: 'margin', aggregation: 'SUM' },
      { field: 'profit', aggregation: 'SUM' },
      { field: 'profit', aggregation: 'SUM' },
    ],
  },
  rows: [{ category: '华东', revenue: 100, cost: 80, margin: 20, profit: 20 }],
  size: { width: 500, height: 320 },
});
assert.deepEqual(
  deterministicSeriesIdOption.series.map((series) => series.id),
  [
    'measure:business-unique',
    'measure:duplicate:business-duplicate:cost:SUM:value',
    'measure:duplicate:business-duplicate:margin:SUM:value',
    'measure:fallback:profit:SUM:value',
    'measure:fallback:profit:SUM:value:2',
  ],
  '唯一业务 id 必须优先保留，重复或缺失 id 必须进入确定且无覆盖的 fallback 命名空间',
);

function tooltipIdentityComboOption({ first }) {
  return buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [first
        ? { field: 'valueA', displayName: 'A', aggregation: 'SUM', decimalPlaces: 0, unitSuffix: 'A-unit' }
        : { field: 'valueB', displayName: 'B', aggregation: 'SUM', decimalPlaces: 2, unitSuffix: '%' }],
      lineMeasures: [first
        ? { field: 'valueB', displayName: 'B', aggregation: 'SUM', decimalPlaces: 2, unitSuffix: '%' }
        : { field: 'valueC', displayName: 'C', aggregation: 'SUM', decimalPlaces: 0, unitSuffix: 'C-unit' }],
    },
    rows: [{ category: '唯一类目', valueA: 300, valueB: 0.25, valueC: 1200 }],
    size: { width: 500, height: 320 },
  });
}

const initialTooltipIdentityOption = tooltipIdentityComboOption({ first: true });
const replacedTooltipIdentityOption = tooltipIdentityComboOption({ first: false });
assert.deepEqual(
  replacedTooltipIdentityOption.series.map((series) => series.id),
  ['measure:fallback:valueB:SUM:value', 'measure:fallback:valueC:SUM:value'],
  '缺失业务 id 时，tooltip 映射必须复用发送给 ECharts 的稳定 fallback seriesId',
);
assert.deepEqual(
  replacedTooltipIdentityOption.series.map((series) => [series.type, series.yAxisIndex]),
  [['bar', 0], ['line', 1]],
  '真实 tooltip 回归必须覆盖 bar/line 双轴组合图',
);
const tooltipIdentityChart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 500, height: 320 });
try {
  initialTooltipIdentityOption.animation = false;
  replacedTooltipIdentityOption.animation = false;
  tooltipIdentityChart.setOption(initialTooltipIdentityOption, true);
  tooltipIdentityChart.setOption(replacedTooltipIdentityOption, { replaceMerge: ['series'] });
  const mergedSeriesModels = tooltipIdentityChart.getModel().getSeries();
  const mergedTooltipParams = mergedSeriesModels.map((seriesModel) => seriesModel.getDataParams(0));
  assert.deepEqual(
    replacedTooltipIdentityOption.series.map((series) => series.name),
    ['B', 'C'],
    '最终 option 必须保持 B/C 的业务顺序',
  );
  assert.deepEqual(
    mergedSeriesModels.map((seriesModel) => seriesModel.name),
    ['C', 'B'],
    '真实 ECharts replaceMerge model 必须复现 C/B 的内部顺序',
  );
  assert.deepEqual(
    mergedTooltipParams.map((params) => ({
      seriesId: params.seriesId,
      seriesName: params.seriesName,
      seriesIndex: params.seriesIndex,
    })),
    [
      { seriesId: replacedTooltipIdentityOption.series[1].id, seriesName: 'C', seriesIndex: 0 },
      { seriesId: replacedTooltipIdentityOption.series[0].id, seriesName: 'B', seriesIndex: 1 },
    ],
    '真实 model params 必须携带可用于稳定绑定的 seriesId',
  );
  const mergedTooltip = replacedTooltipIdentityOption.tooltip.formatter(mergedTooltipParams);
  assert.match(mergedTooltip, /C: 1,200C-unit/, `C 必须使用自己的 unit format: ${mergedTooltip}`);
  assert.match(mergedTooltip, /B: 0\.25%/, `B 必须使用自己的 percent format: ${mergedTooltip}`);
} finally {
  tooltipIdentityChart.dispose();
}

const duplicateNameIdentityOption = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['category'],
    yFields: [
      { id: 'same-field-percent', field: 'sharedValue', displayName: '重复名称', decimalPlaces: 2, unitSuffix: '%' },
      { id: 'same-field-unit', field: 'sharedValue', displayName: '重复名称', decimalPlaces: 0, unitSuffix: 'C-unit' },
    ],
  },
  rows: [{ category: '唯一类目', sharedValue: 1200 }],
  size: { width: 500, height: 320 },
});
assert.deepEqual(
  duplicateNameIdentityOption.series.map((series) => series.id),
  ['measure:same-field-percent', 'measure:same-field-unit'],
  '相同 field 和 name 的 measure 必须由规范化业务 id 生成不同 seriesId',
);
const idPriorityTooltip = duplicateNameIdentityOption.tooltip.formatter([{
  seriesId: duplicateNameIdentityOption.series[1].id,
  seriesName: '重复名称',
  seriesIndex: 0,
  value: 1200,
}]);
assert.match(idPriorityTooltip, /1,200C-unit/, `seriesId 必须优先于重复 name 和错误 index: ${idPriorityTooltip}`);
assert.doesNotMatch(idPriorityTooltip, /%/, 'seriesId 命中后不得使用另一 measure 的 percent format');
const uniqueNameFallbackOption = tooltipIdentityComboOption({ first: false });
const uniqueNameFallbackTooltip = uniqueNameFallbackOption.tooltip.formatter([{
  seriesName: 'C',
  seriesIndex: 0,
  value: 1200,
}]);
assert.match(uniqueNameFallbackTooltip, /1,200C-unit/, '缺失 seriesId 时必须先使用唯一 seriesName');
const duplicateNameIndexFallbackTooltip = duplicateNameIdentityOption.tooltip.formatter([{
  seriesName: '重复名称',
  seriesIndex: 1,
  value: 1200,
}]);
assert.match(
  duplicateNameIndexFallbackTooltip,
  /1,200C-unit/,
  '重复 seriesName 不得任取第一个 measure，只能落入边界受控的 index fallback',
);

for (const emptyPercent of [undefined, null, '', ' ', '%', ' % ']) {
  const normalizedEmptyPercent = normalizeChartViewConfig({
    chartType: 'bar',
    barGap: emptyPercent,
    barCategoryGap: emptyPercent,
  });
  assert.equal(normalizedEmptyPercent.barGap, '30%', `barGap=${String(emptyPercent)} 必须使用默认值`);
  assert.equal(
    normalizedEmptyPercent.barCategoryGap,
    '20%',
    `barCategoryGap=${String(emptyPercent)} 必须使用默认值`,
  );
  assert.equal(normalizedEmptyPercent.barWidthMode, 'auto');
}

const softTokens = {
  text: { primary: '#18352E', secondary: '#596E67', muted: '#5D726B' },
  border: { subtle: '#DDE9E4' },
  surface: { plot: '#F2F7F5' },
  chart: { axis: '#BFD0CA', grid: '#E5EFEB', palette: ['#4D87C7'], barRadius: 6 },
  tooltip: { background: '#F8FCFA', text: '#18352E', border: '#DDE9E4' },
};

const unifiedTokens = {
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
    line: {
      width: 3,
      glow: 'rgba(255, 177, 74, 0.34)',
      areaOpacity: 0.18,
      symbolSize: 7,
    },
    label: { color: '#D9B8C5', fontSize: 12 },
    legend: { color: '#D9B8C5', inactiveColor: '#7F6572', itemWidth: 14, itemHeight: 8 },
  },
  gauge: {
    track: 'rgba(255, 177, 74, 0.16)',
    progress: ['#35D0C3', '#FFB14A', '#FF6B45'],
    pointer: '#FFF7EE',
  },
  tooltip: { background: '#21111C', text: '#FFF7EE', border: 'rgba(255, 177, 74, 0.3)' },
};

function asOptionArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function formattedValueAxisTickLabels(option, axisName, axisIndex = 0, size = { width: 520, height: 320 }) {
  option.animation = false;
  const chart = echarts.init(null, null, {
    renderer: 'svg',
    ssr: true,
    width: size.width,
    height: size.height,
  });
  try {
    chart.setOption(option, true);
    const axisModel = chart.getModel().getComponent(axisName, axisIndex);
    assert.ok(axisModel?.axis?.scale, `${axisName}[${axisIndex}] 必须存在真实 ECharts 数值轴`);
    const axisOption = asOptionArray(option[axisName])[axisIndex];
    const formatter = axisOption?.axisLabel?.formatter;
    return axisModel.axis.scale.getTicks()
      .map((tick) => tick?.value ?? tick)
      .map((value) => (typeof formatter === 'function' ? formatter(value) : String(value)))
      .filter((label) => String(label ?? '').trim());
  } finally {
    chart.dispose();
  }
}

function assertIntegerUniqueValueAxis(option, axisName, axisIndex, context, expectedMinInterval, size) {
  const axisOption = asOptionArray(option[axisName])[axisIndex];
  assert.equal(
    axisOption?.minInterval,
    expectedMinInterval,
    `${context} 必须在原始数值域设置 minInterval，不能只在 formatter 里四舍五入`,
  );
  const labels = formattedValueAxisTickLabels(option, axisName, axisIndex, size);
  assert.ok(labels.length > 0, `${context} 必须能从真实 ECharts scale 取到可见刻度`);
  assert.equal(new Set(labels).size, labels.length, `${context} 整数化后刻度文案不得重复：${labels.join(', ')}`);
  assert.equal(
    labels.every((label) => !/[.．]/.test(label)),
    true,
    `${context} 坐标轴刻度不得显示小数点：${labels.join(', ')}`,
  );
}

function assertUnifiedTextStyle(style, path, { label = false } = {}) {
  assert.equal(style?.fontFamily, CHART_FONT_FAMILY, `${path} 必须使用共享宋体字体栈`);
  if (label) {
    assert.equal(style?.textBorderWidth, 0, `${path} 常态标签不得使用文字描边`);
    assert.equal(style?.textShadowBlur, 0, `${path} 常态标签不得使用文字阴影`);
  }
  for (const [richName, richStyle] of Object.entries(style?.rich || {})) {
    assert.equal(
      richStyle?.fontFamily,
      CHART_FONT_FAMILY,
      `${path}.rich.${richName} 必须使用共享宋体字体栈`,
    );
  }
}

function assertUnifiedChartTypography(option, name) {
  assertUnifiedTextStyle(option.textStyle, `${name}.textStyle`);
  for (const [index, title] of asOptionArray(option.title).entries()) {
    assertUnifiedTextStyle(title?.textStyle, `${name}.title[${index}].textStyle`);
  }
  for (const [index, tooltip] of asOptionArray(option.tooltip).entries()) {
    assertUnifiedTextStyle(tooltip?.textStyle, `${name}.tooltip[${index}].textStyle`);
  }
  for (const [index, legend] of asOptionArray(option.legend).entries()) {
    assertUnifiedTextStyle(legend?.textStyle, `${name}.legend[${index}].textStyle`);
  }
  for (const [axisName, axes] of [['xAxis', option.xAxis], ['yAxis', option.yAxis]]) {
    for (const [index, axis] of asOptionArray(axes).entries()) {
      assertUnifiedTextStyle(axis?.axisLabel, `${name}.${axisName}[${index}].axisLabel`);
      assertUnifiedTextStyle(axis?.nameTextStyle, `${name}.${axisName}[${index}].nameTextStyle`);
    }
  }
  for (const [index, series] of asOptionArray(option.series).entries()) {
    if (series?.label) assertUnifiedTextStyle(series.label, `${name}.series[${index}].label`, { label: true });
    if (series?.detail) assertUnifiedTextStyle(series.detail, `${name}.series[${index}].detail`, { label: true });
    if (series?.title) assertUnifiedTextStyle(series.title, `${name}.series[${index}].title`, { label: true });
  }
}

const typographyFixtures = [
  ['axis', buildDashboardChartOption({
    config: { chartType: 'bar', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: [{ category: '甲', value: 12 }],
    renderTokens: unifiedTokens,
  })],
  ['pie', buildDashboardChartOption({
    config: { chartType: 'pie', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: [{ category: '甲', value: 12 }, { category: '乙', value: 8 }],
    renderTokens: unifiedTokens,
  })],
  ['funnel', buildDashboardChartOption({
    config: { chartType: 'funnel', xField: ['category'], yFields: [{ field: 'value' }] },
    rows: [{ category: '甲', value: 12 }, { category: '乙', value: 8 }],
    renderTokens: unifiedTokens,
  })],
  ['scatter', buildDashboardChartOption({
    config: { chartType: 'scatter', xField: ['x'], yFields: [{ field: 'value' }] },
    rows: [{ x: 1, value: 12 }, { x: 1, value: 12 }, { x: 1, value: 12 }],
    renderTokens: unifiedTokens,
  })],
  ['gauge', buildDashboardChartOption({
    config: { chartType: 'gauge', yFields: [{ field: 'value' }] },
    rows: [{ value: 12 }],
    renderTokens: unifiedTokens,
  })],
];
for (const [name, option] of typographyFixtures) assertUnifiedChartTypography(option, name);
const themedAxisOption = typographyFixtures.find(([name]) => name === 'axis')?.[1];
assert.equal(
  typeof themedAxisOption?.series?.[0]?.labelLine?.lineStyle?.color,
  'string',
  'bar label guide line styles must not receive gradient objects from bar fill tokens',
);
const themedScatterOption = typographyFixtures.find(([name]) => name === 'scatter')?.[1];
assert.equal(
  typeof themedScatterOption?.series?.[0]?.itemStyle?.color,
  'string',
  'scatter/line-like marks must keep a solid series color even when bar tokens use gradients',
);
const themedScatterLabelLayout = themedScatterOption?.__dashboardCartesianLabelLayout;
assert.ok(themedScatterLabelLayout, 'scatter must expose shared cartesian label layout evidence');
assert.equal(
  themedScatterLabelLayout.guideCount > 0,
  true,
  'scatter gradient-token regression fixture must actually produce routed label guides',
);
assert.equal(
  themedScatterLabelLayout.placements.every((placement) => (
    !placement.guide || typeof placement.guide.color === 'string'
  )),
  true,
  'scatter routed label guides must receive string colors from the shared collision contract',
);
const themedScatterGuideGraphics = chartConfigModule.buildCartesianLabelGuideGraphics(
  themedScatterLabelLayout.placements,
);
assert.equal(
  themedScatterGuideGraphics.length,
  themedScatterLabelLayout.guideCount,
  'every scatter routed label guide must be rendered as a graphic guide',
);
assert.equal(
  themedScatterGuideGraphics.every((graphic) => typeof graphic?.style?.stroke === 'string'),
  true,
  'scatter routed label guide graphic strokes must receive string colors',
);

function assertBottomOrHiddenLegend(name, option, visible) {
  const legend = Array.isArray(option.legend) ? option.legend[0] : option.legend;
  if (!visible) {
    assert.equal(!legend || legend.show === false, true, `${name} 单系列或极小画布必须隐藏图例`);
    return;
  }
  assert.notEqual(legend?.show, false, `${name} 多系列图例必须显示`);
  assert.equal(Number.isFinite(Number(legend?.bottom)), true, `${name} 图例必须固定在底部带`);
  assert.equal(legend?.orient, 'horizontal', `${name} 图例必须水平排列`);
  assert.equal(legend?.type, 'scroll', `${name} 图例必须使用 scroll`);
  assert.notEqual(legend?.left, 'left', `${name} 图例不得定位到左侧绘图区`);
  assert.notEqual(legend?.left, 'right', `${name} 图例不得定位到右侧绘图区`);
  assert.notEqual(legend?.right, 'left', `${name} 图例不得定位到左侧绘图区`);
  assert.notEqual(legend?.right, 'right', `${name} 图例不得定位到右侧绘图区`);
}

const legendRows = [
  { category: '华东', actual: 120, target: 100, rate: 0.82, bubble: 42 },
  { category: '华南', actual: 90, target: 110, rate: 0.75, bubble: 28 },
  { category: '华北', actual: 105, target: 95, rate: 0.91, bubble: 36 },
];
const multiMeasures = [
  { field: 'actual', displayName: '实际销售额', aggregation: 'SUM' },
  { field: 'target', displayName: '销售目标', aggregation: 'SUM' },
];
const legendContractOptions = [
  ['bar-multi', buildDashboardChartOption({
    config: { chartType: 'bar', xField: ['category'], yFields: multiMeasures },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['horizontalBar-multi', buildDashboardChartOption({
    config: { chartType: 'horizontalBar', xField: ['category'], yFields: multiMeasures },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['line-multi', buildDashboardChartOption({
    config: { chartType: 'line', xField: ['category'], yFields: multiMeasures },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['area-multi', buildDashboardChartOption({
    config: { chartType: 'area', xField: ['category'], yFields: multiMeasures },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['combo-multi', buildDashboardChartOption({
    config: {
      chartType: 'combo', xField: ['category'],
      barMeasures: [multiMeasures[0]],
      lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG' }],
    },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['pie-multi', buildDashboardChartOption({
    config: { chartType: 'pie', xField: ['category'], yFields: [multiMeasures[0]] },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['funnel-multi', buildDashboardChartOption({
    config: { chartType: 'funnel', xField: ['category'], yFields: [multiMeasures[0]] },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), true],
  ['bar-single', buildDashboardChartOption({
    config: { chartType: 'bar', xField: ['category'], yFields: [multiMeasures[0]] },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), false],
  ['line-single', buildDashboardChartOption({
    config: { chartType: 'line', xField: ['category'], yFields: [multiMeasures[0]] },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), false],
  ['pie-single', buildDashboardChartOption({
    config: { chartType: 'pie', xField: ['category'], yFields: [multiMeasures[0]] },
    rows: legendRows.slice(0, 1), renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), false],
  ['funnel-single', buildDashboardChartOption({
    config: { chartType: 'funnel', xField: ['category'], yFields: [multiMeasures[0]] },
    rows: legendRows.slice(0, 1), renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), false],
  ['scatter-single-series', buildDashboardChartOption({
    config: { chartType: 'scatter', xField: ['actual', 'category'], yFields: [multiMeasures[1]] },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), false],
  ['bubble-single-series', buildDashboardChartOption({
    config: { chartType: 'bubble', xField: ['actual', 'category'], yFields: [multiMeasures[1], { field: 'bubble' }] },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  }), false],
];
for (const [name, option, visible] of legendContractOptions) {
  assertBottomOrHiddenLegend(name, option, visible);
}

const scatterBubbleRows = [
  { x_value: 1, point_name: '华东样本', sales: 120, order_count: 30, margin: 0.25 },
  { x_value: 2, point_name: '华南样本', sales: 90, order_count: 18, margin: 0.18 },
];

function scatterLikeRuntimeOption(chartType, size, { single = false } = {}) {
  const sales = {
    id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM', displayName: '销售额',
    format: { decimalPlaces: 0, unitSuffix: '元' },
  };
  const orderCount = {
    id: 'order-count', kind: 'value', field: 'order_count', aggregation: 'SUM', displayName: '订单量',
    format: { decimalPlaces: 0, unitSuffix: '单' },
  };
  const margin = {
    id: 'margin', kind: 'value', field: 'margin', aggregation: 'AVG', displayName: '利润率',
    format: { decimalPlaces: 2, unitSuffix: '%' },
  };
  const measures = chartType === 'bubble'
    ? single ? [sales, orderCount] : [sales, orderCount, margin]
    : single ? [sales] : [sales, margin];
  const spec = {
    id: `${chartType}-runtime-contract`,
    version: 2,
    chartType,
    title: `${chartType} 多系列合同`,
    dataSource: { kind: 'dataset', datasetId: 'scatter-bubble-dataset' },
    dimensions: [
      { id: 'x', field: 'x_value', displayName: '投入值' },
      { id: 'point', field: 'point_name', displayName: '样本' },
    ],
    measures,
    encodings: {
      x: ['x', 'point'],
      y: measures.map((measure) => measure.id),
    },
    visual: { label: { visible: true } },
    interaction: {},
  };
  return buildRuntimeChartOption({
    spec,
    result: {
      chartId: spec.id,
      state: 'ready',
      rows: scatterBubbleRows,
      categories: scatterBubbleRows.map((row) => row.point_name),
      series: [],
      diagnostics: [],
      sourceFingerprint: 'scatter-bubble-fixture',
    },
    renderTokens: unifiedTokens,
    container: { ...size, role: 'panel', density: 'normal' },
  });
}

const scatterMultiRuntimeOption = scatterLikeRuntimeOption('scatter', { width: 520, height: 320 });
assert.deepEqual(
  scatterMultiRuntimeOption.series.map((series) => [series.id, series.name]),
  [['measure:sales', '销售额'], ['measure:margin', '利润率']],
  'scatter 必须按 encodings.y 的每个 measure 生成稳定且完整的 series',
);
assert.equal(scatterMultiRuntimeOption.series.every((series) => series.data.length === scatterBubbleRows.length), true);
assert.equal(scatterMultiRuntimeOption.series.reduce((sum, series) => sum + series.data.length, 0), 4,
  'scatter 不得截断源 measure 或数据点');
assertBottomOrHiddenLegend('scatter-runtime-multi', scatterMultiRuntimeOption, true);
assert.deepEqual(scatterMultiRuntimeOption.legend.data, ['销售额', '利润率']);

const bubbleMultiRuntimeOption = scatterLikeRuntimeOption('bubble', { width: 520, height: 320 });
assert.deepEqual(
  bubbleMultiRuntimeOption.series.map((series) => [series.id, series.name]),
  [['measure:sales', '销售额'], ['measure:margin', '利润率']],
  'bubble 第二个 Y measure 必须只作为 size，剩余合法 measures 各自生成 series',
);
assert.equal(bubbleMultiRuntimeOption.series.every((series) => series.data.length === scatterBubbleRows.length), true);
assert.equal(bubbleMultiRuntimeOption.series.every((series) => series.data[0][2] === 30), true,
  'bubble 所有 series 必须共享明确的 size measure，不得把 size 重复生成为 series');
assert.equal(bubbleMultiRuntimeOption.series.reduce((sum, series) => sum + series.data.length, 0), 4,
  'bubble 每个非 size measure 的源数据点必须完整且不重复误配');
assertBottomOrHiddenLegend('bubble-runtime-multi', bubbleMultiRuntimeOption, true);
assert.deepEqual(bubbleMultiRuntimeOption.legend.data, ['销售额', '利润率']);

const explicitBubbleSizeOption = buildDashboardChartOption({
  config: {
    chartType: 'bubble',
    xField: ['x_value', 'point_name'],
    bubbleSizeField: 'order_count',
    yFields: [
      { id: 'sales', field: 'sales', displayName: '销售额', aggregation: 'SUM' },
      { id: 'margin', field: 'margin', displayName: '利润率', aggregation: 'AVG' },
      { id: 'order-count', field: 'order_count', displayName: '订单量', aggregation: 'SUM' },
    ],
  },
  rows: scatterBubbleRows,
  renderTokens: unifiedTokens,
  size: { width: 520, height: 320 },
});
assert.deepEqual(explicitBubbleSizeOption.series.map((series) => series.name), ['销售额', '利润率'],
  'bubbleSizeField 必须优先于位置回退，明确 size measure 不得成为 series');
assert.equal(explicitBubbleSizeOption.series.every((series) => series.data[0][2] === 30), true,
  'bubbleSizeField 指定的源 measure 必须供所有 series 共享');

for (const [chartType, option] of [
  ['scatter', scatterMultiRuntimeOption],
  ['bubble', bubbleMultiRuntimeOption],
]) {
  option.animation = false;
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 520, height: 320 });
  try {
    chart.setOption(option, true);
    const seriesModels = chart.getModel().getSeries();
    assert.equal(seriesModels.length, 2, `${chartType} 真实 ECharts model 必须保留两个 series`);
    assert.deepEqual(seriesModels.map((model) => model.getData().count()), [2, 2],
      `${chartType} 真实 ECharts model 必须保留每个 series 的全部数据点`);
    const tooltips = seriesModels.map((model) => option.tooltip.formatter(model.getDataParams(0)));
    assert.match(tooltips[0], /销售额: 120元/);
    assert.match(tooltips[1], /利润率: 0\.25%/);
    assert.doesNotMatch(tooltips[1], /销售额:/,
      `${chartType} tooltip 必须绑定当前 series measure，而不是复用首个 measure`);
    if (chartType === 'bubble') {
      assert.equal(tooltips.every((text) => /订单量: 30单/.test(text)), true,
        'bubble 每个 tooltip 必须保留共享 size measure 的格式化值');
    }
  } finally {
    chart.dispose();
  }
}

for (const chartType of ['scatter', 'bubble']) {
  const tinyOption = scatterLikeRuntimeOption(chartType, { width: 100, height: 100 });
  assertBottomOrHiddenLegend(`${chartType}-runtime-tiny`, tinyOption, false);
  assert.match(String(tinyOption.__dashboardAccessibleSummary || ''), /销售额.*利润率/,
    `${chartType} tiny 隐藏多系列图例时必须保留稳定的可访问摘要`);

  const singleOption = scatterLikeRuntimeOption(chartType, { width: 520, height: 320 }, { single: true });
  assertBottomOrHiddenLegend(`${chartType}-runtime-single`, singleOption, false);
  assert.equal(singleOption.series.length, 1);
}

const longLegendNames = ['超长实际销售额系列名称'.repeat(8), '超长目标系列名称'.repeat(8)];
const longLegendOption = buildDashboardChartOption({
  config: {
    chartType: 'bar',
    xField: ['category'],
    yFields: [
      { field: 'actual', displayName: longLegendNames[0] },
      { field: 'target', displayName: longLegendNames[1] },
    ],
  },
  rows: legendRows,
  renderTokens: unifiedTokens,
  size: { width: 320, height: 220 },
});
assertBottomOrHiddenLegend('long-series-names', longLegendOption, true);
assert.deepEqual(longLegendOption.legend.data, longLegendNames,
  '超长系列名必须保留在底部单行 scroll，不得截断或挪到左右绘图区');

const narrowBusinessComboLegendOption = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [
      { field: 'actual', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' },
      { field: 'target', displayName: '销售目标', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' },
    ],
    lineMeasures: [{ field: 'rate', displayName: '人员销售完成率', aggregation: 'AVG', unitSuffix: '%' }],
  },
  rows: Array.from({ length: 25 }, (_, index) => ({
    owner: `负责人${index + 1}`,
    actual: 8_202_000 - index * 42_000,
    target: 5_422_000 - index * 31_000,
    rate: 80 + index,
  })),
  renderTokens: unifiedTokens,
  size: { width: 233, height: 167 },
});
assert.equal(
  narrowBusinessComboLegendOption.legend.show,
  false,
  '窄业务 combo 卡片放不下底部图例时必须隐藏视觉图例，避免图例文字越界',
);
assert.match(
  String(narrowBusinessComboLegendOption.__dashboardAccessibleSummary || ''),
  /实际销售额.*销售目标.*人员销售完成率/,
  '隐藏窄图例时必须用可访问摘要保留全部系列身份',
);

for (const chartType of ['combo', 'pie', 'funnel']) {
  const config = chartType === 'combo'
    ? { chartType, xField: ['category'], barMeasures: [multiMeasures[0]], lineMeasures: [multiMeasures[1]] }
    : { chartType, xField: ['category'], yFields: [multiMeasures[0]] };
  const tinyOption = buildDashboardChartOption({
    config,
    rows: legendRows,
    renderTokens: unifiedTokens,
    size: { width: 100, height: 100 },
  });
  assertBottomOrHiddenLegend(`${chartType}-tiny`, tinyOption, false);
  assert.match(String(tinyOption.__dashboardAccessibleSummary || ''), /\S/,
    `${chartType} 极小画布隐藏图例时必须保留可访问系列摘要`);
}

const noLegacyRoleOption = buildDashboardChartOption({
  config: { chartType: 'bar', xField: ['category'], yFields: multiMeasures },
  rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
});
for (const themeRole of ['hero', 'compact', 'metric']) {
  const legacyRoleOption = buildDashboardChartOption({
    config: { chartType: 'bar', xField: ['category'], yFields: multiMeasures, themeRole },
    rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(legacyRoleOption)),
    JSON.parse(JSON.stringify(noLegacyRoleOption)),
    `旧 themeRole=${themeRole} 不得改变最终 option 或图例几何`);
}

const singleGridOption = buildDashboardChartOption({
  config: { chartType: 'bar', xField: ['category'], yFields: [multiMeasures[0]] },
  rows: legendRows, renderTokens: unifiedTokens, size: { width: 420, height: 260 },
});
const multiGridOption = legendContractOptions.find(([name]) => name === 'bar-multi')[1];
assert.equal(multiGridOption.grid.left, singleGridOption.grid.left,
  '底部图例不得让 grid 预留左侧带');
assert.equal(multiGridOption.grid.right, singleGridOption.grid.right,
  '底部图例不得让 grid 预留右侧带');
const comboLegendOption = legendContractOptions.find(([name]) => name === 'combo-multi')[1];
assert.equal(comboLegendOption.yAxis[1].position, 'right',
  '双轴图的 position:right 是数据轴语义，不得因退役侧边图例而误删');

const typographyPresentation = buildChartPresentationResult({
  textStyle: { fontFamily: 'sans-serif', rich: { total: { fontFamily: 'Arial' } } },
  title: { show: false, textStyle: { fontFamily: 'Arial' } },
  tooltip: { textStyle: { fontFamily: 'Arial' } },
  legend: { textStyle: { fontFamily: 'Arial' } },
  xAxis: { type: 'category', axisLabel: { fontFamily: 'Arial' }, nameTextStyle: { fontFamily: 'Arial' } },
  yAxis: { type: 'value', axisLabel: { fontFamily: 'Arial' }, nameTextStyle: { fontFamily: 'Arial' } },
  series: [{
    type: 'bar',
    data: [12],
    label: { show: true, fontFamily: 'Arial', textBorderWidth: 2, textShadowBlur: 4 },
  }],
}, { mode: 'presentation' }).option;
assertUnifiedChartTypography(typographyPresentation, 'presentation');

function renderBarRects({ categoryGapPercent, seriesGapPercent }) {
  const categories = Array.from({ length: 6 }, (_, index) => `C${index + 1}`);
  const measureIds = ['value1', 'value2', 'value3'];
  const rows = categories.map((category, categoryIndex) => ({
    category,
    ...Object.fromEntries(measureIds.map((id, seriesIndex) => [
      id,
      (categoryIndex + 1) * (seriesIndex + 2),
    ])),
  }));
  const option = buildRuntimeChartOption({
    spec: {
      id: `bar-layout-${categoryGapPercent}-${seriesGapPercent}`,
      version: 2,
      chartType: 'bar',
      dataSource: { kind: 'analysis', analysisTableId: 'geometry-test' },
      dimensions: [{ id: 'category', field: 'category' }],
      measures: measureIds.map((id) => ({
        id,
        kind: 'value',
        field: id,
        aggregation: 'SUM',
        format: {},
      })),
      encodings: { x: ['category'], y: measureIds, bar: measureIds, line: [] },
      visual: {
        bar: {
          categoryGapPercent,
          seriesGapPercent,
          widthMode: 'auto',
        },
      },
      interaction: {},
    },
    result: {
      rows,
      categories,
      series: measureIds.map((id) => ({ id, name: id, values: rows.map((row) => row[id]) })),
    },
    renderTokens: unifiedTokens,
    container: { width: 720, height: 360, role: 'panel', density: 'normal' },
  });
  option.animation = false;
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 720, height: 360 });
  try {
    chart.setOption(option, true);
    const firstCategoryRects = chart.getModel().getSeries()
      .map((seriesModel) => seriesModel.getData().getItemLayout(0))
      .map((layout) => ({
        x: Number(layout.x),
        width: Math.abs(Number(layout.width)),
      }))
      .sort((left, right) => left.x - right.x);
    return {
      barWidths: firstCategoryRects.map((rect) => rect.width),
      intraGroupGaps: firstCategoryRects.slice(1).map((rect, index) => (
        rect.x - (firstCategoryRects[index].x + firstCategoryRects[index].width)
      )),
      sourceCategoryCount: option.xAxis.data.length,
      series: option.series,
    };
  } finally {
    chart.dispose();
  }
}

const compactBarRects = renderBarRects({ categoryGapPercent: 10, seriesGapPercent: 10 });
const looseBarRects = renderBarRects({ categoryGapPercent: 60, seriesGapPercent: 80 });
assert.ok(
  compactBarRects.barWidths[0] > looseBarRects.barWidths[0],
  '自动模式的类目组间距必须改变真实 ECharts 柱宽',
);
assert.ok(
  compactBarRects.intraGroupGaps[0] < looseBarRects.intraGroupGaps[0],
  '自动模式的组内系列间距必须改变真实 ECharts 柱间像素距离',
);
assert.equal(compactBarRects.sourceCategoryCount, looseBarRects.sourceCategoryCount);
assert.equal(compactBarRects.sourceCategoryCount, 6, '柱形几何设置不得裁剪源类目');
assert.equal(
  compactBarRects.series.every((series) => series.barWidth === undefined && series.barMaxWidth === undefined),
  true,
  '自动柱宽模式不得向 ECharts 发送固定 barWidth/barMaxWidth',
);

function adaptiveComboOption({ width, height, categories }) {
  return buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['owner'],
      barMeasures: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' }],
    },
    rows: Array.from({ length: categories }, (_, index) => ({
      owner: `类目-${index + 1}`,
      sales: 100_000 + index * 10_000,
      rate: 60 + index,
    })),
    size: { width, height },
  });
}

const denseAdaptiveCombo = adaptiveComboOption({ width: 560, height: 360, categories: 84 });
assert.equal(denseAdaptiveCombo.grid.containLabel, false);
assert.equal(denseAdaptiveCombo.grid.outerBoundsMode, 'none');
assert.equal(denseAdaptiveCombo.grid.left > 10 && denseAdaptiveCombo.grid.right > 10, true);
assert.equal(denseAdaptiveCombo.yAxis[0].axisLabel.inside, false);
assert.equal(denseAdaptiveCombo.yAxis[1].axisLabel.inside, false);
assert.equal(denseAdaptiveCombo.xAxis.axisLabel.interval, 0);
assert.equal(denseAdaptiveCombo.xAxis.axisLabel.hideOverlap, false);
assert.equal(denseAdaptiveCombo.xAxis.axisLabel.rotate, 90);
assert.equal(denseAdaptiveCombo.xAxis.axisLabel.fontSize, 12, 'roomy 密集组合图仍须使用共享轴字号');
assert.equal(denseAdaptiveCombo.xAxis.data.length, 84, '系统导航不得裁剪类目源数组');
assert.equal(denseAdaptiveCombo.series.every((series) => series.data.length === 84), true, '系统导航不得裁剪系列源数组');
assert.equal(denseAdaptiveCombo.dataZoom?.length, 1, '密集组合图只能生成一个系统类目导航轴');
assert.equal(denseAdaptiveCombo.dataZoom?.[0]?.id, 'dashboard-category-navigator');
assert.equal(denseAdaptiveCombo.legend.padding, 0, '系统导航器共存时图例默认 padding 不得侵占 4px 安全带');
assert.equal(typeof denseAdaptiveCombo.legend.pageFormatter, 'function', '紧凑滚动图例必须显式控制页码 formatter');
assert.equal(denseAdaptiveCombo.legend.pageFormatter(), '', '紧凑滚动图例不得显示会重叠的 n/N 页码文字');
assert.equal(denseAdaptiveCombo.dataZoom?.[0]?.type, 'slider');
assert.equal(denseAdaptiveCombo.dataZoom?.[0]?.orient, 'horizontal');
assert.equal(denseAdaptiveCombo.dataZoom?.[0]?.xAxisIndex, 0);
assert.equal(denseAdaptiveCombo.dataZoom?.[0]?.startValue, 0);
const denseAdaptiveVisibleCount = Number(denseAdaptiveCombo.dataZoom?.[0]?.endValue) + 1;
const denseAdaptiveCapacity = denseAdaptiveCombo.__dashboardCategoryWindowCapacity;
assert.equal(denseAdaptiveCapacity?.sourceCategoryCount, denseAdaptiveCombo.xAxis.data.length);
assert.equal(denseAdaptiveCapacity?.visibleCount, denseAdaptiveVisibleCount);
assert.equal(
  Number(denseAdaptiveCapacity?.geometryMaximumVisibleCount) > denseAdaptiveVisibleCount,
  true,
  '碰撞限制必须独立保留更大的 viewport 几何上限作为反证',
);
assert.equal(denseAdaptiveCapacity?.nextLargerWindowComplete, false);
assert.equal(denseAdaptiveCapacity?.limitReason, 'collision');
assert.equal(denseAdaptiveCapacity?.limitSource, 'cartesianLabelCollisionSolver');
assert.equal(denseAdaptiveCapacity?.maximal, true);
assert.equal(
  denseAdaptiveCombo.__dashboardCartesianLabelLayout?.complete,
  true,
  '首屏类目容量必须由共享碰撞求解器收紧到可完整渲染',
);
assert.equal(denseAdaptiveCombo.__dashboardCartesianLabelLayout?.overlapCount, 0);
assert.equal(
  denseAdaptiveCombo.__dashboardCartesianLabelLayout?.placements.length,
  denseAdaptiveVisibleCount * denseAdaptiveCombo.series.length,
  '共享布局证据必须覆盖当前窗口全部系列数据标签',
);
assert.equal(
  denseAdaptiveCombo.dataZoom?.[0]?.endValue >= 1
    && denseAdaptiveCombo.dataZoom?.[0]?.endValue < denseAdaptiveCombo.xAxis.data.length - 1,
  true,
  '密集组合图的初始窗口必须至少容纳两个类目且小于全集',
);
const compactMultiLabelRows = Array.from({ length: 25 }, (_, index) => ({
  owner: `负责人${index + 1}`,
  actual: [0, 8000, 1_140_000, 52_900, 2_915_300, 139_900, 120_500, 131_400][index] ?? 100_000 + index * 10_000,
  target: [40_000, 1_140_000, 65_000, 2_915_300, 139_900, 120_500, 131_400, 120_000][index] ?? 120_000 + index * 12_000,
  rate: [1129.26, 661.77, 255.72, 215.27, 137.68, 125.10, 96.4, 88.2][index] ?? 80 + index,
}));
const compactMultiLabelConfig = {
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [
      { field: 'actual', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' },
      { field: 'target', displayName: '销售目标', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' },
    ],
    lineMeasures: [{ field: 'rate', displayName: '人员销售完成率', aggregation: 'AVG', unitSuffix: '%' }],
};
const compactMultiLabelCombo = buildAxisChartOption({
  config: compactMultiLabelConfig,
  rows: compactMultiLabelRows,
  size: { width: 368, height: 156 },
});
const compactMultiLabelNavigator = compactMultiLabelCombo.dataZoom?.[0];
const compactMultiLabelVisibleCount = compactMultiLabelNavigator
  ? Number(compactMultiLabelNavigator.endValue) - Number(compactMultiLabelNavigator.startValue) + 1
  : compactMultiLabelRows.length;
assert.equal(compactMultiLabelCombo.xAxis.data.length, compactMultiLabelRows.length, '小卡片 combo 不得裁剪源类目数组');
assert.equal(
  compactMultiLabelCombo.series.every((series) => series.data.length === compactMultiLabelRows.length),
  true,
  '小卡片 combo 不得裁剪系列源数据',
);
assert.equal(
  compactMultiLabelCombo.series.every((series) => series.label.show === true),
  true,
  '小卡片 combo 必须保留全量标签语义，不能靠隐藏解决拥挤',
);
assert.ok(compactMultiLabelNavigator, '多标签小卡片放不下全集时必须启用系统横向 slider');
assert.equal(
  compactMultiLabelVisibleCount >= 1 && compactMultiLabelVisibleCount < compactMultiLabelRows.length,
  true,
  `多标签小卡片必须按二维标签容量保留可读首窗，并由 slider 承接其余类目: ${JSON.stringify({
    compactMultiLabelVisibleCount,
    sourceCategoryCount: compactMultiLabelRows.length,
  })}`,
);
const resizedMultiLabelCombo = buildAxisChartOption({
  config: compactMultiLabelConfig,
  rows: compactMultiLabelRows,
  size: { width: 455, height: 195 },
});
const resizedMultiLabelNavigator = resizedMultiLabelCombo.dataZoom?.[0];
const resizedMultiLabelVisibleCount = resizedMultiLabelNavigator
  ? Number(resizedMultiLabelNavigator.endValue) - Number(resizedMultiLabelNavigator.startValue) + 1
  : compactMultiLabelRows.length;
assert.ok(resizedMultiLabelNavigator, '放大后仍无法无重叠容纳 25×3 个长标签时必须保留 slider');
assert.equal(resizedMultiLabelCombo.dataZoom?.length, 1, '多标签图只能存在一个系统导航器');
assert.equal(resizedMultiLabelNavigator.orient, 'horizontal');
assert.equal(resizedMultiLabelCombo.xAxis.data.length, compactMultiLabelRows.length, '放大不得裁剪源类目');
assert.equal(
  resizedMultiLabelCombo.series.every((series) => series.data.length === compactMultiLabelRows.length),
  true,
  '放大不得裁剪源系列数据',
);
assert.ok(
  resizedMultiLabelVisibleCount >= compactMultiLabelVisibleCount,
  `容器变大后可见容量不得下降: ${JSON.stringify({
    compactMultiLabelVisibleCount,
    resizedMultiLabelVisibleCount,
  })}`,
);
assert.equal(
  resizedMultiLabelVisibleCount > compactMultiLabelVisibleCount
    || resizedMultiLabelCombo.__dashboardCartesianLabelLayout?.nextLargerWindowComplete === false,
  true,
  '放大后若仍处于同一离散容量，必须证明所有连续窗口的下一跨度确实不可完成',
);
const categorySalesActual = [
  365.3, 78, 660097.44, 43260.16, 1429.67, 3867577.17, 2168302.8,
  11171364.56, 1430125.48, 5269404.09, 1653410.89, 2544166.59,
  4445185.38, 1078042.36, 389697.25, 5459082.37, 7780.2, 222245.19,
  1750357.02, 425711.28, 10507.3,
];
const categorySalesRate = [
  null, null, 426.64698234740496, 173.04064, 114.3736, 92.48333493552641,
  91.47518111906153, 91.03808711909089, 88.88287632069608, 88.87540460901145,
  87.22978812598548, 83.26840460051575, 82.24662430125534, 79.79588156920799,
  78.88608299595141, 78.53794670934177, 77.802, 70.10889274447949,
  67.92227473806751, 65.68199463078965, 35.02433333333333,
];
const categorySalesFeeRatio = [
  0, 299.6666666666667, 43.285345872573, 51.22008332840193, 9.448334230976378,
  24.83762722179891, 28.401912777126885, 25.89820620803373, 29.810466701145693,
  27.267492024890426, 30.56478054284498, 27.260045498828752, 25.19911396811082,
  25.315899460574073, 47.427232293787036, 24.958910814163076, 63.34734325595743,
  37.42053090102873, 29.817403766004265, 31.043722872459496, 45.94957791249893,
];
const categorySalesRows = categorySalesActual.map((actual, index) => ({
  category: `品类${index + 1}`,
  actual,
  rate: categorySalesRate[index],
  feeRatio: categorySalesFeeRatio[index],
}));
const categorySalesOption = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['category'],
    barMeasures: [{ field: 'actual', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' }],
    lineMeasures: [
      { field: 'rate', displayName: '目标完成率', aggregation: 'AVG', unitSuffix: '%' },
      { field: 'feeRatio', displayName: '费比', aggregation: 'AVG', unitSuffix: '%' },
    ],
    barWidthMode: 'fixed',
    barMaxWidth: 20,
    categoryGapPercent: 5,
    seriesGapPercent: 30,
  },
  rows: categorySalesRows,
  size: { width: 960, height: 374 },
});
const categorySalesCapacity = categorySalesOption.__dashboardCategoryWindowCapacity;
assert.equal(
  categorySalesCapacity?.maximal,
  true,
  `容量递归必须收敛到可独立证明的固定点: ${JSON.stringify(categorySalesCapacity)}`,
);
assert.equal(
  categorySalesCapacity?.limitReason !== 'collision'
    || categorySalesCapacity?.nextLargerWindowComplete === false,
  true,
  '碰撞限制不能在下一档仍可完成时提前启用 slider',
);
const denseLabelOne = denseAdaptiveCombo.xAxis.axisLabel.formatter('类目-1', 0);
const denseLabelTwo = denseAdaptiveCombo.xAxis.axisLabel.formatter('类目-2', 1);
assert.notEqual(denseLabelOne, denseLabelTwo, '密集换行不能把不同类目截断成相同文本');
assert.match(denseLabelOne, /1/);
assert.match(denseLabelTwo, /2/);
const denseFormattedLabels = Array.from({ length: 84 }, (_, index) => (
  denseAdaptiveCombo.xAxis.axisLabel.formatter(`类目-${index + 1}`, index)
));
assert.equal(new Set(denseFormattedLabels).size, 84, '84 个类目格式化后必须仍然逐项可区分');

function denseCategoryFormatter(labels, size = { width: 560, height: 360 }) {
  return buildAxisChartOption({
    config: { chartType: 'bar', xField: ['category'], yFields: [{ field: 'sales', aggregation: 'SUM' }] },
    rows: labels.map((category, index) => ({ category, sales: index + 1 })),
    size,
  }).xAxis.axisLabel.formatter;
}

for (const labels of [
  Array.from({ length: 84 }, (_, index) => `华东区域销售收入-${String(index + 1).padStart(2, '0')}-2024`),
  Array.from({ length: 84 }, (_, index) => `North Region ${String(index + 1).padStart(2, '0')} Sales 2024`),
]) {
  const formatter = denseCategoryFormatter(labels);
  const formatted = labels.map((label, index) => formatter(label, index));
  assert.equal(new Set(formatted).size, labels.length, '共享前缀或后缀的 84 个类目格式化后必须逐项可区分');
  assert.equal(
    formatted.every((label) => label.split('\n').length <= 2),
    true,
    '共享前缀或后缀的 84 个类目不得突破两行轴标签槽位',
  );
  assert.equal(
    formatted.every((label, index) => label.includes(String(index + 1).padStart(2, '0'))),
    true,
    '共享前缀或后缀的 84 个类目应保留区分类目的编号信息',
  );
}

for (const [count, size] of [[84, { width: 80, height: 60 }], [163, { width: 180, height: 128 }]]) {
  const source = '完全相同的类目';
  const formatter = denseCategoryFormatter(Array.from({ length: count }, () => source), size);
  const formatted = Array.from({ length: count }, (_, index) => formatter('完全相同的类目', index));
  assert.equal(
    new Set(formatted.map((label) => label.replaceAll('\n', ''))).size,
    1,
    `${size.width}x${size.height} 重复类目不得伪造编号`,
  );
  assert.equal(
    formatted.every((label) => label.split('\n').length <= 2),
    true,
    '极小容器的重复类目不得突破两行轴标签槽位',
  );
  assert.equal(
    formatted.every((label) => !/\d/.test(label)),
    true,
    '重复类目不得为了可区分性伪造编号',
  );
}

const fallbackLabels = Array.from({ length: 84 }, () => '重复类目');
fallbackLabels[42] = '自然唯一类目';
const fallbackFormatter = denseCategoryFormatter(fallbackLabels);
assert.equal(
  fallbackFormatter('自然唯一类目'),
  fallbackFormatter('自然唯一类目', 42),
  'formatter 缺少 index 时必须按 categories.indexOf 解析自然唯一类目',
);
assert.equal(
  fallbackFormatter('重复类目'),
  fallbackFormatter('重复类目', 0),
  '重复文本缺少 index 时只能回退到首个类目',
);

const expandedAdaptiveCombo = adaptiveComboOption({ width: 1200, height: 520, categories: 21 });
assert.equal(expandedAdaptiveCombo.xAxis.data.length, 21, '导航不得裁剪宽容器的源类目');
assert.equal(expandedAdaptiveCombo.series.every((series) => series.data.length === 21), true);
assert.equal((expandedAdaptiveCombo.dataZoom?.length ?? 0) <= 1, true, '宽容器至多保留一个共享 slider');
assert.equal(expandedAdaptiveCombo.__dashboardCartesianLabelLayout?.complete, true);
assert.equal(expandedAdaptiveCombo.__dashboardCartesianLabelLayout?.overlapCount, 0);
if (expandedAdaptiveCombo.dataZoom) {
  assert.equal(expandedAdaptiveCombo.dataZoom[0].orient, 'horizontal');
  assert.equal(expandedAdaptiveCombo.dataZoom[0].endValue >= 11, true, '宽容器应先利用空间展示大多数类目');
}
assert.equal(expandedAdaptiveCombo.xAxis.axisLabel.fontSize >= denseAdaptiveCombo.xAxis.axisLabel.fontSize, true);
assert.equal(expandedAdaptiveCombo.xAxis.axisLabel.formatter('类目-1', 1), '类目-1');
assert.deepEqual(expandedAdaptiveCombo.yAxis[0].__measureIds, ['sales'], '左轴归属必须可审计为柱形 measure');
assert.deepEqual(expandedAdaptiveCombo.yAxis[1].__measureIds, ['rate'], '右轴归属必须可审计为折线 measure');
assert.equal(
  expandedAdaptiveCombo.series
    .filter((series) => series.type === 'line')
    .every((series) => series.yAxisIndex === 1),
  true,
  '组合图折线系列必须绑定右侧数值轴',
);

const wideTwentyOneColumnOption = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['category'],
    yFields: [
      { field: 'sales', displayName: '销售额', aggregation: 'SUM' },
      { field: 'cost', displayName: '成本', aggregation: 'SUM' },
    ],
    barCategoryGap: '10%',
    barGap: '0%',
  },
  rows: Array.from({ length: 21 }, (_, index) => ({
    category: `C${index + 1}`,
    sales: 100 + index,
    cost: 80 + index,
  })),
  size: { width: 800, height: 360 },
});
assert.equal(wideTwentyOneColumnOption.xAxis.data.length, 21, '21 个短类目的源类目必须完整保留');
assert.equal(wideTwentyOneColumnOption.series.every((series) => series.data.length === 21), true);
assert.equal((wideTwentyOneColumnOption.dataZoom?.length ?? 0) <= 1, true);
assert.equal(wideTwentyOneColumnOption.__dashboardCartesianLabelLayout?.complete, true);
assert.equal(wideTwentyOneColumnOption.__dashboardCartesianLabelLayout?.overlapCount, 0);

const twentyOneSpacingRows = Array.from({ length: 21 }, (_, index) => ({
  category: `C${index + 1}`,
  sales: 100 + index,
  cost: 80 + index,
  rate: 0.1 + index / 100,
}));

function twentyOneSpacingOption({ categoryGap, seriesGap, fixedWidth }) {
  return buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      yFields: [
        { field: 'sales', displayName: '销售额', aggregation: 'SUM', chartType: 'bar' },
        { field: 'cost', displayName: '成本', aggregation: 'SUM', chartType: 'bar' },
        { field: 'rate', displayName: '费率', aggregation: 'SUM', chartType: 'line' },
      ],
      barCategoryGap: `${categoryGap}%`,
      barGap: `${seriesGap}%`,
      barWidthMode: fixedWidth === undefined ? 'auto' : 'fixed',
      barMaxWidth: fixedWidth,
      label: { show: true },
    },
    rows: twentyOneSpacingRows,
    size: { width: 800, height: 360 },
  });
}

const compactTwentyOneSpacing = twentyOneSpacingOption({ categoryGap: 5, seriesGap: 0, fixedWidth: 10 });
const looseTwentyOneSpacing = twentyOneSpacingOption({ categoryGap: 60, seriesGap: 80, fixedWidth: 10 });
assert.equal(compactTwentyOneSpacing.xAxis.data.length, 21, '源类目必须完整保留');
assert.equal(compactTwentyOneSpacing.series.every((series) => series.data.length === 21), true);
assert.equal(compactTwentyOneSpacing.__dashboardCartesianLabelLayout?.complete, true);
assert.equal(compactTwentyOneSpacing.__dashboardCartesianLabelLayout?.overlapCount, 0);
assert.equal(
  Number(compactTwentyOneSpacing.dataZoom?.[0]?.endValue ?? 20) >= 0,
  true,
  '21 类目组合图必须保留至少一个完整窗口，并把余下类目交给共享 slider',
);
assert.equal(compactTwentyOneSpacing.series.find((series) => series.type === 'bar').barCategoryGap, '5%');
assert.equal(looseTwentyOneSpacing.series.find((series) => series.type === 'bar').barCategoryGap, '60%');
assert.equal(compactTwentyOneSpacing.series.find((series) => series.type === 'bar').barGap, '0%');
assert.equal(looseTwentyOneSpacing.series.find((series) => series.type === 'bar').barGap, '80%');

function wrappedCategoryOption(label) {
  return buildAxisChartOption({
    config: {
      chartType: 'bar',
      xField: ['category'],
      yFields: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM' }],
    },
    rows: Array.from({ length: 10 }, (_, index) => ({
      category: index === 0 ? label : `C${index + 1}`,
      sales: 100 + index,
    })),
    size: { width: 800, height: 360 },
  });
}

for (const label of ['中文标签中文标签', 'XXXXXXXXXXXX']) {
  const wrapped = wrappedCategoryOption(label).xAxis.axisLabel.formatter(label, 0);
  assert.match(wrapped, /\n/, `${label} 的两行几何决策必须落实为 formatter 换行`);
  assert.equal(wrapped.replaceAll('\n', ''), label, `${label} 换行后不得丢失原始类目文本`);
}
const mediumOverflowLabel = '中等长度类目标签仍然不允许超过两行';
const mediumOverflowWrapped = wrappedCategoryOption(mediumOverflowLabel).xAxis.axisLabel.formatter(mediumOverflowLabel, 0);
assert.equal(
  mediumOverflowWrapped.split('\n').length <= 2,
  true,
  '32 字以内但超过当前两行容量的标签也不得突破 viewport.maxLines',
);

const compactSuppressedLegend = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' }],
    lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' }],
  },
  rows: Array.from({ length: 25 }, (_, index) => ({
    owner: `类目-${index + 1}`,
    sales: 8_000_000 + index * 80_000,
    rate: 60 + index,
  })),
  size: { width: 741, height: 313.5 },
});
assert.equal(
  compactSuppressedLegend.__dashboardAdaptiveMode,
  'regular',
  '外层视觉缩放不得反向改变逻辑组件的自适应模式',
);
assert.notEqual(compactSuppressedLegend.legend.show, false, '宽度足够且底部带可容纳时不得因存在类目 slider 隐藏视觉图例');
assert.equal(compactSuppressedLegend.legend.bottom, 6, '正常逻辑组件的图例必须使用正常底部安全带');
assert.equal(compactSuppressedLegend.xAxis.data.length, 25, '外层投影不得裁剪源类目');
assert.equal(compactSuppressedLegend.series.every((series) => series.data.length === 25), true, '外层投影不得裁剪源系列');
assert.equal(compactSuppressedLegend.dataZoom?.length, 1, '投影后无法清晰容纳全部标签时只能生成一个类目导航器');
assert.equal(compactSuppressedLegend.dataZoom?.[0]?.orient, 'horizontal');
assert.ok(
  Number(compactSuppressedLegend.dataZoom?.[0]?.endValue) + 1 > 1
    && Number(compactSuppressedLegend.dataZoom?.[0]?.endValue) + 1 < 25,
  '首窗必须利用可用空间，同时把确实放不下的类目交给水平 slider',
);
assert.ok(
  Number(compactSuppressedLegend.dataZoom[0].bottom)
    + Number(compactSuppressedLegend.dataZoom[0].height)
    < compactSuppressedLegend.grid.bottom,
  '横向 slider 必须完整位于绘图区外，不能遮挡横轴标签',
);
assert.ok(
  313.5 - compactSuppressedLegend.grid.top - compactSuppressedLegend.grid.bottom > 0,
  '横轴、图例和 slider 分配后必须保留有效绘图区',
);
assert.equal(compactSuppressedLegend.yAxis[0].axisLabel.show, true, '隐藏受压图例不得隐藏左数值轴');
assert.equal(compactSuppressedLegend.yAxis[1].axisLabel.show, true, '隐藏受压图例不得隐藏右折线数值轴');

const denseHorizontalNavigatorOption = buildAxisChartOption({
  config: {
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', displayName: '销售额', aggregation: 'SUM' }],
  },
  rows: Array.from({ length: 163 }, (_, index) => ({ category: `类目-${index + 1}`, amount: index * 17 })),
  size: { width: 560, height: 360 },
});
assert.equal(denseHorizontalNavigatorOption.yAxis.data.length, 163);
assert.equal(denseHorizontalNavigatorOption.series[0].data.length, 163);
assert.equal(denseHorizontalNavigatorOption.dataZoom?.length, 1);
assert.equal(denseHorizontalNavigatorOption.dataZoom?.[0]?.id, 'dashboard-category-navigator');
assert.equal(denseHorizontalNavigatorOption.dataZoom?.[0]?.orient, 'vertical');
assert.equal(denseHorizontalNavigatorOption.dataZoom?.[0]?.yAxisIndex, 0);
assert.equal('xAxisIndex' in denseHorizontalNavigatorOption.dataZoom[0], false);
assert.deepEqual(
  denseHorizontalNavigatorOption.__dashboardCategoryWindowCapacity,
  {
    sourceCategoryCount: 163,
    visibleCount: Number(denseHorizontalNavigatorOption.dataZoom[0].endValue) + 1,
    geometryMaximumVisibleCount: Number(denseHorizontalNavigatorOption.dataZoom[0].endValue) + 1,
    nextLargerWindowComplete: null,
    limitReason: 'viewport',
    limitSource: 'chartViewport.navigator.capacity.visibleCount',
    maximal: true,
  },
  '水平条形图也必须记录独立 viewport 容量来源，不能把最大性字段留空',
);

for (const chartType of ['bar', 'combo']) {
  const sixCategoryOption = buildAxisChartOption({
    config: chartType === 'combo'
      ? {
          chartType,
          xField: ['category'],
          barMeasures: [{ field: 'amount', displayName: '销售额' }],
          lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
        }
      : {
          chartType,
          xField: ['category'],
          yFields: [{ field: 'amount', displayName: '销售额' }],
        },
    rows: Array.from({ length: 6 }, (_, index) => ({ category: `类目-${index + 1}`, amount: 100 + index, rate: 70 + index })),
    size: { width: 720, height: 360 },
  });
  assert.equal(sixCategoryOption.dataZoom, undefined, `${chartType} 的 6 类目宽容器不得生成导航轴`);
  assert.equal(sixCategoryOption.xAxis.data.length, 6);
  assert.equal(sixCategoryOption.series.every((series) => series.data.length === 6), true);
}

function geometryOption({
  chartType = 'bar',
  categories,
  width,
  height,
  seriesCount = 1,
  barWidthMode,
  barMaxWidth,
  categoryGapPercent = 8,
  seriesGapPercent = 12,
  renderTokens,
}) {
  const rows = Array.from({ length: categories }, (_, index) => ({
    category: `C${index + 1}`,
    ...Object.fromEntries(Array.from({ length: seriesCount }, (_unused, seriesIndex) => [
      `value${seriesIndex + 1}`,
      (index + 1) * (seriesIndex + 2),
    ])),
  }));
  const customStyle = barMaxWidth === undefined ? {} : { barMaxWidth };
  return buildAxisChartOption({
    config: {
      chartType,
      xField: ['category'],
      yFields: Array.from({ length: seriesCount }, (_unused, index) => ({ field: `value${index + 1}` })),
      barGap: `${seriesGapPercent}%`,
      barCategoryGap: `${categoryGapPercent}%`,
      barWidthMode,
      customStyle,
    },
    rows,
    size: { width, height },
    renderTokens,
  });
}

function assertBarLayoutMatrixCase({
  chartType,
  seriesCount,
  fixedWidth,
  categoryGapPercent,
  seriesGapPercent,
}) {
  const categoryCount = 4;
  const size = { width: 1200, height: 1200 };
  const option = geometryOption({
    chartType,
    categories: categoryCount,
    seriesCount,
    width: size.width,
    height: size.height,
    barWidthMode: 'fixed',
    barMaxWidth: fixedWidth,
    categoryGapPercent,
    seriesGapPercent,
  });
  option.animation = false;
  const caseName = [
    chartType,
    `${seriesCount}-series`,
    `fixed-${fixedWidth}`,
    `category-gap-${categoryGapPercent}`,
    `series-gap-${seriesGapPercent}`,
  ].join('/');
  assert.equal(
    option.series.every((series) => (
      Number.isFinite(Number(series.barMaxWidth))
      && Number(series.barMaxWidth) > 0
      && Number(series.barMaxWidth) <= fixedWidth
    )),
    true,
    `${caseName} option 的解析宽度不得超过固定边界`,
  );
  const chart = echarts.init(null, null, {
    renderer: 'svg',
    ssr: true,
    width: size.width,
    height: size.height,
  });
  const epsilon = 1e-4;
  const thicknesses = [];
  try {
    chart.setOption(option, true);
    const seriesModels = chart.getModel().getSeries();
    assert.equal(seriesModels.length, seriesCount, `${caseName} 系列数必须完整`);
    for (const seriesModel of seriesModels) {
      const coordinateSystem = seriesModel.coordinateSystem;
      const plotRect = typeof coordinateSystem.getRect === 'function'
        ? coordinateSystem.getRect()
        : coordinateSystem.master.getRect();
      const plotValues = [plotRect.x, plotRect.y, plotRect.width, plotRect.height].map(Number);
      assert.equal(plotValues.every(Number.isFinite), true, `${caseName} plot rect 必须是有限数`);
      const [plotX, plotY, plotWidth, plotHeight] = plotValues;
      const plotLeft = Math.min(plotX, plotX + plotWidth);
      const plotRight = Math.max(plotX, plotX + plotWidth);
      const plotTop = Math.min(plotY, plotY + plotHeight);
      const plotBottom = Math.max(plotY, plotY + plotHeight);
      const data = seriesModel.getData();
      assert.equal(data.count(), categoryCount, `${caseName} 每个系列必须保留全部类目`);
      for (let dataIndex = 0; dataIndex < data.count(); dataIndex += 1) {
        const layout = data.getItemLayout(dataIndex);
        const values = [layout.x, layout.y, layout.width, layout.height].map(Number);
        assert.equal(values.every(Number.isFinite), true, `${caseName} item ${dataIndex} 布局必须是有限数`);
        const [x, y, width, height] = values;
        const left = Math.min(x, x + width);
        const right = Math.max(x, x + width);
        const top = Math.min(y, y + height);
        const bottom = Math.max(y, y + height);
        assert.ok(left >= plotLeft - epsilon, `${caseName} item ${dataIndex} 左边界不得越出 plot`);
        assert.ok(right <= plotRight + epsilon, `${caseName} item ${dataIndex} 右边界不得越出 plot`);
        assert.ok(top >= plotTop - epsilon, `${caseName} item ${dataIndex} 上边界不得越出 plot`);
        assert.ok(bottom <= plotBottom + epsilon, `${caseName} item ${dataIndex} 下边界不得越出 plot`);
        const thickness = chartType === 'horizontalBar' ? Math.abs(height) : Math.abs(width);
        assert.ok(thickness <= fixedWidth + epsilon, `${caseName} 实际柱厚不得超过固定边界`);
        thicknesses.push(thickness);
      }
    }
  } finally {
    chart.dispose();
  }
  return Math.max(...thicknesses);
}

const barLayoutMatrixResults = [];
for (const chartType of ['bar', 'horizontalBar']) {
  for (const seriesCount of [1, 3]) {
    for (const fixedWidth of [8, 96]) {
      for (const categoryGapPercent of [0, 80]) {
        for (const seriesGapPercent of [0, 100]) {
          const maxThickness = assertBarLayoutMatrixCase({
            chartType,
            seriesCount,
            fixedWidth,
            categoryGapPercent,
            seriesGapPercent,
          });
          barLayoutMatrixResults.push({
            chartType,
            seriesCount,
            fixedWidth,
            categoryGapPercent,
            seriesGapPercent,
            maxThickness,
          });
        }
      }
    }
  }
}
for (const result of barLayoutMatrixResults.filter((entry) => entry.fixedWidth === 8)) {
  const wideBoundary = barLayoutMatrixResults.find((entry) => (
    entry.chartType === result.chartType
    && entry.seriesCount === result.seriesCount
    && entry.fixedWidth === 96
    && entry.categoryGapPercent === result.categoryGapPercent
    && entry.seriesGapPercent === result.seriesGapPercent
  ));
  assert.ok(wideBoundary, '每个 8px case 必须存在对应的 96px case');
  assert.ok(
    wideBoundary.maxThickness > result.maxThickness + 1e-4,
    `${result.chartType}/${result.seriesCount}-series 的 8px 与 96px 边界必须真实改变 layout thickness`,
  );
}

const wideSixGeometry = geometryOption({ categories: 6, width: 960, height: 420, seriesCount: 1 });
const mediumTwentyOneGeometry = geometryOption({ categories: 21, width: 560, height: 360, seriesCount: 1 });
const narrowHorizontalGeometry = geometryOption({
  chartType: 'horizontalBar',
  categories: 163,
  width: 180,
  height: 128,
  seriesCount: 1,
});
for (const [option, axisKey, count] of [
  [wideSixGeometry, 'xAxis', 6],
  [mediumTwentyOneGeometry, 'xAxis', 21],
  [narrowHorizontalGeometry, 'yAxis', 163],
]) {
  assert.equal(option[axisKey].data.length, count, '自适应柱宽不得裁剪类目源数组');
  assert.equal(option.series.every((series) => series.data.length === count), true, '自适应柱宽不得裁剪系列源数组');
  assert.equal(option.series[0].barWidth, undefined, '自动模式不得向 ECharts 发送固定 barWidth');
  assert.equal(option.series[0].barMaxWidth, undefined, '自动模式必须交由 ECharts 按动态间距计算柱宽');
  assert.equal(option.series[0].barGap, '0%');
  assert.equal(option.series[0].barCategoryGap, '8%');
}
const fixedTwentyFourGeometry = geometryOption({
  categories: 6,
  width: 960,
  height: 420,
  seriesCount: 1,
  barWidthMode: 'fixed',
  barMaxWidth: 24,
});
assert.equal(fixedTwentyFourGeometry.series[0].barWidth, undefined);
assert.equal(fixedTwentyFourGeometry.series[0].barMaxWidth, 24, '固定模式必须发送用户选择的柱宽');
const fixedOversizedGeometry = geometryOption({
  categories: 6,
  width: 960,
  height: 420,
  seriesCount: 1,
  barWidthMode: 'fixed',
  barMaxWidth: 120,
});
assert.equal(fixedOversizedGeometry.series[0].barMaxWidth, 96, '固定柱宽仍必须经过 geometry 的 8..96 钳制');

const twoSeriesGeometry = geometryOption({ categories: 6, width: 960, height: 420, seriesCount: 2 });
assert.equal(twoSeriesGeometry.series.every((series) => series.barMaxWidth === twoSeriesGeometry.series[0].barMaxWidth), true);
assert.equal(twoSeriesGeometry.series[0].barMaxWidth, undefined);

const initialCapacityBySeries = [1, 3, 5].map((seriesCount) => {
  const width = 420;
  const option = geometryOption({ categories: 21, width, height: 260, seriesCount });
  return {
    seriesCount,
    visibleCount: Number(option.dataZoom?.[0]?.endValue ?? 20)
      - Number(option.dataZoom?.[0]?.startValue ?? 0)
      + 1,
    plotWidth: width - option.grid.left - option.grid.right,
    labelWidth: Number(option.series[0].__dashboardEstimatedLabelWidth || 0),
    option,
  };
});
initialCapacityBySeries.forEach(({ visibleCount, seriesCount, option }, index) => {
  assert.equal(visibleCount >= 1, true, `${seriesCount} 系列至少保留一个完整类目窗口`);
  assert.equal(option.__dashboardCartesianLabelLayout?.complete, true, `${seriesCount} 系列窗口必须可完成`);
  assert.equal(option.__dashboardCartesianLabelLayout?.overlapCount, 0);
  assert.equal(
    option.__dashboardCartesianLabelLayout?.placements.length,
    visibleCount * seriesCount,
    `${seriesCount} 系列当前窗口必须保留全部标签`,
  );
  if (index > 0) {
    assert.equal(
      visibleCount <= initialCapacityBySeries[index - 1].visibleCount,
      true,
      '系列标签压力增加时最大稳定类目窗口不得反向扩大',
    );
  }
});
assert.equal(
  initialCapacityBySeries[2].visibleCount <= initialCapacityBySeries[0].visibleCount,
  true,
  '新增系列只有在共享求解不可完成时才通过同一个 slider 收紧窗口',
);
initialCapacityBySeries.forEach(({ seriesCount, option }) => {
  assert.equal(option.xAxis.data.length, 21);
  assert.equal(option.series.length, seriesCount);
  assert.equal(option.series.every((series) => series.data.length === 21), true);
});

const nonBarSeries = buildAxisChartOption({
  config: {
    chartType: 'line',
    xField: ['category'],
    yFields: [{ field: 'value' }],
    barGap: '12%',
    barCategoryGap: '8%',
  },
  rows: [{ category: 'A', value: 1 }],
  size: { width: 360, height: 240 },
}).series[0];
assert.equal(nonBarSeries.barGap, undefined);
assert.equal(nonBarSeries.barCategoryGap, undefined);

assert.doesNotMatch(
  JSON.stringify(denseAdaptiveCombo),
  /(?:显示\s*)?\d+\s*\/\s*\d+/,
  '系统类目导航不得生成 n/N 披露文本',
);

const chartConfigSource = await readFile('apps/shared/chartConfig.ts', 'utf8');
assert.doesNotMatch(chartConfigSource, /rotateCategoryLabels/, '横轴旋转决策必须由 viewport 唯一持有');

const visibleXAxisOption = buildAxisChartOption({
  config: { chartType: 'bar', xField: ['month'], yFields: [{ field: 'sales', aggregation: 'SUM' }], showXAxisLabels: true },
  rows: [{ month: '一月', sales: 10 }, { month: '二月', sales: 20 }],
  size: { width: 420, height: 300 },
});
const hiddenXAxisOption = buildAxisChartOption({
  config: { chartType: 'bar', xField: ['month'], yFields: [{ field: 'sales', aggregation: 'SUM' }], showXAxisLabels: false },
  rows: [{ month: '一月', sales: 10 }, { month: '二月', sales: 20 }],
  size: { width: 420, height: 300 },
});
assert.equal(hiddenXAxisOption.xAxis.axisLabel.show, true, '历史关闭横轴标签配置不得隐藏标签');
assert.equal(hiddenXAxisOption.grid.bottom, visibleXAxisOption.grid.bottom, '强制显示横轴标签时 viewport 底部预算必须保持一致');

const runtimeGaugeOption = buildRuntimeChartOption({
  spec: {
    id: 'gauge-chart',
    version: 2,
    chartType: 'gaugeFull',
    dataSource: { kind: 'analysis', analysisTableId: '20' },
    dimensions: [],
    measures: [
      { id: '实际销售额', kind: 'value', field: '实际销售额', aggregation: 'SUM' },
      { id: '销售目标', kind: 'value', field: '销售目标', aggregation: 'SUM' },
    ],
    encodings: { y: ['实际销售额', '销售目标'], value: '实际销售额', target: '销售目标' },
    visual: { gaugeDisplayMode: 'both' },
    interaction: {},
  },
  result: {
    chartId: 'gauge-chart',
    state: 'ready',
    rows: [{ 实际销售额: 60, 销售目标: 100 }],
    categories: [],
    series: [],
    diagnostics: [],
    sourceFingerprint: 'fixture',
  },
  size: { width: 360, height: 240 },
  renderTokens: softTokens,
});
assert.equal(runtimeGaugeOption.series[0].type, 'gauge');
assert.equal(runtimeGaugeOption.series[0].data[0].value, 60);

const tokenOption = buildAxisChartOption({ config: { chartType: 'bar', xField: ['month'], yFields: [{ field: 'sales', aggregation: 'SUM' }] }, rows: [{ month: '1月', sales: 10 }], renderTokens: softTokens });
assert.equal(tokenOption.backgroundColor, '#F2F7F5');
assert.equal(tokenOption.xAxis.axisLine.lineStyle.color, '#BFD0CA');
assert.equal(tokenOption.xAxis.splitLine.lineStyle.color, '#E5EFEB');
assert.equal(tokenOption.xAxis.axisLabel.color, '#596E67');
assert.equal(tokenOption.tooltip.backgroundColor, '#F8FCFA');
assert.equal(tokenOption.series[0].itemStyle.color, '#4D87C7');
assert.deepEqual(tokenOption.series[0].itemStyle.borderRadius, [6, 6, 0, 0]);

const themedBarOption = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['month'],
    yFields: [{ field: 'sales', aggregation: 'SUM' }],
    showLabel: true,
  },
  rows: [{ month: '1月', sales: 10 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
assert.equal(themedBarOption.backgroundColor, 'transparent');
assert.equal(
  themedBarOption.series[0].barMaxWidth,
  undefined,
  '主题 token 的历史 maxWidth 不得写入默认自动柱宽',
);
assert.equal(themedBarOption.series[0].itemStyle.color.type, 'linear');
assert.deepEqual(
  themedBarOption.series[0].itemStyle.color.colorStops.map((stop) => stop.color),
  ['#35D0C3', '#176C69'],
);
assert.equal(themedBarOption.series[0].itemStyle.shadowColor, 'rgba(53, 208, 195, 0.32)');
assert.equal(themedBarOption.series[0].label.color, '#D9B8C5');
assert.equal(themedBarOption.series[0].label.fontSize, 12);

const themedBarOptionWithLegacyMeasureColor = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['month'],
    yFields: [{ field: 'sales', aggregation: 'SUM', color: '#ff00ff' }],
    showLabel: true,
  },
  rows: [{ month: '1月', sales: 10 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
assert.equal(
  themedBarOptionWithLegacyMeasureColor.series[0].itemStyle.color,
  '#ff00ff',
  '显式指标颜色必须优先于主题柱体渐变',
);

const themedLineOption = buildAxisChartOption({
  config: {
    chartType: 'line',
    xField: ['month'],
    yFields: [{ field: 'rate', aggregation: 'AVG', color: '#ff00ff' }],
  },
  rows: [{ month: '1月', rate: 72 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
assert.equal(
  themedLineOption.series[0].itemStyle.color,
  '#ff00ff',
  '显式指标颜色必须优先于主题调色盘',
);
assert.equal(
  themedLineOption.series[0].lineStyle.color,
  '#ff00ff',
  '折线主体颜色必须使用同一个显式指标颜色',
);
assert.equal(themedLineOption.series[0].lineStyle.width, 3);
assert.equal(themedLineOption.series[0].lineStyle.shadowColor, 'rgba(255, 177, 74, 0.34)');
assert.equal(themedLineOption.series[0].symbolSize, 7);
assert.equal(themedLineOption.series[0].areaStyle.opacity, 0.18);

const themedHorizontalBarExplicitColorOption = buildAxisChartOption({
  config: {
    chartType: 'horizontalBar',
    xField: ['product'],
    yFields: [{ field: 'sales', aggregation: 'SUM', color: '#2255AA' }],
  },
  rows: [{ product: 'A', sales: 100 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
assert.equal(
  themedHorizontalBarExplicitColorOption.series[0].itemStyle.color,
  '#2255AA',
  '横向条形图显式系列色必须优先于主题渐变',
);

const comboExplicitColorAsBar = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['month'],
    barMeasures: [{ field: 'shared', displayName: '共享指标', aggregation: 'SUM', color: '#8844CC' }],
    lineMeasures: [{ field: 'other', displayName: '辅助指标', aggregation: 'SUM' }],
  },
  rows: [{ month: '1月', shared: 120, other: 90 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
const comboExplicitColorAsLine = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['month'],
    barMeasures: [{ field: 'other', displayName: '辅助指标', aggregation: 'SUM' }],
    lineMeasures: [{ field: 'shared', displayName: '共享指标', aggregation: 'SUM', color: '#8844CC' }],
  },
  rows: [{ month: '1月', shared: 120, other: 90 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
assert.equal(comboExplicitColorAsBar.series[0].itemStyle.color, '#8844CC', '共享指标作为柱形时必须保留显式色');
assert.equal(comboExplicitColorAsLine.series[1].itemStyle.color, '#8844CC', '共享指标作为折线 symbol 时必须保留显式色');
assert.equal(comboExplicitColorAsLine.series[1].lineStyle.color, '#8844CC', '共享指标作为折线主体时必须保留显式色');

const lightFusionTokens = {
  ...unifiedTokens,
  mode: 'light',
  text: { primary: '#14314A', secondary: '#486173', muted: '#8FA2B1' },
  surface: { component: 'rgba(255, 255, 255, 0.82)', plot: 'transparent' },
  chart: {
    ...unifiedTokens.chart,
    axis: 'rgba(121, 169, 190, 0.36)',
    grid: 'rgba(121, 169, 190, 0.12)',
    palette: ['#4E9AF8', '#22B8A8', '#F5A524'],
    bar: {
      radius: 5,
      maxWidth: 34,
      fillMode: 'solid',
      gradientStops: ['#4E9AF8', '#9CCBFF'],
      glow: 'transparent',
    },
    line: {
      width: 2,
      glow: 'transparent',
      areaOpacity: 0.05,
      symbolSize: 5,
    },
    label: { color: '#14314A', fontSize: 11 },
    legend: { color: '#14314A', inactiveColor: '#9AADBB', itemWidth: 12, itemHeight: 8 },
  },
};
const denseRows = Array.from({ length: 17 }, (_, index) => ({
  owner: `负责人${index + 1}`,
  actual: 20 + index * 4,
  target: 30 + index * 3,
  rate: 120 - index,
}));
const denseLightCombo = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [
      { field: 'actual', displayName: '实际销售额', aggregation: 'SUM' },
      { field: 'target', displayName: '销售目标', aggregation: 'SUM' },
    ],
    lineMeasures: [{ field: 'rate', displayName: '人员销售完成率', aggregation: 'AVG' }],
    showLabel: true,
  },
  rows: denseRows,
  renderTokens: lightFusionTokens,
  size: { width: 560, height: 280 },
});
assert.equal(
  denseLightCombo.series.every((series) => series.label.show === true),
  true,
  '密集业务图也必须生成全量数据标签，不能静默降级成关键点标签',
);
assert.equal(
  denseLightCombo.series.every((series) => series.data.every((value, dataIndex) => series.label.formatter({ value, dataIndex }) !== '')),
  true,
  '启用标签时 formatter 必须为每个数据点返回内容',
);
assert.equal(
  denseLightCombo.series.every((series) => typeof series.label.formatter === 'function' && series.label.formatter({ value: 42, dataIndex: 13 }) !== ''),
  true,
  '全量标签 formatter 对每个数据点都必须返回非空文本',
);
assert.equal(
  denseLightCombo.series.every((series) => typeof series.labelLayout === 'function'),
  true,
  '全量标签必须使用 labelLayout 回调错位，而不是依赖 ECharts 隐藏重叠标签',
);
assert.equal(
  denseLightCombo.series.every((series) => (
    series.labelLine?.show !== true
    && series.labelLine?.lineStyle?.type === 'solid'
    && series.labelLine?.lineStyle?.width === 1
    && series.labelLine?.lineStyle?.opacity === 0.72
  )),
  true,
  '笛卡尔引导线不得全局开启；只有共享 placement 指定的真实错位点可使用 1px 实线',
);
assert.notDeepEqual(
  denseLightCombo.series[0].itemStyle.color,
  denseLightCombo.series[1].itemStyle.color,
  '实际销售额和销售目标必须有明确对比，不能共用近似柱体颜色',
);
assert.equal(denseLightCombo.series[0].itemStyle.shadowBlur || 0, 0, '白底业务图不应沿用大屏 glow');
assert.equal(denseLightCombo.series[2].areaStyle.opacity <= 0.06, true, '白底业务图折线面积填充必须轻，避免压暗画布');

const referenceCollisionCategoryIndexes = new Set([3, 9, 14]);
const referenceCollisionRows = Array.from({ length: 18 }, (_, index) => ({
  category: `C${index + 1}`,
  actual: 0,
  rateA: index === 1 ? 100 : referenceCollisionCategoryIndexes.has(index) ? 50 : 30,
  rateB: referenceCollisionCategoryIndexes.has(index) ? 50 : 80,
}));
const referenceCollisionConfig = {
  chartType: 'combo',
  xField: ['category'],
  barMeasures: [{ id: 'actual', field: 'actual', displayName: 'Actual', color: '#4D87C7' }],
  lineMeasures: [
    { id: 'rate-a', field: 'rateA', displayName: 'Rate A', color: '#22B8A8' },
    { id: 'rate-b', field: 'rateB', displayName: 'Rate B', color: '#F5A524' },
  ],
  showLabel: true,
};
const referenceDenseCombo = buildAxisChartOption({
  config: referenceCollisionConfig,
  rows: referenceCollisionRows,
  renderTokens: lightFusionTokens,
  size: { width: 1280, height: 420 },
});
const referenceEvidence = referenceDenseCombo.__dashboardCartesianLabelLayout;
assert.equal(referenceEvidence.complete, true, JSON.stringify(referenceEvidence));
assert.equal(referenceEvidence.overlapCount, 0);
assert.equal(referenceEvidence.placements.length, referenceCollisionRows.length * 3);
assert.equal(referenceEvidence.placements.some((item) => item.displacedByCollision), true);
assert.equal(referenceEvidence.guideCount < referenceEvidence.placements.length, true);
const referenceCollisionIds = new Set(
  [...referenceCollisionCategoryIndexes].flatMap((categoryIndex) => (
    [0, 1, 2].map((seriesIndex) => `s${seriesIndex}:d${categoryIndex}`)
  )),
);
assert.equal(
  referenceEvidence.placements
    .filter((item) => !referenceCollisionIds.has(item.id))
    .every((item) => item.candidate === 'preferred' && item.guide === null),
  true,
  'only labels in the three actual collision clusters may move or gain guides',
);

function semanticPlacementMap(option) {
  const evidence = option.__dashboardCartesianLabelLayout;
  return Object.fromEntries(evidence.placements.map((placement) => {
    const match = /^s(\d+):d(\d+)$/.exec(placement.id);
    assert.ok(match, `unexpected placement id: ${placement.id}`);
    const series = option.series[Number(match[1])];
    const semanticId = `${series.id}:d${match[2]}`;
    return [semanticId, {
      bounds: placement.bounds,
      candidate: placement.candidate,
      guide: placement.guide,
    }];
  }));
}

const reorderedReferenceDenseCombo = buildAxisChartOption({
  config: {
    ...referenceCollisionConfig,
    lineMeasures: [...referenceCollisionConfig.lineMeasures].reverse(),
  },
  rows: referenceCollisionRows,
  renderTokens: lightFusionTokens,
  size: { width: 1280, height: 420 },
});
assert.deepEqual(
  semanticPlacementMap(reorderedReferenceDenseCombo),
  semanticPlacementMap(referenceDenseCombo),
  'series declaration order must not change semantic label placement',
);

const darkFusionTokens = structuredClone(unifiedTokens);
darkFusionTokens.mode = 'dark';
darkFusionTokens.chart.palette = ['#4DB5FF', '#32E0C4', '#FFD075'];
const denseDarkCombo = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [
      { field: 'actual', displayName: '实际销售额', aggregation: 'SUM' },
      { field: 'target', displayName: '销售目标', aggregation: 'SUM' },
    ],
    lineMeasures: [{ field: 'rate', displayName: '人员销售完成率', aggregation: 'AVG' }],
    showLabel: true,
  },
  rows: denseRows,
  renderTokens: darkFusionTokens,
  size: { width: 560, height: 280 },
});
assert.equal(
  denseDarkCombo.series.every((series) => series.label.show === true && typeof series.labelLayout === 'function'),
  true,
  '深色大屏也必须保留全量标签并通过布局错位处理碰撞',
);
assert.notDeepEqual(
  denseDarkCombo.series[0].itemStyle.color,
  denseDarkCombo.series[1].itemStyle.color,
  '深色大屏中实际值和目标值也必须有角色级对比',
);

const noLabelTokens = structuredClone(unifiedTokens);
const themeNoLabelAxisOption = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['month'],
    yFields: [{ field: 'sales', aggregation: 'SUM' }],
    showLabel: true,
  },
  rows: [{ month: '1月', sales: 10 }],
  renderTokens: noLabelTokens,
  size: { width: 420, height: 280 },
});
assert.equal(
  themeNoLabelAxisOption.series[0].label.show,
  true,
  '主题样式不得关闭显式启用的数据标签',
);

const staleShowLabelOffOption = buildAxisChartOption({
  config: {
    chartType: 'bar',
    xField: ['month'],
    yFields: [{ field: 'sales', aggregation: 'SUM' }],
    showLabel: false,
  },
  rows: [{ month: '1月', sales: 10 }],
  renderTokens: lightFusionTokens,
  size: { width: 420, height: 280 },
});
assert.equal(staleShowLabelOffOption.series[0].label.show, true, '历史 showLabel=false 配置不得关闭数据标签');

const themeNoLabelPresentation = buildChartPresentationResult(themeNoLabelAxisOption, {
  mode: 'presentation',
});
assert.equal(
  themeNoLabelPresentation.option.series[0].label.show,
  true,
  'presentation 阅读层必须恢复笛卡尔图全量数据标签',
);

const themedLegendOption = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['month'],
    barMeasures: [{ field: 'sales', aggregation: 'SUM' }],
    lineMeasures: [{ field: 'rate', aggregation: 'AVG', unitSuffix: '%' }],
  },
  rows: [{ month: '1月', sales: 10, rate: 72 }],
  renderTokens: unifiedTokens,
  size: { width: 520, height: 320 },
});
assert.equal(themedLegendOption.legend.textStyle.color, '#D9B8C5');
assert.equal(themedLegendOption.legend.inactiveColor, '#7F6572');
assert.equal(themedLegendOption.legend.itemWidth, 14);
assert.equal(themedLegendOption.legend.itemHeight, 8);

const unifiedAxisOption = buildDashboardChartOption({
  config: { chartType: 'bar', xField: ['month'], yFields: [{ field: 'sales', aggregation: 'SUM' }] },
  rows: [{ month: '1月', sales: 10 }],
  renderTokens: softTokens,
  size: { width: 360, height: 240 },
});
assert.equal(unifiedAxisOption.backgroundColor, '#F2F7F5');
assert.equal(unifiedAxisOption.xAxis.axisLine.lineStyle.color, '#BFD0CA');
assert.equal(unifiedAxisOption.series[0].itemStyle.color, '#4D87C7');

const unifiedGaugeOption = buildDashboardChartOption({
  config: {
    chartType: 'gauge',
    title: '完成率',
    yFields: [
      { field: 'actual', aggregation: 'SUM', unit: 'wan' },
      { field: 'target', aggregation: 'SUM', unit: 'wan' },
    ],
    gaugeDisplayMode: 'both',
    gaugePercentLabel: '完成率',
  },
  rows: [{ actual: 60, target: 100 }],
  renderTokens: softTokens,
  size: { width: 360, height: 240 },
});
assert.equal(unifiedGaugeOption.backgroundColor, '#F2F7F5');
assert.equal(unifiedGaugeOption.series[0].progress.itemStyle.color, '#4D87C7');
assert.equal(unifiedGaugeOption.series[0].detail.color, '#18352E');

const themedGaugeOption = buildDashboardChartOption({
  config: {
    chartType: 'gaugeFull',
    title: '完成率',
    yFields: [
      { field: 'actual', aggregation: 'SUM', color: '#ff00ff' },
      { field: 'target', aggregation: 'SUM' },
    ],
  },
  rows: [{ actual: 60, target: 100 }],
  renderTokens: unifiedTokens,
  size: { width: 420, height: 280 },
});
assert.equal(themedGaugeOption.series[0].progress.itemStyle.color, '#35D0C3');
assert.deepEqual(themedGaugeOption.series[0].axisLine.lineStyle.color, [
  [0.3, '#35D0C3'],
  [0.7, '#FFB14A'],
  [1, '#FF6B45'],
]);
assert.equal(themedGaugeOption.series[0].pointer.itemStyle.color, '#FFF7EE');

const unifiedPieOption = buildDashboardChartOption({
  config: {
    chartType: 'pie',
    title: '渠道占比',
    xField: ['channel'],
    yFields: [{ field: 'amount', aggregation: 'SUM', unit: 'wan' }],
    showLabel: true,
  },
  rows: [
    { channel: '线上', amount: 120000 },
    { channel: '线下', amount: 80000 },
  ],
  renderTokens: softTokens,
  size: { width: 360, height: 240 },
});
assert.equal(unifiedPieOption.backgroundColor, '#F2F7F5');
assert.equal(unifiedPieOption.series[0].type, 'pie');
assert.deepEqual(unifiedPieOption.series[0].data, [
  { name: '线上', value: 120000 },
  { name: '线下', value: 80000 },
]);
assert.equal(unifiedPieOption.legend.textStyle.color, '#596E67');

const themeNoLabelPieOption = buildDashboardChartOption({
  config: {
    chartType: 'pie',
    title: '渠道占比',
    xField: ['channel'],
    yFields: [{ field: 'amount', aggregation: 'SUM', unit: 'wan' }],
    showLabel: true,
  },
  rows: [
    { channel: '线上', amount: 120000 },
    { channel: '线下', amount: 80000 },
  ],
  renderTokens: noLabelTokens,
  size: { width: 360, height: 240 },
});
assert.equal(
  themeNoLabelPieOption.series[0].label.show,
  true,
  '主题样式不得覆盖饼图数据标签开关',
);

const oldConfig = normalizeChartViewConfig({
  chartType: 'combo',
  xField: ['月份'],
  yFields: [
    { field: '实际销售额', aggregation: 'SUM', unit: '万' },
    { field: '完成率', aggregation: 'AVG', unit: '%' },
  ],
});
const normalizedUnknownConfig = normalizeChartViewConfig({
  chartType: 'bar',
  xField: ['category'],
  yFields: [{ field: 'amount' }],
  labelDensity: 'none',
  readingPolicy: { categoryMode: 'topN' },
});
assert.equal('labelDensity' in normalizedUnknownConfig, false, 'normalizeChartViewConfig must drop unknown legacy fields');
assert.equal('readingPolicy' in normalizedUnknownConfig, false, 'normalizeChartViewConfig must project only supported fields');

assert.deepEqual(oldConfig.barMeasures.map((item) => item.field), ['实际销售额']);
assert.deepEqual(oldConfig.lineMeasures.map((item) => item.field), ['完成率']);

const splitConfig = normalizeChartViewConfig({
  chartType: 'combo',
  xField: ['月份'],
  barMeasures: [{ field: '实际销售额', aggregation: 'SUM', unit: '万' }],
  lineMeasures: [{ field: '完成率', aggregation: 'AVG', unit: '%' }],
  barGap: '-45%',
  barCategoryGap: '28%',
  showLabel: true,
});

assert.deepEqual(chartMeasuresForQuery(splitConfig).map((item) => item.field), ['实际销售额', '完成率']);

const gaugeConfig = normalizeChartViewConfig({
  chartType: 'gaugeFull',
  yFields: [
    { field: 'actual_sales', aggregation: 'SUM', displayName: '实际销售额' },
    { field: 'target_sales', aggregation: 'SUM', displayName: '目标销售额' },
  ],
});

assert.deepEqual(
  chartMeasuresForQuery(gaugeConfig).map((item) => item.field),
  ['actual_sales', 'target_sales'],
  'gauge charts imported from analysis tables must query current and target measures from yFields',
);

const option = buildAxisChartOption({
  config: splitConfig,
  rows: [
    { 月份: '2026-06', 实际销售额: 7000000, 完成率: 0.82 },
  ],
});

assert.equal(option.series[0].type, 'bar');
assert.equal(option.series[0].barGap, '0%');
assert.equal(option.series[0].barCategoryGap, '28%');
assert.equal(option.series[1].type, 'line');
assert.equal(option.series[1].yAxisIndex, 1);
assert.equal(option.yAxis.length, 2);
assert.equal(
  option.tooltip.formatter([
    { axisValueLabel: '2026-06', marker: '●', seriesName: '实际销售额', data: 7000000, seriesIndex: 0 },
    { axisValueLabel: '2026-06', marker: '●', seriesName: '完成率', data: 0.82, seriesIndex: 1 },
  ]),
  '2026-06<br/>●实际销售额: 700.00万<br/>●完成率: 0.82%'
);

const integerAxisSignedOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['category'],
    yFields: [{ field: 'amount', displayName: '金额', aggregation: 'SUM', decimalPlaces: 2 }],
    showLabel: true,
  }),
  rows: [
    { category: '亏损', amount: -1234.56 },
    { category: '盈利', amount: 1234.56 },
  ],
  size: { width: 520, height: 320 },
});
assertIntegerUniqueValueAxis(integerAxisSignedOption, 'yAxis', 0, '正负数值轴', 1);
assert.equal(
  integerAxisSignedOption.series[0].label.formatter({ value: 1234.56, dataIndex: 1 }),
  '1,234.56',
  '数据标签必须保留指标 decimalPlaces，不受轴整数策略影响',
);
assert.equal(
  integerAxisSignedOption.tooltip.formatter([
    { axisValueLabel: '盈利', marker: '●', seriesName: '金额', data: 1234.56, seriesIndex: 0 },
  ]),
  '盈利<br/>●金额: 1,234.56',
  'Tooltip 必须保留指标 decimalPlaces，不受轴整数策略影响',
);

const integerAxisSmallRangeOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['category'],
    yFields: [{ field: 'ratio', displayName: '小范围', aggregation: 'AVG', decimalPlaces: 2 }],
  }),
  rows: [
    { category: 'A', ratio: 0.2 },
    { category: 'B', ratio: 0.4 },
    { category: 'C', ratio: 0.6 },
  ],
  size: { width: 420, height: 260 },
});
assertIntegerUniqueValueAxis(integerAxisSmallRangeOption, 'yAxis', 0, '小范围数值轴', 1, { width: 420, height: 260 });

const integerHorizontalAxisSmallRangeOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'ratio', displayName: '横向小范围', aggregation: 'AVG', decimalPlaces: 3 }],
    showLabel: true,
  }),
  rows: [
    { category: 'A', ratio: 0.2 },
    { category: 'B', ratio: 0.4 },
  ],
  size: { width: 420, height: 260 },
});
assertIntegerUniqueValueAxis(integerHorizontalAxisSmallRangeOption, 'xAxis', 0, '横向正小数数值轴', 1, { width: 420, height: 260 });
assert.equal(
  integerHorizontalAxisSmallRangeOption.series[0].label.formatter({ value: 0.2, dataIndex: 0 }),
  '0.200',
  '横向数据标签必须保留指标精度',
);

const integerHorizontalAxisCrossZeroOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'delta', displayName: '跨零小范围', aggregation: 'SUM', decimalPlaces: 2 }],
  }),
  rows: [
    { category: '负', delta: -0.4 },
    { category: '正', delta: 0.4 },
  ],
  size: { width: 420, height: 260 },
});
assertIntegerUniqueValueAxis(integerHorizontalAxisCrossZeroOption, 'xAxis', 0, '横向跨零小数数值轴', 1, { width: 420, height: 260 });

const integerHorizontalAxisWanEndpointOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', displayName: '横向万单位小端点', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
    showLabel: true,
  }),
  rows: [
    { category: 'A', amount: 2000 },
    { category: 'B', amount: 4000 },
  ],
  size: { width: 420, height: 260 },
});
assertIntegerUniqueValueAxis(integerHorizontalAxisWanEndpointOption, 'xAxis', 0, '横向万单位小端点数值轴', 10000, { width: 420, height: 260 });
assert.equal(
  integerHorizontalAxisWanEndpointOption.series[0].label.formatter({ value: 2000, dataIndex: 0 }),
  '0.20万',
  '横向万单位数据标签必须保留指标精度',
);

const integerAxisLargeAutoUnitOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['category'],
    yFields: [{ field: 'gmv', displayName: 'GMV', aggregation: 'SUM', decimalPlaces: 2 }],
  }),
  rows: [
    { category: 'A', gmv: 123456789 },
    { category: 'B', gmv: 234567890 },
  ],
  size: { width: 520, height: 320 },
});
assertIntegerUniqueValueAxis(integerAxisLargeAutoUnitOption, 'yAxis', 0, '大范围自动亿单位数值轴', 100000000);

const integerAxisComboPrecisionOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
    lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unit: '%', decimalPlaces: 2 }],
    showLabel: true,
  }),
  rows: [
    { owner: 'A', sales: 945300, rate: 95.84 },
    { owner: 'B', sales: 1050100, rate: 93.12 },
  ],
  size: { width: 520, height: 320 },
});
assertIntegerUniqueValueAxis(integerAxisComboPrecisionOption, 'yAxis', 0, '双轴左侧万单位数值轴', 10000);
assertIntegerUniqueValueAxis(integerAxisComboPrecisionOption, 'yAxis', 1, '双轴右侧百分比数值轴', 1);
assert.equal(
  integerAxisComboPrecisionOption.series[0].label.formatter({ value: 945300, dataIndex: 0 }),
  '94.53万',
  '万单位数据标签必须继续按指标精度展示',
);
assert.equal(
  integerAxisComboPrecisionOption.series[1].label.formatter({ value: 95.84, dataIndex: 0 }),
  '95.84%',
  '百分比数据标签必须继续按指标精度展示',
);
assert.equal(
  integerAxisComboPrecisionOption.tooltip.formatter([
    { axisValueLabel: 'A', marker: '●', seriesName: '销售额', data: 945300, seriesIndex: 0 },
    { axisValueLabel: 'A', marker: '●', seriesName: '完成率', data: 95.84, seriesIndex: 1 },
  ]),
  'A<br/>●销售额: 94.53万<br/>●完成率: 95.84%',
  'Tooltip 必须同时保留万单位和百分比指标精度',
);

const compactSingleAxisComboOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [
      { field: 'actual', displayName: '实际', aggregation: 'SUM' },
      { field: 'target', displayName: '目标', aggregation: 'SUM' },
    ],
    lineMeasures: [],
  }),
  rows: [
    { owner: 'A', actual: 10, target: 12 },
    { owner: 'B', actual: 20, target: 24 },
    { owner: 'C', actual: 30, target: 28 },
  ],
  size: { width: 479, height: 201 },
});
assert.equal(Array.isArray(compactSingleAxisComboOption.yAxis), false, '无折线 combo 必须保持单左轴');
assert.equal(compactSingleAxisComboOption.yAxis.axisLabel.inside, false, '单轴 combo 不应命中双轴内置规则');
assert.equal(compactSingleAxisComboOption.grid.left > 10, true, '单轴 combo 应保留外部数值轴 gutter');

const barOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '实际销售额', aggregation: 'SUM' }],
    barGap: '8%',
    barCategoryGap: '35%',
  }),
  rows: [{ 月份: '2026-06', 实际销售额: 100 }],
});

assert.equal(barOption.series[0].type, 'bar');
assert.equal(barOption.series[0].barGap, '0%');
assert.equal(barOption.series[0].barCategoryGap, '35%');

const ratioConfig = normalizeChartViewConfig({
  chartType: 'combo',
  xField: ['owner'],
  barMeasures: [
    { field: 'actual_sales', aggregation: 'SUM', color: '#2864ff', colorOpacity: 55, unit: 'wan' },
    { field: 'budget_target', aggregation: 'SUM', color: '#12b981', colorOpacity: 70, unit: 'wan' },
  ],
  lineMeasures: [
    {
      field: 'completion_rate',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: 'actual_sales',
      denominatorField: 'budget_target',
      numeratorAggregation: 'SUM',
      denominatorAggregation: 'SUM',
      ratioMultiplier: 100,
      unit: '%',
      color: '#f97316',
      colorOpacity: 85,
    },
  ],
  barGap: '-100%',
  barCategoryGap: '24%',
  showLabel: true,
});

function normalizeRatioFormatInput(ratioMultiplier) {
  return normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'actual_sales', aggregation: 'SUM' }],
    lineMeasures: [{
      field: 'completion_rate',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      ratioMultiplier,
      unit: '   ',
      unitSuffix: '   ',
      decimalPlaces: 2,
    }],
  }).lineMeasures[0];
}

const nullRatioFormat = normalizeRatioFormatInput(null);
const emptyRatioFormat = normalizeRatioFormatInput('');
const zeroRatioFormat = normalizeRatioFormatInput(0);
const nullRatioFormatOption = buildAxisChartOption({
  config: {
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'actual_sales', aggregation: 'SUM' }],
    lineMeasures: [{
      field: 'completion_rate',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      ratioMultiplier: null,
      unitSuffix: '   ',
      decimalPlaces: 2,
    }],
  },
  rows: [{ owner: 'A', actual_sales: 80, completion_rate: 82 }],
});
assert.deepEqual(
  {
    nullRatio: {
      multiplier: nullRatioFormat.ratioMultiplier,
      unit: nullRatioFormat.unit,
      unitSuffix: nullRatioFormat.unitSuffix,
    },
    emptyRatio: {
      multiplier: emptyRatioFormat.ratioMultiplier,
      unit: emptyRatioFormat.unit,
      unitSuffix: emptyRatioFormat.unitSuffix,
    },
    zeroMultiplier: zeroRatioFormat.ratioMultiplier,
    formattedAxisValue: nullRatioFormatOption.yAxis[1].axisLabel.formatter(82),
  },
  {
    nullRatio: { multiplier: undefined, unit: undefined, unitSuffix: undefined },
    emptyRatio: { multiplier: undefined, unit: undefined, unitSuffix: undefined },
    zeroMultiplier: 0,
    formattedAxisValue: '82%',
  },
  'chartConfig 必须与 schema 统一 ratio 空值、空白单位和显式 0 语义',
);

const ratioMeasures = chartMeasuresForQuery(ratioConfig);
assert.equal(ratioMeasures[2].metricKind, 'ratio');
assert.equal(ratioMeasures[2].numeratorField, 'actual_sales');
assert.equal(ratioMeasures[2].denominatorField, 'budget_target');
assert.equal(ratioMeasures[2].ratioMultiplier, 100);

const ratioOption = buildAxisChartOption({
  config: ratioConfig,
  rows: [
    { owner: 'A', actual_sales: 7000000, budget_target: 10000000, completion_rate: 70 },
    { owner: 'B', actual_sales: 3000000, budget_target: 5000000, completion_rate: 60 },
  ],
});

assert.equal(ratioOption.series[0].barGap, '0%');
assert.equal(ratioOption.series[0].barCategoryGap, '24%');
assert.equal(ratioOption.series[0].itemStyle.opacity, 0.55);
assert.equal(ratioOption.series[1].itemStyle.opacity, 0.7);
assert.equal(ratioOption.series[2].itemStyle.opacity, 0.85);
assert.equal(typeof ratioOption.series[0].labelLayout, 'function', '12 类目以内必须执行全量错位标签策略');
assert.equal(typeof ratioOption.series[2].labelLayout, 'function', '12 类目以内必须执行全量错位标签策略');
assert.equal(ratioOption.series[0].labelLayout({ dataIndex: 0 }).hideOverlap, false, '全量错位标签不能再隐藏重叠标签');
assert.equal(ratioOption.series[2].labelLayout({ dataIndex: 0 }).hideOverlap, false, '全量错位标签不能再隐藏重叠标签');

const namedAxisOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    title: 'Sales trend',
    xField: ['month'],
    xAxisName: 'Month',
    leftYAxisName: 'Sales Amount',
    yFields: [
      {
        field: 'sales',
        displayName: 'Actual Sales',
        aggregation: 'SUM',
        unit: 'wan',
        unitSuffix: '万',
        decimalPlaces: 1,
      },
    ],
    showLabel: true,
  }),
  rows: [{ month: '2026-06', sales: 1050000 }],
});

assert.equal(namedAxisOption.series[0].name, 'Actual Sales');
assert.equal(namedAxisOption.xAxis.name, 'Month');
assert.equal(namedAxisOption.yAxis.name, 'Sales Amount');
assert.equal(namedAxisOption.yAxis.axisLabel.formatter(1050000), '105万');
assert.equal(namedAxisOption.series[0].label.formatter({ value: 1050000, dataIndex: 0 }), '105.0万');
assert.equal(
  namedAxisOption.tooltip.formatter([
    { axisValueLabel: '2026-06', marker: '* ', seriesName: 'Actual Sales', data: 1050000, seriesIndex: 0 },
  ]),
  '2026-06<br/>* Actual Sales: 105.0万'
);

const defaultAxisNameOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'target', displayName: 'Target', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 0 }],
    lineMeasures: [{ field: 'rate', displayName: 'Rate', aggregation: 'AVG', unit: '%', decimalPlaces: 2 }],
    showLabel: true,
  }),
  rows: [{ owner: 'A', target: 1200000, rate: 95.84 }],
});

assert.equal(defaultAxisNameOption.yAxis[0].name, '');
assert.equal(defaultAxisNameOption.yAxis[0].axisLabel.formatter(1200000), '120万');
assert.equal(defaultAxisNameOption.yAxis[1].name, '');
assert.equal(defaultAxisNameOption.yAxis[1].axisLabel.formatter(95.84), '96%');
assert.equal(defaultAxisNameOption.grid.top <= 10, true, '数据标签局部布局不能再制造整块顶部空白');
assert.equal(plotAreaRatio(defaultAxisNameOption, 360, 240) > 0, true, '双轴分配独立 gutter 后仍必须保留正绘图区');

const horizontalOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
    labelPosition: 'top',
    showLabel: true,
  }),
  rows: [{ category: 'A', amount: 945300 }],
});

assert.equal(horizontalOption.series[0].label.position, 'inside');
assert.deepEqual(horizontalOption.series[0].labelLayout, { hideOverlap: false }, '显式 inside 不得被绝对 labelLayout 坐标覆盖');
assert.equal(horizontalOption.xAxis.axisLabel.formatter(945300), '95万');
assert.deepEqual(horizontalOption.series[0].itemStyle.borderRadius, [0, 4, 4, 0]);
assert.equal(horizontalOption.grid.right <= 24, true, '条内标签不应占用右侧外部安全区');

const adaptiveHorizontalLabelOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM', decimalPlaces: 2 }],
    showLabel: true,
  }),
  rows: [
    { category: '短条', amount: 12 },
    { category: '长条', amount: 98 },
  ],
  renderTokens: unifiedTokens,
  size: { width: 400, height: 240 },
});
const adaptiveHorizontalPlot = {
  left: adaptiveHorizontalLabelOption.grid.left,
  right: 400 - adaptiveHorizontalLabelOption.grid.right,
  top: adaptiveHorizontalLabelOption.grid.top,
  bottom: 240 - adaptiveHorizontalLabelOption.grid.bottom,
};

assert.equal(adaptiveHorizontalLabelOption.series[0].label.position, 'auto', '横条 auto 必须保留逐 datum 自适应语义');
assert.equal(adaptiveHorizontalLabelOption.series[0].label.show, false, '横条 auto native label 必须关闭，避免与共享标签层重影');
assert.deepEqual(adaptiveHorizontalLabelOption.series[0].labelLayout, { hideOverlap: false }, '关闭 native label 后仍不得启用 ECharts hideOverlap');
assert.equal(adaptiveHorizontalLabelOption.series[0].__dashboardSharedHorizontalBarLabels, true, '横条 auto 必须交给共享实测标签层');
assert.deepEqual(adaptiveHorizontalLabelOption.series[0].__dashboardHorizontalBarLabelTexts, ['12.00', '98.00']);
assert.equal(adaptiveHorizontalPlot.right > adaptiveHorizontalPlot.left, true, '横条 auto 仍必须保留有效绘图区');
assert.equal(adaptiveHorizontalLabelOption.series[0].label.color, unifiedTokens.text.primary, '横条标签必须使用稳定主文字色');
assert.equal(adaptiveHorizontalLabelOption.series[0].label.textBorderWidth, 0, '横条标签不得使用会形成重影的文字描边');
assert.equal(adaptiveHorizontalLabelOption.series[0].label.textShadowBlur, 0, '横条标签不得使用会形成重影的文字阴影');
assert.equal(adaptiveHorizontalLabelOption.series[0].label.formatter({ value: 98, dataIndex: 1 }), '98.00', '逐 datum 布局不得改写完整原文');

const explicitRightHorizontalOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM' }],
    labelPosition: 'right',
    showLabel: true,
  }),
  rows: [{ category: 'A', amount: 98 }],
});
const explicitInsideHorizontalOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM' }],
    labelPosition: 'inside',
    showLabel: true,
  }),
  rows: [{ category: 'A', amount: 98 }],
});
const autoHorizontalBudgetOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM' }],
    labelPosition: 'auto',
    showLabel: true,
  }),
  rows: [{ category: 'A', amount: 98 }],
});
assert.equal(explicitRightHorizontalOption.series[0].label.position, 'right');
assert.equal(typeof explicitRightHorizontalOption.series[0].labelLayout, 'function', '显式 right 必须应用 viewport 的确定性垂直 lane');
const explicitRightLayout = explicitRightHorizontalOption.series[0].labelLayout({ dataIndex: 0 });
assert.equal(Number.isFinite(explicitRightLayout.y), true, '显式 right lane 必须返回有限 y 坐标');
assert.equal(Number.isFinite(explicitRightLayout.x), true, '显式 right lane 必须返回有限的外部 band x 坐标');
assert.equal(explicitRightLayout.align, 'left', '显式 right lane 必须从外部 band 左边界开始绘制');
assert.equal(
  explicitRightLayout.x >= 360 - explicitRightHorizontalOption.grid.right,
  true,
  '显式 right lane 不得越回 safe plot 左侧',
);
assert.equal(explicitRightLayout.hideOverlap, false, '显式 right lane 不得隐藏标签');
assert.equal(autoHorizontalBudgetOption.grid.right, explicitInsideHorizontalOption.grid.right, 'auto 与 inside 不得预留永久右侧标签带');
assert.equal(explicitRightHorizontalOption.grid.right > autoHorizontalBudgetOption.grid.right, true, '只有显式 right 才能增加最终 grid.right');

const visualOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['month'],
    yFields: [{ field: 'sales', aggregation: 'SUM', unit: 'wan', decimalPlaces: 2 }],
    showGridLines: false,
    softenAxisLines: true,
    roundedBars: true,
  }),
  rows: [{ month: '2026-06', sales: 120000 }],
});

assert.equal(visualOption.yAxis.splitLine.show, false);
assert.equal(visualOption.yAxis.axisLabel.formatter(120000), '12万');
assert.equal(visualOption.xAxis.axisLine.lineStyle.color, '#d7dde8');
assert.equal(visualOption.xAxis.axisTick.lineStyle.color, '#d7dde8');
assert.deepEqual(visualOption.series[0].itemStyle.borderRadius, [4, 4, 0, 0]);

const horizontalTightRows = [
  { product: '经典木器漆-水性耐磨清面漆-哑光白', sales: 1185600 },
  { product: '石墨烯墙面漆-净味抗菌全效-天猫专供', sales: 441700 },
  { product: '水性金属漆-金属质感系列-高级灰', sales: 267000 },
];
const horizontalTightOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    title: '主产品销售额',
    xAxisName: '主产品',
    xField: ['product'],
    yFields: [{ field: 'sales', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' }],
    showLabel: true,
  }),
  rows: horizontalTightRows,
  size: { width: 520, height: 320 },
});

assert.equal(horizontalTightOption.title.show, false, '常用尺寸条形图不应在 ECharts 内部保留标题占位');
assert.equal(horizontalTightOption.grid.containLabel, false, '视口必须显式拥有标签边距，不能再交给 ECharts 二次扩张');
assert.equal(
  horizontalTightOption.grid.left >= horizontalTightOption.yAxis.axisLabel.width + 10,
  true,
  '横向条形图的左侧网格必须覆盖类目标签列，避免标签被组件边界裁切',
);
assert.equal(horizontalTightOption.yAxis.name, '主产品', '横向条形图必须保留类目轴名称');
assert.equal(horizontalTightOption.yAxis.axisLabel.overflow, 'breakAll', '横向条形图长类目标签必须完整换行，不能截断');
const longestHorizontalCategoryWidth = Math.max(...horizontalTightRows.map(({ product }) => (
  measureZrenderText(
    product,
    `${horizontalTightOption.yAxis.axisLabel.fontSize}px ${horizontalTightOption.yAxis.axisLabel.fontFamily}`,
  ).width
)));
assert.equal(
  horizontalTightOption.yAxis.axisLabel.width * 3 + 0.5 >= longestHorizontalCategoryWidth,
  true,
  '横向条形图类目标签列必须在最多三行内完整容纳最长原文',
);
assert.equal(horizontalTightOption.yAxis.axisLabel.interval, 0, '横向条形图类目标签必须由布局策略控制，不能交给 ECharts 自动全部隐藏');
assert.equal(horizontalTightOption.xAxis.axisLabel.show, true, '横向条形图底部数值轴标签必须显式可见');

const horizontalRankOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['product'],
    yFields: [{ field: 'sales', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' }],
    showLabel: true,
  }),
  rows: Array.from({ length: 84 }, (_, index) => ({
    product: `主产品-${index + 1}-水性环保系列`,
    sales: 7_060_000 - index * 52_000,
  })),
  renderTokens: unifiedTokens,
  size: { width: 560, height: 760 },
});
assert.equal(horizontalRankOption.backgroundColor, 'transparent');
assert.equal(horizontalRankOption.yAxis.data.length, 84);
assert.equal(horizontalRankOption.yAxis.axisLabel.show, true, '真实排行类目轴标签必须显式可见');
assert.equal(horizontalRankOption.yAxis.axisLabel.interval, 0, '真实排行类目轴标签必须稳定显示，不允许 ECharts 自动隐藏');
assert.equal(horizontalRankOption.yAxis.axisLabel.color, '#D9B8C5');
assert.equal(horizontalRankOption.xAxis.axisLabel.show, true, '真实排行数值轴标签必须显式可见');
assert.equal(horizontalRankOption.grid.left < 250, true, '横向排行左侧标签栏不能继续吞掉主要绘图区');
assert.equal(horizontalRankOption.series[0].label.show, false, '真实排行 auto 数据标签必须关闭 native 绘制，避免共享层重影');
assert.equal(horizontalRankOption.series[0].__dashboardSharedHorizontalBarLabels, true, '真实排行数据标签必须交给共享实测标签层');
assert.equal(horizontalRankOption.series[0].__dashboardHorizontalBarLabelTexts.length, 84, '真实排行共享标签层必须保留全部源标签文本');
assert.equal(horizontalRankOption.series[0].itemStyle.color.type, 'linear', '真实排行柱体必须使用主题渐变而不是默认蓝色');
assert.equal(horizontalRankOption.series[0].itemStyle.color.x2, 1, '横向条形图柱体渐变方向必须沿条形横向展开');
assert.equal(horizontalRankOption.series[0].itemStyle.color.y2, 0, '横向条形图柱体渐变不应沿纵向柱状图方向渲染');
assert.equal(plotAreaRatio(horizontalRankOption, 560, 760) >= 0.62, true, '真实排行左侧标签列不能吞掉主要绘图区');

const scaledHorizontalRankPresentation = buildChartPresentationResult(horizontalRankOption, {
  mode: 'presentation',
  textColor: '#F2FBFF',
  fontWeight: 650,
  logicalWidth: 560,
  logicalHeight: 760,
});
const scaledHorizontalOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['product'],
    yFields: [{ field: 'sales', aggregation: 'SUM' }],
  }),
  rows: [{ product: '一月', sales: 120 }, { product: '二月', sales: 80 }],
  size: { width: 560, height: 760 },
});
assert.equal(scaledHorizontalOption.xAxis.axisLabel.fontSize, 12, '横条逻辑字号只能由组件尺寸决定');
assert.equal(scaledHorizontalRankPresentation.option.yAxis.axisLabel.width < 180, true, '大屏类目标签列必须受视觉宽度上限约束');
assert.equal(
  scaledHorizontalRankPresentation.option.grid.left >= scaledHorizontalRankPresentation.option.yAxis.axisLabel.width + 14,
  true,
  '大屏缩放后横向条形图网格必须为类目标签让位，避免标签被裁切到像消失',
);
assert.equal(
  typeof scaledHorizontalRankPresentation.option.yAxis.axisLabel.formatter,
  'function',
  '横向条形图类目轴必须提供稳定 formatter，避免 ECharts 在缩放和截断组合下不绘制类目文字',
);
assert.equal(
  scaledHorizontalRankPresentation.option.yAxis.axisLabel.show,
  true,
  '横向条形图类目轴标签必须显式 show=true，不能依赖 ECharts 默认值',
);
assert.equal(
  scaledHorizontalRankPresentation.option.yAxis.axisLabel.formatter('经典木器漆-木器漆'),
  '经典木器漆-木器漆',
);

const compactAxisOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    title: '紧凑图表',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM' }],
    showLabel: true,
  }),
  rows: Array.from({ length: 12 }, (_, index) => ({ category: `分类${index + 1}`, amount: index * 10 + 5 })),
  size: { width: 180, height: 128 },
});

assert.equal(compactAxisOption.title.show, false, '小尺寸普通图表应隐藏内置标题以减少空白');
assert.equal(compactAxisOption.legend.show, false, '单指标小尺寸图表不应保留底部图例空白');
assert.equal(compactAxisOption.grid.top <= 10, true, '小尺寸普通图表不能保留整块顶部空白');
assert.equal(compactAxisOption.grid.left > 10, true, '小尺寸数值轴标签必须使用独立外部 gutter');
assert.equal(compactAxisOption.grid.right <= 10, true, '小尺寸普通图表只保留边缘安全区');
assert.equal(compactAxisOption.grid.bottom >= 22, true, '小尺寸普通图表仍须保留可见横轴标签区');
assert.equal(compactAxisOption.xAxis.axisLabel.fontSize >= 11, true, '小尺寸普通图表坐标标签视觉字号不得低于 11px');
assert.equal(compactAxisOption.series[0].label.show, true, '小尺寸图也必须显示数据标签，重叠应通过布局处理');
assert.equal(plotAreaRatio(compactAxisOption, 180, 128) >= 0.3, true, '小尺寸安全边距不能完全吞掉绘图区');

const denseAutoLabelOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    title: '密集自动标签',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM' }],
    showLabel: true,
  }),
  rows: Array.from({ length: 48 }, (_, index) => ({ category: `分类${index + 1}`, amount: index + 5 })),
  size: { width: 520, height: 320 },
});

assert.equal(denseAutoLabelOption.xAxis.axisLabel.interval, 0, '编辑态密集横轴必须显示当前视窗内全部标签');
assert.equal(denseAutoLabelOption.xAxis.axisLabel.hideOverlap, false, '编辑态密集横轴不得二次隐藏标签');

assert.equal(
  denseAutoLabelOption.series[0].label.formatter({ value: 12, dataIndex: 7 }),
  '12.00',
  '密集自动标签必须为每个数据点返回数值，重叠由布局负责',
);

function plotAreaRatio(option, width, height) {
  const grid = option.grid || {};
  const left = Number(grid.left || 0);
  const right = Number(grid.right || 0);
  const top = Number(grid.top || 0);
  const bottom = Number(grid.bottom || 0);
  return ((width - left - right) * (height - top - bottom)) / (width * height);
}

const normalSingleAxisOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    title: '正常尺寸单指标',
    xField: ['month'],
    yFields: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM' }],
  }),
  rows: Array.from({ length: 8 }, (_, index) => ({ month: `2026-${String(index + 1).padStart(2, '0')}`, sales: 100 + index * 20 })),
  size: { width: 400, height: 300 },
});

assert.equal(normalSingleAxisOption.legend.show, false, '正常尺寸单指标图表不应保留底部图例空白');
assert.equal(normalSingleAxisOption.title.show, false, '400x300 看板图表不应在 ECharts 内部保留标题占位');
assert.equal(normalSingleAxisOption.grid.top <= 10, true, '400x300 图表顶部必须贴边');
assert.equal(normalSingleAxisOption.grid.left > 10, true, '400x300 数值轴必须使用独立外部 gutter');
assert.equal(normalSingleAxisOption.grid.right <= 10, true, '400x300 图表只保留右侧边缘安全区');
assert.equal(normalSingleAxisOption.grid.bottom <= 300 * 0.22 + 10, true, '400x300 横轴标签带必须受高度预算约束');
assert.equal(plotAreaRatio(normalSingleAxisOption, 400, 300) > 0, true, '400x300 图表分配轴 gutter 后仍必须保留正绘图区');

const normalComboAxisOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    title: '正常尺寸组合图',
    xField: ['owner'],
    barMeasures: [{ field: 'target', displayName: '目标', aggregation: 'SUM', unit: 'wan' }],
    lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unit: '%' }],
  }),
  rows: Array.from({ length: 6 }, (_, index) => ({ owner: `负责人${index + 1}`, target: 800000 + index * 100000, rate: 70 + index })),
  size: { width: 500, height: 350 },
});

assert.notEqual(normalComboAxisOption.legend.show, false, '多指标正常尺寸图表仍应保留图例');
assert.equal(normalComboAxisOption.title.show, false, '500x350 看板图表不应在 ECharts 内部保留标题占位');
assert.equal(normalComboAxisOption.grid.containLabel, false, '组合图必须由唯一视口计算轴标签边距');
assert.equal(normalComboAxisOption.grid.top <= 10, true, '500x350 双轴图表顶部必须贴边');
assert.equal(normalComboAxisOption.grid.left > 10, true, '500x350 图表左轴标签必须使用独立 gutter');
assert.equal(normalComboAxisOption.grid.right > 10, true, '500x350 图表右轴标签必须使用独立 gutter');
assert.equal(normalComboAxisOption.grid.bottom <= 350 * 0.22 + 10, true, '组合图底部文字与图例带必须受高度预算约束');
assert.equal(plotAreaRatio(normalComboAxisOption, 500, 350) > 0, true, '500x350 双轴图表必须保留正绘图区');
assert.equal(normalComboAxisOption.xAxis.show, true, '非迷你组合图必须显式显示横轴，否则 ECharts 6 会跳过分类轴和标签渲染');
assert.equal(normalComboAxisOption.yAxis[0].show, true, '非迷你组合图必须显式显示左侧纵轴');

const billionScaleComboOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'revenue', displayName: '收入', aggregation: 'SUM', decimalPlaces: 0 }],
    lineMeasures: [{ field: 'target', displayName: '目标', aggregation: 'SUM', decimalPlaces: 0 }],
  }),
  rows: [
    { owner: '华东区', revenue: 1_280_000_000, target: 9_600_000_000 },
    { owner: '华南区', revenue: 820_000_000, target: 7_300_000_000 },
  ],
  size: { width: 560, height: 360 },
});

assert.match(billionScaleComboOption.yAxis[0].axisLabel.formatter(1_280_000_000), /亿$/, '十亿级左轴应自动使用紧凑单位');
assert.match(billionScaleComboOption.yAxis[1].axisLabel.formatter(9_600_000_000), /亿$/, '十亿级右轴应自动使用紧凑单位');
assert.equal(billionScaleComboOption.yAxis[0].axisLabel.showMaxLabel, false, '左 value 轴顶部最大刻度不得越出画布');
assert.equal(billionScaleComboOption.yAxis[1].axisLabel.showMaxLabel, false, '右 value 轴顶部最大刻度不得越出画布');
assert.equal(billionScaleComboOption.grid.left > 10, true, '十亿级左轴必须使用独立 gutter');
assert.equal(billionScaleComboOption.grid.right > 10, true, '十亿级右轴必须使用独立 gutter');
assert.equal(plotAreaRatio(billionScaleComboOption, 560, 360) > 0, true, '大数轴 gutter 不得吞掉绘图区');

const trueCompactComboOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'target', displayName: '目标', aggregation: 'SUM' }],
    lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' }],
  }),
  rows: Array.from({ length: 6 }, (_, index) => ({ owner: `负责人${index + 1}`, target: 100 + index * 20, rate: 60 + index * 5 })),
  size: { width: 220, height: 160 },
});

assert.equal(trueCompactComboOption.legend.show, false, '窄 compact 多系列图必须隐藏视觉图例，避免挤占绘图区');
assert.match(String(trueCompactComboOption.__dashboardAccessibleSummary || ''), /目标.*完成率/, '窄 compact 隐藏图例时必须保留系列身份摘要');
assert.equal(trueCompactComboOption.grid.bottom >= 22, true, 'compact 图在保留顶部标签安全带后仍须为横轴与导航留出底部空间');
assert.equal(plotAreaRatio(trueCompactComboOption, 220, 160) >= 0.3, true, 'compact 图的安全区不能吞掉主要绘图区');
assert.equal(trueCompactComboOption.xAxis.axisLabel.interval, 0, 'compact 编辑态横轴也必须显示当前视窗内全部标签');

const tinyComboOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'target', displayName: '目标', aggregation: 'SUM' }],
    lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' }],
  }),
  rows: Array.from({ length: 3 }, (_, index) => ({ owner: `负责人${index + 1}`, target: 100 + index * 20, rate: 60 + index * 5 })),
  size: { width: 160, height: 120 },
});
assert.equal(tinyComboOption.legend.show, false, '极小画布必须优先保留数据与导航空间，隐藏次要图例');

function adaptiveDualAxisOption(size, categoryCount = 18) {
  return buildAxisChartOption({
    config: normalizeChartViewConfig({
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额', aggregation: 'SUM' },
        { field: 'target', displayName: '销售目标', aggregation: 'SUM' },
      ],
      lineMeasures: [
        { field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' },
      ],
      leftYAxisName: '销售额',
      rightYAxisName: '完成率',
    }),
    rows: Array.from({ length: categoryCount }, (_, index) => ({
      category: `类目-${index + 1}`,
      actual: 100 + index * 9,
      target: 130 + index * 7,
      rate: 60 + index,
    })),
    renderTokens: unifiedTokens,
    size,
  });
}

const regularAdaptiveOption = adaptiveDualAxisOption({ width: 500, height: 350 }, 6);
assert.equal(regularAdaptiveOption.__dashboardAdaptiveMode, 'regular');
assert.equal(regularAdaptiveOption.legend.orient, 'horizontal');
assert.equal(regularAdaptiveOption.legend.type, 'scroll', '多系列底部图例必须使用 scroll mode');
assert.equal(regularAdaptiveOption.yAxis[0].splitNumber, 5, 'regular 左数值轴必须使用 5 split');
assert.equal(regularAdaptiveOption.yAxis[1].splitNumber, 5, 'regular 右数值轴必须使用 5 split');
assert.equal(regularAdaptiveOption.yAxis[0].axisLabel.inside, false);
assert.equal(regularAdaptiveOption.yAxis[1].axisLabel.inside, false);
assert.equal(regularAdaptiveOption.grid.left > 10 && regularAdaptiveOption.grid.right > 10, true);
assert.equal(Number(regularAdaptiveOption.yAxis[0].nameGap) >= 0, true, '轴名称不得用负 margin 侵入其它层');
assert.equal(Number(regularAdaptiveOption.yAxis[1].nameGap) >= 0, true, '右轴名称不得用负 margin');

const wideAdaptiveOption = adaptiveDualAxisOption({ width: 960, height: 360 }, 9);
assert.equal(wideAdaptiveOption.__dashboardAdaptiveMode, 'regular');
assert.equal(wideAdaptiveOption.legend.orient, 'horizontal', '宽扁 regular 图例也必须使用底部带');
assert.equal(wideAdaptiveOption.legend.type, 'scroll', '多系列底部图例必须使用 scroll mode');
assert.equal(Number.isFinite(Number(wideAdaptiveOption.legend.bottom)), true);
assert.equal(wideAdaptiveOption.legend.left, wideAdaptiveOption.grid.left);
assert.equal(wideAdaptiveOption.legend.right, wideAdaptiveOption.grid.right);
assert.equal((wideAdaptiveOption.dataZoom?.length ?? 0) <= 1, true);
assert.equal(wideAdaptiveOption.__dashboardCartesianLabelLayout?.complete, true);
assert.equal(wideAdaptiveOption.__dashboardCartesianLabelLayout?.overlapCount, 0);

const compactAdaptiveOption = adaptiveDualAxisOption({ width: 240, height: 170 });
assert.equal(compactAdaptiveOption.__dashboardAdaptiveMode, 'compact');
assert.equal(compactAdaptiveOption.yAxis[0].splitNumber, 3, 'compact 左数值轴必须使用 3 split');
assert.equal(compactAdaptiveOption.yAxis[1].splitNumber, 3, 'compact 右数值轴必须使用 3 split');
assert.equal(compactAdaptiveOption.legend.show, false, '窄 compact 多系列图必须隐藏视觉图例，避免图例挤压和越界');
assert.match(
  String(compactAdaptiveOption.__dashboardAccessibleSummary || ''),
  /实际销售额.*销售目标.*完成率/,
  '窄 compact 隐藏图例时必须保留全部系列身份摘要',
);
assert.equal(compactAdaptiveOption.dataZoom?.length, 1);

const minimumSizeAdaptiveOption = adaptiveDualAxisOption({ width: 100, height: 100 }, 18);
assert.equal(minimumSizeAdaptiveOption.__dashboardAdaptiveMode, 'micro');
assert.equal(minimumSizeAdaptiveOption.yAxis[0].splitNumber, 2, '最小合法组件必须进入 micro 分段');
assert.equal(minimumSizeAdaptiveOption.yAxis[1].splitNumber, 2, '最小合法组件必须进入 micro 分段');
assert.equal(minimumSizeAdaptiveOption.yAxis[0].axisLabel.show, false, 'micro 模式不应为不可读的数值轴标签保留 gutter');
assert.equal(minimumSizeAdaptiveOption.yAxis[1].axisLabel.show, false, 'micro 模式不应为不可读的数值轴标签保留 gutter');
assert.equal(minimumSizeAdaptiveOption.legend.show, false, '最小合法多系列图必须隐藏次要图例以保留数据与导航空间');
assert.equal(minimumSizeAdaptiveOption.series.length, 3, '最小合法组件不得隐藏源系列');
assert.equal(
  minimumSizeAdaptiveOption.series.every((series) => series.data.length === 18),
  true,
  '最小合法组件不得切片或删除源数据',
);
assert.equal(minimumSizeAdaptiveOption.__dashboardCartesianLabelLayout?.complete, true);
assert.equal(minimumSizeAdaptiveOption.__dashboardCartesianLabelLayout?.overlapCount, 0);

const mixedUnitAxisOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['region'],
    barMeasures: [
      { field: 'revenueWan', displayName: '收入（万）', aggregation: 'SUM', unit: 'wan', decimalPlaces: 0 },
      { field: 'rawTarget', displayName: '原始目标', aggregation: 'SUM', decimalPlaces: 0 },
    ],
    lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' }],
  }),
  rows: [
    { region: '华东区', revenueWan: 1_280_000_000, rawTarget: 9_600_000_000, rate: 78 },
    { region: '华南区', revenueWan: 820_000_000, rawTarget: 7_300_000_000, rate: 84 },
  ],
  size: { width: 560, height: 360 },
});

assert.equal(typeof mixedUnitAxisOption.yAxis[0].axisLabel.formatter, 'function', '混合单位轴也必须使用整数轴 formatter');
assert.equal(mixedUnitAxisOption.yAxis[0].axisLabel.formatter(1_280_000_000), '1,280,000,000', '混合单位轴不得套用任一单一单位，但必须保留整数标签');
assert.equal(mixedUnitAxisOption.yAxis[0].minInterval, 1, '混合单位轴必须至少按原始整数步进避免小数刻度');
assert.equal(mixedUnitAxisOption.grid.left > 10, true, '混合单位数值轴也必须使用独立 gutter');
assert.equal(plotAreaRatio(mixedUnitAxisOption, 560, 360) > 0, true, '混合单位轴 gutter 不得吞掉绘图区');

const longCategoryText = '超长类目标签'.repeat(60);
const longCategoryOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['category'],
    yFields: [{ field: 'value', aggregation: 'SUM' }],
  }),
  rows: [{ category: longCategoryText, value: 100 }, { category: '短标签', value: 80 }],
  size: { width: 360, height: 260 },
});
assert.equal(longCategoryOption.xAxis.data[0], longCategoryText, 'axis 源数据必须保留完整类目');
assert.equal(longCategoryOption.xAxis.axisLabel.hideOverlap, false);
assert.equal(longCategoryOption.xAxis.axisLabel.overflow, 'breakAll');
assert.equal(longCategoryOption.xAxis.axisLabel.width > 0, true);
assert.equal(longCategoryOption.xAxis.axisLabel.lineHeight > 0, true);
assert.equal(
  longCategoryOption.xAxis.axisLabel.formatter(longCategoryText).replaceAll('\n', ''),
  longCategoryText,
  '超长类目 formatter 必须保留完整语义文本，视觉约束交给断行和导航器处理',
);
assert.equal(longCategoryOption.xAxis.axisLabel.formatter('短标签'), '短标签', '普通短标签不得受损');

function assertVisualFontSize(fontSize, projectionScale, message, minimum = 11) {
  assert.equal(fontSize * projectionScale >= minimum, true, `${message} 视觉字号不得低于 ${minimum}px`);
}

const typographyRows = [{ category: '一月', value: 100 }, { category: '二月', value: 80 }];
for (const [mode, size] of [
  ['regular', { width: 560, height: 300 }],
  ['compact', { width: 240, height: 140 }],
  ['micro', { width: 80, height: 60 }],
]) {
  const option = buildAxisChartOption({
    config: normalizeChartViewConfig({
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', aggregation: 'SUM' }],
      labelPosition: 'auto',
    }),
    rows: typographyRows,
    size,
  });
  assert.equal(option.__dashboardAdaptiveMode, mode);
  const geometry = resolveChartGeometry({
    chartType: 'horizontalBar',
    logicalSize: size,
    categories: typographyRows.map(({ category }) => category),
    totalSeriesCount: 1,
    barSeriesCount: 1,
    axisFontSize: 11,
    dataLabelFontSize: 11,
  });
  assertVisualFontSize(option.xAxis.axisLabel.fontSize, 1, `horizontalBar ${mode} xAxis`);
  assertVisualFontSize(option.yAxis.axisLabel.fontSize, 1, `horizontalBar ${mode} yAxis`);
  assertVisualFontSize(option.series[0].label.fontSize, 1, `horizontalBar ${mode} series label`);
  assert.deepEqual(option.series[0].labelLayout, { hideOverlap: false }, `horizontalBar ${mode} native labelLayout must stay inert`);
  assertVisualFontSize(
    option.series[0].__dashboardHorizontalBarLabelFontSize,
    1,
    `horizontalBar ${mode} shared label layer font`,
  );
  assert.equal(option.xAxis.axisLabel.fontSize, geometry.strategy.text.axisFontSize);
  assert.equal(option.series[0].label.fontSize, geometry.strategy.text.labelFontSize);
}

const microBarTypography = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['category'],
    yFields: [{ field: 'value', aggregation: 'SUM' }],
  }),
  rows: typographyRows,
  size: { width: 80, height: 60 },
});
assert.equal(microBarTypography.__dashboardAdaptiveMode, 'micro');
const microBarGeometry = resolveChartGeometry({
  chartType: 'bar',
  logicalSize: { width: 80, height: 60 },
  categories: typographyRows.map(({ category }) => category),
  totalSeriesCount: 1,
  barSeriesCount: 1,
  axisFontSize: 11,
  dataLabelFontSize: 11,
});
assertVisualFontSize(microBarTypography.xAxis.axisLabel.fontSize, 1, 'bar micro xAxis');
assertVisualFontSize(microBarTypography.yAxis.axisLabel.fontSize, 1, 'bar micro yAxis');
assertVisualFontSize(microBarTypography.series[0].label.fontSize, 1, 'bar micro series label');
assertVisualFontSize(
  microBarTypography.series[0].labelLayout({ dataIndex: 0, rect: { x: 0, y: 0, width: 24, height: 12 } }).fontSize,
  1,
  'bar micro labelLayout',
);
assert.equal(microBarTypography.xAxis.axisLabel.fontSize, microBarGeometry.strategy.text.axisFontSize);
assert.equal(microBarTypography.series[0].label.fontSize, microBarGeometry.strategy.text.labelFontSize);

const scaledTinyRightMeasures = Array.from({ length: 6 }, (_, index) => ({
  field: `value${index + 1}`,
  displayName: `指标${index + 1}`,
  aggregation: 'SUM',
  decimalPlaces: 2,
  unitSuffix: '万元',
}));
const scaledTinyRightRows = Array.from({ length: 21 }, (_, rowIndex) => ({
  category: `类目-${rowIndex + 1}`,
  ...Object.fromEntries(scaledTinyRightMeasures.map((measure, seriesIndex) => [
    measure.field,
    99_999_999 - seriesIndex * 1_111_111 - rowIndex,
  ])),
}));
const scaledTinyRightOption = (size) => buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: scaledTinyRightMeasures,
    labelPosition: 'right',
  }),
  rows: scaledTinyRightRows,
  size,
});
const scaledTinyRightOptions = [
  scaledTinyRightOption({ width: 200, height: 200 }),
  scaledTinyRightOption({ width: 207, height: 207 }),
  scaledTinyRightOption({ width: 208, height: 208 }),
];
const scaledTinyRightVisibleCounts = scaledTinyRightOptions.map((option) => (
  option.series.filter((series) => series.label.show === true).length
));
assert.deepEqual(
  scaledTinyRightVisibleCounts,
  [6, 6, 6],
  '逻辑组件尺寸跨过核心优先阈值时，容器增大不得让六个 right 核心值从可见退化为全隐藏',
);
for (const option of scaledTinyRightOptions) {
  assert.notEqual(option.xAxis.show, false, '200px 级组件仍可辨识时必须保留 x 轴');
  assert.notEqual(option.yAxis.show, false, '200px 级组件仍可辨识时必须保留 y 轴');
  assert.notEqual(option.legend.show, false, '多系列组件必须保留紧凑图例');
  assert.equal(option.dataZoom?.[0]?.orient, 'vertical', '放不下的类目必须交给纵向导航器');
}
const [smallestScaledTinyRightOption] = scaledTinyRightOptions;
assert.equal(
  smallestScaledTinyRightOption.series.every((series) => series.label.show === true),
  true,
  '紧凑组件核心值模式必须保留全部 right 标签',
);
const restoredScaledRightOption = scaledTinyRightOption({ width: 400, height: 240 });
assert.equal(
  restoredScaledRightOption.series.filter((series) => series.label.show === true).length,
  6,
  '几何可行后退出核心值 policy 也必须保留六个标签',
);
assert.equal(restoredScaledRightOption.xAxis.show, true, '几何可行后必须恢复 x 轴');
assert.equal(restoredScaledRightOption.yAxis.show, true, '几何可行后必须恢复 y 轴');
assert.notEqual(restoredScaledRightOption.legend.show, false, '几何可行后必须恢复 legend');

const editorViewportInvariantOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['category'],
    yFields: [{ field: 'value', aggregation: 'SUM' }],
  }),
  rows: typographyRows,
  size: { width: 80, height: 60 },
});
for (const editorViewportScale of [0.05, 0.1, 0.2, 0.5, 1]) {
  assert.equal(editorViewportInvariantOption.xAxis.axisLabel.fontSize, 11);
  assert.equal(editorViewportInvariantOption.yAxis.axisLabel.fontSize, 11);
  assert.equal(editorViewportInvariantOption.series[0].label.fontSize, 11);
  assert.equal(
    editorViewportInvariantOption.series[0].labelLayout({ dataIndex: 0, rect: { x: 0, y: 0, width: 24, height: 12 } }).fontSize,
    11,
  );
  assert.equal(
    editorViewportInvariantOption.xAxis.axisLabel.fontSize * editorViewportScale,
    11 * editorViewportScale,
    '外层观察缩放只改变屏幕像素，不得反向改写图表 option',
  );
}

for (const chartType of ['scatter', 'bubble']) {
  const option = buildDashboardChartOption({
    config: normalizeChartViewConfig({
      chartType,
      xField: ['x'],
      yFields: chartType === 'bubble'
        ? [{ field: 'y', aggregation: 'SUM' }, { field: 'size', aggregation: 'SUM' }]
        : [{ field: 'y', aggregation: 'SUM' }],
    }),
    rows: [{ x: 1, y: 100, size: 5, category: '样本' }],
    size: { width: 360, height: 240 },
  });
  const geometry = resolveChartGeometry({
    chartType,
    logicalSize: { width: 360, height: 240 },
    categories: [],
    totalSeriesCount: 1,
    barSeriesCount: 0,
  });
  assert.equal(option.xAxis.axisLabel.fontSize, 12, `${chartType} xAxis`);
  assert.equal(option.yAxis.axisLabel.fontSize, 12, `${chartType} yAxis`);
  assert.equal(option.series[0].label.fontSize, 12, `${chartType} series label`);
  assert.equal(option.xAxis.axisLabel.fontSize, geometry.strategy.text.axisFontSize);
  assert.equal(option.series[0].label.fontSize, geometry.strategy.text.labelFontSize);
}

function logicalComponentSnapshot(option, chartType) {
  const categoryAxis = chartType === 'horizontalBar' ? option.yAxis : option.xAxis;
  const navigator = option.dataZoom?.[0];
  return {
    mode: option.__dashboardAdaptiveMode,
    categoryAxisVisible: categoryAxis.show !== false,
    categoryLabelsVisible: categoryAxis.axisLabel.show !== false,
    navigatorOrientation: navigator?.orient ?? 'none',
    navigatorVisibleCount: navigator
      ? Number(navigator.endValue) - Number(navigator.startValue) + 1
      : chartType === 'horizontalBar'
        ? option.yAxis.data.length
        : option.xAxis.data.length,
    axisFont: Number(categoryAxis.axisLabel.fontSize),
    axisWidth: Number(categoryAxis.axisLabel.width),
    grid: Object.fromEntries(['top', 'right', 'bottom', 'left'].map((edge) => [edge, Number(option.grid[edge])])),
  };
}

const scaleInvariantRows = (longCategories) => Array.from({ length: 36 }, (_, index) => ({
  category: longCategories
    ? `第${index + 1}个超长业务分类标签用于验证视觉宽度`
    : `分类${index + 1}`,
  value: 100_000 + index * 1_337,
}));
const componentSizeMatrix = [
  { width: 200, height: 150, axisFont: 11 },
  { width: 360, height: 240, axisFont: 12 },
  { width: 720, height: 360, axisFont: 12 },
];
for (const chartType of ['bar', 'horizontalBar']) {
  for (const longCategories of [false, true]) {
    const snapshots = componentSizeMatrix.map((size) => {
      const option = buildAxisChartOption({
        config: normalizeChartViewConfig({
          chartType,
          xField: ['category'],
          yFields: [{ field: 'value', aggregation: 'SUM' }],
        }),
        rows: scaleInvariantRows(longCategories),
        size,
      });
      return {
        size,
        ...logicalComponentSnapshot(option, chartType),
      };
    });
    snapshots.forEach((snapshot) => assert.equal(snapshot.axisFont, snapshot.size.axisFont));
    assert.ok(
      snapshots[2].navigatorVisibleCount >= snapshots[1].navigatorVisibleCount
        && snapshots[1].navigatorVisibleCount >= snapshots[0].navigatorVisibleCount,
      `${chartType}/${longCategories ? 'long' : 'short'} 放大组件不得降低首窗类目容量`,
    );
  }
}

function explicitRightLogicalOption({ seriesCount, longLabels }) {
  const measures = Array.from({ length: seriesCount }, (_, index) => ({
    field: `value${index + 1}`,
    displayName: `指标${index + 1}`,
    aggregation: 'SUM',
    decimalPlaces: longLabels ? 2 : 0,
    unitSuffix: longLabels ? '万元' : undefined,
  }));
  const rows = Array.from({ length: 21 }, (_, rowIndex) => ({
    category: `分类${rowIndex + 1}`,
    ...Object.fromEntries(measures.map((measure, seriesIndex) => [
      measure.field,
      longLabels
        ? 99_999_999 - rowIndex * 1_337 - seriesIndex * 77_777
        : 10 + rowIndex + seriesIndex,
    ])),
  }));
  return buildAxisChartOption({
    config: normalizeChartViewConfig({
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: measures,
      labelPosition: 'right',
    }),
    rows,
    size: { width: 400, height: 240 },
  });
}

for (const longLabels of [false, true]) {
  for (const seriesCount of [1, 2, 6]) {
    const option = explicitRightLogicalOption({ seriesCount, longLabels });
    option.series.forEach((series) => assert.equal(Number(series.label.distance), 4));
    assert.ok(Number(option.grid.right) > 0);
  }
}
const mixedSeriesDistanceOption = buildAxisChartOption({
    config: normalizeChartViewConfig({
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [{ field: 'barValue', aggregation: 'SUM' }],
      lineMeasures: [{ field: 'lineValue', aggregation: 'SUM' }],
      labelPosition: 'right',
    }),
    rows: [{ category: '分类', barValue: 10, lineValue: 20 }],
    size: { width: 400, height: 240 },
  });
[4, 8].forEach((expected, seriesIndex) => {
  assert.equal(Number(mixedSeriesDistanceOption.series[seriesIndex].label.distance), expected);
});

const duplicateRadialRows = [
  { category: '华东', value: 30 },
  { category: '华南', value: 20 },
  { category: '华东', value: 12 },
  { category: '华北', value: 8 },
];
for (const chartType of ['pie', 'funnel']) {
  const option = buildDashboardChartOption({
    config: { chartType, xField: ['category'], yFields: [{ field: 'value', displayName: '销售额' }] },
    rows: duplicateRadialRows,
    renderTokens: unifiedTokens,
    size: { width: 420, height: 220 },
  });
  assert.deepEqual(option.legend.data, ['华东', '华南', '华北'],
    `${chartType} legend 必须按唯一 category name 保留首次出现顺序`);
  assert.deepEqual(option.series[0].data.map((item) => [item.name, item.value]), [
    ['华东', 42], ['华南', 20], ['华北', 8],
  ], `${chartType} 同名 category 必须合并数值，不能重复 slice 或丢失源数据总量`);
  assert.match(String(option.__dashboardAccessibleSummary || ''), /华东.*华南.*华北/,
    `${chartType} 正常显示视觉 legend 时仍必须提供相同 category 的可访问摘要`);
  assert.deepEqual(
    String(option.__dashboardAccessibleSummary).replace(/^类别:\s*/, '').split(/,\s*/),
    option.legend.data,
    `${chartType} 可访问 category 摘要必须与视觉 legend 数据一致`,
  );

  const oneCategoryOption = buildDashboardChartOption({
    config: { chartType, xField: ['category'], yFields: [{ field: 'value' }] },
    rows: duplicateRadialRows.filter((row) => row.category === '华东'),
    renderTokens: unifiedTokens,
    size: { width: 420, height: 220 },
  });
  assert.equal(oneCategoryOption.legend.show, false,
    `${chartType} legend 判定必须基于唯一 category 数量，重复同名项不得预留 band`);
  assert.equal(oneCategoryOption.series[0].data.length, 1);
  assert.equal(oneCategoryOption.series[0].data[0].value, 42);
}

function transformedGroupRect(group) {
  const rect = group.getBoundingRect().clone();
  const transform = group.getComputedTransform();
  if (transform) rect.applyTransform(transform);
  return rect;
}

function radialDataBounds(seriesModel, chartType) {
  const data = seriesModel.getData();
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < data.count(); index += 1) {
    const layout = data.getItemLayout(index);
    if (chartType === 'pie') {
      top = Math.min(top, Number(layout.cy) - Number(layout.r));
      bottom = Math.max(bottom, Number(layout.cy) + Number(layout.r));
      continue;
    }
    for (const point of layout?.points || []) {
      top = Math.min(top, Number(point[1]));
      bottom = Math.max(bottom, Number(point[1]));
    }
  }
  return { top, bottom };
}

const longRadialRows = Array.from({ length: 8 }, (_, index) => ({
  category: `第${index + 1}个很长的业务分类名称`,
  value: 80 - index * 6,
}));
for (const chartType of ['pie', 'funnel']) {
  for (const [width, height] of [[420, 160], [520, 220]]) {
    const option = buildDashboardChartOption({
      config: { chartType, xField: ['category'], yFields: [{ field: 'value', displayName: '销售额' }] },
      rows: longRadialRows,
      renderTokens: unifiedTokens,
      size: { width, height },
    });
    option.animation = false;
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
    try {
      chart.setOption(option, true);
      const legendModel = chart.getModel().getComponent('legend');
      const legendView = chart.getViewOfComponentModel(legendModel);
      const legendRect = transformedGroupRect(legendView.group);
      const dataBounds = radialDataBounds(chart.getModel().getSeries()[0], chartType);
      assert.equal(dataBounds.bottom <= legendRect.y - 2, true,
        `${chartType} ${width}x${height} data bbox bottom=${dataBounds.bottom} 必须位于真实 legend bbox top=${legendRect.y} 上方`);
      assert.equal(dataBounds.top >= 0, true, `${chartType} resize 后 data bbox 不得越过容器顶部`);
    } finally {
      chart.dispose();
    }
  }

  const tinyOption = buildDashboardChartOption({
    config: { chartType, xField: ['category'], yFields: [{ field: 'value' }] },
    rows: longRadialRows,
    renderTokens: unifiedTokens,
    size: { width: 180, height: 120 },
  });
  assert.equal(tinyOption.legend.show, false, `${chartType} tiny 必须隐藏视觉 legend`);
  assert.match(String(tinyOption.__dashboardAccessibleSummary || ''), /第1个.*第8个/,
    `${chartType} tiny 仍须保留完整 category 摘要`);

  const emptyOption = buildDashboardChartOption({
    config: { chartType, xField: ['category'], yFields: [{ field: 'value' }] },
    rows: [],
    renderTokens: unifiedTokens,
    size: { width: 420, height: 160 },
  });
  assert.equal(emptyOption.legend.show, false);
  assert.deepEqual(emptyOption.series[0].data, []);
}

console.log('chartConfig tests passed');
