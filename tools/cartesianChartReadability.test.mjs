import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as echarts from 'echarts';
import { createDashboardFinalVisualQaGeometry } from './dashboardFinalVisualQaGeometry.mjs';

const outdir = resolve('.tmp-cartesian-chart-readability-test');
const outfile = resolve(outdir, 'chartConfig.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [resolve('apps/shared/chartConfig.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { buildAxisChartOption, buildDashboardChartOption } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const categoryNavigatorOutfile = resolve(outdir, 'categoryNavigator.mjs');
await build({
  entryPoints: [resolve('apps/shared/categoryNavigator.ts')],
  outfile: categoryNavigatorOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const categoryNavigatorRuntime = await import(
  `${pathToFileURL(categoryNavigatorOutfile).href}?v=${Date.now()}`
);

const labelLayoutOutfile = resolve(outdir, 'cartesianLabelLayout.mjs');
await build({
  entryPoints: [resolve('apps/shared/cartesianLabelLayout.ts')],
  outfile: labelLayoutOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const {
  createCartesianLabelLayoutSolver,
  estimateCartesianLabelTextWidth,
  resolveHorizontalBarLabelPlacement,
} = await import(`${pathToFileURL(labelLayoutOutfile).href}?v=${Date.now()}`);

const geometryOutfile = resolve(outdir, 'chartGeometry.mjs');
await build({
  entryPoints: [resolve('apps/shared/chartGeometry.ts')],
  outfile: geometryOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { CHART_FONT_FAMILY, measureCategoryMetrics } = await import(
  `${pathToFileURL(geometryOutfile).href}?v=${Date.now()}`
);

const presentationOutfile = resolve(outdir, 'chartPresentation.mjs');
await build({
  entryPoints: [resolve('apps/shared/chartPresentation.ts')],
  outfile: presentationOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { applyPortalChartPresentation, buildChartPresentationResult } = await import(`${pathToFileURL(presentationOutfile).href}?v=${Date.now()}`);

const runtimeOutfile = resolve(outdir, 'chartRuntimeOption.mjs');
await build({
  entryPoints: [resolve('apps/shared/chartRuntimeOption.ts')],
  outfile: runtimeOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { buildRuntimeChartOption } = await import(`${pathToFileURL(runtimeOutfile).href}?v=${Date.now()}`);

const tokens = {
  mode: 'light',
  text: { primary: '#172433', secondary: '#44576A', muted: '#8090A0' },
  border: { subtle: '#DCE3EA' },
  surface: { plot: 'transparent' },
  chart: {
    axis: '#B8C3CE',
    grid: '#E6EBF0',
    palette: ['#3478F6', '#21A179', '#E08C32'],
    barRadius: 4,
    bar: { radius: 4, maxWidth: 36, fillMode: 'solid', gradientStops: [], glow: 'transparent' },
    line: { width: 2, glow: 'transparent', areaOpacity: 0, symbolSize: 6 },
    label: { color: '#172433', fontSize: 12 },
    legend: { color: '#44576A', inactiveColor: '#9AA7B3', itemWidth: 12, itemHeight: 8 },
  },
  tooltip: { background: '#FFFFFF', text: '#172433', border: '#DCE3EA' },
};

const rows = Array.from({ length: 18 }, (_, index) => ({
  month: `${index + 1}月`,
  actual: 120 + index * 9,
  target: 150 + index * 7,
  rate: 0.72 + index * 0.01,
}));

const horizontalLabelPlot = { left: 40, right: 300, top: 10, bottom: 180 };

test('geometry and label estimators pass the shared font family into text measurement', () => {
  const categoryCalls = [];
  measureCategoryMetrics(['宋体测量'], 12, (text, fontSize, fontFamily) => {
    categoryCalls.push({ text, fontSize, fontFamily });
    return 72;
  });
  assert.deepEqual(categoryCalls, [{ text: '宋体测量', fontSize: 12, fontFamily: CHART_FONT_FAMILY }]);

  const labelCalls = [];
  const width = estimateCartesianLabelTextWidth(
    '123.45',
    12,
    CHART_FONT_FAMILY,
    (text, fontSize, fontFamily) => {
      labelCalls.push({ text, fontSize, fontFamily });
      return 61;
    },
  );
  assert.equal(width, 61);
  assert.deepEqual(labelCalls, [{ text: '123.45', fontSize: 12, fontFamily: CHART_FONT_FAMILY }]);
});

test('runtime preserves distinct business measure ids for duplicate field aggregations in real ECharts SSR', () => {
  const duplicateFieldRows = [
    { category: '华东', revenue: 120 },
    { category: '华南', revenue: 180 },
  ];
  const option = buildRuntimeChartOption({
    spec: {
      id: 'duplicate-field-measures',
      version: 2,
      chartType: 'bar',
      title: '重复字段业务指标',
      dataSource: { kind: 'analysis', analysisTableId: '1' },
      dimensions: [{ id: 'category', field: 'category', displayName: '区域' }],
      measures: [
        { id: 'measure-a', kind: 'value', field: 'revenue', displayName: '收入A', aggregation: 'SUM' },
        { id: 'measure-b', kind: 'value', field: 'revenue', displayName: '收入B', aggregation: 'SUM' },
      ],
      encodings: { x: ['category'], y: ['measure-a', 'measure-b'] },
      visual: { themeRole: 'panel', label: { visible: true } },
      interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
    },
    result: {
      state: 'ready',
      rows: duplicateFieldRows,
      categories: duplicateFieldRows.map((row) => row.category),
      series: [],
      diagnostics: [],
      sourceFingerprint: 'duplicate-field-measures',
    },
    renderTokens: tokens,
    container: { width: 400, height: 240, role: 'panel', density: 'normal', renderScale: 1 },
  });
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 240 });
  try {
    assert.doesNotThrow(() => chart.setOption(option), '合法业务 measure id 不得触发 ECharts id duplicates');
    assert.deepEqual(
      option.series.map((series) => series.id),
      ['measure:measure-a', 'measure:measure-b'],
      '相同 field+aggregation 的合法业务 measure id 必须分别保留',
    );
    assert.equal(new Set(option.series.map((series) => series.id)).size, 2);
  } finally {
    chart.dispose();
  }
});

test('horizontal bar labels use outside-end for short bars and inside-end for long bars', () => {
  const outside = resolveHorizontalBarLabelPlacement({
    rect: { x: 40, y: 20, width: 70, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
  });
  assert.equal(outside.placement, 'outside-end');
  assert.equal(outside.align, 'left');
  assert.equal(outside.x, 114);

  const inside = resolveHorizontalBarLabelPlacement({
    rect: { x: 40, y: 20, width: 252, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
  });
  assert.equal(inside.placement, 'inside-end');
  assert.equal(inside.align, 'right');
  assert.equal(inside.x <= 288, true);
});

test('horizontal bar label placement uses datum value for negative bar direction', () => {
  const placement = resolveHorizontalBarLabelPlacement({
    rect: { x: 40, y: 44, width: 70, height: 18 },
    labelRect: { width: 24, height: 12 },
    plot: { ...horizontalLabelPlot, left: 10 },
    distance: 4,
    value: -12,
  });
  assert.equal(placement.placement, 'outside-end');
  assert.equal(placement.align, 'right');
  assert.equal(placement.x, 36);
});

test('zero horizontal bar labels stay complete beside the zero-length mark', () => {
  const placement = resolveHorizontalBarLabelPlacement({
    rect: { x: 120, y: 68, width: 0, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
    value: 0,
  });
  assert.equal(placement.placement, 'outside-end');
  assert.equal(placement.align, 'left');
  assert.equal(placement.x, 124);
});

test('a label wider than its short horizontal bar uses available outside space', () => {
  const placement = resolveHorizontalBarLabelPlacement({
    rect: { x: 40, y: 92, width: 20, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
    value: 5,
  });
  assert.equal(placement.placement, 'outside-end');
  assert.equal(placement.align, 'left');
  assert.equal(placement.x, 64);
});

test('a horizontal bar label near the right plot boundary falls back inside without overflow', () => {
  const placement = resolveHorizontalBarLabelPlacement({
    rect: { x: 230, y: 116, width: 62, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
    value: 25,
  });
  assert.equal(placement.placement, 'inside-end');
  assert.equal(placement.align, 'right');
  assert.equal(placement.x, 288);
  assert.equal(placement.x - 48 >= horizontalLabelPlot.left, true);
  assert.equal(placement.x <= horizontalLabelPlot.right, true);
});

test('horizontal labels use a safe band when neither outside nor the bar interior can contain them', () => {
  const positive = resolveHorizontalBarLabelPlacement({
    rect: { x: 82, y: 116, width: 12, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: { left: 40, right: 100, top: 10, bottom: 180 },
    distance: 4,
    value: 25,
  });
  assert.equal(positive.placement, 'safe-band');
  assert.equal(positive.align, 'right');
  assert.equal(positive.x - 48 >= 40, true);
  assert.equal(positive.x <= 100, true);

  const negative = resolveHorizontalBarLabelPlacement({
    rect: { x: 46, y: 140, width: 12, height: 18 },
    labelRect: { width: 48, height: 12 },
    plot: { left: 40, right: 100, top: 10, bottom: 180 },
    distance: 4,
    value: -25,
  });
  assert.equal(negative.placement, 'safe-band');
  assert.equal(negative.align, 'left');
  assert.equal(negative.x >= 40, true);
  assert.equal(negative.x + 48 <= 100, true);
});

test('zero and oversized horizontal labels return finite safe-plot geometry in a narrow plot', () => {
  const plot = { left: 10, right: 34, top: 20, bottom: 42 };
  for (const value of [0, 999999999999, -999999999999]) {
    const placement = resolveHorizontalBarLabelPlacement({
      rect: { x: 21, y: 18, width: value === 0 ? 0 : 2, height: 2 },
      labelRect: { width: 240, height: 80 },
      plot,
      distance: 4,
      value,
    });
    assert.equal(placement.placement, 'safe-band');
    assert.equal(Number.isFinite(placement.x), true);
    assert.equal(Number.isFinite(placement.y), true);
    assert.equal(placement.x >= plot.left && placement.x <= plot.right, true);
    assert.equal(placement.y >= plot.top && placement.y <= plot.bottom, true);
  }
});

test('horizontal bar labels at navigator window endpoints stay inside vertical plot bounds', () => {
  const first = resolveHorizontalBarLabelPlacement({
    rect: { x: 40, y: 4, width: 70, height: 8 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
    value: 10,
  });
  const tail = resolveHorizontalBarLabelPlacement({
    rect: { x: 40, y: 176, width: 70, height: 8 },
    labelRect: { width: 48, height: 12 },
    plot: horizontalLabelPlot,
    distance: 4,
    value: 10,
  });
  assert.equal(first.y - 6 >= horizontalLabelPlot.top, true);
  assert.equal(tail.y + 6 <= horizontalLabelPlot.bottom, true);
  assert.equal(first.placement, 'outside-end');
  assert.equal(tail.placement, 'outside-end');
});

test('combo roles own exactly one axis and right-axis formatting belongs to line measures', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额', unit: '万', decimalPlaces: 0 },
        { field: 'target', displayName: '销售目标', unit: '万', decimalPlaces: 0 },
      ],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%', decimalPlaces: 3 }],
    },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });

  assert.deepEqual(option.series.map((series) => [series.type, series.yAxisIndex]), [
    ['bar', 0],
    ['bar', 0],
    ['line', 1],
  ]);
  assert.equal(
    option.series.find((series) => series.type === 'line')?.showSymbol,
    true,
    '全量折线数据标签必须显式创建 symbol 宿主，不能用 undefined 覆盖 ECharts 默认值',
  );
  assert.equal(option.yAxis.length, 2);
  assert.equal(option.yAxis[1].axisLabel.formatter(0.82), '0.820%');
  assert.equal(option.yAxis[0].axisLabel.formatter(820000), '82万');
});

test('renderScale=0.4 preserves axis and themed data-label visual sizes in external value-axis gutters', () => {
  const renderScale = 0.4;
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [{ field: 'actual', displayName: '实际销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率' }],
    },
    rows: rows.slice(0, 3),
    renderTokens: tokens,
    renderScale,
    size: { width: 720, height: 360 },
  });
  const logicalAxisFontSizes = [
    option.xAxis.axisLabel.fontSize,
    ...option.yAxis.map((axis) => axis.axisLabel.fontSize),
  ];
  const logicalDataLabelFontSizes = option.series.map((series) => series.label.fontSize);
  const layoutFontSizes = option.series.map((series, seriesIndex) => series.labelLayout({
    seriesIndex,
    dataIndex: 1,
    rect: { x: 340, y: 160, width: 20, height: 80 },
    labelRect: { x: 330, y: 145, width: 40, height: 12 },
  }).fontSize);

  logicalAxisFontSizes.forEach((fontSize) => {
    assert.equal(fontSize * renderScale, 11, '坐标轴必须保持 11px 视觉字号');
  });
  [...logicalDataLabelFontSizes, ...layoutFontSizes].forEach((fontSize) => {
    assert.equal(fontSize * renderScale, 12, '数据标签必须保持主题配置的 12px 视觉字号');
  });
  assert.equal(option.grid.left * renderScale > 10, true, '左数值轴必须使用独立外部 gutter');
  assert.equal(option.grid.right * renderScale > 10, true, '右数值轴必须使用独立外部 gutter');
  assert.equal(option.yAxis[0].axisLabel.inside, false);
  assert.equal(option.yAxis[1].axisLabel.inside, false);
});

test('scaled 163-category axis keeps complete source labels behind one horizontal navigator', () => {
  const labels = Array.from({ length: 163 }, (_, index) => `${index + 1}-水性瓷砖漆-瓷砖漆`);
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [{ field: 'actual', displayName: '销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
    },
    rows: labels.map((category, index) => ({ category, actual: index * 17, rate: index / 100 })),
    renderTokens: tokens,
    renderScale: 0.485,
    size: { width: 598, height: 322 },
  });

  assert.equal(option.xAxis.data.length, 163);
  assert.equal(option.series.every((series) => series.data.length === 163), true);
  assert.equal(option.dataZoom?.length, 1);
  assert.equal(option.dataZoom?.[0]?.id, 'dashboard-category-navigator');
  assert.equal(option.dataZoom?.[0]?.orient, 'horizontal');
  assert.equal(option.dataZoom?.[0]?.startValue, 0);
  assert.equal(option.dataZoom?.[0]?.endValue >= 0 && option.dataZoom?.[0]?.endValue < 162, true);
  for (const index of [0, 1, 81, 161, 162]) {
    const source = option.xAxis.data[index];
    const painted = option.xAxis.axisLabel.formatter(source, index);
    assert.equal(painted.replaceAll('\n', ''), source);
  }
});

test('163-category source arrays stay complete while the navigator exposes a finite initial window', () => {
  const labels = Array.from({ length: 163 }, (_, index) => `${index + 1}-水性瓷砖漆-瓷砖漆`);
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [{ field: 'actual', displayName: '销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
    },
    rows: labels.map((category, index) => ({ category, actual: index * 17, rate: index / 100 })),
    renderTokens: tokens,
    size: { width: 360, height: 394 },
  });

  assert.equal(option.xAxis.data.length, 163);
  assert.equal(option.series.every((series) => series.data.length === 163), true);
  assert.equal(option.dataZoom?.[0]?.id, 'dashboard-category-navigator');
  assert.equal(option.dataZoom?.[0]?.type, 'slider');
  assert.equal(option.dataZoom?.[0]?.startValue, 0);
  assert.equal(option.dataZoom?.[0]?.endValue + 1 < 163, true);
  assert.equal(
    option.xAxis.axisLabel.formatter(option.xAxis.data[1], 1).replaceAll('\n', ''),
    option.xAxis.data[1],
  );
});

test('a measure assigned to the line role cannot also render as a bar', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额' },
        { field: 'rate', displayName: '完成率', decimalPlaces: 3 },
      ],
      lineMeasures: [{ field: 'rate', displayName: '完成率', decimalPlaces: 3 }],
    },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });

  assert.deepEqual(option.series.map((series) => [series.name, series.type, series.yAxisIndex]), [
    ['实际销售额', 'bar', 0],
    ['完成率', 'line', 1],
  ]);
  assert.deepEqual(option.legend.data, ['实际销售额', '完成率']);
});

test('runtime encodings remain the source of truth for combo-axis ownership', () => {
  const option = buildRuntimeChartOption({
    spec: {
      id: 'combo-axis-contract',
      version: 2,
      chartType: 'combo',
      title: '销售与完成率',
      dataSource: { kind: 'analysis', analysisTableId: 'fixture' },
      dimensions: [{ id: 'month', field: 'month', displayName: '月份' }],
      measures: [
        { id: 'actual', kind: 'value', field: 'actual', aggregation: 'SUM', displayName: '实际销售额' },
        { id: 'rate', kind: 'value', field: 'rate', aggregation: 'AVG', displayName: '完成率', format: { unitSuffix: '%', decimalPlaces: 3 } },
      ],
      encodings: { x: ['month'], y: ['actual', 'rate'], bar: ['actual'], line: ['rate'] },
      visual: { label: { visible: true } },
      interaction: {},
    },
    result: {
      chartId: 'combo-axis-contract',
      state: 'ready',
      rows,
      categories: rows.map((row) => row.month),
      series: [],
      diagnostics: [],
      sourceFingerprint: 'fixture',
    },
    size: { width: 720, height: 360 },
    renderTokens: tokens,
  });

  assert.deepEqual(option.series.map((series) => [series.name, series.type, series.yAxisIndex]), [
    ['实际销售额', 'bar', 0],
    ['完成率', 'line', 1],
  ]);
  assert.equal(option.yAxis.length, 2);
  assert.equal(option.yAxis[1].axisLabel.formatter(0.82), '0.820%');
});

test('runtime ratio measures infer percent formatting without a saved unit', () => {
  const option = buildRuntimeChartOption({
    spec: {
      id: 'runtime-ratio-axis-contract',
      version: 2,
      chartType: 'combo',
      title: '销售与完成率',
      dataSource: { kind: 'analysis', analysisTableId: 'fixture' },
      dimensions: [{ id: 'month', field: 'month', displayName: '月份' }],
      measures: [
        { id: 'actual', kind: 'value', field: 'actual', aggregation: 'SUM', displayName: '实际销售额' },
        {
          id: 'rate',
          kind: 'ratio',
          displayName: '完成率',
          numerator: { field: 'actual', aggregation: 'SUM' },
          denominator: { field: 'target', aggregation: 'SUM' },
          multiplier: 100,
          format: { decimalPlaces: 2 },
        },
      ],
      encodings: { x: ['month'], y: ['actual', 'rate'], bar: ['actual'], line: ['rate'] },
      visual: {},
      interaction: {},
    },
    result: {
      chartId: 'runtime-ratio-axis-contract',
      state: 'ready',
      rows,
      categories: rows.map((row) => row.month),
      series: [],
      diagnostics: [],
      sourceFingerprint: 'fixture',
    },
    size: { width: 720, height: 360 },
    renderTokens: tokens,
  });

  assert.deepEqual(option.series.map((series) => [series.name, series.type, series.yAxisIndex]), [
    ['实际销售额', 'bar', 0],
    ['完成率', 'line', 1],
  ]);
  assert.equal(option.yAxis[1].axisLabel.formatter(82.45), '82.45%');
  assert.equal(option.series[1].label.formatter({ value: 82.45, dataIndex: 0 }), '82.45%');
});

test('ratio measures with multiplier 100 infer a percent suffix and format zero and negative values', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [{ field: 'actual', displayName: '实际销售额', unit: 'wan', decimalPlaces: 2 }],
      lineMeasures: [
        {
          field: 'rate',
          displayName: '完成率',
          aggregation: 'RATIO',
          metricKind: 'ratio',
          ratioMultiplier: 100,
          decimalPlaces: 2,
        },
      ],
    },
    rows: [
      { month: '零值', actual: 0, rate: 0 },
      { month: '负值', actual: -12000, rate: -12.5 },
    ],
    renderTokens: tokens,
    size: { width: 560, height: 360 },
  });

  assert.equal(option.yAxis[0].axisLabel.formatter(0), '0.00万');
  assert.equal(option.yAxis[0].axisLabel.formatter(-12000), '-1.20万');
  assert.equal(option.yAxis[1].axisLabel.formatter(0), '0.00%');
  assert.equal(option.yAxis[1].axisLabel.formatter(-12.5), '-12.50%');
  assert.equal(option.series[1].label.formatter({ value: 0, dataIndex: 0 }), '0.00%');
  assert.equal(option.series[1].label.formatter({ value: -12.5, dataIndex: 1 }), '-12.50%');
});

test('ratio measures use the default multiplier contract when no saved unit exists', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [{ field: 'actual', displayName: '实际销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'RATIO', decimalPlaces: 1 }],
    },
    rows,
    renderTokens: tokens,
    size: { width: 560, height: 360 },
  });

  assert.equal(option.yAxis[1].axisLabel.formatter(82.4), '82.4%');
});

test('ratio measures with an explicit custom unit do not infer a percent suffix', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'bar',
      xField: ['month'],
      yFields: [{
        field: 'rate',
        displayName: '自定义比率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        ratioMultiplier: 100,
        unit: 'custom',
        unitSuffix: '',
        decimalPlaces: 2,
      }],
    },
    rows: [{ month: '一月', rate: 82 }],
    renderTokens: tokens,
    size: { width: 560, height: 360 },
  });

  assert.equal(option.yAxis.axisLabel.formatter(82), '82.00');
  assert.equal(option.series[0].label.formatter({ value: 82, dataIndex: 0 }), '82.00');
  const tooltip = option.tooltip.formatter([{
    axisValueLabel: '一月',
    marker: '',
    seriesName: '自定义比率',
    seriesIndex: 0,
    value: 82,
  }]);
  assert.match(tooltip, /自定义比率: 82\.00/);
  assert.doesNotMatch(tooltip, /%/);
});

test('an axis with mixed factors or suffixes does not apply a single formatter', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额', unit: 'wan' },
        { field: 'target', displayName: '销售目标' },
      ],
      lineMeasures: [
        { field: 'rate', displayName: '完成率', unitSuffix: '%' },
        { field: 'growth', displayName: '增长率', unitSuffix: 'pp' },
      ],
    },
    rows: [{ month: '1月', actual: 12000, target: 10000, rate: 82, growth: 4 }],
    renderTokens: tokens,
    size: { width: 560, height: 360 },
  });

  assert.equal(option.yAxis[0].axisLabel.formatter, undefined);
  assert.equal(option.yAxis[1].axisLabel.formatter, undefined);
});

test('a combo without line measures stays on one left value axis', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额' },
        { field: 'target', displayName: '销售目标' },
      ],
      lineMeasures: [],
    },
    rows,
    renderTokens: tokens,
    size: { width: 560, height: 360 },
  });

  assert.equal(Array.isArray(option.yAxis), false);
  assert.deepEqual(option.series.map((series) => [series.type, series.yAxisIndex]), [
    ['bar', 0],
    ['bar', 0],
  ]);
});

for (const chartType of ['bar', 'horizontalBar', 'line', 'area', 'combo']) {
  test(`${chartType} keeps every label visible even when legacy config requests hiding`, () => {
    const measure = { field: 'actual', displayName: '实际销售额' };
    const chartConfig = {
      chartType,
      xField: ['month'],
      yFields: chartType === 'combo' ? undefined : [measure],
      barMeasures: chartType === 'combo' ? [measure] : undefined,
      lineMeasures: chartType === 'combo'
        ? [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }]
        : chartType === 'line' || chartType === 'area'
          ? [measure]
          : undefined,
    };
    const visibleOption = buildAxisChartOption({
      config: chartConfig,
      rows,
      renderTokens: tokens,
      size: { width: 720, height: 360 },
    });
    const option = buildAxisChartOption({
      config: {
        ...chartConfig,
        showLabel: false,
      },
      rows,
      renderTokens: tokens,
      size: { width: 720, height: 360 },
    });

    assert.equal(visibleOption.series.every((series) => series.label.show === true), true);
    assert.equal(
      visibleOption.series.every((series) => rows.every((_, dataIndex) => (
        series.label.formatter({ value: series.data[dataIndex], dataIndex }) !== ''
      ))),
      true,
    );
    assert.equal(option.series.every((series) => series.label.show === true), true);
    assert.equal(option.series.every((series) => series.data.length === rows.length), true);
  });
}

test('presentation preserves upstream label visibility, formatter, and layout', () => {
  const formatter = ({ value }) => `值:${value}`;
  const labelLayout = ({ dataIndex }) => ({ dx: dataIndex, dy: 0, hideOverlap: false });
  const source = {
    xAxis: { type: 'category', data: ['A', 'B', 'C'] },
    yAxis: { type: 'value' },
    series: [{
      type: 'line',
      data: [1, 2, 3],
      label: { show: false, formatter },
      labelLayout,
    }],
  };
  const presented = applyPortalChartPresentation(source, { mode: 'presentation' });

  assert.equal(presented.series[0].label.show, false);
  assert.equal(presented.series[0].label.formatter, formatter);
  assert.equal(presented.series[0].labelLayout, labelLayout);
  assert.deepEqual(presented.series[0].labelLayout({ dataIndex: 2 }), { dx: 2, dy: 0, hideOverlap: false });
});

test('presentation preserves chart-config formatter and label-layout references', () => {
  const source = buildAxisChartOption({
    config: {
      chartType: 'bar',
      xField: ['month'],
      yFields: [{ field: 'actual', displayName: '实际销售额' }],
    },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });
  const sourceFormatter = source.series[0].label.formatter;
  const sourceLabelLayout = source.series[0].labelLayout;
  const sourceGrid = structuredClone(source.grid);

  const presented = applyPortalChartPresentation(source, { mode: 'presentation' });

  assert.equal(presented.series[0].label.formatter, sourceFormatter);
  assert.equal(presented.series[0].labelLayout, sourceLabelLayout);
  assert.deepEqual(presented.grid, sourceGrid, 'presentation 不得覆盖 viewport 计算的 grid');
});

function denseBarOption() {
  return buildAxisChartOption({
    config: {
      chartType: 'bar',
      xField: ['month'],
      yFields: [{ field: 'actual', displayName: '实际销售额' }],
    },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });
}

test('category labels stay visible without sampling', () => {
  const option = denseBarOption();
  assert.equal(option.xAxis.axisLabel.interval, 0);
  assert.equal(option.xAxis.axisLabel.hideOverlap, false);
});

test('21, 84, and 163 category charts retain every source value behind one system navigator', () => {
  for (const count of [21, 84, 163]) {
    const denseRows = Array.from({ length: count }, (_, index) => ({
      category: `类目-${index + 1}`,
      sales: 100 + index * 3,
      target: 120 + index * 2,
      completion: 70 + (index % 31),
    }));
    const option = buildAxisChartOption({
      config: {
        chartType: 'combo',
        xField: ['category'],
        barMeasures: [
          { field: 'sales', displayName: '销售额', unit: 'wan', decimalPlaces: 2 },
          { field: 'target', displayName: '目标', unit: 'wan', decimalPlaces: 2 },
        ],
        lineMeasures: [{ field: 'completion', displayName: '完成率', unitSuffix: '%', decimalPlaces: 2 }],
      },
      rows: denseRows,
      renderTokens: tokens,
      size: { width: 560, height: 360 },
    });

    assert.equal(option.xAxis.data.length, count);
    assert.equal(option.series.every((series) => series.data.length === count), true);
    assert.deepEqual(option.series.map((series) => [series.type, series.yAxisIndex]), [
      ['bar', 0],
      ['bar', 0],
      ['line', 1],
    ]);
    assert.equal(option.series.every((series) => series.label.show === true), true);
    assert.equal(option.yAxis[0].axisLabel.formatter(12000), '1.20万');
    assert.equal(option.yAxis[1].axisLabel.formatter(426.65), '426.65%');
    assert.equal(option.xAxis.axisLabel.interval, 0);
    assert.equal(option.xAxis.axisLabel.hideOverlap, false);
    assert.equal(option.dataZoom?.length, 1);
    assert.equal(option.dataZoom?.[0]?.id, 'dashboard-category-navigator');
    assert.equal(option.dataZoom?.[0]?.type, 'slider');
    assert.equal(option.dataZoom?.[0]?.orient, 'horizontal');
    assert.equal(option.dataZoom?.[0]?.xAxisIndex, 0);
    assert.equal(option.dataZoom?.[0]?.startValue, 0);
    assert.equal(option.dataZoom?.[0]?.endValue >= 1 && option.dataZoom?.[0]?.endValue < count - 1, true);
    assert.equal(option.dataZoom?.[0]?.showDetail, false);
    assert.equal(option.dataZoom?.[0]?.zoomLock, true);
    denseRows.forEach((row, index) => {
      assert.equal(
        String(option.xAxis.axisLabel.formatter(row.category, index)).replace(/\n/g, ''),
        row.category,
        `${count} 类目 ${index} 的坐标轴文本不得被缩写、编号或截断`,
      );
    });
  }
});

for (const chartType of ['pie', 'funnel', 'scatter']) {
  test(`${chartType} keeps every label visible even when legacy config requests hiding`, () => {
    const config = chartType === 'scatter'
      ? {
          chartType,
          xField: ['actual'],
          yFields: [{ field: 'target', displayName: '销售目标' }],
        }
      : {
          chartType,
          xField: ['month'],
          yFields: [{ field: 'actual', displayName: '实际销售额' }],
        };
    const visible = buildDashboardChartOption({
      config,
      rows,
      renderTokens: tokens,
      size: { width: 560, height: 360 },
    });
    const hidden = buildDashboardChartOption({
      config: { ...config, showLabel: false },
      rows,
      renderTokens: tokens,
      size: { width: 560, height: 360 },
    });

    assert.equal(visible.series.every((series) => series.label.show === true), true);
    const formatterParams = chartType === 'scatter'
      ? { value: [rows[0].actual, rows[0].target], dataIndex: 0 }
      : { name: rows[0].month, value: rows[0].actual, dataIndex: 0 };
    assert.notEqual(visible.series[0].label.formatter(formatterParams), '');
    assert.equal(hidden.series.every((series) => series.label.show === true), true);

    const ratioConfig = chartType === 'scatter'
      ? {
          chartType,
          xField: ['x', 'category'],
          yFields: [{
            field: 'rate',
            displayName: '完成率',
            aggregation: 'RATIO',
            metricKind: 'ratio',
            ratioMultiplier: 100,
            decimalPlaces: 2,
          }],
        }
      : {
          chartType,
          xField: ['category'],
          yFields: [{
            field: 'rate',
            displayName: '完成率',
            aggregation: 'RATIO',
            metricKind: 'ratio',
            ratioMultiplier: 100,
            decimalPlaces: 2,
          }],
        };
    const ratioRows = [
      { category: '不可计算', x: 1, rate: null },
      { category: '有效零值', x: 2, rate: 0 },
    ];
    const ratioOption = buildDashboardChartOption({
      config: ratioConfig,
      rows: ratioRows,
      renderTokens: tokens,
      size: { width: 560, height: 360 },
    });
    const numericData = chartType === 'scatter'
      ? ratioOption.series[0].data.map((datum) => datum[1])
      : ratioOption.series[0].data.map((datum) => datum.value);
    const nullParams = chartType === 'scatter'
      ? { name: '不可计算', value: [1, null, 0, '不可计算'], dataIndex: 0 }
      : { name: '不可计算', value: null, dataIndex: 0 };
    const zeroParams = chartType === 'scatter'
      ? { name: '有效零值', value: [2, 0, 0, '有效零值'], dataIndex: 1 }
      : { name: '有效零值', value: 0, dataIndex: 1 };
    const nullLabel = ratioOption.series[0].label.formatter(nullParams);
    const zeroLabel = ratioOption.series[0].label.formatter(zeroParams);
    const nullTooltip = ratioOption.tooltip.formatter(nullParams);
    const zeroTooltip = ratioOption.tooltip.formatter(zeroParams);

    assert.deepEqual(numericData, [null, 0]);
    assert.match(nullLabel, /--/);
    assert.doesNotMatch(nullLabel, /0\.00%/);
    assert.match(zeroLabel, /0\.00%/);
    assert.match(nullTooltip, /--/);
    assert.doesNotMatch(nullTooltip, /0\.00%/);
    assert.match(zeroTooltip, /0\.00%/);
  });
}

test('presentation keeps all 163 scatter and bubble-style points with identity source indexes', () => {
  const points = Array.from({ length: 163 }, (_, index) => [index, index * 2, index + 4]);
  const result = buildChartPresentationResult({
    xAxis: { type: 'value' },
    yAxis: { type: 'value' },
    dataZoom: [{ type: 'inside', xAxisIndex: 0, startValue: 0, endValue: 20 }],
    series: [
      { type: 'scatter', data: points },
      { type: 'scatter', data: points, symbolSize: ([, , size]) => size },
    ],
  }, { mode: 'presentation' });

  assert.equal(result.option.series.every((series) => series.data.length === 163), true);
  assert.equal(result.option.dataZoom, undefined);
  assert.deepEqual(result.sourceIndexMap, Array.from({ length: 163 }, (_, index) => index));
});

test('vertical data labels use deterministic local lanes without expanding the global viewport', () => {
  const option = denseBarOption();
  assert.equal(option.grid.top <= 10, true);
  const labelRect = { x: 100, y: 24, width: 40, height: 14 };
  const shapeRect = { x: 110, y: 24, width: 20, height: 80 };
  const firstLane = option.series[0].labelLayout({ dataIndex: 0, rect: shapeRect, labelRect });
  const thirdLane = option.series[1]
    ? option.series[1].labelLayout({ dataIndex: 0, rect: shapeRect, labelRect })
    : option.series[0].labelLayout({ dataIndex: 0, rect: shapeRect, labelRect });
  const sourceCenterY = labelRect.y + labelRect.height / 2;
  const firstTargetCenterY = Number.isFinite(firstLane.y)
    ? firstLane.y
    : sourceCenterY + firstLane.dy;
  const thirdTargetCenterY = Number.isFinite(thirdLane.y)
    ? thirdLane.y
    : sourceCenterY + thirdLane.dy;
  assert.equal(firstTargetCenterY, thirdTargetCenterY, '同一系列和数据点的局部 lane 必须确定且无历史状态');
  assert.equal(Math.min(firstTargetCenterY, thirdTargetCenterY) >= labelRect.height / 2, true, '标签错位不得越过容器顶部');
  assert.equal(Math.max(firstTargetCenterY, thirdTargetCenterY) <= 360 - labelRect.height / 2, true, '局部布局不得越过容器底部');
});

test('vertical labels stay in safePlot while value-axis ticks remain outside', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'bar',
      xField: ['month'],
      yFields: [{ field: 'actual', displayName: '销售额' }],
    },
    rows: rows.slice(0, 3),
    renderScale: 0.4,
    renderTokens: tokens,
    size: { width: 920, height: 318 },
  });
  const labelRect = {
    x: option.grid.left + 48,
    y: option.grid.top,
    width: 88,
    height: 15,
  };
  const layout = option.series[0].labelLayout({
    seriesIndex: 0,
    dataIndex: 0,
    rect: { x: option.grid.left + 70, y: option.grid.top + 80, width: 28, height: 120 },
    labelRect,
  });
  const bounds = cartesianLayoutBounds(layout, labelRect);

  assert.equal(option.grid.top <= 16, true, '图表空间利用率不应通过扩大顶部 grid 留白实现');
  assert.equal(option.yAxis.axisLabel.inside, false, '数值轴刻度文本必须留在 safePlot 外');
  assert.equal(bounds.y >= option.grid.top, true, '纵向数据标签不得越过 safePlot 顶边界');
});

test('boundary labels reserve the inside value-axis text bands without losing local binding', () => {
  const width = 356;
  const categoryCount = 8;
  const slotWidth = width / categoryCount;
  const solver = createCartesianLabelLayoutSolver({
    width,
    height: 91,
    categoryCount,
    seriesCount: 3,
    estimatedLabelWidth: 26,
    estimatedLabelHeight: 6,
    fontSize: 9,
    minimumFontSize: 9,
    leftClearance: 30,
    rightClearance: 30,
  });
  const solve = solver.layoutForSeries({ seriesIndex: 2, type: 'line' });
  const placements = [
    { dataIndex: 0, markCenterX: 24 },
    { dataIndex: categoryCount - 1, markCenterX: width - 24 },
  ].map(({ dataIndex, markCenterX }) => {
    const labelRect = { x: markCenterX - 13, y: 18, width: 26, height: 6 };
    const layout = solve({
      seriesIndex: 2,
      dataIndex,
      rect: { x: markCenterX - 1, y: 30, width: 2, height: 40 },
      labelRect,
    });
    return { markCenterX, ...cartesianLayoutBounds(layout, labelRect) };
  });

  assert.ok(placements[0].x >= 30, '首类目数据标签必须避开左数值轴文字带');
  assert.ok(placements[1].x + placements[1].width <= width - 30, '末类目数据标签必须避开右数值轴文字带');
  placements.forEach((placement) => {
    assert.ok(
      Math.abs(placement.centerX - placement.markCenterX) <= slotWidth * 0.48 + 1e-6,
      '边界避让仍必须保持标签属于原类目邻域',
    );
  });
});

test('filtered tail windows derive boundary clearance from rendered slots instead of raw source indexes', () => {
  const width = 356;
  const categoryCount = 6;
  const slotWidth = width / categoryCount;
  const solver = createCartesianLabelLayoutSolver({
    width,
    height: 91,
    categoryCount,
    seriesCount: 3,
    estimatedLabelWidth: 26,
    estimatedLabelHeight: 6,
    fontSize: 9,
    minimumFontSize: 9,
    leftClearance: 30,
    rightClearance: 30,
  });
  const solve = solver.layoutForSeries({ seriesIndex: 2, type: 'line' });
  const placements = [
    { dataIndex: 157, markCenterX: slotWidth / 2 },
    { dataIndex: 162, markCenterX: width - slotWidth / 2 },
  ].map(({ dataIndex, markCenterX }) => {
    const labelRect = { x: markCenterX - 13, y: 18, width: 26, height: 6 };
    return cartesianLayoutBounds(solve({
      seriesIndex: 2,
      dataIndex,
      rect: { x: markCenterX - 1, y: 30, width: 2, height: 40 },
      labelRect,
    }), labelRect);
  });

  assert.ok(placements[0].x >= 30, '尾端窗口首点必须按实际位置避开左数值轴文字带');
  assert.ok(placements[1].x + placements[1].width <= width - 30, '尾端窗口末点必须按实际位置避开右数值轴文字带');
});

test('boundary placement keeps a geometry safety band between layout callback and rendered marks', () => {
  const originX = 8;
  const width = 344.52;
  const categoryCount = 3;
  const categorySlotWidth = width / categoryCount;
  const renderedMarkCenterX = 317.155;
  const callbackMarkCenterX = renderedMarkCenterX - 1.835;
  const labelRect = { x: 0, y: 30, width: 41.22, height: 11 };
  const solver = createCartesianLabelLayoutSolver({
    originX,
    width,
    height: 321.2,
    categoryCount,
    seriesCount: 3,
    estimatedLabelWidth: labelRect.width,
    estimatedLabelHeight: labelRect.height,
    fontSize: 11,
    minimumFontSize: 9,
    rightClearance: 72,
  });
  const layout = solver.layoutForSeries({ seriesIndex: 1, type: 'bar' })({
    seriesIndex: 1,
    dataIndex: 24,
    rect: { x: callbackMarkCenterX - 16.975, y: 290, width: 33.95, height: 28 },
    labelRect,
  });
  const bounds = cartesianLayoutBounds(layout, labelRect);

  assert.ok(
    Math.abs(bounds.centerX - renderedMarkCenterX) <= categorySlotWidth * 0.48,
    `布局回调与真实图形的测量差不得把标签推离类目邻域：${bounds.centerX}/${renderedMarkCenterX}`,
  );
});

test('tail-window labels include measurement safety for ECharts nice value-axis ticks', () => {
  const renderScale = 0.7537;
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['owner'],
      barMeasures: [
        { field: 'target', displayName: '销售目标', unit: '万', decimalPlaces: 2 },
        { field: 'actual', displayName: '实际销售额', unit: '万', decimalPlaces: 2 },
      ],
      lineMeasures: [{ field: 'rate', displayName: '人员销售完成率', unitSuffix: '%', decimalPlaces: 2 }],
    },
    rows: Array.from({ length: 25 }, (_, index) => ({
      owner: `人员${index + 1}`,
      target: 7_000_000 + index * 20_000,
      actual: 6_000_000 + index * 18_000,
      rate: 73.44 + index * 0.28,
    })),
    renderScale,
    renderTokens: tokens,
    size: { width: 758, height: 342 },
  });
  option.animation = false;
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 758, height: 342 });
  try {
    chart.setOption(option);
    const navigator = option.dataZoom[0];
    const visibleCount = Number(navigator.endValue) - Number(navigator.startValue) + 1;
    chart.dispatchAction({
      type: 'dataZoom',
      dataZoomId: navigator.id,
      startValue: 25 - visibleCount,
      endValue: 24,
    });
    const runtimeOption = chart.getOption();
    const categoryModel = chart.getModel().getComponent('xAxis', 0);
    const extent = categoryModel.axis.scale.getExtent();
    const visibleDataRange = {
      start: Math.ceil(Math.min(...extent)),
      end: Math.floor(Math.max(...extent)),
    };
    const metrics = {
      hostX: 0,
      hostY: 0,
      cssWidth: 758,
      cssHeight: 342,
      logicalWidth: 758,
      logicalHeight: 342,
    };
    const geometry = createDashboardFinalVisualQaGeometry();
    const collectTexts = (group) => {
      const texts = [];
      group?.traverse?.((item) => {
        const text = String(item?.style?.text || '').trim();
        if (!text || item.ignore || item.invisible) return;
        texts.push({ text, ...geometry.toEvidenceRect(item, metrics) });
      });
      return texts;
    };
    const axisTexts = [
      collectTexts(chart.getViewOfComponentModel(categoryModel)?.group),
      ...runtimeOption.yAxis.map((_, index) => collectTexts(
        chart.getViewOfComponentModel(chart.getModel().getComponent('yAxis', index))?.group,
      )),
    ].flat();
    const seriesGeometry = chart.getModel().getSeries().map((model, index) => (
      geometry.collectSeriesGeometry(model, metrics, runtimeOption.series[index].type, visibleDataRange, {
        sourceDataCount: runtimeOption.series[index].data.length,
      })
    ));
    const validation = geometry.validateChartGeometry({
      chartType: 'combo',
      width: 758,
      height: 342,
      plotBounds: geometry.resolvePlotBounds(chart, metrics),
      sourceCategoryCount: 25,
      currentVisibleCategoryCount: visibleCount,
      axisTexts,
      seriesGeometry,
    });

    assert.deepEqual(
      validation.issues,
      [],
      `尾端窗口的 nice tick 和数据标签都必须保持在图表边界内：${JSON.stringify(validation.issues)}`,
    );
    assert.deepEqual(
      validation.textOverlapPairs.filter((pair) => (
        new Set([pair.left.layer, pair.right.layer]).has('axis')
        && new Set([pair.left.layer, pair.right.layer]).has('series')
      )),
      [],
      `尾端窗口数据标签必须避开真实 nice tick：${JSON.stringify(validation.textOverlapPairs)}`,
    );
  } finally {
    chart.dispose();
  }
});

test('horizontal navigator rendered handles stay inside the reserved visual band', () => {
  const renderScale = 0.485;
  const size = { width: 598, height: 297 };
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [{ field: 'actual', displayName: '实际值' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
    },
    rows: Array.from({ length: 163 }, (_, index) => ({
      category: `主产品-${index + 1}`,
      actual: 1000 + index * 17,
      rate: 60 + index * 0.1,
    })),
    size,
    renderScale,
    renderTokens: tokens,
  });
  option.animation = false;
  assert.ok(option.dataZoom?.[0], '密集组合图必须输出水平导航器');
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, ...size });
  try {
    chart.setOption(option, true);
    const navigatorModel = chart.getModel().getComponent('dataZoom', 0);
    const navigatorRect = createDashboardFinalVisualQaGeometry().toEvidenceRect(
      chart.getViewOfComponentModel(navigatorModel)?.group,
      {
        hostX: 0,
        hostY: 0,
        cssWidth: size.width * renderScale,
        cssHeight: size.height * renderScale,
        logicalWidth: size.width,
        logicalHeight: size.height,
      },
    );
    const reservedVisualHeight = Number(option.dataZoom[0].height) * renderScale;
    assert.ok(
      navigatorRect.height <= reservedVisualHeight + 1,
      `导航器真实包围盒不得超出予算带：${JSON.stringify({ navigatorRect, reservedVisualHeight, navigator: option.dataZoom[0] })}`,
    );
  } finally {
    chart.dispose();
  }
});

test('compact dual value axes do not collide with first and last visible category labels', () => {
  const size = { width: 750, height: 319 };
  const categories = [
    '捷易美木纹漆',
    '净味墙面漆',
    '厨卫防水漆',
    '外墙耐候漆',
    '液态瓷砖漆',
    ...Array.from({ length: 16 }, (_, index) => `其他品类-${index + 1}`),
  ];
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [{ field: 'sales', displayName: '销售额', unit: 'wan', decimalPlaces: 2 }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%', decimalPlaces: 2 }],
    },
    rows: categories.map((category, index) => ({
      category,
      sales: 10_000 + index * 800,
      rate: 60 + index,
    })),
    renderScale: 0.49,
    renderTokens: tokens,
    size,
  });
  option.animation = false;
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: size.width, height: size.height });
  try {
    chart.setOption(option);
    const geometry = createDashboardFinalVisualQaGeometry();
    const metrics = {
      hostX: 0,
      hostY: 0,
      cssWidth: size.width,
      cssHeight: size.height,
      logicalWidth: size.width,
      logicalHeight: size.height,
    };
    const collectTexts = (model) => {
      const texts = [];
      chart.getViewOfComponentModel(model)?.group?.traverse?.((item) => {
        const text = String(item?.style?.text || '').trim();
        if (!text || item.ignore || item.invisible) return;
        texts.push({ text, ...geometry.toEvidenceRect(item, metrics) });
      });
      return texts;
    };
    const xAxisModel = chart.getModel().getComponent('xAxis', 0);
    const axisTexts = [
      ...collectTexts(xAxisModel),
      ...option.yAxis.flatMap((_, index) => collectTexts(chart.getModel().getComponent('yAxis', index))),
    ];
    const validation = geometry.validateChartGeometry({
      chartType: 'combo',
      width: size.width,
      height: size.height,
      plotBounds: geometry.resolvePlotBounds(chart, metrics),
      sourceCategoryCount: categories.length,
      currentVisibleCategoryCount: Number(option.dataZoom[0].endValue) + 1,
      axisTexts,
      seriesGeometry: [],
    });

    assert.deepEqual(
      validation.textOverlapPairs.filter((pair) => pair.left.layer === 'axis' && pair.right.layer === 'axis'),
      [],
      `紧凑双轴底角不得让类目与最小刻度相交：${JSON.stringify(validation.textOverlapPairs)}`,
    );
  } finally {
    chart.dispose();
  }
});

test('visually compact combo uses the compact legend band after render scaling', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['owner'],
      barMeasures: [
        { field: 'actual', displayName: '销售额' },
        { field: 'target', displayName: '销售目标' },
      ],
      lineMeasures: [{ field: 'rate', displayName: '完成率', metricKind: 'ratio' }],
    },
    rows: Array.from({ length: 84 }, (_, index) => ({
      owner: `人员${index + 1}`,
      actual: 1_000_000 - index * 8_000,
      target: 1_100_000 - index * 8_000,
      rate: 0.8 + index / 1_000,
    })),
    renderScale: 0.4,
    renderTokens: tokens,
    size: { width: 920, height: 390 },
  });

  assert.notEqual(option.legend.show, false);
  assert.equal(option.legend.bottom, 4, '缩放后高度紧凑的组合图必须压缩图例定位，给绘图区留出空间');
  assert.equal(option.dataZoom?.[0]?.type, 'slider', '紧凑组合图仍必须保留类目导航器');
  assert.ok(
    option.grid.bottom * 0.4 <= 68,
    `紧凑组合图的 9px 横轴、两个 4px 间隔、导航器与单行图例必须收在 68px 视觉底部带内：${option.grid.bottom * 0.4}`,
  );
  assert.equal(option.yAxis[0].splitNumber, 3, '紧凑组合图左数值轴必须降低刻度粒度，避免与数据标签相交');
  assert.equal(option.yAxis[1].splitNumber, 3, '紧凑组合图右数值轴必须降低刻度粒度，避免与数据标签相交');
});

function solveDenseLocalLabels(size, categoryCount = 84) {
  const originX = 8;
  const originY = 6;
  const width = size.width - 16;
  const height = size.height - 12;
  const seriesCount = 3;
  const categorySlotWidth = width / categoryCount;
  const solver = createCartesianLabelLayoutSolver({
    width,
    height,
    originX,
    originY,
    categoryCount,
    seriesCount,
    estimatedLabelWidth: 12,
    estimatedLabelHeight: 12,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const placements = [];

  for (let seriesIndex = 0; seriesIndex < seriesCount; seriesIndex += 1) {
    const type = seriesIndex === seriesCount - 1 ? 'line' : 'bar';
    const layoutLabel = solver.layoutForSeries({ seriesIndex, type });
    for (let dataIndex = 0; dataIndex < categoryCount; dataIndex += 1) {
      const markCenterX = originX + 9 + dataIndex * ((width - 18) / (categoryCount - 1));
      const markY = originY + 52 + ((dataIndex * 17 + seriesIndex * 23) % Math.max(1, height - 64));
      const labelRect = { x: markCenterX - 9, y: markY - 12, width: 18, height: 12 };
      const layout = layoutLabel({
        seriesIndex,
        dataIndex,
        rect: { x: markCenterX - 1, y: markY, width: 2, height: Math.max(1, originY + height - markY) },
        labelRect,
      });
      placements.push({ seriesIndex, dataIndex, markCenterX, labelRect, layout });
    }
  }

  return { originX, originY, width, height, categorySlotWidth, placements };
}

function transformedRect(element) {
  const rect = element.getBoundingRect().clone();
  const transform = element.getComputedTransform?.();
  if (transform) rect.applyTransform(transform);
  return rect;
}

function actualTextSpans(textElement) {
  const children = typeof textElement?.childrenRef === 'function'
    ? textElement.childrenRef()
    : textElement?._children;
  return Array.isArray(children)
    ? children.filter((child) => child?.type === 'tspan' && !child.ignore && !child.invisible)
    : [];
}

function unionTransformedRects(elements, fallback) {
  const rects = elements.map(transformedRect);
  if (rects.length === 0) return transformedRect(fallback);
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function paintedLabelSummary(labels) {
  const texts = labels.map((label) => label.paintedText.trim());
  return {
    total: texts.length,
    nonEmpty: texts.filter(Boolean).length,
    unique: new Set(texts.filter(Boolean)).size,
  };
}

function boundaryAwareLabelCenter(markCenterX, labelWidth, plotRect) {
  return Math.max(
    plotRect.x + labelWidth / 2,
    Math.min(plotRect.x + plotRect.width - labelWidth / 2, markCenterX),
  );
}

function cartesianLayoutBounds(layout, fallbackLabelRect = {}) {
  const width = Number(layout.width ?? fallbackLabelRect.width ?? 0);
  const height = Number(layout.height ?? fallbackLabelRect.height ?? 0);
  const centerX = Number.isFinite(layout.x)
    ? Number(layout.x)
    : Number(fallbackLabelRect.x || 0) + width / 2 + Number(layout.dx || 0);
  const centerY = Number.isFinite(layout.y)
    ? Number(layout.y)
    : Number(fallbackLabelRect.y || 0) + height / 2 + Number(layout.dy || 0);
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
    centerX,
    centerY,
  };
}

function systemNavigator(option) {
  const navigators = (option.dataZoom || []).filter((item) => item?.id === 'dashboard-category-navigator');
  assert.equal(navigators.length, 1, '密集笛卡尔图必须且只能有一个系统类目导航轴');
  return navigators[0];
}

function navigatorVisibleCount(option) {
  const navigator = systemNavigator(option);
  const visibleCount = Number(navigator.endValue) - Number(navigator.startValue) + 1;
  assert.equal(Number.isInteger(visibleCount) && visibleCount >= 1, true, '导航窗口必须包含至少一个完整类目');
  return visibleCount;
}

function overlappingLabelPairs(labels) {
  const pairs = [];
  for (let leftIndex = 0; leftIndex < labels.length; leftIndex += 1) {
    const left = labels[leftIndex];
    for (let rightIndex = leftIndex + 1; rightIndex < labels.length; rightIndex += 1) {
      const right = labels[rightIndex];
      const overlapWidth = Math.min(
        left.labelRect.x + left.labelRect.width,
        right.labelRect.x + right.labelRect.width,
      ) - Math.max(left.labelRect.x, right.labelRect.x);
      const overlapHeight = Math.min(
        left.labelRect.y + left.labelRect.height,
        right.labelRect.y + right.labelRect.height,
      ) - Math.max(left.labelRect.y, right.labelRect.y);
      if (overlapWidth > 0.5 && overlapHeight > 0.5) {
        pairs.push({
          left: [left.seriesIndex, left.dataIndex],
          right: [right.seriesIndex, right.dataIndex],
          overlapWidth,
          overlapHeight,
        });
      }
    }
  }
  return pairs;
}

function collectComponentTexts(chart, mainType, componentIndex = 0) {
  const model = chart.getModel().getComponent(mainType, componentIndex);
  const view = model ? chart.getViewOfComponentModel(model) : null;
  const textElements = new Set();
  const texts = [];
  view?.group?.traverse?.((element) => {
    const textElement = element?.type === 'text' ? element : element?.getTextContent?.();
    if (!textElement || textElements.has(textElement)) return;
    textElements.add(textElement);
    const spans = actualTextSpans(textElement).map((tspan) => ({
      text: String(tspan.style?.text ?? ''),
      rect: transformedRect(tspan),
    }));
    if (spans.length > 0) {
      texts.push({
        sourceText: String(textElement.style?.text ?? ''),
        paintedText: spans.map((span) => span.text).join('\n'),
        rect: unionTransformedRects(actualTextSpans(textElement), textElement),
        spans,
      });
    }
  });
  return texts;
}

function rectIntersection(left, right) {
  return {
    width: Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x),
    height: Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y),
  };
}

function rectInsideCanvas(rect, size, tolerance = 0.5) {
  return rect.x >= -tolerance
    && rect.y >= -tolerance
    && rect.x + rect.width <= size.width + tolerance
    && rect.y + rect.height <= size.height + tolerance;
}

function overlappingRects(items) {
  const overlaps = [];
  for (let leftIndex = 0; leftIndex < items.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < items.length; rightIndex += 1) {
      const intersection = rectIntersection(items[leftIndex].rect, items[rightIndex].rect);
      if (intersection.width > 0.5 && intersection.height > 0.5) {
        overlaps.push({ leftIndex, rightIndex, ...intersection });
      }
    }
  }
  return overlaps;
}

function collectComponentRect(chart, mainType, componentIndex = 0) {
  const model = chart.getModel().getComponent(mainType, componentIndex);
  const view = model ? chart.getViewOfComponentModel(model) : null;
  return view?.group ? transformedRect(view.group) : null;
}

function collectActualCartesianLabels(option, size, dataZoomRange) {
  option.animation = false;
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: size.width, height: size.height });
  try {
    chart.setOption(option);
    if (dataZoomRange) {
      chart.dispatchAction({
        type: 'dataZoom',
        dataZoomId: option.dataZoom?.[0]?.id,
        startValue: dataZoomRange.startValue,
        endValue: dataZoomRange.endValue,
      });
    }
    const seriesModels = chart.getModel().getSeries();
    const plotRect = chart.getModel().getComponent('grid', 0)?.coordinateSystem?.getRect?.();
    assert.ok(plotRect, '真实 ECharts 必须暴露 grid 坐标系边界');
    const labels = [];
    const marks = [];
    seriesModels.forEach((model, seriesIndex) => {
      const data = model.getData();
      for (let renderIndex = 0; renderIndex < data.count(); renderIndex += 1) {
        const dataIndex = data.getRawIndex(renderIndex);
        const host = data.getItemGraphicEl(renderIndex);
        if (host) {
          marks.push({ seriesIndex, dataIndex, renderIndex, markRect: transformedRect(host) });
        }
        let labelHost = host?.getTextContent?.() ? host : null;
        host?.traverse?.((child) => {
          if (!labelHost && child?.getTextContent?.()) labelHost = child;
        });
        const textElement = labelHost?.getTextContent?.();
        const sourceText = String(textElement?.style?.text ?? '');
        if (!textElement || !sourceText) continue;
        const tspans = actualTextSpans(textElement);
        const paintedText = tspans.map((item) => String(item.style?.text ?? '')).join('\n');
        const labelRect = unionTransformedRects(tspans, textElement);
        const markRect = transformedRect(labelHost);
        labels.push({
          seriesIndex,
          dataIndex,
          renderIndex,
          text: paintedText,
          sourceText,
          paintedText,
          tspanCount: tspans.length,
          fontSize: Number(tspans[0]?.style?.fontSize)
            || Number(String(tspans[0]?.style?.font || '').match(/([\d.]+)px/)?.[1])
            || Number(textElement.style?.fontSize)
            || Number(String(textElement.style?.font || '').match(/([\d.]+)px/)?.[1]),
          style: { ...textElement.style },
          labelRect,
          markRect,
        });
      }
    });
    const categoryTexts = collectComponentTexts(chart, 'yAxis', 0);
    return {
      plotRect: { x: plotRect.x, y: plotRect.y, width: plotRect.width, height: plotRect.height },
      labels,
      marks,
      categoryTexts,
      categoryTextSpans: categoryTexts.flatMap((text) => text.spans),
      valueAxisRect: collectComponentRect(chart, 'xAxis', 0),
      navigatorRect: option.dataZoom?.length ? collectComponentRect(chart, 'dataZoom', 0) : null,
    };
  } finally {
    chart.dispose();
  }
}

function denseComboOption(categoryCount, size) {
  const denseRows = Array.from({ length: categoryCount }, (_, index) => ({
    category: `类目-${index + 1}`,
    actual: index === 0 ? 0 : 1000 + index * 17,
    target: 1200 + index * 13,
    rate: 0.45 + (index % 53) / 100,
  }));
  return buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额' },
        { field: 'target', displayName: '目标销售额' },
      ],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
    },
    rows: denseRows,
    renderTokens: tokens,
    size,
  });
}

const denseNavigatorEvidence = [];

test('240x170 dual-axis combo keeps navigator, first window, and tail window outside each other', () => {
  const size = { width: 240, height: 170 };
  const option = denseComboOption(18, size);
  const navigator = systemNavigator(option);
  const visibleCount = navigatorVisibleCount(option);
  const safePlot = {
    left: Number(option.grid.left),
    top: Number(option.grid.top),
    right: size.width - Number(option.grid.right),
    bottom: size.height - Number(option.grid.bottom),
  };
  const navigatorTop = size.height - Number(navigator.bottom) - Number(navigator.height);

  assert.equal(option.yAxis[0].axisLabel.inside, false, '左数值轴文字不得侵入绘图区');
  assert.equal(option.yAxis[1].axisLabel.inside, false, '右数值轴文字不得侵入绘图区');
  assert.equal(Number(option.grid.left) > 10 && Number(option.grid.right) > 10, true);
  assert.equal(navigatorTop >= safePlot.bottom, true, 'navigator option 不得与 safePlot 相交');
  assert.equal(option.xAxis.data.length, 18, '类目轴必须保留源数据全集');
  assert.equal(option.series.every((series) => series.data.length === 18), true, '每个系列必须保留源数据全集');

  for (const range of [
    { startValue: 0, endValue: visibleCount - 1, description: '首窗' },
    { startValue: 18 - visibleCount, endValue: 17, description: '尾窗' },
  ]) {
    const evidence = collectActualCartesianLabels(option, size, range);
    assert.equal(evidence.labels.length, visibleCount * 3, `${range.description}必须绘制当前窗口的全部系列标签`);
    evidence.labels.forEach((label) => {
      assert.equal(label.labelRect.x >= evidence.plotRect.x - 0.5, true, `${range.description} ${label.dataIndex} 左越界`);
      assert.equal(label.labelRect.y >= evidence.plotRect.y - 0.5, true, `${range.description} ${label.dataIndex} 上越界`);
      assert.equal(
        label.labelRect.x + label.labelRect.width <= evidence.plotRect.x + evidence.plotRect.width + 0.5,
        true,
        `${range.description} ${label.dataIndex} 右越界`,
      );
      assert.equal(
        label.labelRect.y + label.labelRect.height <= evidence.plotRect.y + evidence.plotRect.height + 0.5,
        true,
        `${range.description} ${label.dataIndex} 下越界`,
      );
    });
  }
});

test('real SVG keeps every visible 84/163 combo label complete, locally bound, and non-overlapping', () => {
  for (const categoryCount of [84, 163]) {
    for (const size of [{ width: 220, height: 160 }, { width: 720, height: 360 }]) {
      const option = denseComboOption(categoryCount, size);
      const visibleCount = navigatorVisibleCount(option);
      assert.equal(option.xAxis.data.length, categoryCount, `${categoryCount} 类目轴必须保留全集`);
      assert.equal(option.series.every((series) => series.data.length === categoryCount), true, `${categoryCount} 系列必须保留全集`);
      assert.equal(option.dataZoom[0].startValue, 0);
      assert.equal(option.dataZoom[0].endValue, visibleCount - 1);
      const evidence = collectActualCartesianLabels(option, size);
      const categorySlotWidth = evidence.plotRect.width / visibleCount;
      assert.equal(evidence.labels.length, visibleCount * 3, `${categoryCount} 类目当前窗口必须渲染三系列全部标签`);
      for (let seriesIndex = 0; seriesIndex < 3; seriesIndex += 1) {
        const seriesLabels = evidence.labels.filter((label) => label.seriesIndex === seriesIndex);
        const summary = paintedLabelSummary(seriesLabels);
        assert.equal(summary.total, visibleCount, `${categoryCount} 类目系列 ${seriesIndex} 当前窗口 tspan 总数错误`);
        assert.equal(summary.nonEmpty, visibleCount, `${categoryCount} 类目系列 ${seriesIndex} 实际 tspan 不得为空: ${JSON.stringify(summary)}`);
        assert.equal(
          seriesLabels.every((label) => label.paintedText === label.sourceText),
          true,
          `${categoryCount} 类目系列 ${seriesIndex} 每个实际 tspan 必须保留格式化原值`,
        );
      }
      for (const boundaryIndex of [0, visibleCount - 1]) {
        assert.equal(
          evidence.labels.filter((label) => label.dataIndex === boundaryIndex).every((label) => label.paintedText.trim()),
          true,
          `${categoryCount} 类目当前窗口首尾边界的实际 tspan 不得为空`,
        );
      }
      evidence.labels.forEach((label) => {
        const labelCenterX = label.labelRect.x + label.labelRect.width / 2;
        const markCenterX = label.markRect.x + label.markRect.width / 2;
        const expectedCenterX = boundaryAwareLabelCenter(markCenterX, label.labelRect.width, evidence.plotRect);
        assert.notEqual(label.paintedText.trim(), '', `${label.seriesIndex}:${label.dataIndex} 实际 tspan 标签身份必须非空`);
        assert.equal(
          label.paintedText,
          label.sourceText,
          `${categoryCount} 类目 ${label.seriesIndex}:${label.dataIndex} 必须绘制完整格式化原值，禁止编号或缩写`,
        );
        assert.equal(label.fontSize >= 9, true, `${label.seriesIndex}:${label.dataIndex} 字号不得低于 9px`);
        assert.equal(label.labelRect.x >= evidence.plotRect.x - 0.5, true, `${label.seriesIndex}:${label.dataIndex} 左越界`);
        assert.equal(label.labelRect.y >= evidence.plotRect.y - 0.5, true, `${label.seriesIndex}:${label.dataIndex} 上越界`);
        assert.equal(label.labelRect.x + label.labelRect.width <= evidence.plotRect.x + evidence.plotRect.width + 0.5, true, `${label.seriesIndex}:${label.dataIndex} 右越界`);
        assert.equal(label.labelRect.y + label.labelRect.height <= evidence.plotRect.y + evidence.plotRect.height + 0.5, true, `${label.seriesIndex}:${label.dataIndex} 下越界`);
        assert.equal(
          Math.abs(labelCenterX - expectedCenterX) <= categorySlotWidth * 0.48 + 0.05,
          true,
          `${label.seriesIndex}:${label.dataIndex} 脱离类目: label=${JSON.stringify(label.labelRect)} mark=${JSON.stringify(label.markRect)} slot=${categorySlotWidth} style=${JSON.stringify(label.style)}`,
        );
      });
      const overlaps = overlappingLabelPairs(evidence.labels);
      assert.equal(overlaps.length, 0, `${categoryCount} 类目当前窗口数据标签不得相交: ${JSON.stringify({ size, visibleCount, plotRect: evidence.plotRect, overlaps })}`);
      denseNavigatorEvidence.push({
        chartType: 'combo',
        categoryCount,
        size,
        visibleCount,
        actualLabelCount: evidence.labels.length,
        overlapCount: overlaps.length,
      });
    }
  }
});

test('minimum 100x100 dense combo keeps a one-category navigator from first through tail', () => {
  const size = { width: 100, height: 100 };
  const initialOption = denseComboOption(163, size);
  assert.equal(initialOption.legend.show, false, '极小图必须优先保留数据与导航空间，隐藏次要图例');
  const visibleCount = navigatorVisibleCount(initialOption);
  assert.equal(visibleCount, 1, '物理空间只够一个类目时必须保留单类目导航窗口');
  assert.equal(initialOption.xAxis.data.length, 163, '极小图类目轴仍必须保留全集');
  assert.equal(initialOption.series.every((series) => series.data.length === 163), true, '极小图系列仍必须保留全集');

  const initial = collectActualCartesianLabels(initialOption, size);
  assert.equal(initial.labels.length, 3, '首窗必须渲染当前类目的三系列完整标签');
  assert.deepEqual(new Set(initial.labels.map((label) => label.dataIndex)), new Set([0]));
  const initialOverlaps = overlappingLabelPairs(initial.labels);
  assert.equal(initialOverlaps.length, 0, `首窗三系列标签不得相交: ${JSON.stringify({ plot: initial.plotRect, labels: initial.labels, overlaps: initialOverlaps })}`);

  const tailOption = denseComboOption(163, size);
  const tail = collectActualCartesianLabels(tailOption, size, { startValue: 162, endValue: 162 });
  assert.equal(tail.labels.length, 3, '尾窗必须渲染当前类目的三系列完整标签');
  assert.deepEqual(new Set(tail.labels.map((label) => label.dataIndex)), new Set([162]));
  const tailOverlaps = overlappingLabelPairs(tail.labels);
  assert.equal(tailOverlaps.length, 0, `尾窗三系列标签不得相交: ${JSON.stringify({ plot: tail.plotRect, labels: tail.labels, overlaps: tailOverlaps })}`);
  assert.equal(tailOption.xAxis.data.length, 163, '拖到尾端后类目源数组不得改变');
  assert.equal(tailOption.series.every((series) => series.data.length === 163), true, '拖到尾端后系列源数组不得改变');
});

test('real SVG restores dense combo label fonts when the viewport expands', () => {
  const compactOption = denseComboOption(84, { width: 220, height: 160 });
  const expandedOption = denseComboOption(84, { width: 720, height: 360 });
  const compactVisibleCount = navigatorVisibleCount(compactOption);
  const expandedVisibleCount = navigatorVisibleCount(expandedOption);
  const compact = collectActualCartesianLabels(compactOption, { width: 220, height: 160 });
  const expanded = collectActualCartesianLabels(expandedOption, { width: 720, height: 360 });
  assert.equal(compact.labels.length, compactVisibleCount * 3);
  assert.equal(expanded.labels.length, expandedVisibleCount * 3);
  assert.equal(expandedVisibleCount >= compactVisibleCount, true, '放大后可见类目数不得减少');
  assert.equal(
    Math.min(...expanded.labels.map((label) => label.fontSize)) >= Math.min(...compact.labels.map((label) => label.fontSize)),
    true,
    '放大后数据标签字号不得降低',
  );
  assert.equal(
    expanded.labels.every((label) => label.paintedText === label.sourceText),
    true,
    '宽松视口必须持续绘制完整格式化原值',
  );
  assert.equal(overlappingLabelPairs(compact.labels).length, 0);
  assert.equal(overlappingLabelPairs(expanded.labels).length, 0);
});

test('dense labels preserve the 9px visual floor when the dashboard canvas is scaled', () => {
  const renderScale = 0.63;
  const denseRows = Array.from({ length: 163 }, (_, index) => ({
    category: `类目-${index + 1}`,
    actual: index === 0 ? 0 : 1000 + index * 17,
    target: 1200 + index * 13,
    rate: 0.45 + (index % 53) / 100,
  }));
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额' },
        { field: 'target', displayName: '目标销售额' },
      ],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
    },
    rows: denseRows,
    renderTokens: tokens,
    renderScale,
    size: { width: 560, height: 360 },
  });
  option.series.forEach((series, seriesIndex) => {
    const layout = series.labelLayout({
      seriesIndex,
      dataIndex: 81,
      rect: { x: 280, y: 220, width: 3, height: 20 },
      labelRect: { x: 270, y: 210, width: 28, height: 10 },
    });
    assert.equal(
      layout.fontSize * renderScale >= 9,
      true,
      `系列 ${seriesIndex} 缩放后的视觉字号不得低于 9px`,
    );
  });
});

test('dense SVG labels are deterministic across repeated renders', () => {
  const size = { width: 220, height: 160 };
  const first = collectActualCartesianLabels(denseComboOption(163, size), size);
  const second = collectActualCartesianLabels(denseComboOption(163, size), size);
  assert.deepEqual(
    second.labels.map((label) => [label.seriesIndex, label.dataIndex, label.paintedText]),
    first.labels.map((label) => [label.seriesIndex, label.dataIndex, label.paintedText]),
  );
});

function horizontalPositionEvidence(labelPosition) {
  const size = { width: 520, height: 240 };
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '销售额' }],
      labelPosition,
    },
    rows: [
      { category: '短条', value: 35 },
      { category: '长条', value: 100 },
    ],
    renderTokens: tokens,
    size,
  });
  const evidence = collectActualCartesianLabels(option, size);
  const labels = evidence.labels.slice().sort((left, right) => left.dataIndex - right.dataIndex);
  assert.equal(labels.length, 2, `${labelPosition} 必须渲染两个完整数据标签`);
  assert.equal(labels.every((label) => label.paintedText === label.sourceText), true);
  return { ...evidence, labels };
}

function horizontalGeometry(label) {
  return {
    dataIndex: label.dataIndex,
    label: label.labelRect,
    bar: label.markRect,
  };
}

test('real SVG auto horizontal labels place a short bar outside and a long bar inside', () => {
  const { labels, plotRect } = horizontalPositionEvidence('auto');
  const [shortLabel, longLabel] = labels;
  const shortBarRight = shortLabel.markRect.x + shortLabel.markRect.width;
  const longBarRight = longLabel.markRect.x + longLabel.markRect.width;
  assert.equal(
    shortLabel.labelRect.x >= shortBarRight + 0.5,
    true,
    `auto 短条标签必须实际位于末端外侧: ${JSON.stringify(horizontalGeometry(shortLabel))}`,
  );
  assert.equal(
    longLabel.labelRect.x >= longLabel.markRect.x - 0.5
      && longLabel.labelRect.x + longLabel.labelRect.width <= longBarRight + 0.5,
    true,
    `auto 长条标签必须实际位于条内: ${JSON.stringify(horizontalGeometry(longLabel))}`,
  );
  for (const label of labels) {
    assert.equal(label.labelRect.x >= plotRect.x - 0.5, true);
    assert.equal(label.labelRect.y >= plotRect.y - 0.5, true);
    assert.equal(label.labelRect.x + label.labelRect.width <= plotRect.x + plotRect.width + 0.5, true);
    assert.equal(label.labelRect.y + label.labelRect.height <= plotRect.y + plotRect.height + 0.5, true);
  }
});

test('real SVG resolves mixed positive negative and zero horizontal labels per datum across series', () => {
  const size = { width: 620, height: 360 };
  const rows = [
    { category: '正短条', actual: 12, target: 18 },
    { category: '正长条', actual: 100, target: 88 },
    { category: '负短条', actual: -12, target: -18 },
    { category: '负长条', actual: -100, target: -88 },
    { category: '零值', actual: 0, target: 0 },
  ];
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [
        { field: 'actual', displayName: '实际值' },
        { field: 'target', displayName: '目标值' },
      ],
      labelPosition: 'auto',
    },
    rows,
    renderTokens: tokens,
    size,
  });
  const evidence = collectActualCartesianLabels(option, size);
  assert.equal(evidence.labels.length, rows.length * 2, '两个 series 的正负零数据标签都必须实际绘制');
  const placementsBySeries = new Map();
  for (const label of evidence.labels) {
    const plotRight = evidence.plotRect.x + evidence.plotRect.width;
    const plotBottom = evidence.plotRect.y + evidence.plotRect.height;
    assert.equal(label.labelRect.x >= evidence.plotRect.x - 0.5, true, JSON.stringify(horizontalGeometry(label)));
    assert.equal(label.labelRect.y >= evidence.plotRect.y - 0.5, true, JSON.stringify(horizontalGeometry(label)));
    assert.equal(label.labelRect.x + label.labelRect.width <= plotRight + 0.5, true, JSON.stringify(horizontalGeometry(label)));
    assert.equal(label.labelRect.y + label.labelRect.height <= plotBottom + 0.5, true, JSON.stringify(horizontalGeometry(label)));
    const barLeft = label.markRect.x;
    const barRight = label.markRect.x + label.markRect.width;
    const labelLeft = label.labelRect.x;
    const labelRight = label.labelRect.x + label.labelRect.width;
    const inside = labelLeft >= barLeft - 0.5 && labelRight <= barRight + 0.5;
    const outside = label.dataIndex === 2
      ? labelRight <= barLeft - 0.5
      : label.dataIndex === 0 || label.dataIndex === 4
        ? labelLeft >= barRight + 0.5
        : false;
    const placements = placementsBySeries.get(label.seriesIndex) || new Set();
    if (inside) placements.add('inside');
    if (outside) placements.add('outside');
    placementsBySeries.set(label.seriesIndex, placements);
  }
  for (const [seriesIndex, placements] of placementsBySeries) {
    assert.equal(placements.has('outside'), true, `series ${seriesIndex} 至少一个 datum 必须位于条外`);
    assert.equal(placements.has('inside'), true, `series ${seriesIndex} 至少一个 datum 必须位于条内`);
  }
});

function compactInlineMultiSeriesOption(labelPosition) {
  const measures = Array.from({ length: 5 }, (_, seriesIndex) => ({
    field: `value${seriesIndex + 1}`,
    displayName: `销售额${seriesIndex + 1}`,
    decimalPlaces: 2,
    unitSuffix: '万',
  }));
  const rows = Array.from({ length: 21 }, (_, dataIndex) => ({
    category: `类目-${dataIndex + 1}`,
    ...Object.fromEntries(measures.map((measure, seriesIndex) => [
      measure.field,
      70 + seriesIndex * 6 + dataIndex % 3,
    ])),
  }));
  return {
    rows,
    option: buildAxisChartOption({
      config: {
        chartType: 'horizontalBar',
        xField: ['category'],
        yFields: measures,
        labelPosition,
      },
      rows,
      renderTokens: tokens,
      size: { width: 100, height: 100 },
    }),
  };
}

test('100x100 five-series auto and inside labels use capacity-driven non-overlapping slots', () => {
  const size = { width: 100, height: 100 };
  const failures = [];
  for (const labelPosition of ['auto', 'inside']) {
    const { rows, option } = compactInlineMultiSeriesOption(labelPosition);
    const visibleCount = navigatorVisibleCount(option);
    const starts = [0, Math.floor((rows.length - visibleCount) / 2), rows.length - visibleCount];
    assert.equal(option.yAxis.data.length, rows.length, `${labelPosition} 必须保留完整类目源数组`);
    assert.equal(option.series.length, 5, `${labelPosition} 必须保留全部五个系列`);
    assert.equal(option.series.every((series) => series.data.length === rows.length), true);

    for (const startValue of starts) {
      const endValue = startValue + visibleCount - 1;
      const evidence = collectActualCartesianLabels(option, size, { startValue, endValue });
      const expectedIndexes = new Set(
        Array.from({ length: visibleCount }, (_, offset) => startValue + offset),
      );
      const labels = evidence.labels.filter((label) => expectedIndexes.has(label.dataIndex));
      if (labels.length !== visibleCount * option.series.length) {
        failures.push({ type: 'missing-label', labelPosition, startValue, endValue, count: labels.length });
      }
      labels.forEach((label) => {
        if (label.paintedText.replaceAll('\n', '') !== label.sourceText) {
          failures.push({ type: 'incomplete-label', labelPosition, startValue, label });
        }
        if (!rectInsideCanvas(label.labelRect, size) || label.fontSize < 9) {
          failures.push({ type: 'invalid-label-bounds', labelPosition, startValue, label });
        }
        const sliderIntersection = rectIntersection(label.labelRect, evidence.navigatorRect);
        if (sliderIntersection.width > 0.5 && sliderIntersection.height > 0.5) {
          failures.push({ type: 'label-overlaps-slider', labelPosition, startValue, label, sliderIntersection });
        }
      });
      const overlaps = overlappingLabelPairs(labels);
      if (overlaps.length > 0) {
        failures.push({ type: 'label-overlap', labelPosition, startValue, endValue, overlaps });
      }
    }
  }
  assert.deepEqual(failures, [], 'auto/inside 必须按多系列标签块高度降低窗口容量');
});

test('real SVG preserves explicit inside placement for every horizontal bar datum', () => {
  const { labels } = horizontalPositionEvidence('inside');
  labels.forEach((label) => {
    const barRight = label.markRect.x + label.markRect.width;
    assert.equal(
      label.labelRect.x >= label.markRect.x - 0.5
        && label.labelRect.x + label.labelRect.width <= barRight + 0.5,
      true,
      `显式 inside 标签必须实际位于条内: ${JSON.stringify(horizontalGeometry(label))}`,
    );
  });
});

test('real SVG preserves explicit right placement for every horizontal bar datum', () => {
  const { labels } = horizontalPositionEvidence('right');
  labels.forEach((label) => {
    const barRight = label.markRect.x + label.markRect.width;
    assert.equal(
      label.labelRect.x >= barRight + 0.5,
      true,
      `显式 right 标签必须实际位于条形末端外侧: ${JSON.stringify(horizontalGeometry(label))}`,
    );
  });
});

test('400x240 explicit right horizontal labels reserve a complete SVG text band', () => {
  const size = { width: 400, height: 240 };
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '销售额', decimalPlaces: 2, unitSuffix: '万元' }],
      labelPosition: 'right',
    },
    rows: [
      { category: '负值', value: -50 },
      { category: '零值', value: 0 },
      { category: '正值', value: 100 },
    ],
    renderTokens: tokens,
    size,
  });
  const evidence = collectActualCartesianLabels(option, size);
  const labels = evidence.labels.slice().sort((left, right) => left.dataIndex - right.dataIndex);
  const plotRight = evidence.plotRect.x + evidence.plotRect.width;
  assert.equal(option.dataZoom, undefined, '400x240 容量充足时不得生成类目导航器');
  assert.equal(labels.length, 3, '正值、负值与零值必须各渲染一个完整标签');
  assert.equal(labels.every((label) => label.paintedText === label.sourceText), true);
  assert.equal(labels.every((label) => label.sourceText.includes('万元')), true, '真实标签必须保留完整格式化单位');
  labels.forEach((label) => {
    const barRight = label.markRect.x + label.markRect.width;
    const labelRight = label.labelRect.x + label.labelRect.width;
    assert.equal(
      label.labelRect.x >= barRight + 0.5,
      true,
      `显式 right 标签必须位于各自条形右侧: ${JSON.stringify(horizontalGeometry(label))}`,
    );
    assert.equal(
      labelRight <= size.width + 0.5,
      true,
      `显式 right 完整文本不得越出画布: ${JSON.stringify(horizontalGeometry(label))}`,
    );
  });
  const maximumBarLabel = labels[2];
  assert.equal(
    maximumBarLabel.labelRect.x + maximumBarLabel.labelRect.width > plotRight + 0.5,
    true,
    '最大条完整标签必须使用 viewport 分配的右侧安全带',
  );
  assert.equal(
    size.width - plotRight >= maximumBarLabel.labelRect.width + option.series[0].label.distance,
    true,
    '右侧安全带必须覆盖完整标签宽度与 label distance',
  );
});

test('100x100 explicit right horizontal labels keep category identity separate from the vertical slider', () => {
  const size = { width: 100, height: 100 };
  const rows = Array.from({ length: 21 }, (_, index) => ({
    category: `超长类目名称-${index + 1}`,
    value: 99999999,
  }));
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '销售额', decimalPlaces: 2, unitSuffix: '万元' }],
      labelPosition: 'right',
    },
    rows,
    renderTokens: tokens,
    size,
  });
  const navigator = systemNavigator(option);

  assert.equal(option.yAxis.data.length, rows.length, '类目轴必须保留全部源类目');
  assert.equal(option.series.length, 1, '显式 right 修复不得删除源系列');
  assert.equal(option.series[0].data.length, rows.length, '系列必须保留全部源值');
  assert.equal(navigator.orient, 'vertical', '横条图必须保留 vertical slider');
  assert.equal(
    Number(navigator.endValue) - Number(navigator.startValue) + 1,
    1,
    'right 标签必须换行时，micro 横条图应把当前窗口降为一个完整可读类目',
  );

  const layoutFailures = [];
  for (const range of [
    { startValue: 0, endValue: 0, expectedIndex: 0 },
    { startValue: rows.length - 1, endValue: rows.length - 1, expectedIndex: rows.length - 1 },
  ]) {
    const evidence = collectActualCartesianLabels(option, size, range);
    const dataLabel = evidence.labels.find((label) => label.dataIndex === range.expectedIndex);
    const visibleCategorySpans = evidence.categoryTextSpans.filter((span) => (
      span.rect.x + span.rect.width > 0.5
      && span.rect.x < size.width - 0.5
      && span.rect.y + span.rect.height > 0.5
      && span.rect.y < size.height - 0.5
    ));
    assert.equal(
      evidence.plotRect.width > 0 && evidence.plotRect.height > 0,
      true,
      `首尾窗口都必须保留非空 plot: ${JSON.stringify({ range, grid: option.grid, plotRect: evidence.plotRect })}`,
    );
    assert.ok(evidence.navigatorRect, '真实 ECharts SSR 必须绘制 vertical slider');
    assert.ok(dataLabel, `窗口必须渲染当前源数据标签: ${JSON.stringify(range)}`);
    assert.equal(dataLabel.sourceText, '99,999,999.00万元', '当前格式化值必须保持完整');
    assert.equal(dataLabel.paintedText.replaceAll('\n', ''), dataLabel.sourceText, 'micro 换行不得丢失格式化值文字');
    const categoryText = evidence.categoryTextSpans.map((span) => span.text).join('');
    assert.equal(categoryText, rows[range.expectedIndex].category, '当前类目身份文字必须保持完整');
    const categorySpansInsideCanvas = evidence.categoryTextSpans.every((span) => (
      span.rect.x >= -0.5
      && span.rect.x + span.rect.width <= size.width + 0.5
      && span.rect.y >= -0.5
      && span.rect.y + span.rect.height <= size.height + 0.5
    ));
    if (visibleCategorySpans.length === 0 || !categorySpansInsideCanvas) {
      layoutFailures.push({
        type: 'category-outside-svg',
        range,
        grid: option.grid,
        spans: evidence.categoryTextSpans,
      });
    }
    if (
      dataLabel.labelRect.x < -0.5
      || dataLabel.labelRect.x + dataLabel.labelRect.width > size.width + 0.5
      || dataLabel.labelRect.y < -0.5
      || dataLabel.labelRect.y + dataLabel.labelRect.height > size.height + 0.5
    ) {
      layoutFailures.push({
        type: 'data-label-outside-svg',
        range,
        grid: option.grid,
        labelRect: dataLabel.labelRect,
      });
    }
    const horizontalOverlap = Math.min(
      dataLabel.labelRect.x + dataLabel.labelRect.width,
      evidence.navigatorRect.x + evidence.navigatorRect.width,
    ) - Math.max(dataLabel.labelRect.x, evidence.navigatorRect.x);
    const verticalOverlap = Math.min(
      dataLabel.labelRect.y + dataLabel.labelRect.height,
      evidence.navigatorRect.y + evidence.navigatorRect.height,
    ) - Math.max(dataLabel.labelRect.y, evidence.navigatorRect.y);
    if (horizontalOverlap > 0.5 && verticalOverlap > 0.5) {
      layoutFailures.push({
        type: 'data-label-overlaps-slider',
        range,
        grid: option.grid,
        labelRect: dataLabel.labelRect,
        navigatorRect: evidence.navigatorRect,
        horizontalOverlap,
        verticalOverlap,
      });
    }
  }
  assert.deepEqual(layoutFailures, [], '类目身份与 right 数据标签必须分别位于 slider 外部的独立可读区域');
});

test('minimum readable multi-series right labels give every series a complete non-overlapping lane', () => {
  const size = { width: 180, height: 160 };
  const failures = [];
  for (const seriesCount of [2, 3]) {
    const measures = Array.from({ length: seriesCount }, (_, seriesIndex) => ({
      field: `value${seriesIndex + 1}`,
      displayName: `销售额${seriesIndex + 1}`,
      decimalPlaces: 2,
      unitSuffix: '万元',
    }));
    const rows = Array.from({ length: 21 }, (_, dataIndex) => ({
      category: `类目-${dataIndex + 1}`,
      ...Object.fromEntries(measures.map((measure, seriesIndex) => [
        measure.field,
        99999999 - seriesIndex * 1111111,
      ])),
    }));
    const option = buildAxisChartOption({
      config: {
        chartType: 'horizontalBar',
        xField: ['category'],
        yFields: measures,
        labelPosition: 'right',
      },
      rows,
      renderTokens: tokens,
      size,
    });
    const navigator = systemNavigator(option);
    assert.equal(option.yAxis.data.length, rows.length, `${seriesCount} 系列类目源数组必须完整`);
    assert.equal(option.series.length, seriesCount, `${seriesCount} 个源系列必须全部保留`);
    assert.equal(option.series.every((series) => series.data.length === rows.length), true, '每个系列源数组必须完整');
    assert.equal(navigator.orient, 'vertical');

    for (const expectedIndex of [0, Math.floor(rows.length / 2), rows.length - 1]) {
      const range = { startValue: expectedIndex, endValue: expectedIndex };
      const evidence = collectActualCartesianLabels(option, size, range);
      const labels = evidence.labels.filter((label) => label.dataIndex === expectedIndex);
      assert.equal(labels.length, seriesCount, `${seriesCount} 系列窗口 ${expectedIndex} 必须绘制全部标签: ${JSON.stringify({ grid: option.grid, navigator, shows: option.series.map((series) => series.label.show), summary: option.__dashboardAccessibleSummary })}`);
      labels.forEach((label) => {
        if (label.paintedText.replaceAll('\n', '') !== label.sourceText) {
          failures.push({ type: 'incomplete-series-label', seriesCount, expectedIndex, label });
        }
        if (!rectInsideCanvas(label.labelRect, size)) {
          failures.push({ type: 'series-label-outside-svg', seriesCount, expectedIndex, labelRect: label.labelRect });
        }
        if (label.fontSize < 9) {
          failures.push({ type: 'series-label-below-readable-floor', seriesCount, expectedIndex, fontSize: label.fontSize });
        }
        const barRight = label.markRect.x + label.markRect.width;
        if (label.labelRect.x < barRight + 0.5) {
          failures.push({ type: 'series-label-not-right', seriesCount, expectedIndex, labelRect: label.labelRect, markRect: label.markRect });
        }
        const sliderIntersection = rectIntersection(label.labelRect, evidence.navigatorRect);
        if (sliderIntersection.width > 0.5 && sliderIntersection.height > 0.5) {
          failures.push({ type: 'series-label-overlaps-slider', seriesCount, expectedIndex, labelRect: label.labelRect, navigatorRect: evidence.navigatorRect, sliderIntersection });
        }
      });
      const overlaps = overlappingLabelPairs(labels);
      if (overlaps.length > 0) {
        failures.push({
          type: 'series-lanes-overlap',
          seriesCount,
          expectedIndex,
          plotRect: evidence.plotRect,
          labels: labels.map((label) => ({
            seriesIndex: label.seriesIndex,
            dataIndex: label.dataIndex,
            fontSize: label.fontSize,
            labelRect: label.labelRect,
            markRect: label.markRect,
          })),
          overlaps,
        });
      }
    }
  }
  assert.deepEqual(failures, [], '显式 right 多系列标签必须保留完整外部语义并使用互不相交的确定性 lanes');
});

test('180x160 right labels use measured Song typeface widths for a wide ASCII suffix', () => {
  const size = { width: 180, height: 160 };
  const wideSuffixTokens = structuredClone(tokens);
  wideSuffixTokens.chart.label.fontSize = 11;
  const measures = Array.from({ length: 3 }, (_, seriesIndex) => ({
    field: `value${seriesIndex + 1}`,
    displayName: `销售额${seriesIndex + 1}`,
    decimalPlaces: 2,
    unitSuffix: 'WWWWWWWW',
  }));
  const rows = Array.from({ length: 21 }, (_, dataIndex) => ({
    category: `类目-${dataIndex + 1}`,
    ...Object.fromEntries(measures.map((measure, seriesIndex) => [
      measure.field,
      9999999999999 - seriesIndex * 111111111111 - dataIndex,
    ])),
  }));
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: measures,
      labelPosition: 'right',
    },
    rows,
    renderTokens: wideSuffixTokens,
    size,
  });
  const expectedIndex = Math.floor(rows.length / 2);
  const evidence = collectActualCartesianLabels(option, size, {
    startValue: expectedIndex,
    endValue: expectedIndex,
  });
  const labels = evidence.labels.filter((label) => label.dataIndex === expectedIndex);

  assert.equal(labels.length, measures.length, '三个宽 ASCII 后缀值必须全部进入真实 SVG');
  labels.forEach((label) => {
    assert.equal(label.paintedText.replaceAll('\n', ''), label.sourceText, '宋体实测换行不得损失字符');
    assert.equal(label.fontSize >= 11, true, '真实 SVG 标签不得低于 11px');
    assert.equal(Object.values(label.labelRect).every(Number.isFinite), true, '真实标签 bbox 必须有限');
    assert.equal(rectInsideCanvas(label.labelRect, size), true, `真实标签不得越过画布: ${JSON.stringify(label)}`);
    assert.equal(
      rectIntersection(label.labelRect, evidence.navigatorRect).width <= 0.5
        || rectIntersection(label.labelRect, evidence.navigatorRect).height <= 0.5,
      true,
      '宽 ASCII 后缀标签不得侵入 slider',
    );
  });
  assert.deepEqual(overlappingLabelPairs(labels), [], '宋体真实宽度下三个 right lanes 不得互叠');
});

test('140x60 two-series right labels honor forced newlines without lane overlap', () => {
  const size = { width: 140, height: 60 };
  const measures = Array.from({ length: 2 }, (_, seriesIndex) => ({
    field: `value${seriesIndex + 1}`,
    displayName: `销售额${seriesIndex + 1}`,
    decimalPlaces: 0,
    unitSuffix: 'X\nY',
  }));
  const rows = Array.from({ length: 21 }, (_, dataIndex) => ({
    category: `类目-${dataIndex + 1}`,
    value1: 10 + dataIndex,
    value2: 20 + dataIndex,
  }));
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: measures,
      labelPosition: 'right',
    },
    rows,
    renderTokens: tokens,
    size,
  });
  const expectedIndex = Math.floor(rows.length / 2);
  const evidence = collectActualCartesianLabels(option, size, {
    startValue: expectedIndex,
    endValue: expectedIndex,
  });
  const labels = evidence.labels.filter((label) => label.dataIndex === expectedIndex);

  assert.equal(labels.length, 2, '两个强制换行值必须进入真实 SVG');
  assert.equal(
    labels.every((label) => label.labelRect.height >= 21.5 && label.paintedText.split('\n').length === 2),
    true,
    `11px 宋体两行标签必须保留约 22px 真实高度: ${JSON.stringify(labels)}`,
  );
  assert.deepEqual(overlappingLabelPairs(labels), [], '强制换行后的两个 right lane 不得产生约 9.9px 重叠');
});

function explicitRightMultiSeriesOption(seriesCount, size) {
  const measures = Array.from({ length: seriesCount }, (_, seriesIndex) => ({
    field: `value${seriesIndex + 1}`,
    displayName: `销售额${seriesIndex + 1}`,
    decimalPlaces: 2,
    unitSuffix: '万元',
  }));
  const rows = Array.from({ length: 21 }, (_, dataIndex) => ({
    category: `类目-${dataIndex + 1}`,
    ...Object.fromEntries(measures.map((measure, seriesIndex) => [
      measure.field,
      99999999 - seriesIndex * 1111111 - dataIndex,
    ])),
  }));
  return {
    measures,
    rows,
    option: buildAxisChartOption({
      config: {
        chartType: 'horizontalBar',
        xField: ['category'],
        yFields: measures,
        labelPosition: 'right',
      },
      rows,
      renderTokens: tokens,
      size,
    }),
  };
}

test('100x100 six-series explicit right keeps every core value visibly readable', () => {
  const size = { width: 100, height: 100 };
  const { measures, rows, option } = explicitRightMultiSeriesOption(6, size);
  const expectedIndex = Math.floor(rows.length / 2);
  const failures = [];

  assert.equal(option.yAxis.data.length, rows.length, '极小图必须保留全部类目源数组');
  assert.equal(option.series.length, measures.length, '极小图不得限制 yFields 或删除系列');
  assert.equal(option.series.every((series) => series.data.length === rows.length), true, '每个系列必须保留全部源值');
  if (!option.series.every((series) => series.label.show === true)) {
    failures.push({ type: 'core-labels-hidden', shows: option.series.map((series) => series.label.show) });
  }
  if (!option.series.every((series) => series.__dashboardCartesianLabelsRequired === true)) {
    failures.push({ type: 'visible-label-contract-disabled' });
  }
  const evidence = collectActualCartesianLabels(option, size, {
    startValue: expectedIndex,
    endValue: expectedIndex,
  });
  const labels = evidence.labels.filter((label) => label.dataIndex === expectedIndex);
  if (!evidence.navigatorRect) failures.push({ type: 'missing-slider' });
  if (labels.length !== measures.length) {
    failures.push({ type: 'missing-visible-values', expected: measures.length, actual: labels.length });
  }
  labels.forEach((label) => {
    if (label.paintedText.replaceAll('\n', '') !== label.sourceText) {
      failures.push({ type: 'lossy-wrap', label });
    }
    if (label.fontSize < 11) failures.push({ type: 'below-11px', label });
    if (!Object.values(label.labelRect).every(Number.isFinite)) failures.push({ type: 'non-finite-bbox', label });
    if (!rectInsideCanvas(label.labelRect, size)) failures.push({ type: 'outside-canvas', label });
    if (label.labelRect.x < label.markRect.x + label.markRect.width - 0.5) {
      failures.push({ type: 'outside-right-band', label });
    }
    for (const obstacle of [evidence.navigatorRect, evidence.valueAxisRect, ...evidence.categoryTexts.map((text) => text.rect)]) {
      if (!obstacle) continue;
      const intersection = rectIntersection(label.labelRect, obstacle);
      if (intersection.width > 0.5 && intersection.height > 0.5) {
        failures.push({ type: 'label-obstacle-overlap', label, obstacle, intersection });
      }
    }
  });
  const overlaps = overlappingLabelPairs(labels);
  if (overlaps.length > 0) failures.push({ type: 'visible-lanes-overlap', overlaps, labels });
  assert.deepEqual(failures, [], '100x100 六系列 right 标签必须在真实 SVG 中完整可见');
});

test('100x100 zero bar keeps a 57-character label inside the real safe plot', () => {
  const size = { width: 100, height: 100 };
  const longLabel = 'W'.repeat(57);
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '零值' }],
    },
    rows: [{ category: '零值', value: 0 }],
    renderTokens: tokens,
    size,
    formatValue: () => longLabel,
  });
  const evidence = collectActualCartesianLabels(option, size);

  assert.equal(evidence.labels.length, 1, '零长度柱的长标签必须进入真实 SVG');
  const [label] = evidence.labels;
  assert.equal(label.paintedText.replaceAll('\n', ''), longLabel, '57 个字符必须通过无损换行完整绘制');
  assert.equal(label.fontSize >= 11, true, '真实 tspan 不得低于 11px');
  assert.equal(Object.values(label.labelRect).every(Number.isFinite), true, '真实 tspan bbox 必须有限');
  assert.equal(rectInsideCanvas(label.labelRect, size), true, `真实 tspan 不得越过画布: ${JSON.stringify(label)}`);
  assert.equal(
    label.labelRect.x >= evidence.plotRect.x - 0.5
      && label.labelRect.y >= evidence.plotRect.y - 0.5
      && label.labelRect.x + label.labelRect.width <= evidence.plotRect.x + evidence.plotRect.width + 0.5
      && label.labelRect.y + label.labelRect.height <= evidence.plotRect.y + evidence.plotRect.height + 0.5,
    true,
    `真实 tspan 必须位于 safe plot: ${JSON.stringify({ plotRect: evidence.plotRect, label })}`,
  );
  assert.equal(overlappingLabelPairs(evidence.labels).length, 0, '单一长标签不得产生重叠块');
});

test('five and six series stay in visible 9px right lanes without changing source arrays', () => {
  const scenarios = [
    { seriesCount: 5, size: { width: 400, height: 240 }, name: '400x240 five-series' },
    { seriesCount: 6, size: { width: 400, height: 240 }, name: '400x240 six-series' },
  ];
  const failures = [];
  for (const scenario of scenarios) {
    const { rows, option } = explicitRightMultiSeriesOption(scenario.seriesCount, scenario.size);
    const visibleCount = navigatorVisibleCount(option);
    assert.equal(option.series.every((series) => series.label.show === true), true, `${scenario.name} 必须恢复可视标签`);
    assert.equal(option.series.every((series) => series.data.length === rows.length), true);
    for (const expectedIndex of [0, Math.floor(rows.length / 2), rows.length - 1]) {
      const evidence = collectActualCartesianLabels(option, scenario.size, { startValue: expectedIndex, endValue: expectedIndex });
      const labels = evidence.labels.filter((label) => label.dataIndex === expectedIndex);
      if (labels.length !== scenario.seriesCount) {
        failures.push({ type: 'missing-restored-labels', scenario: scenario.name, expectedIndex, count: labels.length });
      }
      labels.forEach((label) => {
        if (!rectInsideCanvas(label.labelRect, scenario.size) || label.fontSize < 9) {
          failures.push({ type: 'invalid-restored-label', scenario: scenario.name, expectedIndex, label });
        }
      });
      const overlaps = overlappingLabelPairs(labels);
      if (overlaps.length > 0) {
        failures.push({ type: 'restored-label-overlap', scenario: scenario.name, expectedIndex, labels, overlaps });
      }
    }
    assert.equal(visibleCount >= 1, true);
  }
  assert.deepEqual(failures, [], '可行的五系列 micro 与放大后的六系列必须使用完整 right lanes');
});

test('100x100 long category identities use final wrapped height for first middle and tail windows', () => {
  const size = { width: 100, height: 100 };
  const rows = Array.from({ length: 21 }, (_, dataIndex) => ({
    category: `超长业务类目身份-${dataIndex + 1}`,
    value: dataIndex % 2 === 0 ? 0 : 1,
  }));
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '销售额', decimalPlaces: 2, unitSuffix: '万元' }],
      labelPosition: 'right',
    },
    rows,
    renderTokens: tokens,
    size,
  });
  const visibleCount = navigatorVisibleCount(option);
  const starts = [0, Math.floor((rows.length - visibleCount) / 2), rows.length - visibleCount];
  const failures = [];
  assert.equal(option.yAxis.data.length, rows.length, '长类目源数组必须完整');
  assert.equal(option.series[0].data.length, rows.length, '短/零值系列源数组必须完整');

  for (const startValue of starts) {
    const endValue = startValue + visibleCount - 1;
    const evidence = collectActualCartesianLabels(option, size, { startValue, endValue });
    assert.ok(evidence.navigatorRect, '首中尾窗口必须保留 vertical slider');
    assert.equal(evidence.categoryTexts.length, visibleCount, '当前窗口每个类目必须有独立文本块');
    assert.equal(evidence.labels.length, visibleCount, '当前窗口每个短/零值必须有完整 right 标签');
    evidence.categoryTexts.forEach((categoryText) => {
      if (categoryText.paintedText.replaceAll('\n', '') !== categoryText.sourceText) {
        failures.push({ type: 'incomplete-category', startValue, endValue, categoryText });
      }
      if (!rectInsideCanvas(categoryText.rect, size)) {
        failures.push({
          type: 'category-outside-svg',
          startValue,
          endValue,
          sourceText: categoryText.sourceText,
          paintedText: categoryText.paintedText,
          rect: categoryText.rect,
        });
      }
    });
    const categoryOverlaps = overlappingRects(evidence.categoryTexts);
    if (categoryOverlaps.length > 0) {
      failures.push({
        type: 'category-blocks-overlap',
        startValue,
        endValue,
        categoryTexts: evidence.categoryTexts.map((text) => ({ sourceText: text.sourceText, rect: text.rect })),
        categoryOverlaps,
      });
    }
    evidence.labels.forEach((label) => {
      if (label.paintedText.replaceAll('\n', '') !== label.sourceText || !rectInsideCanvas(label.labelRect, size)) {
        failures.push({ type: 'short-right-label-invalid', startValue, endValue, label });
      }
      const sliderIntersection = rectIntersection(label.labelRect, evidence.navigatorRect);
      if (sliderIntersection.width > 0.5 && sliderIntersection.height > 0.5) {
        failures.push({ type: 'short-right-label-overlaps-slider', startValue, endValue, labelRect: label.labelRect, navigatorRect: evidence.navigatorRect, sliderIntersection });
      }
    });
  }
  assert.deepEqual(failures, [], '最终类目带宽下的真实换行块高必须反推首中尾窗口容量');
});

test('real SVG keeps every visible 163 horizontal-bar label inside the plot including zero values', () => {
  const size = { width: 220, height: 160 };
  const denseRows = Array.from({ length: 163 }, (_, index) => ({ category: `类目-${index + 1}`, value: index === 0 ? 0 : index * 11 }));
  const option = buildAxisChartOption({
    config: { chartType: 'horizontalBar', xField: ['category'], yFields: [{ field: 'value', displayName: '销售额' }] },
    rows: denseRows,
    renderTokens: tokens,
    size,
  });
  const visibleCount = navigatorVisibleCount(option);
  assert.equal(option.yAxis.data.length, 163, '横条类目轴必须保留全集');
  assert.equal(option.series.every((series) => series.data.length === 163), true, '横条系列必须保留全集');
  assert.equal(option.dataZoom[0].orient, 'vertical');
  assert.equal(option.dataZoom[0].yAxisIndex, 0);
  assert.equal('xAxisIndex' in option.dataZoom[0], false);
  const evidence = collectActualCartesianLabels(option, size);
  assert.equal(evidence.labels.length, visibleCount * option.series.length);
  assert.deepEqual(
    paintedLabelSummary(evidence.labels),
    { total: visibleCount, nonEmpty: visibleCount, unique: visibleCount },
    '横条含零值时当前窗口每个实际 tspan 都必须非空且可区分',
  );
  const categorySlotHeight = evidence.plotRect.height / visibleCount;
  evidence.labels.forEach((label) => {
    assert.notEqual(label.paintedText.trim(), '');
    assert.equal(label.fontSize >= 9, true);
    assert.equal(label.labelRect.x >= evidence.plotRect.x - 0.5, true, `${label.dataIndex} 左越界`);
    assert.equal(label.labelRect.y >= evidence.plotRect.y - 0.5, true, `${label.dataIndex} 上越界`);
    assert.equal(label.labelRect.x + label.labelRect.width <= evidence.plotRect.x + evidence.plotRect.width + 0.5, true, `${label.dataIndex} 右越界`);
    assert.equal(label.labelRect.y + label.labelRect.height <= evidence.plotRect.y + evidence.plotRect.height + 0.5, true, `${label.dataIndex} 下越界`);
    const labelCenterY = label.labelRect.y + label.labelRect.height / 2;
    const markCenterY = label.markRect.y + label.markRect.height / 2;
    assert.equal(Math.abs(labelCenterY - markCenterY) <= categorySlotHeight * 0.48 + 0.5, true, `${label.dataIndex} 标签必须绑定当前可见类目`);
  });
  const overlaps = overlappingLabelPairs(evidence.labels);
  assert.equal(overlaps.length, 0, `横条当前窗口数据标签不得相交: ${JSON.stringify(overlaps)}`);
  denseNavigatorEvidence.push({
    chartType: 'horizontalBar',
    categoryCount: 163,
    size,
    visibleCount,
    actualLabelCount: evidence.labels.length,
    overlapCount: overlaps.length,
  });
});

test('filtered horizontal-bar windows keep positive, negative, and zero labels bound to raw source direction', () => {
  const categoryCount = 163;
  const size = { width: 260, height: 180 };
  const sourceRows = Array.from({ length: categoryCount }, (_, index) => ({
    category: `类目-${index + 1}`,
    value: index % 3 === 0 ? 5 + index % 7 : index % 3 === 1 ? -(5 + index % 7) : 0,
  }));
  const initial = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '销售额' }],
      labelPosition: 'auto',
    },
    rows: sourceRows,
    renderTokens: tokens,
    size,
  });
  const visibleCount = navigatorVisibleCount(initial);
  const ranges = [
    { startValue: 0, endValue: visibleCount - 1, name: '首窗' },
    { startValue: 80, endValue: 80 + visibleCount - 1, name: '中窗' },
    { startValue: categoryCount - visibleCount, endValue: categoryCount - 1, name: '尾窗' },
  ];

  for (const range of ranges) {
    const baseOption = buildAxisChartOption({
      config: {
        chartType: 'horizontalBar',
        xField: ['category'],
        yFields: [{ field: 'value', displayName: '销售额' }],
        labelPosition: 'auto',
      },
      rows: sourceRows,
      renderTokens: tokens,
      size,
    });
    baseOption.dataZoom[0] = { ...baseOption.dataZoom[0], ...range };
    const prepareRuntimeOption = categoryNavigatorRuntime.applyCategoryNavigatorRuntimeOption;
    const option = typeof prepareRuntimeOption === 'function'
      ? prepareRuntimeOption(baseOption, range)
      : baseOption;
    const evidence = collectActualCartesianLabels(option, size);

    assert.equal(option.yAxis.data.length, categoryCount, `${range.name}类目轴必须保留源数组`);
    assert.equal(option.series[0].data.length, categoryCount, `${range.name}系列必须保留源数组`);
    assert.equal(evidence.labels.length, visibleCount, `${range.name}必须渲染当前窗口全部标签`);
    evidence.labels.forEach((label) => {
      const rawValue = sourceRows[label.dataIndex].value;
      const labelCenter = label.labelRect.x + label.labelRect.width / 2;
      const barCenter = label.markRect.x + label.markRect.width / 2;
      if (rawValue > 0) {
        assert.equal(
          labelCenter > barCenter,
          true,
          `${range.name}正值 ${label.dataIndex} 标签必须在正条末端: ${JSON.stringify(horizontalGeometry(label))}`,
        );
      } else if (rawValue < 0) {
        assert.equal(
          labelCenter < barCenter,
          true,
          `${range.name}负值 ${label.dataIndex} 标签必须在负条末端: ${JSON.stringify(horizontalGeometry(label))}`,
        );
      } else {
        assert.notEqual(label.paintedText.trim(), '', `${range.name}零值 ${label.dataIndex} 标签不得为空`);
      }
    });
  }
});

test('wide six-category bar and combo charts render every source label without a navigator', () => {
  const size = { width: 720, height: 360 };
  const sixRows = Array.from({ length: 6 }, (_, index) => ({
    category: `类目-${index + 1}`,
    actual: 1000 + index * 170,
    target: 1400 + index * 130,
    rate: 0.55 + index / 20,
  }));
  const options = [
    buildAxisChartOption({
      config: { chartType: 'bar', xField: ['category'], yFields: [{ field: 'actual', displayName: '实际销售额' }] },
      rows: sixRows,
      renderTokens: tokens,
      size,
    }),
    denseComboOption(6, size),
  ];

  options.forEach((option) => {
    assert.equal(option.dataZoom, undefined, '宽容器的 6 类目图不得生成导航轴');
    assert.equal(option.xAxis.data.length, 6);
    assert.equal(option.series.every((series) => series.data.length === 6), true);
    const evidence = collectActualCartesianLabels(option, size);
    assert.equal(evidence.labels.length, 6 * option.series.length);
    assert.equal(evidence.labels.every((label) => label.paintedText === label.sourceText), true);
    assert.equal(evidence.labels.every((label) => label.fontSize >= 9), true);
    assert.equal(overlappingLabelPairs(evidence.labels).length, 0);
  });
});

test('three same-type series use three distinct deterministic lanes', () => {
  for (const type of ['bar', 'line']) {
    const solver = createCartesianLabelLayoutSolver({
      width: 600,
      height: 300,
      categoryCount: 1,
      seriesCount: 3,
      estimatedLabelWidth: 30,
      estimatedLabelHeight: 12,
      fontSize: 12,
      minimumFontSize: 9,
    });
    for (const markY of [2, 180, 296]) {
      const solvePositions = () => [0, 1, 2].map((seriesIndex) => solver.layoutForSeries({ seriesIndex, type })({
        seriesIndex,
        dataIndex: 0,
        rect: { x: 280, y: markY, width: 40, height: 2 },
        labelRect: { x: 285, y: markY - 14, width: 30, height: 12 },
      }));
      const positions = solvePositions();
      assert.equal(new Set(positions.map((item) => item.y)).size, 3, `${type} y=${markY} 三系列必须得到三个不同 lane`);
      positions.forEach((position) => {
        const bounds = cartesianLayoutBounds(position);
        assert.equal(bounds.y >= 0 && bounds.y + bounds.height <= 300, true, `${type} y=${markY} lane 不得越界`);
      });
      assert.deepEqual(positions, solvePositions());
    }
  }
});

test('real SVG keeps three same-type labels in distinct lanes at top and bottom boundaries', () => {
  const size = { width: 220, height: 160 };
  for (const chartType of ['bar', 'line']) {
    for (const value of [0, 100]) {
      const option = buildAxisChartOption({
        config: {
          chartType,
          xField: ['category'],
          yFields: ['a', 'b', 'c'].map((field) => ({ field, displayName: field.toUpperCase() })),
        },
        rows: [{ category: '边界', a: value, b: value, c: value }],
        renderTokens: tokens,
        size,
      });
      option.yAxis.min = 0;
      option.yAxis.max = 100;
      const evidence = collectActualCartesianLabels(option, size);
      assert.equal(evidence.labels.length, 3, `${chartType} value=${value} 必须渲染三条标签`);
      const centerYs = evidence.labels.map((label) => Math.round((label.labelRect.y + label.labelRect.height / 2) * 100) / 100);
      assert.equal(new Set(centerYs).size, 3, `${chartType} value=${value} 三条真实标签 lane 必须独立: ${centerYs.join(',')}`);
      evidence.labels.forEach((label) => {
        assert.equal(label.labelRect.y >= evidence.plotRect.y - 0.5, true);
        assert.equal(label.labelRect.y + label.labelRect.height <= evidence.plotRect.y + evidence.plotRect.height + 0.5, true);
      });
    }
  }
});

test('3x84 labels stay inside their category-local channel and plot bounds', () => {
  const solved = solveDenseLocalLabels({ width: 220, height: 160 });
  assert.equal(solved.placements.length, 252, '三系列的 84 个数据点必须全部得到布局结果');
  solved.placements.forEach(({ seriesIndex, dataIndex, markCenterX, layout }) => {
    const bounds = cartesianLayoutBounds(layout);
    assert.equal(layout.hideOverlap, false, `${seriesIndex}:${dataIndex} 不得启用隐藏重叠`);
    assert.equal(layout.fontSize >= 9, true, `${seriesIndex}:${dataIndex} 字号不得低于 9px`);
    assert.equal(
      Math.abs(bounds.centerX - markCenterX) <= solved.categorySlotWidth * 0.48 + 1e-6,
      true,
      `${seriesIndex}:${dataIndex} 标签不得跨出所属类目邻域`,
    );
    assert.equal(bounds.x >= solved.originX - 1e-6, true, `${seriesIndex}:${dataIndex} 不得越过 grid 左边界`);
    assert.equal(bounds.y >= solved.originY - 1e-6, true, `${seriesIndex}:${dataIndex} 不得越过 grid 上边界`);
    assert.equal(bounds.x + bounds.width <= solved.originX + solved.width + 1e-6, true, `${seriesIndex}:${dataIndex} 不得越过 grid 右边界`);
    assert.equal(bounds.y + bounds.height <= solved.originY + solved.height + 1e-6, true, `${seriesIndex}:${dataIndex} 不得越过 grid 下边界`);
  });
});

test('resizing recomputes font size while preserving data-point binding', () => {
  const compact = solveDenseLocalLabels({ width: 220, height: 160 }, 18);
  const expanded = solveDenseLocalLabels({ width: 720, height: 360 }, 18);
  assert.equal(expanded.placements.length, compact.placements.length);

  compact.placements.forEach((compactPlacement, index) => {
    const expandedPlacement = expanded.placements[index];
    assert.equal(expandedPlacement.seriesIndex, compactPlacement.seriesIndex);
    assert.equal(expandedPlacement.dataIndex, compactPlacement.dataIndex);
    assert.equal(
      Math.abs(compactPlacement.layout.x - compactPlacement.markCenterX)
        <= compact.categorySlotWidth * 0.48 + 1e-6,
      true,
    );
    assert.equal(
      Math.abs(expandedPlacement.layout.x - expandedPlacement.markCenterX)
        <= expanded.categorySlotWidth * 0.48 + 1e-6,
      true,
    );
    assert.equal(expandedPlacement.layout.fontSize >= compactPlacement.layout.fontSize, true);
  });
  assert.equal(
    expanded.placements.some((placement, index) => placement.layout.fontSize > compact.placements[index].layout.fontSize),
    true,
    '容器放大后至少有一个标签必须恢复到更大字号',
  );
});

test('visual QA reports local-binding and font-size evidence for dense Cartesian labels', () => {
  const geometry = createDashboardFinalVisualQaGeometry();
  const plotBounds = { x: 8, y: 6, width: 204, height: 148 };
  const categorySlotWidth = plotBounds.width / 84;
  const validLabel = {
    x: 39,
    y: 20,
    width: 18,
    height: 12,
    fontSize: 9,
    transformVerified: true,
  };
  const validShape = { x: 47, y: 38, width: 2, height: 70, transformVerified: true };
  const seriesGeometry = [{
    seriesType: 'bar',
    totalDataCount: 84,
    expectedLabelCount: 1,
    renderedLabelCount: 1,
    items: [{ dataIndex: 0, text: '100', label: validLabel, shape: validShape }],
  }];
  const valid = geometry.validateChartGeometry({
    chartType: 'bar',
    width: 220,
    height: 160,
    plotBounds,
    sourceCategoryCount: 84,
    currentVisibleCategoryCount: 84,
    seriesGeometry,
  });
  assert.deepEqual(valid.issues, []);
  assert.equal(valid.localLabelPairs.length, 1, 'QA 必须输出标签和数据点的局部绑定证据');
  assert.equal(valid.localLabelPairs[0].fontSize, 9);
  assert.equal(valid.localLabelPairs[0].categorySlotWidth, categorySlotWidth);

  const detached = structuredClone(seriesGeometry);
  detached[0].items[0].label.x = 70;
  assert.match(
    geometry.validateChartGeometry({
      chartType: 'bar',
      width: 220,
      height: 160,
      plotBounds,
      sourceCategoryCount: 84,
      currentVisibleCategoryCount: 84,
      seriesGeometry: detached,
    }).issues.join('\n'),
    /所属类目邻域/,
    'QA 必须拒绝被全局网格搬离数据点的标签',
  );
  const justOutside = structuredClone(seriesGeometry);
  justOutside[0].items[0].label.x += categorySlotWidth * 0.48 + 0.2;
  assert.match(
    geometry.validateChartGeometry({
      chartType: 'bar',
      width: 220,
      height: 160,
      plotBounds,
      sourceCategoryCount: 84,
      currentVisibleCategoryCount: 84,
      seriesGeometry: justOutside,
    }).issues.join('\n'),
    /所属类目邻域/,
    'QA 的局部绑定阈值不得额外放宽一个像素',
  );

  const compact = valid.localLabelPairs;
  const expanded = compact.map((item) => ({ ...item, fontSize: 12 }));
  assert.deepEqual(
    geometry.validateLabelFontRecovery(compact, expanded).issues,
    [],
    '同一系列和数据点在放大后字号恢复必须形成可验证证据',
  );
  assert.match(
    geometry.validateLabelFontRecovery(expanded, compact).issues.join('\n'),
    /字号未恢复/,
  );
});

test('dense combo keeps every visible label in its data-point neighborhood', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [{ field: 'actual', displayName: '实际销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率' }],
    },
    rows: rows.slice(0, 7),
    renderTokens: tokens,
    size: { width: 358, height: 102 },
  });
  const placements = [];
  assert.equal(
    option.series.every((series) => Number(series.__dashboardEstimatedLabelWidth) > 0 && Number(series.__dashboardEstimatedLabelHeight) > 0),
    true,
    '每个笛卡尔系列都必须向运行时暴露格式化标签尺寸预算',
  );
  option.series.forEach((series, seriesIndex) => {
    for (let dataIndex = 0; dataIndex < 7; dataIndex += 1) {
      const anchorX = 86 + dataIndex * 25;
      const labelRect = { x: anchorX - 26, y: 40, width: 52, height: 14 };
      const layout = series.labelLayout({
        seriesIndex,
        dataIndex,
        rect: { x: anchorX - 8, y: 44, width: 16, height: 44 },
        labelRect,
      });
      const bounds = cartesianLayoutBounds(layout, labelRect);
      placements.push({
        seriesIndex,
        dataIndex,
        ...bounds,
        fontSize: layout.fontSize,
        anchorX,
      });
    }
  });
  placements.forEach((label) => {
    assert.equal(label.x >= 0 && label.y >= 0, true, `标签 ${label.seriesIndex}:${label.dataIndex} 不得越过左上边界`);
    assert.equal(label.x + label.width <= 358 && label.y + label.height <= 102, true, `标签 ${label.seriesIndex}:${label.dataIndex} 不得越过右下边界`);
    assert.equal(label.fontSize >= 9, true, `标签 ${label.seriesIndex}:${label.dataIndex} 不得低于 9px`);
    assert.equal(
      Math.abs(label.centerX - label.anchorX)
        <= ((358 - option.grid.left - option.grid.right) / 7) * 0.48 + 1e-6,
      true,
      `标签 ${label.seriesIndex}:${label.dataIndex} 不得离开所属类目邻域`,
    );
  });
});

test('minimum 80x60 plot keeps three full labels at the readable floor', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 80,
    height: 60,
    categoryCount: 1,
    seriesCount: 3,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const placements = [0, 1, 2].map((seriesIndex) => {
    const labelRect = { x: 0, y: 30, width: 80, height: 30 };
    const layout = solver.layoutForSeries({ seriesIndex, type: seriesIndex === 2 ? 'line' : 'bar' })({
      seriesIndex,
      dataIndex: 0,
      rect: { x: 32, y: 42, width: 16, height: 18 },
      labelRect,
    });
    const bounds = cartesianLayoutBounds(layout, labelRect);
    return {
      ...bounds,
      fontSize: layout.fontSize,
      hideOverlap: layout.hideOverlap,
    };
  });

  placements.forEach((label) => {
    assert.equal(label.x >= 0 && label.y >= 0, true, '最小绘图区标签不得越过左上边界');
    assert.equal(label.x + label.width <= 80 && label.y + label.height <= 60, true, '最小绘图区标签不得越过右下边界');
    assert.equal(label.fontSize >= 9, true, '局部通道不得把标签降到 9px 以下');
    assert.equal(label.hideOverlap, false);
  });
});

test('nine labels stay anchored to three category marks regardless of callback order', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 80,
    height: 60,
    categoryCount: 3,
    seriesCount: 3,
    estimatedLabelWidth: 24,
    estimatedLabelHeight: 14,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const labelRectsBySeries = [
    [
      { x: -1.84508, y: 41.8, width: 20.16, height: 12 },
      { x: 24.82159, y: 36.4, width: 20.16, height: 12 },
      { x: 51.48825, y: 39.4, width: 20.16, height: 12 },
    ],
    [
      { x: 8.35175, y: 31, width: 20.16, height: 12 },
      { x: 35.01841, y: 17.8, width: 20.16, height: 12 },
      { x: 61.68508, y: 17.2, width: 20.16, height: 12 },
    ],
    [
      { x: 3.25333, y: 3.4, width: 20.16, height: 12 },
      { x: 29.92, y: -4.4, width: 20.16, height: 12 },
      { x: 56.58666, y: -20, width: 20.16, height: 12 },
    ],
  ];
  const placements = [];

  labelRectsBySeries.forEach((labelRects, seriesIndex) => {
    const layoutLabel = solver.layoutForSeries({ seriesIndex, type: seriesIndex === 2 ? 'line' : 'bar' });
    labelRects.forEach((labelRect, dataIndex) => {
      const layout = layoutLabel({
        seriesIndex,
        dataIndex,
        rect: { x: dataIndex * (80 / 3) + 10, y: 24, width: 6, height: 5 },
        labelRect,
      });
      const markCenterX = dataIndex * (80 / 3) + 13;
      const bounds = cartesianLayoutBounds(layout, labelRect);
      placements.push({
        ...bounds,
        fontSize: layout.fontSize,
        markCenterX,
      });
    });
  });

  assert.equal(placements.length, 9, '九个标签必须全部返回位置');
  placements.forEach((label) => {
    assert.equal(label.x >= 0 && label.y >= 0, true, 'fit 标签不得越过左上边界');
    assert.equal(label.x + label.width <= 80 && label.y + label.height <= 60, true, 'fit 标签不得越过右下边界');
    assert.equal(label.fontSize >= 9, true);
    assert.equal(Math.abs(label.centerX - label.markCenterX) <= (80 / 3) * 0.48 + 1e-6, true);
  });
});

test('repeated layout callbacks are deterministic without global assignment state', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 100,
    height: 40,
    categoryCount: 1,
    seriesCount: 2,
    estimatedLabelWidth: 40,
    estimatedLabelHeight: 14,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const firstLayout = solver.layoutForSeries({ seriesIndex: 0, type: 'bar' });
  const secondLayout = solver.layoutForSeries({ seriesIndex: 1, type: 'bar' });
  const sharedParams = {
    dataIndex: 0,
    rect: { x: 0, y: 14, width: 4, height: 20 },
    labelRect: { x: 0, y: 14, width: 40, height: 14 },
  };
  const first = firstLayout({ ...sharedParams, seriesIndex: 0 });
  secondLayout({ ...sharedParams, seriesIndex: 1 });
  const repeatedSecond = secondLayout({ ...sharedParams, seriesIndex: 1 });
  assert.deepEqual(secondLayout({ ...sharedParams, seriesIndex: 1 }), repeatedSecond);
  assert.equal(first.hideOverlap, false);
  assert.equal(repeatedSecond.hideOverlap, false);
});

test('a wider observed label is clamped locally without changing prior callbacks', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 100,
    height: 40,
    categoryCount: 2,
    seriesCount: 1,
    estimatedLabelWidth: 40,
    estimatedLabelHeight: 14,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const layout = solver.layoutForSeries({ seriesIndex: 0, type: 'bar' });
  layout({
    seriesIndex: 0,
    dataIndex: 0,
    rect: { x: 0, y: 24, width: 8, height: 12 },
    labelRect: { x: 0, y: 8, width: 40, height: 14 },
  });
  const widerLabelRect = { x: 60, y: 8, width: 100, height: 14 };
  const wider = layout({
    seriesIndex: 0,
    dataIndex: 1,
    rect: { x: 84, y: 24, width: 8, height: 12 },
    labelRect: widerLabelRect,
  });
  const bounds = cartesianLayoutBounds(wider, widerLabelRect);

  assert.equal(bounds.x >= -0.5, true, '后到超宽标签不得越出左边界');
  assert.equal(bounds.x + bounds.width <= 100.5, true, '后到超宽标签不得越出右边界');
  assert.equal(
    Math.abs(bounds.centerX - boundaryAwareLabelCenter(88, bounds.width, { x: 0, width: 100 })) <= 50 * 0.48 + 1e-6,
    true,
  );
  assert.equal(wider.fontSize >= 9, true);
});

test('a label wider than the plot is bounded without crossing the readable-font floor', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 80,
    height: 60,
    categoryCount: 1,
    seriesCount: 1,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const layout = solver.layoutForSeries({ seriesIndex: 0, type: 'bar' })({
    seriesIndex: 0,
    dataIndex: 0,
    rect: { x: 30, y: 34, width: 20, height: 26 },
    labelRect: { x: -10, y: 20, width: 100, height: 14 },
  });
  const bounds = cartesianLayoutBounds(layout);

  assert.equal(layout.width <= 80, true, '超宽标签适配后宽度不得超过容器');
  assert.equal(bounds.x >= 0 && bounds.x + bounds.width <= 80, true, '超宽标签适配后不得越界');
  assert.equal(layout.fontSize >= 9, true, '超宽标签仍须保持 9px 最小可读字号');
});

test('dense label pressure never hides a label or drops below the readable-font floor', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 80,
    height: 60,
    categoryCount: 10,
    seriesCount: 1,
    estimatedLabelWidth: 80,
    estimatedLabelHeight: 30,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const layout = solver.layoutForSeries({ seriesIndex: 0, type: 'bar' })({
    seriesIndex: 0,
    dataIndex: 0,
    rect: { x: 30, y: 34, width: 20, height: 26 },
    labelRect: { x: 0, y: 20, width: 80, height: 30 },
  });
  const bounds = cartesianLayoutBounds(layout);

  assert.equal(layout.hideOverlap, false);
  assert.equal(layout.fontSize >= 9, true);
  assert.equal(bounds.x >= 0 && bounds.x + bounds.width <= 80, true);
  assert.equal(bounds.y >= 0 && bounds.y + bounds.height <= 60, true);
});

test('chart config clamps an undersized label token to the 9px floor', () => {
  const lowFontTokens = structuredClone(tokens);
  lowFontTokens.chart.label.fontSize = 4;
  const option = buildAxisChartOption({
    config: {
      chartType: 'bar',
      xField: ['month'],
      yFields: [{ field: 'actual', displayName: '销售额' }],
    },
    rows: rows.slice(0, 1),
    renderTokens: lowFontTokens,
    size: { width: 220, height: 160 },
  });
  const layout = option.series[0].labelLayout({
    seriesIndex: 0,
    dataIndex: 0,
    rect: { x: option.grid.left + 40, y: option.grid.top + 72, width: 4, height: 40 },
    labelRect: { x: option.grid.left + 30, y: option.grid.top + 48, width: 20, height: 10 },
  });
  assert.equal(option.series[0].label.fontSize >= 9, true);
  assert.equal(layout.fontSize >= 9, true);
});

test('a boundary mark remains locally bound even when 163 category slots are subpixel', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 80,
    height: 60,
    categoryCount: 163,
    seriesCount: 1,
    estimatedLabelWidth: 20,
    estimatedLabelHeight: 10,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const layout = solver.layoutForSeries({ seriesIndex: 0, type: 'line' })({
    seriesIndex: 0,
    dataIndex: 0,
    rect: { x: 0, y: 30, width: 0, height: 0 },
    labelRect: { x: -10, y: 20, width: 20, height: 10 },
  });
  const categorySlotWidth = 80 / 163;
  const bounds = cartesianLayoutBounds(layout);
  assert.equal(bounds.x >= 0 && bounds.x + bounds.width <= 80, true);
  assert.equal(
    Math.abs(bounds.centerX - boundaryAwareLabelCenter(0, bounds.width, { x: 0, width: 80 }))
      <= categorySlotWidth * 0.48 + 1e-6,
    true,
  );
  assert.equal(layout.fontSize >= 9, true);
});

test('ECharts keeps non-empty minimum 100x100 labels in bounds while preserving complete source values', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [
        { field: 'actual', displayName: '实际销售额' },
        { field: 'target', displayName: '销售目标' },
      ],
      lineMeasures: [{ field: 'rate', displayName: '完成率' }],
    },
    rows: [rows[0]],
    renderTokens: tokens,
    size: { width: 100, height: 100 },
    formatValue: (_value, measure) => `${measure.displayName}-完整标签`,
  });
  const evidence = collectActualCartesianLabels(option, { width: 100, height: 100 });
  assert.equal(evidence.labels.length, 3, '三系列都必须进入实际渲染树');
  evidence.labels.forEach((label) => {
    assert.equal(label.paintedText.replaceAll('\n', ''), label.sourceText, '有限像素内允许换行但必须绘制完整格式化原值');
    assert.equal(label.fontSize >= 9, true, '实际渲染字号不得低于 9px 最小可读字号');
    assert.equal(label.labelRect.x >= evidence.plotRect.x - 0.5 && label.labelRect.y >= evidence.plotRect.y - 0.5, true, `实际标签不得越过左上边界: ${JSON.stringify({ plot: evidence.plotRect, label })}`);
    assert.equal(label.labelRect.x + label.labelRect.width <= evidence.plotRect.x + evidence.plotRect.width + 0.5, true, `实际标签不得越过右边界: ${JSON.stringify({ plot: evidence.plotRect, label })}`);
    assert.equal(label.labelRect.y + label.labelRect.height <= evidence.plotRect.y + evidence.plotRect.height + 0.5, true, `实际标签不得越过下边界: ${JSON.stringify({ plot: evidence.plotRect, label })}`);
  });
  option.series.forEach((series) => assert.equal(typeof series.data[0], 'number', '标签布局不得替换原始 series data'));
  assert.match(
    option.tooltip.formatter(option.series.map((series, seriesIndex) => ({
      axisValueLabel: rows[0].month,
      seriesName: series.name,
      seriesIndex,
      value: series.data[0],
    }))),
    /完整标签/,
    '全量标签的 tooltip 必须继续显示完整格式化值',
  );
});

test('axis names remain attached to their semantic axes', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [{ field: 'actual', displayName: '销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
      xAxisName: '月份',
      leftYAxisName: '销售额（元）',
      rightYAxisName: '完成率（%）',
    },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });

  assert.equal(option.xAxis.name, '月份');
  assert.equal(option.yAxis[0].name, '销售额（元）');
  assert.equal(option.yAxis[1].name, '完成率（%）');
});

test('combo axes do not manufacture axis names from series labels', () => {
  const option = buildAxisChartOption({
    config: {
      chartType: 'combo',
      xField: ['month'],
      barMeasures: [{ field: 'actual', displayName: '实际销售额' }],
      lineMeasures: [{ field: 'rate', displayName: '完成率', unitSuffix: '%' }],
    },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });

  assert.equal(option.yAxis[0].name, '');
  assert.equal(option.yAxis[1].name, '');
});

test('ECharts keeps a full-size 3x3 boundary complete and in bounds', () => {
  const solver = createCartesianLabelLayoutSolver({
    width: 80,
    height: 60,
    categoryCount: 3,
    seriesCount: 3,
    estimatedLabelWidth: 24,
    estimatedLabelHeight: 14,
    fontSize: 12,
    minimumFontSize: 9,
  });
  const categories = ['甲', '乙', '丙'];
  const valuesBySeries = [
    [2, 11, 6],
    [20, 42, 43],
    [61, 74, 100],
  ];
  const option = {
    animation: false,
    grid: { left: 0, right: 0, top: 0, bottom: 0 },
    xAxis: { type: 'category', data: categories, show: false },
    yAxis: { type: 'value', min: 0, max: 100, show: false },
    series: valuesBySeries.map((data, seriesIndex) => ({
      type: seriesIndex === 2 ? 'line' : 'bar',
      data,
      showSymbol: seriesIndex === 2,
      symbolSize: 4,
      label: {
        show: true,
        position: 'top',
        fontSize: 12,
        formatter: '123',
      },
      labelLayout: solver.layoutForSeries({ seriesIndex, type: seriesIndex === 2 ? 'line' : 'bar' }),
    })),
  };
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 80, height: 60 });
  try {
    chart.setOption(option);
    const labels = chart.getZr().storage.getDisplayList(true)
      .filter((item) => item.type === 'tspan' && String(item.style?.text || '') === '123')
      .map((item) => {
        const rect = item.getBoundingRect().clone();
        const transform = item.getComputedTransform();
        if (transform) rect.applyTransform(transform);
        return {
          text: String(item.style.text),
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      });

    assert.equal(labels.length, 9, `九个完整标签必须全部进入真实渲染树: ${JSON.stringify(labels)}`);
    labels.forEach((label) => {
      assert.equal(label.text.length > 0, true, 'fit 布局不得清空或隐藏标签文本');
      assert.equal(label.x >= -0.5 && label.y >= -0.5, true, '实际 fit 标签不得越过左上边界');
      assert.equal(label.x + label.width <= 80.5 && label.y + label.height <= 60.5, true, '实际 fit 标签不得越过右下边界');
    });
  } finally {
    chart.dispose();
  }
});

test('vertical explicit label positions do not expand the edge-aligned viewport', () => {
  const baseConfig = {
    chartType: 'bar',
    xField: ['month'],
    yFields: [{ field: 'actual', displayName: '一个很长的销售额标签' }],
  };
  const above = buildAxisChartOption({
    config: { ...baseConfig, labelPosition: 'top' },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });
  const right = buildAxisChartOption({
    config: { ...baseConfig, labelPosition: 'right' },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });
  const inside = buildAxisChartOption({
    config: { ...baseConfig, labelPosition: 'inside' },
    rows,
    renderTokens: tokens,
    size: { width: 720, height: 360 },
  });

  assert.equal(above.series[0].label.position, 'top');
  assert.equal(right.series[0].label.position, 'right');
  assert.equal(inside.series[0].label.position, 'inside');
  assert.deepEqual(above.grid, right.grid, '标签位置不能建立第二套全局 viewport');
  assert.deepEqual(right.grid, inside.grid, 'inside 标签也不能改变贴边 grid');
  assert.equal(above.grid.top <= 10 && above.grid.right <= 10, true);
});

function horizontalBarOption(showXAxisLabels) {
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['month'],
      yFields: [{ field: 'actual', displayName: '实际销售额' }],
      ...(showXAxisLabels === undefined ? {} : { showXAxisLabels }),
    },
    rows: rows.slice(0, 8),
    renderTokens: tokens,
    size: { width: 560, height: 420 },
  });
  return option;
}

test('presentation preserves upstream horizontal bar label layout without offset lanes', () => {
  const option = horizontalBarOption();
  const layout = option.series[0].labelLayout({ dataIndex: 0 });
  assert.equal(option.series[0].label.show, true);
  assert.equal(option.series[0].label.position, 'auto');
  assert.equal(layout.hideOverlap, false);
  assert.equal(layout.dx, 0);
  assert.equal(layout.dy, 0);
  assert.notEqual(option.series[0].labelLine?.show, true);

  const presented = applyPortalChartPresentation(option, {
    mode: 'presentation',
  });
  assert.equal(presented.series[0].labelLayout, option.series[0].labelLayout);
  const presentedLayout = presented.series[0].labelLayout({ dataIndex: 0 });
  assert.equal(presentedLayout.dx, 0);
  assert.equal(presentedLayout.dy, 0);
  assert.equal(presentedLayout.labelLinePoints, undefined);
  assert.notEqual(presented.series[0].labelLine?.show, true);
});

test('horizontal bars keep the value axis labels visible when legacy config requests hiding', () => {
  const visible = horizontalBarOption();
  const hiddenAxis = horizontalBarOption(false);
  assert.equal(visible.series[0].label.show, true);
  assert.equal(visible.xAxis.axisLabel.show, true);
  assert.equal(visible.xAxis.axisLabel.hideOverlap, true, '横条图数值轴应避让冲突刻度，但不能关闭轴标签');
  assert.equal(hiddenAxis.xAxis.axisLabel.show, true);
  assert.equal(hiddenAxis.series[0].label.show, true);
});

test('horizontal value-axis endpoint labels stay inside the chart without enlarging the plot margin', () => {
  const size = { width: 420, height: 544 };
  const option = buildAxisChartOption({
    config: {
      chartType: 'horizontalBar',
      xField: ['category'],
      yFields: [{ field: 'value', displayName: '销售额', unit: 'wan', decimalPlaces: 2 }],
    },
    rows: Array.from({ length: 84 }, (_, index) => ({
      category: `主产品-${index + 1}-水性环保系列`,
      value: 706 - index * 3,
    })),
    renderTokens: tokens,
    size,
  });

  assert.equal(option.xAxis.axisLabel.align, 'right');
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: size.width, height: size.height });
  try {
    chart.setOption(option);
    const plotRect = chart.getModel().getComponent('grid', 0)?.coordinateSystem?.getRect?.();
    assert.ok(plotRect, '横条图必须暴露真实绘图区');
    const labels = chart.getZr().storage.getDisplayList(true)
      .filter((item) => item.type === 'tspan' && String(item.style?.text || '').trim())
      .map((item) => ({ text: String(item.style.text), rect: transformedRect(item) }))
      .filter(({ rect }) => rect.y >= plotRect.y + plotRect.height - 1);
    assert.equal(labels.length > 0, true, '横条图数值轴必须实际渲染刻度文本');
    labels.forEach(({ text, rect }) => {
      assert.equal(rect.x >= -0.5, true, `${text} 不得越过左侧图表边界`);
      assert.equal(rect.x + rect.width <= size.width + 0.5, true, `${text} 不得越过右侧图表边界`);
    });
  } finally {
    chart.dispose();
  }
});

test.after(async () => {
  await rm(outdir, { recursive: true, force: true });
});
