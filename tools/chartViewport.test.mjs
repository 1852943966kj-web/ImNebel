import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileTemplate, parse } from '@vue/compiler-sfc';
import { computed, createSSRApp, h } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { build } from 'esbuild';
import { measureText as measureZrenderText } from 'zrender/lib/contain/text.js';

const outdir = resolve('.tmp-chart-viewport-test');
const outfile = resolve(outdir, 'chartViewport.mjs');
const geometryOutfile = resolve(outdir, 'chartGeometry.mjs');
const categoryNavigatorOutfile = resolve(outdir, 'categoryNavigator.mjs');
const dashboardVisualStateOutfile = resolve(outdir, 'dashboardVisualState.mjs');
const runtimeRendererTemplateOutfile = resolve(outdir, 'RuntimeChartRenderer.template.mjs');
const dashboardStateTemplateOutfile = resolve(outdir, 'DashboardComponentState.template.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
try {
await build({
  entryPoints: [resolve('apps/shared/chartViewport.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: [resolve('apps/shared/chartGeometry.ts')],
  outfile: geometryOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: [resolve('apps/shared/categoryNavigator.ts')],
  outfile: categoryNavigatorOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: [resolve('apps/shared/dashboardVisualState.ts')],
  outfile: dashboardVisualStateOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { resolveChartViewport: resolveSpatialChartViewport } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
const { resolveChartGeometry } = await import(`${pathToFileURL(geometryOutfile).href}?v=${Date.now()}`);
const measuredText = (labels, fontSize) => {
  const normalizedLabels = (labels || []).map((label) => String(label || ''));
  const font = `${fontSize}px SimSun, "宋体", STSong, serif`;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const samples = normalizedLabels.map((label) => ({
    lineGraphemeWidths: label.split(/\r\n|\r|\n/).map((line) => (
      [...segmenter.segment(line)].map(({ segment }) => measureZrenderText(segment, font).width)
    )),
  }));
  return {
    fontSize,
    maximumLabelWidth: Math.max(0, ...normalizedLabels.flatMap((label) => (
      label.split(/\r\n|\r|\n/).map((line) => measureZrenderText(line, font).width)
    ))),
    measuredLabelCount: normalizedLabels.length,
    samples,
  };
};
const resolveChartViewport = (input) => {
  const horizontal = input.chartType === 'horizontalBar';
  const categories = horizontal ? input.axes.yLeft.labels : input.axes.x.labels;
  const geometry = resolveChartGeometry({
    chartType: input.chartType,
    logicalSize: input.logicalSize,
    renderScale: input.renderScale,
    categories,
    totalSeriesCount: input.seriesCount ?? input.categoryNavigation?.seriesCount ?? 1,
    barSeriesCount: input.seriesCount ?? 1,
    legendRequested: input.legend.visible,
    viewportInput: input,
  });
  const rawScale = Number(input.renderScale);
  const scale = Number.isFinite(rawScale) && rawScale > 0
    ? Math.min(4, Math.max(0.05, rawScale))
    : 1;
  const axisFontSize = (axis) => Math.max(11, (Number(axis?.fontSize) || 11) * scale);
  const labelFontSize = Math.max(11, (Number(input.dataLabels?.fontSize) || 11) * scale);
  return resolveSpatialChartViewport({
    ...input,
    axes: {
      ...input.axes,
      x: {
        ...input.axes.x,
        measurements: measuredText(input.axes.x.labels, axisFontSize(input.axes.x)),
      },
      yLeft: {
        ...input.axes.yLeft,
        measurements: measuredText(input.axes.yLeft.labels, axisFontSize(input.axes.yLeft)),
      },
      ...(input.axes.yRight
        ? {
            yRight: {
              ...input.axes.yRight,
              measurements: measuredText(input.axes.yRight.labels, axisFontSize(input.axes.yRight)),
            },
          }
        : {}),
    },
    dataLabels: {
      ...input.dataLabels,
      measurements: measuredText(input.dataLabels?.labels, labelFontSize),
    },
    geometryStrategy: geometry.strategy,
  });
};

const measurementContractStrategy = resolveChartGeometry({
  chartType: 'horizontalBar',
  logicalSize: { width: 320, height: 180 },
  renderScale: 1,
  categories: ['类目'],
  totalSeriesCount: 1,
  barSeriesCount: 1,
}).strategy;
assert.throws(
  () => resolveSpatialChartViewport({
    chartType: 'horizontalBar',
    logicalSize: { width: 320, height: 180 },
    renderScale: 1,
    title: { visible: false, height: 0 },
    legend: { visible: false, position: 'none', height: 0 },
    axes: {
      x: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 11 },
      yLeft: { visible: true, type: 'category', labels: ['类目'], fontSize: 11 },
    },
    dataLabels: { visible: false, placement: 'inside', labels: [], fontSize: 11, laneCount: 1 },
    geometryStrategy: measurementContractStrategy,
  }),
  /axes\.x requires complete text measurements/,
  'viewport 入口必须拒绝缺少真实字体 metrics 的可见标签',
);
const {
  applyCategoryNavigatorRuntimeOption,
  buildCategoryNavigator,
  createCategoryWindowFrameScheduler,
  DASHBOARD_CATEGORY_NAVIGATOR_ID,
  focusCategoryNavigatorWindow,
  reconcileCategoryWindow,
  resolveCategoryValueLabelPacking,
  selectCategoryNavigatorWindowEvent,
} = await import(`${pathToFileURL(categoryNavigatorOutfile).href}?v=${Date.now()}`);

{
  let nextFrameId = 1;
  const callbacks = new Map();
  const cancelled = [];
  const committed = [];
  let clearCount = 0;
  const scheduler = createCategoryWindowFrameScheduler({
    requestFrame(callback) {
      const id = nextFrameId;
      nextFrameId += 1;
      callbacks.set(id, callback);
      return id;
    },
    cancelFrame(id) {
      cancelled.push(id);
    },
    commit(window) {
      committed.push(window);
    },
    clear() {
      clearCount += 1;
    },
  });

  scheduler.schedule({ startValue: 0, endValue: 8 });
  scheduler.schedule({ startValue: 18, endValue: 26 });
  scheduler.schedule({ startValue: 37, endValue: 45 });
  assert.equal(callbacks.size, 1, '同一动画帧只能申请一次窗口提交');
  callbacks.get(1)();
  assert.deepEqual(
    committed,
    [{ startValue: 37, endValue: 45 }],
    '同一帧连续窗口事件只提交最后一个窗口',
  );

  scheduler.schedule({ startValue: 75, endValue: 83 });
  scheduler.cancel();
  callbacks.get(2)();
  assert.deepEqual(committed, [{ startValue: 37, endValue: 45 }], '取消后不得提交待处理窗口');
  assert.deepEqual(cancelled, [2]);

  scheduler.schedule({ startValue: 9, endValue: 17 });
  scheduler.reset();
  callbacks.get(3)();
  assert.equal(clearCount, 1, '类目身份变化时必须清空旧窗口状态');
  assert.deepEqual(committed, [{ startValue: 37, endValue: 45 }], '重置后不得提交旧类目的待处理窗口');
  assert.deepEqual(cancelled, [2, 3]);
}
const { resolveRuntimeChartComponentRenderState } = await import(
  `${pathToFileURL(dashboardVisualStateOutfile).href}?v=${Date.now()}`
);
const runtimeRendererSource = await readFile(
  resolve('apps/shared/components/RuntimeChartRenderer.vue'),
  'utf8',
);
assert.doesNotMatch(
  runtimeRendererSource,
  /props\.renderState\s*\|\|/,
  'RuntimeChartRenderer 不得用显式 renderState 旁路运行时状态归一化',
);
assert.match(
  runtimeRendererSource,
  /renderState:\s*props\.renderState/,
  'RuntimeChartRenderer 必须把显式 renderState 交给统一运行时解析器',
);
const viewportSource = await readFile(resolve('apps/shared/chartViewport.ts'), 'utf8');
assert.doesNotMatch(viewportSource, /rotate\??:/, 'viewport 输入不应继续承载旋转决策');
assert.doesNotMatch(viewportSource, /0\.62|estimateTextWidth/, 'viewport 只能消费真实字体 metrics，不得保留第二套字符宽度估算');

const runtimeRendererSfc = parse(runtimeRendererSource, {
  filename: 'RuntimeChartRenderer.vue',
});
assert.ok(runtimeRendererSfc.descriptor.template, 'RuntimeChartRenderer 必须包含模板');
const compiledRuntimeRendererTemplate = compileTemplate({
  source: runtimeRendererSfc.descriptor.template.content,
  filename: 'RuntimeChartRenderer.vue',
  id: 'runtime-chart-renderer-mount-test',
  ssr: true,
  ssrCssVars: runtimeRendererSfc.descriptor.cssVars,
});
assert.deepEqual(
  compiledRuntimeRendererTemplate.errors,
  [],
  'RuntimeChartRenderer 模板必须能完成 SSR 编译',
);
await writeFile(runtimeRendererTemplateOutfile, compiledRuntimeRendererTemplate.code, 'utf8');
const { ssrRender: runtimeRendererSsrRender } = await import(
  `${pathToFileURL(runtimeRendererTemplateOutfile).href}?v=${Date.now()}`
);
const dashboardStateSource = await readFile(
  resolve('apps/shared/components/DashboardComponentState.vue'),
  'utf8',
);
const dashboardStateSfc = parse(dashboardStateSource, {
  filename: 'DashboardComponentState.vue',
});
assert.ok(dashboardStateSfc.descriptor.template, 'DashboardComponentState 必须包含模板');
const compiledDashboardStateTemplate = compileTemplate({
  source: dashboardStateSfc.descriptor.template.content,
  filename: 'DashboardComponentState.vue',
  id: 'dashboard-component-state-composition-test',
  ssr: true,
  ssrCssVars: dashboardStateSfc.descriptor.cssVars,
});
assert.deepEqual(
  compiledDashboardStateTemplate.errors,
  [],
  'DashboardComponentState 模板必须能完成 SSR 编译',
);
await writeFile(dashboardStateTemplateOutfile, compiledDashboardStateTemplate.code, 'utf8');
const { ssrRender: dashboardStateSsrRender } = await import(
  `${pathToFileURL(dashboardStateTemplateOutfile).href}?v=${Date.now()}`
);
const runtimeRendererWarnings = [];
async function renderRuntimeRendererTemplate({
  isTableChart,
  hasChartData,
  summary = '',
  rows = [],
  runtimeState = hasChartData ? 'ready' : 'empty',
  renderState,
}) {
  const effectiveRenderState = resolveRuntimeChartComponentRenderState({
    isTableChart,
    rows,
    hasChartData,
    runtimeState,
    renderState,
  });
  const runtimeRendererApp = createSSRApp({
    ssrRender: runtimeRendererSsrRender,
    setup() {
      return {
        isMetricChart: false,
        metricReady: false,
        effectiveRenderState,
        tokens: {},
        rootStyle: {},
        normalizedContainer: { width: 360, height: 240, role: 'panel', density: 'normal' },
        runtimeTypography: { family: 'SimSun, "宋体", STSong, serif', title: 13, axis: 12, dataLabel: 12, legend: 12, annotation: 12, minimumVisual: 11 },
        spec: { chartType: isTableChart ? 'table' : 'bar' },
        hasCategoryNavigator: false,
        runtimeGeometrySignature: undefined,
        serializedRenderedAxisTextBounds: '{}',
        serializedChartOption: '{}',
        runtimeTitleText: '',
        plotRef: null,
        isTableChart,
        resolvedTableColumns: [],
        resolvedTableRows: rows,
        tablePagination: false,
        resolvedTableScroll: {},
        hasChartData,
        chartSeriesAccessibilitySummary: summary,
        sharedHorizontalLabels: null,
        chartUpdateOptions: {
          notMerge: false,
          lazyUpdate: false,
          replaceMerge: ['series', 'xAxis', 'yAxis', 'grid', 'dataZoom'],
        },
        chartOption: summary
          ? { series: [{ name: '销售额', data: [12] }] }
          : { series: [{ data: [12] }] },
        handleChartClick() {},
        handleCategoryDataZoom() {},
        handleChartFinished() {},
      };
    },
  });
  runtimeRendererApp.config.warnHandler = (message) => {
    runtimeRendererWarnings.push(message);
  };
  runtimeRendererApp.component('DashboardComponentState', {
    props: ['renderState', 'tokens', 'kind'],
    ssrRender: dashboardStateSsrRender,
    setup(props) {
      const runtimeState = computed(() => {
        const state = props.renderState;
        if (state.issue?.kind === 'invalidDefinition') return 'invalid-config';
        if (state.issue?.kind === 'query') return 'query-error';
        if (state.phase === 'loading') return 'loading';
        if (state.content === 'empty') return 'empty';
        if (state.freshness === 'stale' && state.content === 'data') return 'stale-data';
        if (state.content === 'data') return 'ready';
        return 'unconfigured';
      });
      const stateStyle = computed(() => ({}));
      return { runtimeState, stateStyle };
    },
  });
  runtimeRendererApp.component('MetricCardRenderer', {
    setup() {
      return () => h('div', { 'data-metric-card-stub': 'mounted' });
    },
  });
  runtimeRendererApp.component('HorizontalBarLabelLayer', {
    setup() {
      return () => h('div', { 'data-horizontal-label-layer-stub': 'mounted' });
    },
  });
  runtimeRendererApp.component('a-table', {
    setup() {
      return () => h('div', { 'data-table-stub': 'mounted' });
    },
  });
  runtimeRendererApp.component('v-chart', {
    setup() {
      return () => h('div', { 'data-v-chart-stub': 'mounted' });
    },
  });
  return renderToString(runtimeRendererApp);
}

const tableReadyHtml = await renderRuntimeRendererTemplate({
  isTableChart: true,
  hasChartData: true,
});
assert.match(tableReadyHtml, /data-table-stub="mounted"/, '有数据表格必须挂载 a-table');
assert.doesNotMatch(tableReadyHtml, /data-v-chart-stub="mounted"/, '表格不能同时挂载 VChart');
assert.doesNotMatch(tableReadyHtml, /runtime-chart-empty/, '有数据表格不能同时渲染图表空态');

const tableNoDataHtml = await renderRuntimeRendererTemplate({
  isTableChart: true,
  hasChartData: false,
});
assert.match(tableNoDataHtml, /data-table-stub="mounted"/, '无数据表格仍由 a-table 自身处理空数据');
assert.doesNotMatch(tableNoDataHtml, /data-v-chart-stub="mounted"/, '无数据表格不能挂载 VChart');
assert.doesNotMatch(tableNoDataHtml, /runtime-chart-empty/, '无数据表格不能重复渲染图表空态');

const namedSeriesHtml = await renderRuntimeRendererTemplate({
  isTableChart: false,
  hasChartData: true,
  summary: '图表系列：销售额',
});
assert.match(namedSeriesHtml, /runtime-chart-series-summary/, '有命名系列时必须渲染 sr-only 系列摘要');
assert.match(
  namedSeriesHtml,
  /data-v-chart-stub="mounted"/,
  '有命名系列时仍必须挂载 VChart，不能被可访问摘要挤出渲染分支',
);

const unnamedSeriesHtml = await renderRuntimeRendererTemplate({
  isTableChart: false,
  hasChartData: true,
});
assert.doesNotMatch(unnamedSeriesHtml, /runtime-chart-series-summary/, '无命名系列时不渲染空摘要');
assert.match(unnamedSeriesHtml, /data-v-chart-stub="mounted"/, '无命名系列时仍必须挂载 VChart');

const chartNoDataHtml = await renderRuntimeRendererTemplate({
  isTableChart: false,
  hasChartData: false,
});
assert.doesNotMatch(chartNoDataHtml, /data-table-stub="mounted"/, '普通图表空态不能挂载 a-table');
assert.doesNotMatch(chartNoDataHtml, /data-v-chart-stub="mounted"/, '普通图表无数据时不能挂载 VChart');
assert.doesNotMatch(chartNoDataHtml, /runtime-chart-empty/, '普通图表无数据时默认 slot 必须由真实状态容器关闭');
assert.match(chartNoDataHtml, /暂无数据/, '普通图表无数据时必须只渲染共享空态');

const staleExplicitDataState = { phase: 'ready', content: 'data', freshness: 'refreshing' };
const loadingTableWithRowsHtml = await renderRuntimeRendererTemplate({
  isTableChart: true,
  hasChartData: false,
  rows: [{ value: 12 }],
  runtimeState: 'loading',
  renderState: staleExplicitDataState,
});
assert.doesNotMatch(loadingTableWithRowsHtml, /data-table-stub="mounted"/, 'loading 携带旧表格行时不能挂载 a-table');
assert.doesNotMatch(loadingTableWithRowsHtml, /data-v-chart-stub="mounted"/, 'loading 不能挂载 VChart');
assert.match(loadingTableWithRowsHtml, /正在加载数据/, 'loading 必须只渲染共享加载态');

const queryErrorWithRowsHtml = await renderRuntimeRendererTemplate({
  isTableChart: false,
  hasChartData: false,
  rows: [{ value: 12 }],
  runtimeState: 'query-error',
  renderState: {
    phase: 'error',
    content: 'data',
    freshness: 'stale',
    issue: { kind: 'query', code: 'CUSTOM_QUERY_FAILED', message: '自定义查询失败', retryable: true },
  },
});
assert.doesNotMatch(queryErrorWithRowsHtml, /data-table-stub="mounted"/, 'query-error 不能挂载 a-table');
assert.doesNotMatch(queryErrorWithRowsHtml, /data-v-chart-stub="mounted"/, 'query-error 携带旧数据时不能挂载 VChart');
assert.match(queryErrorWithRowsHtml, /自定义查询失败/, 'query-error 必须保留调用方错误详情');

const invalidConfigWithRowsHtml = await renderRuntimeRendererTemplate({
  isTableChart: true,
  hasChartData: false,
  rows: [{ value: 12 }],
  runtimeState: 'invalid-config',
  renderState: staleExplicitDataState,
});
assert.doesNotMatch(invalidConfigWithRowsHtml, /data-table-stub="mounted"/, 'invalid-config 携带旧表格行时不能挂载 a-table');
assert.doesNotMatch(invalidConfigWithRowsHtml, /data-v-chart-stub="mounted"/, 'invalid-config 不能挂载 VChart');
assert.match(invalidConfigWithRowsHtml, /图表定义已失效/, 'invalid-config 必须只渲染共享错误态');
assert.deepEqual(
  runtimeRendererWarnings,
  [],
  'RuntimeChartRenderer SSR 模板测试桩必须提供模板所需的全部 setup 绑定，禁止产生 Vue warning',
);

const verticalNavigatorInput = {
  chartType: 'combo',
  categoryCount: 163,
  plotWidth: 290,
  plotHeight: 156,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
  minimumCategorySpan: 64,
};
const verticalNavigator = buildCategoryNavigator(verticalNavigatorInput);
assert.equal(verticalNavigator.enabled, true);
assert.equal(verticalNavigator.orientation, 'horizontal');
assert.equal(verticalNavigator.visibleCount, 4);
assert.equal(verticalNavigator.band, 28);
assert.equal(verticalNavigator.option.id, DASHBOARD_CATEGORY_NAVIGATOR_ID);
assert.equal(verticalNavigator.option.type, 'slider');
assert.equal(verticalNavigator.option.orient, 'horizontal');
assert.equal(verticalNavigator.option.xAxisIndex, 0);
assert.equal('yAxisIndex' in verticalNavigator.option, false);
assert.deepEqual(
  [verticalNavigator.option.startValue, verticalNavigator.option.endValue],
  [0, verticalNavigator.visibleCount - 1],
);
assert.equal(verticalNavigator.option.zoomLock, true);
assert.equal(verticalNavigator.option.filterMode, 'filter');
assert.equal(verticalNavigator.option.showDataShadow, false);
assert.equal(verticalNavigator.option.showDetail, false);
assert.equal(verticalNavigator.option.brushSelect, false);
assert.equal(verticalNavigator.option.realtime, true);
assert.equal(Object.values(verticalNavigator.option).includes(undefined), false);

const solverConstrainedNavigator = buildCategoryNavigator({
  ...verticalNavigatorInput,
  maximumVisibleCount: 2,
});
assert.equal(solverConstrainedNavigator.enabled, true);
assert.equal(solverConstrainedNavigator.visibleCount, 2, '共享求解器容量必须收紧同一个横向 navigator');
assert.deepEqual(
  [solverConstrainedNavigator.option.startValue, solverConstrainedNavigator.option.endValue],
  [0, 1],
);

const horizontalNavigatorInput = {
  chartType: 'horizontalBar',
  categoryCount: 163,
  plotWidth: 300,
  plotHeight: 156,
  longestCategoryWidth: 100,
  longestValueLabelWidth: 54,
  labelHeight: 10,
  minimumCategorySpan: 26,
};
const horizontalNavigator = buildCategoryNavigator(horizontalNavigatorInput);
assert.equal(horizontalNavigator.enabled, true);
assert.equal(horizontalNavigator.orientation, 'vertical');
assert.equal(horizontalNavigator.visibleCount, 6);
assert.equal(horizontalNavigator.band, 18);
assert.equal(horizontalNavigator.option.id, DASHBOARD_CATEGORY_NAVIGATOR_ID);
assert.equal(horizontalNavigator.option.type, 'slider');
assert.equal(horizontalNavigator.option.orient, 'vertical');
assert.equal(horizontalNavigator.option.yAxisIndex, 0);
assert.equal('xAxisIndex' in horizontalNavigator.option, false);
assert.deepEqual(
  [horizontalNavigator.option.startValue, horizontalNavigator.option.endValue],
  [0, horizontalNavigator.visibleCount - 1],
);
assert.equal(horizontalNavigator.option.zoomLock, true);
assert.equal(horizontalNavigator.option.filterMode, 'filter');
assert.equal(horizontalNavigator.option.showDataShadow, false);
assert.equal(horizontalNavigator.option.showDetail, false);
assert.equal(horizontalNavigator.option.brushSelect, false);
assert.equal(horizontalNavigator.option.realtime, true);
assert.equal(Object.values(horizontalNavigator.option).includes(undefined), false);

const smallNavigator = buildCategoryNavigator({
  chartType: 'bar',
  categoryCount: 6,
  plotWidth: 720,
  plotHeight: 360,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 38,
  labelHeight: 10,
  minimumCategorySpan: 32,
});
assert.equal(smallNavigator.enabled, false);

const valueLabelHeavyNavigator = buildCategoryNavigator({
  chartType: 'combo',
  categoryCount: 21,
  plotWidth: 680,
  plotHeight: 240,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 96,
  labelHeight: 10,
  minimumCategorySpan: 34,
  minimumVisibleCategories: 2,
});
assert.equal(
  valueLabelHeavyNavigator.visibleCount >= 12,
  true,
  '类目导航容量不得把长数据标签当作硬槽宽而把 21 个常规类目裁成少数几个',
);
if (valueLabelHeavyNavigator.enabled) {
  assert.equal(valueLabelHeavyNavigator.option.height >= 28, true, '横向类目 slider 必须提供足够拖拽高度');
  assert.equal(valueLabelHeavyNavigator.option.handleSize, '80%', '横向类目 slider 手柄不能过小导致拖动困难');
}

const denseMultiSeriesReadableNavigator = buildCategoryNavigator({
  chartType: 'combo',
  categoryCount: 84,
  plotWidth: 160,
  plotHeight: 91,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 43,
  labelHeight: 11,
  minimumCategorySpan: 24,
  minimumVisibleCategories: 2,
  seriesCount: 3,
  valueLabelsVisible: true,
});
assert.equal(
  denseMultiSeriesReadableNavigator.visibleCount,
  Math.floor(160 / 24),
  '紧凑多系列图必须同时满足类目槽位与二维标签排布容量',
);
assert.equal(
  denseMultiSeriesReadableNavigator.visibleCount >= 2,
  true,
  '软容量不得回退成单点或隐藏数据，放不下时仍通过滑动轴阅读',
);

const labelPackingBoundedNavigator = buildCategoryNavigator({
  chartType: 'combo',
  categoryCount: 84,
  plotWidth: 160,
  plotHeight: 91,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 43,
  labelHeight: 11,
  minimumCategorySpan: 12,
  minimumVisibleCategories: 2,
  seriesCount: 3,
  valueLabelsVisible: true,
});
const labelPackingCapacity = resolveCategoryValueLabelPacking({
  plotWidth: 160,
  plotHeight: 91,
  labelWidth: 43,
  labelHeight: 11,
  seriesCount: 3,
  visible: true,
}).capacity;
assert.equal(
  labelPackingBoundedNavigator.visibleCount,
  Math.min(Math.floor(160 / 12), labelPackingCapacity),
  '多系列标签首窗必须受二维可排布面积约束，不能塞入注定重叠的类目数',
);
assert.equal(labelPackingBoundedNavigator.enabled, true);

function assertNavigatorDisabled(navigator, categoryCount, description) {
  assert.equal(navigator.enabled, false, `${description} 不得启用导航器`);
  assert.equal(navigator.band, 0, `${description} 不得预留交互带`);
  assert.equal(navigator.visibleCount, categoryCount, `${description} 必须保留完整类目数量`);
  assert.equal('option' in navigator, false, `${description} 不得生成 slider`);
}

for (const categoryCount of [0, 1, 2]) {
  assertNavigatorDisabled(
    buildCategoryNavigator({ ...verticalNavigatorInput, categoryCount }),
    categoryCount,
    `${categoryCount} 个类目`,
  );
}

for (const [field, value] of [
  ['plotWidth', 0],
  ['plotHeight', 0],
  ['plotWidth', Number.NaN],
  ['plotHeight', Number.NaN],
  ['plotWidth', Number.POSITIVE_INFINITY],
  ['plotHeight', Number.POSITIVE_INFINITY],
]) {
  assertNavigatorDisabled(
    buildCategoryNavigator({ ...verticalNavigatorInput, [field]: value }),
    163,
    `无效 ${field}`,
  );
}

for (const [field, value] of [
  ['plotWidth', 0],
  ['plotHeight', 0],
  ['plotWidth', Number.NaN],
  ['plotHeight', Number.NaN],
  ['plotWidth', Number.POSITIVE_INFINITY],
  ['plotHeight', Number.POSITIVE_INFINITY],
]) {
  assertNavigatorDisabled(
    buildCategoryNavigator({ ...horizontalNavigatorInput, [field]: value }),
    163,
    `横条图无效 ${field}`,
  );
}

const oneSlotNavigator = buildCategoryNavigator({ ...verticalNavigatorInput, plotWidth: 63 });
assert.equal(oneSlotNavigator.enabled, true, '不足两个最小槽位时仍必须保留单类目导航');
assert.equal(oneSlotNavigator.visibleCount, 1);
assert.deepEqual([oneSlotNavigator.option.startValue, oneSlotNavigator.option.endValue], [0, 0]);
assertNavigatorDisabled(
  buildCategoryNavigator({ ...verticalNavigatorInput, chartType: 'pie' }),
  163,
  '不支持的图表类型',
);

const policyConstrainedNavigator = buildCategoryNavigator({
  ...verticalNavigatorInput,
  minimumCategorySpan: 200,
});
assert.equal(
  policyConstrainedNavigator.visibleCount,
  1,
  '导航容量必须直接消费自适应策略给出的 minimumCategorySpan',
);

const navigatorSource = await readFile(resolve('apps/shared/categoryNavigator.ts'), 'utf8');
assert.doesNotMatch(
  navigatorSource,
  /option\??:\s*Record<string,\s*unknown>/,
  '导航器 option 必须是可供下游消费的窄类型',
);
assert.doesNotMatch(
  navigatorSource,
  /export type CategoryNavigator\s*=\s*\{[\s\S]*?enabled:\s*boolean;/,
  'CategoryNavigator 必须使用 enabled 判别联合，不能保留 boolean 与可选 option 的弱合同',
);
assert.match(
  navigatorSource,
  /export type CategoryNavigator\s*=\s*\|\s*\{[\s\S]*?enabled:\s*true;[\s\S]*?option:\s*CategoryNavigatorOption;[\s\S]*?\}\s*\|\s*\{[\s\S]*?enabled:\s*false;[\s\S]*?band:\s*0;[\s\S]*?option\?:\s*never;/,
  '启用导航必须提供窄类型 option，禁用导航必须明确 band=0 且不能携带 option',
);

const horizontal = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 560, height: 760 },
  renderScale: 0.4,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '706万'], fontSize: 30 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 84 }, (_, index) => `主产品-${index + 1}-水性环保系列`),
      fontSize: 30,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: [], fontSize: 30, laneCount: 1 },
});
assert.equal(horizontal.grid.containLabel, false);
assert.equal(horizontal.grid.left < 250, true);
assert.equal(horizontal.axes.yLeft.labelWidth > 0, true);
assert.equal(horizontal.axes.yLeft.labelWidth < horizontal.grid.left, true);
assert.equal(horizontal.plotAreaRatio >= 0.56, true);

const wideHorizontal = resolveChartViewport({
  ...horizontal,
  chartType: 'horizontalBar',
  logicalSize: { width: 1200, height: 720 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '9999万'], fontSize: 12 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: ['这是一个用于验证宽容器绝对上限的超长中文类目标签'.repeat(4)],
      fontSize: 12,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: ['9999万'], fontSize: 11, laneCount: 1 },
});
assert.equal(wideHorizontal.grid.left < 250, true, '宽容器长标签也必须遵守绝对左边界上限');
assert.equal(wideHorizontal.plotAreaRatio >= 0.56, true);

const scaledHorizontal = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 476, height: 340.8 },
  renderScale: 0.49,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '800'], fontSize: 20 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: ['这是一个必须完整保留的超长主产品名称'.repeat(3)],
      fontSize: 20,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: ['706.02万'], fontSize: 20, laneCount: 1 },
});
const scaledVisualWidth = 476 * 0.49;
assert.equal(
  scaledHorizontal.grid.left * 0.49 <= scaledVisualWidth * 0.31 + 0.001,
  true,
  '分数缩放时逻辑像素取整不得让横条图类目带突破 31% 视觉预算',
);

const compactNavigatedHorizontal = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 480, height: 344 },
  renderScale: 0.485,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '900万'], fontSize: 12.361 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 84 }, (_, index) => (
        index === 15 ? '大理石漆（液态瓷砖漆）-地坪漆' : `主产品-${index + 1}-水性环保系列`
      )),
      fontSize: 12.361,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: ['706.02万'], fontSize: 12.361, laneCount: 1 },
  categoryNavigation: {
    categoryCount: 84,
    longestCategoryWidth: 112,
    longestValueLabelWidth: 48,
    labelHeight: 12.361,
  },
});
assert.equal(compactNavigatedHorizontal.navigator.enabled, true, '密集横条图必须保留纵向滑动轴');
assert.equal(
  compactNavigatedHorizontal.navigator.visibleCount
    <= Math.max(1, Math.floor(compactNavigatedHorizontal.safePlot.height * 0.485 / (11 * 1.25))),
  true,
  '真实业务尺寸容量不得超过最终 safePlot 与最小字号派生行高给出的上界',
);
assert.equal(compactNavigatedHorizontal.navigator.visibleCount >= 1, true);
assert.equal(
  compactNavigatedHorizontal.plotAreaRatio >= 0.45,
  true,
  `多行类目带与滑动轴并存时绘图区利用率不得低于 45%：${compactNavigatedHorizontal.plotAreaRatio}`,
);

function comboFixture({ width, height, categories, labels } = {}) {
  const count = categories ?? labels?.length ?? 84;
  return {
    chartType: 'combo',
    seriesCount: 3,
    logicalSize: { width: width ?? 560, height: height ?? 360 },
    renderScale: 1,
    title: { visible: false, height: 0 },
    legend: { visible: true, position: 'bottom', height: 24 },
    axes: {
      x: {
        visible: true,
        type: 'category',
        labels: labels ?? Array.from({ length: count }, (_, index) => `类目-${index + 1}`),
        fontSize: 11,
      },
      yLeft: { visible: true, type: 'value', labels: ['0万', '20万'], fontSize: 10 },
      yRight: { visible: true, type: 'value', labels: ['0%', '500%'], fontSize: 10 },
    },
    dataLabels: {
      visible: true,
      placement: 'above',
      labels: Array.from({ length: count * 3 }, (_, index) => `${index}.00`),
      fontSize: 10,
      laneCount: 4,
    },
  };
}

const compactDualAxisFixture = comboFixture({ width: 240, height: 170, categories: 18 });
  compactDualAxisFixture.categoryNavigation = {
    categoryCount: 18,
    seriesCount: 3,
    longestCategoryWidth: 52,
  longestValueLabelWidth: 44,
  labelHeight: 10,
};
const compactDualAxis = resolveChartViewport(compactDualAxisFixture);
assert.equal(compactDualAxis.axes.yLeft.inside, false, '左数值轴标签必须使用独立 gutter');
assert.equal(compactDualAxis.axes.yRight.inside, false, '右数值轴标签必须使用独立 gutter');
assert.equal(
  compactDualAxis.grid.left >= compactDualAxis.axes.yLeft.labelWidth + compactDualAxis.axes.yLeft.margin,
  true,
  '左 gutter 必须容纳完整数值轴文字和安全间距',
);
assert.equal(
  compactDualAxis.grid.right >= compactDualAxis.axes.yRight.labelWidth + compactDualAxis.axes.yRight.margin,
  true,
  '右 gutter 必须容纳完整数值轴文字和安全间距',
);
assert.equal(compactDualAxis.grid.containLabel, false);
assert.equal(compactDualAxis.grid.outerBoundsMode, 'none');
assert.equal(compactDualAxis.navigator.enabled, true, '中等类目集缩小后必须出现 slider');
  assert.equal(compactDualAxis.navigator.orientation, 'horizontal');
const compactNavigatorTop = compactDualAxisFixture.logicalSize.height
  - compactDualAxis.navigator.option.bottom
  - compactDualAxis.navigator.option.height;
  assert.equal(
    compactNavigatorTop >= compactDualAxis.safePlot.bottom + compactDualAxis.axes.x.labelBand + 4 - 0.01,
    true,
    '横向 slider 必须位于 X 类目标签带下方并保留至少 4px 几何间隔',
  );
  assert.equal(compactDualAxis.axes.x.margin >= 4, true, 'compact 横轴不得再把标签 margin 压到 1px');
  assert.equal(compactDualAxis.legend.visible, false, '紧凑双轴图必须隐藏底部图例，把空间交还给绘图区与横向 slider');
  assert.equal(compactDualAxis.legend.band, 0, '视觉图例隐藏时不得继续占用底部 band');
  assert.equal(
    compactDualAxis.navigator.option.bottom >= compactDualAxis.legend.band + (compactDualAxis.legend.visible ? 4 : 0),
    true,
    '只有底部图例实际可见时，才需要图例与横向 slider 的独立间隔',
  );
assert.equal(
  compactNavigatorTop >= compactDualAxis.safePlot.bottom - 0.01,
  true,
  'navigator option 不得与 safePlot 相交',
);
assert.equal(compactDualAxis.safePlot.left >= compactDualAxis.grid.left, true);
assert.equal(
  compactDualAxis.safePlot.right
    <= compactDualAxisFixture.logicalSize.width - compactDualAxis.grid.right,
  true,
);
assert.equal(compactDualAxis.safePlot.top >= compactDualAxis.grid.top, true);
assert.equal(
  compactDualAxis.safePlot.bottom
    <= compactDualAxisFixture.logicalSize.height - compactDualAxis.grid.bottom,
  true,
);
assert.deepEqual(
  compactDualAxis.legend,
  {
    visible: false,
    position: 'none',
    mode: 'plain',
    band: 0,
  },
  '紧凑双轴图必须隐藏底部图例，避免和 slider/坐标轴争夺像素',
);

const mediumCategoryFixture = comboFixture({ width: 240, height: 170, categories: 9 });
  mediumCategoryFixture.categoryNavigation = {
    categoryCount: 9,
    seriesCount: 3,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 30,
  labelHeight: 10,
};
const mediumCompact = resolveChartViewport(mediumCategoryFixture);
assert.equal(mediumCompact.navigator.enabled, false, '中等类目集经测量可完整容纳时不得机械启用 slider');
const mediumExpanded = resolveChartViewport({
  ...mediumCategoryFixture,
  logicalSize: { width: 960, height: 520 },
});
assert.equal(mediumExpanded.navigator.enabled, false, '容量覆盖全集后 slider 必须自动消失');
const restoredCompact = resolveChartViewport(mediumCategoryFixture);
const rememberedWindow = {
  startValue: 3,
  endValue: Math.min(8, 3 + mediumCompact.navigator.visibleCount - 1),
  focusValue: 4,
};
assert.deepEqual(
  reconcileCategoryWindow({
    categoryCount: 9,
    visibleCount: restoredCompact.navigator.visibleCount,
    previous: rememberedWindow,
  }),
  reconcileCategoryWindow({
    categoryCount: 9,
    visibleCount: mediumCompact.navigator.visibleCount,
    previous: rememberedWindow,
  }),
  '放大隐藏导航后再次缩小必须恢复同一数据邻域',
);

const parentLimitFixture = comboFixture({ width: 1200, height: 520, categories: 163 });
parentLimitFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 112,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const parentLimitViewport = resolveChartViewport(parentLimitFixture);
assert.equal(parentLimitViewport.navigator.enabled, true, '父容器上限仍不足时 slider 必须持续保留');
assert.equal(parentLimitViewport.navigator.visibleCount < 163, true);

const verticalCategoryViewport = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: compactDualAxisFixture.logicalSize,
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 10 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: compactDualAxisFixture.axes.x.labels,
      fontSize: 10,
    },
  },
  dataLabels: { visible: true, placement: 'inside', labels: [], fontSize: 10, laneCount: 1 },
  categoryNavigation: compactDualAxisFixture.categoryNavigation,
});
assert.equal(compactDualAxis.navigator.orientation, 'horizontal');
assert.equal(verticalCategoryViewport.navigator.orientation, 'vertical', '类目轴 X->Y 后 slider 必须只改为上下方向');

const centeredWindow = reconcileCategoryWindow({
  categoryCount: 163,
  visibleCount: 12,
  previous: { startValue: 70, endValue: 90 },
});
assert.equal(centeredWindow.startValue <= 80 && centeredWindow.endValue >= 80, true);
assert.equal(centeredWindow.anchor, 'center');
assert.deepEqual(
  reconcileCategoryWindow({
    categoryCount: 163,
    visibleCount: 5,
    previous: { startValue: 142, endValue: 162 },
  }),
  { startValue: 158, endValue: 162, anchor: 'end' },
  '尾端锚点必须仍能到达最后类目',
);
assert.deepEqual(
  reconcileCategoryWindow({
    categoryCount: 163,
    visibleCount: 5,
    previous: { startValue: 70, endValue: 90, focusValue: 76 },
  }),
  { startValue: 74, endValue: 78, anchor: 'focus' },
  '容量变化必须优先保留 focus',
);

assert.equal(
  typeof selectCategoryNavigatorWindowEvent,
  'function',
  'Runtime datazoom 事件选择必须是可行为测试的纯函数',
);
assert.equal(
  typeof applyCategoryNavigatorRuntimeOption,
  'function',
  'Runtime navigator option 包装必须是可行为测试的纯函数',
);
assert.equal(
  typeof focusCategoryNavigatorWindow,
  'function',
  '图表点击焦点必须通过可行为测试的纯函数写入窗口状态',
);

const focusWindowOption = {
  xAxis: { type: 'category', data: Array.from({ length: 20 }, (_, index) => `C${index}`) },
  series: [{ data: Array.from({ length: 20 }, (_, index) => index) }],
  dataZoom: [{
    id: DASHBOARD_CATEGORY_NAVIGATOR_ID,
    type: 'slider',
    orient: 'horizontal',
    xAxisIndex: 0,
    startValue: 6,
    endValue: 9,
  }],
};
assert.deepEqual(
  focusCategoryNavigatorWindow({
    option: focusWindowOption,
    previous: { startValue: 6, endValue: 9 },
    focusValue: 8,
  }),
  { startValue: 6, endValue: 9, focusValue: 8 },
  '点击必须写入 raw source focus，同时保留当前窗口首尾',
);
assert.deepEqual(
  focusCategoryNavigatorWindow({
    option: {
      xAxis: { type: 'category', data: Array.from({ length: 20 }, (_, index) => `C${index}`) },
      series: [{ data: Array.from({ length: 20 }, (_, index) => index) }],
    },
    previous: null,
    focusValue: 12,
  }),
  { startValue: 0, endValue: 19, focusValue: 12 },
  'slider 暂未出现时也必须保存焦点，缩小后才能回到同一数据邻域',
);

const eventSystemNavigator = {
  id: DASHBOARD_CATEGORY_NAVIGATOR_ID,
  type: 'slider',
  orient: 'horizontal',
  xAxisIndex: 0,
  startValue: 0,
  endValue: 2,
};
const eventOption = {
  xAxis: { type: 'category', data: Array.from({ length: 11 }, (_, index) => `C${index}`) },
  series: [{ data: Array.from({ length: 11 }, (_, index) => index) }],
  dataZoom: [
    { id: 'legacy-inside', type: 'inside', xAxisIndex: 0 },
    eventSystemNavigator,
  ],
};
const selectWindow = (event, option = eventOption) => selectCategoryNavigatorWindowEvent({
  option,
  event,
});

function runtimeNavigatorOption(categoryCount, visibleCount) {
  return {
    xAxis: {
      type: 'category',
      data: Array.from({ length: categoryCount }, (_, index) => `C${index}`),
    },
    series: [{ data: Array.from({ length: categoryCount }, (_, index) => index) }],
    dataZoom: [{
      id: DASHBOARD_CATEGORY_NAVIGATOR_ID,
      type: 'slider',
      orient: 'horizontal',
      xAxisIndex: 0,
      startValue: 0,
      endValue: visibleCount - 1,
    }],
  };
}

function selectAndApplyNavigatorWindow({
  categoryCount = 20,
  visibleCount,
  startValue,
  endValue,
  focusValue,
}) {
  const option = runtimeNavigatorOption(categoryCount, visibleCount);
  const selected = selectCategoryNavigatorWindowEvent({
    option,
    event: {
      dataZoomId: DASHBOARD_CATEGORY_NAVIGATOR_ID,
      startValue,
      endValue,
      ...(focusValue === undefined ? {} : { focusValue }),
    },
  });
  assert.notEqual(selected, null, '合法系统 navigator 事件必须产生窗口状态');
  const applied = applyCategoryNavigatorRuntimeOption(option, selected);
  return {
    selected,
    appliedWindow: [applied.dataZoom[0].startValue, applied.dataZoom[0].endValue],
  };
}

for (const visibleCount of [2, 4, 6]) {
  const stableWindows = [
    { name: '首窗', startValue: 0, endValue: visibleCount - 1 },
    { name: '中窗', startValue: 7, endValue: 7 + visibleCount - 1 },
    { name: '尾窗', startValue: 20 - visibleCount, endValue: 19 },
  ];
  for (const window of stableWindows) {
    const result = selectAndApplyNavigatorWindow({ visibleCount, ...window });
    assert.deepEqual(
      result.appliedWindow,
      [window.startValue, window.endValue],
      `容量 ${visibleCount} 的${window.name}必须在 event→apply 后逐项稳定`,
    );
    assert.deepEqual(
      result.selected,
      { startValue: window.startValue, endValue: window.endValue },
      `容量 ${visibleCount} 的普通范围事件不得合成 focus`,
    );
  }
}

const resizeAnchorCases = [
  {
    name: '显式 focus',
    previous: { startValue: 6, endValue: 9, focusValue: 8 },
    smaller: [8, 9],
    larger: [6, 11],
  },
  {
    name: '首端',
    previous: { startValue: 0, endValue: 3 },
    smaller: [0, 1],
    larger: [0, 5],
  },
  {
    name: '尾端',
    previous: { startValue: 16, endValue: 19 },
    smaller: [18, 19],
    larger: [14, 19],
  },
  {
    name: '几何中心',
    previous: { startValue: 6, endValue: 9 },
    smaller: [7, 8],
    larger: [5, 10],
  },
];
for (const resizeCase of resizeAnchorCases) {
  for (const [visibleCount, expected, direction] of [
    [2, resizeCase.smaller, '缩小'],
    [6, resizeCase.larger, '扩大'],
  ]) {
    const applied = applyCategoryNavigatorRuntimeOption(
      runtimeNavigatorOption(20, visibleCount),
      resizeCase.previous,
    );
    assert.deepEqual(
      [applied.dataZoom[0].startValue, applied.dataZoom[0].endValue],
      expected,
      `容量${direction}时必须按${resizeCase.name}调整窗口`,
    );
  }
}

for (const normalizedCase of [
  { startValue: 8, endValue: 5, expected: [5, 8], name: '反向范围' },
  { startValue: -5, endValue: 3, expected: [0, 3], name: '首端越界范围' },
  { startValue: 25, endValue: 16, expected: [16, 19], name: '尾端反向越界范围' },
]) {
  const result = selectAndApplyNavigatorWindow({ visibleCount: 4, ...normalizedCase });
  assert.deepEqual(result.appliedWindow, normalizedCase.expected, `${normalizedCase.name}必须先归一化再稳定应用`);
}

assert.deepEqual(
  selectWindow({ dataZoomId: DASHBOARD_CATEGORY_NAVIGATOR_ID, startValue: 3, endValue: 5 }),
  { startValue: 3, endValue: 5 },
  '直接事件必须按系统 navigator id 精确匹配',
);
assert.deepEqual(
  selectWindow({ dataZoomIndex: 1, start: 20, end: 40 }),
  { startValue: 2, endValue: 4 },
  '无 id 事件必须按系统 navigator 的实际 index 精确匹配并换算百分比',
);
assert.deepEqual(
  selectWindow({
    batch: [
      { dataZoomId: 'legacy-inside', startValue: 0, endValue: 1 },
      { dataZoomId: DASHBOARD_CATEGORY_NAVIGATOR_ID, startValue: 6, endValue: 8 },
    ],
  }),
  { startValue: 6, endValue: 8 },
  'batch 必须严格过滤异源 zoom 并选中系统 navigator',
);
assert.equal(
  selectWindow({ dataZoomId: 'legacy-inside', dataZoomIndex: 1, startValue: 3, endValue: 5 }),
  null,
  '异源 id 不得因 index 碰巧一致而写入系统窗口',
);
assert.equal(
  selectWindow({ dataZoomIndex: 0, startValue: 3, endValue: 5 }),
  null,
  '异源 dataZoomIndex 不得写入系统窗口',
);
assert.equal(
  selectWindow({ startValue: 3, endValue: 5 }),
  null,
  '多 dataZoom option 不得接受完全无标识事件',
);
assert.deepEqual(
  selectWindow(
    { startValue: 3, endValue: 5 },
    { ...eventOption, dataZoom: [eventSystemNavigator] },
  ),
  { startValue: 3, endValue: 5 },
  '只有一个 dataZoom 且它是系统 navigator 时才允许无标识 fallback',
);
assert.equal(
  selectWindow(
    { dataZoomId: DASHBOARD_CATEGORY_NAVIGATOR_ID, startValue: 0, endValue: 1 },
    { ...eventOption, xAxis: { type: 'category', data: [] }, series: [{ data: [] }] },
  ),
  null,
  '类目源数据为空时不得更新交互窗口',
);
assert.deepEqual(
  selectWindow({ dataZoomIndex: 1, startValue: 20, endValue: -5 }),
  { startValue: 0, endValue: 10 },
  '反向且越界的源索引范围必须排序并钳制到合法边界',
);
assert.equal(
  selectWindow({ dataZoomIndex: 1, start: 'bad', end: Number.NaN }),
  null,
  '完全非法的范围不得产生交互状态',
);

const autoLayout = (params) => ({ mappedDataIndex: params.dataIndex });
const explicitLayout = { hideOverlap: false };
const runtimeInputOption = {
  xAxis: { type: 'value' },
  yAxis: { type: 'category', data: ['A', 'B', 'C', 'D', 'E'] },
  dataZoom: [{
    id: DASHBOARD_CATEGORY_NAVIGATOR_ID,
    type: 'slider',
    orient: 'vertical',
    yAxisIndex: 0,
    startValue: 0,
    endValue: 2,
  }],
  series: [
    {
      __dashboardHorizontalBarLabelLayout: true,
      label: { position: 'auto' },
      labelLayout: autoLayout,
      data: [5, -5, 0, 8, -8],
    },
    {
      __dashboardHorizontalBarLabelLayout: true,
      label: { position: 'right' },
      labelLayout: explicitLayout,
      data: [5, -5, 0, 8, -8],
    },
  ],
};
const runtimePreparedOption = applyCategoryNavigatorRuntimeOption(
  runtimeInputOption,
  { startValue: 2, endValue: 4 },
);
assert.deepEqual(
  [runtimePreparedOption.dataZoom[0].startValue, runtimePreparedOption.dataZoom[0].endValue],
  [2, 4],
);
assert.deepEqual(
  runtimePreparedOption.series[0].labelLayout({ dataIndex: 0 }),
  { mappedDataIndex: 2 },
  'auto 横条回调必须把 filtered index 映射回 raw source index',
);
assert.equal(runtimePreparedOption.series[1].labelLayout, explicitLayout, '显式标签位置不得被包装');
assert.equal(runtimePreparedOption.yAxis.data.length, 5);
assert.equal(runtimePreparedOption.series.every((series) => series.data.length === 5), true);
assert.deepEqual(runtimeInputOption.dataZoom[0].startValue, 0, '纯 option 协调不得反向修改输入');

const combo = resolveChartViewport(comboFixture({ width: 560, height: 360, categories: 84 }));
assert.equal(combo.grid.containLabel, false);
assert.equal(combo.grid.outerBoundsMode, 'none');
assert.equal(combo.axes.yLeft.inside, false);
assert.equal(combo.axes.yRight.inside, false);
assert.equal(combo.grid.left >= combo.axes.yLeft.labelWidth + combo.axes.yLeft.margin, true);
assert.equal(combo.grid.right >= combo.axes.yRight.labelWidth + combo.axes.yRight.margin, true);
assert.equal(combo.axes.x.fontSize >= 9 && combo.axes.x.fontSize <= 11, true);
assert.equal(combo.axes.x.slotWidth > 0, true);
assert.equal(combo.axes.x.wrapMode, 'single-line', '密集类目转为竖排后不应继续插入两行换行');
assert.equal(combo.axes.x.maxLines, 1);
assert.equal(combo.axes.x.labelBand + 24 <= 360 * 0.22 + 1, true, '横轴文字带与底部图例不能挤占超过约 22% 视觉高度');
assert.equal(combo.plotAreaRatio >= 0.56, true, '独立双轴 gutter 不得让绘图区低于可读布局下限');

const compressedDenseCombo = comboFixture({ width: 598, height: 322, categories: 163 });
compressedDenseCombo.renderScale = 0.485;
const compressedDenseViewport = resolveChartViewport(compressedDenseCombo);
assert.equal(
  compressedDenseViewport.axes.x.wrapMode,
  'staggered-wrap',
  '缩放后净跨轴空间不足以容纳完整竖排文本时，应切换为单行错层横排',
);
assert.equal(compressedDenseViewport.axes.x.maxLines, 1);
assert.equal(
  compressedDenseViewport.axes.x.inside,
  false,
  '密集类目标签也必须留在独立外部带，不得侵入 safePlot',
);
assert.equal(
  compressedDenseViewport.axes.x.labelBand > 0,
  true,
  '密集类目标签必须拥有独立布局带',
);

const expanded = resolveChartViewport(comboFixture({ width: 1200, height: 520, categories: 21 }));
assert.equal(expanded.axes.x.fontSize, combo.axes.x.fontSize, 'viewport 不得为密集类目降低 geometry 指定的横轴字号');
assert.equal(expanded.axes.x.wrapMode, 'single-line');
assert.equal(expanded.axes.x.maxLines, 1);

const hiddenXAxis = comboFixture({ width: 560, height: 360, categories: 84 });
hiddenXAxis.axes.x.visible = false;
const hiddenXAxisViewport = resolveChartViewport(hiddenXAxis);
assert.equal(hiddenXAxisViewport.axes.x.labelBand, 0, '关闭横轴标签时不应计算完整文字带');
assert.equal(hiddenXAxisViewport.grid.bottom < combo.grid.bottom, true, '关闭横轴标签时底部 grid 必须收缩');

const comboRoundTrip = resolveChartViewport(comboFixture({ width: 560, height: 360, categories: 84 }));
assert.deepEqual(comboRoundTrip, combo, 'resize 往返后必须恢复相同输出，不能缓存旧尺寸');

const singleCategory = resolveChartViewport(comboFixture({
  width: 560,
  height: 360,
  labels: ['唯一类目'],
}));
assert.equal(singleCategory.axes.x.fontSize, 11);
assert.equal(singleCategory.axes.x.wrapMode, 'single-line');

for (const labels of [
  Array.from({ length: 30 }, (_, index) => `这是较长的中文分类名称${index + 1}`),
  Array.from({ length: 30 }, (_, index) => `Long English category name ${index + 1}`),
]) {
  const denseLongLabels = resolveChartViewport(comboFixture({ width: 420, height: 260, labels }));
  assert.notEqual(denseLongLabels.axes.x.wrapMode, 'single-line', '交叉轴放不下的长标签必须转为横排换行');
  assert.ok(denseLongLabels.axes.x.maxLines >= 1 && denseLongLabels.axes.x.maxLines <= 2, '长标签不得突破两行布局上限');
  assert.equal(
    denseLongLabels.grid.left >= denseLongLabels.axes.yLeft.labelWidth + denseLongLabels.axes.yLeft.margin,
    true,
  );
  assert.equal(
    denseLongLabels.grid.right >= denseLongLabels.axes.yRight.labelWidth + denseLongLabels.axes.yRight.margin,
    true,
  );
}

const withoutRightAxis = comboFixture({ width: 560, height: 360, categories: 12 });
delete withoutRightAxis.axes.yRight;
const singleAxis = resolveChartViewport(withoutRightAxis);
assert.equal(singleAxis.axes.yLeft.inside, false);
assert.equal(singleAxis.axes.yRight.inside, false);
assert.equal(singleAxis.axes.yRight.labelWidth, 0);

const verticalWithLabels = resolveChartViewport({
  chartType: 'combo',
  logicalSize: { width: 720, height: 360 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: true, position: 'bottom', height: 24 },
  axes: {
    x: { visible: true, type: 'category', labels: ['1月', '2月'], fontSize: 10 },
    yLeft: { visible: true, type: 'value', labels: ['0', '500'], fontSize: 10 },
    yRight: { visible: true, type: 'value', labels: ['0%', '100%'], fontSize: 10 },
  },
  dataLabels: {
    visible: true,
    placement: 'above',
    labels: ['120', '150', '82%'],
    fontSize: 12,
    laneCount: 4,
  },
});
assert.equal(verticalWithLabels.grid.top <= 10, true, '数据标签由局部布局处理，不应预留整块顶部空白');
assert.equal(verticalWithLabels.plotAreaRatio >= 0.56, true);

const horizontalInside = resolveChartViewport({
  chartType: 'horizontalBar',
  logicalSize: { width: 560, height: 420 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '200'], fontSize: 10 },
    yLeft: { visible: true, type: 'category', labels: ['1月', '2月'], fontSize: 10 },
  },
  dataLabels: {
    visible: true,
    placement: 'inside',
    labels: ['120', '150'],
    fontSize: 12,
    laneCount: 1,
  },
});
assert.equal(horizontalInside.grid.right <= 24, true, '条内标签不应继续占用右侧外部安全区');
assert.equal(horizontalInside.grid.left <= 560 * 0.32 + 10, true, '横条图左侧类目名称带不得超过视觉宽度 32% 加边缘');
assert.equal(horizontalInside.axes.yLeft.inside, false, '横条图类目轴必须保留独立外部信息带');

function horizontalLabelReserveViewport({
  placement = 'right',
  labels = ['100'],
  visible = true,
  width = 400,
  height = 240,
  renderScale = 1,
  categoryCount = 3,
  fontSize = 12,
} = {}) {
  return resolveChartViewport({
    chartType: 'horizontalBar',
    logicalSize: { width, height },
    renderScale,
    title: { visible: false, height: 0 },
    legend: { visible: false, position: 'none', height: 0 },
    axes: {
      x: { visible: true, type: 'value', labels: ['-100', '0', '100'], fontSize: 10 },
      yLeft: {
        visible: true,
        type: 'category',
        labels: Array.from({ length: categoryCount }, () => 'A'),
        fontSize: 10,
      },
    },
    dataLabels: {
      visible,
      placement,
      labels,
      fontSize,
      laneCount: 1,
      distance: 4,
    },
    categoryNavigation: {
      categoryCount,
      longestCategoryWidth: 10,
      longestValueLabelWidth: 80,
      labelHeight: 12,
    },
  });
}

const shortRightLabelViewport = horizontalLabelReserveViewport({ labels: ['100'] });
const longRightLabelViewport = horizontalLabelReserveViewport({ labels: ['100.00万元'] });
const scaledRightLabelViewport = horizontalLabelReserveViewport({ labels: ['100.00万元'], renderScale: 0.5 });
const longInsideLabelViewport = horizontalLabelReserveViewport({ placement: 'inside', labels: ['100.00万元'] });
const hiddenRightLabelViewport = horizontalLabelReserveViewport({ labels: ['100.00万元'], visible: false });

assert.equal(
  longRightLabelViewport.grid.right > shortRightLabelViewport.grid.right,
  true,
  '显式 right 外部标签带必须随完整格式化标签宽度增长',
);
assert.equal(
  scaledRightLabelViewport.grid.right * 0.5 < longRightLabelViewport.grid.right,
  true,
  'right reserve 的视觉宽度必须随 renderScale 收敛',
);
assert.equal(hiddenRightLabelViewport.grid.right, longInsideLabelViewport.grid.right, '隐藏标签不得预留 right 外部标签带');
assert.equal(
  longRightLabelViewport.safePlot.width < longInsideLabelViewport.safePlot.width,
  true,
  'right reserve 必须进入最终 safePlot 宽度预算',
);

for (const logicalSize of [{ width: 100, height: 100 }, { width: 240, height: 170 }]) {
  const tinyRightViewport = horizontalLabelReserveViewport({
    ...logicalSize,
    labels: ['99999999'],
    categoryCount: 21,
    fontSize: 8,
  });
  assert.equal(
    tinyRightViewport.safePlot.width >= 8 - 1e-6,
    true,
    `${logicalSize.width}x${logicalSize.height} 必须保留至少 8px safePlot 宽度: ${JSON.stringify({ grid: tinyRightViewport.grid, safePlot: tinyRightViewport.safePlot })}`,
  );
  assert.equal(
    tinyRightViewport.grid.left + tinyRightViewport.grid.right < logicalSize.width,
    true,
    `${logicalSize.width}x${logicalSize.height} 的 right reserve 不得吞掉整个绘图区`,
  );
  assert.equal(tinyRightViewport.navigator.visibleCount >= 1, true, `${logicalSize.width}x${logicalSize.height} 必须至少保留一个可读类目`);
}

const dualAxisRightLabels = resolveChartViewport({
  chartType: 'combo',
  logicalSize: { width: 720, height: 360 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: true, position: 'bottom', height: 24 },
  axes: {
    x: { visible: true, type: 'category', labels: ['1月', '2月'], fontSize: 10 },
    yLeft: { visible: true, type: 'value', labels: ['0', '500'], fontSize: 10 },
    yRight: { visible: true, type: 'value', labels: ['0%', '100%'], fontSize: 10 },
  },
  dataLabels: {
    visible: true,
    placement: 'right',
    labels: ['这是一个很长的右侧数据标签'],
    fontSize: 12,
    laneCount: 1,
  },
});
assert.equal(
  dualAxisRightLabels.grid.right
    >= dualAxisRightLabels.axes.yRight.labelWidth + dualAxisRightLabels.axes.yRight.margin,
  true,
  '右数值轴 gutter 必须与数据标签布局互不侵入',
);

const tiny = resolveChartViewport({
  chartType: 'bar',
  logicalSize: { width: 180, height: 128 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'category', labels: ['分类一', '分类二', '分类三'], fontSize: 9 },
    yLeft: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 9 },
  },
  dataLabels: { visible: false, placement: 'above', labels: [], fontSize: 9, laneCount: 1 },
});
assert.equal(tiny.plotAreaRatio >= 0.3, true);
assert.equal(tiny.grid.left + tiny.grid.right < 180, true);
assert.equal(tiny.grid.top + tiny.grid.bottom < 128, true);

const extremelyTiny = resolveChartViewport(comboFixture({ width: 80, height: 60, categories: 20 }));
assert.equal(Number.isFinite(extremelyTiny.plotAreaRatio), true);
assert.equal(extremelyTiny.grid.left + extremelyTiny.grid.right < 80, true);
assert.equal(extremelyTiny.grid.top + extremelyTiny.grid.bottom < 60, true);
assert.equal(extremelyTiny.axes.x.fontSize >= 9, true);

function assertSafeTinyViewport(viewport, description, logicalSize) {
  for (const inset of ['top', 'right', 'bottom', 'left']) {
    assert.equal(
      Number.isFinite(viewport.grid[inset]) && viewport.grid[inset] >= 0,
      true,
      `${description} 的 grid.${inset} 必须是非负有限值`,
    );
  }
  assert.equal(viewport.grid.left + viewport.grid.right < logicalSize.width, true, `${description} 必须保留正 plot 宽度`);
  assert.equal(viewport.grid.top + viewport.grid.bottom < logicalSize.height, true, `${description} 必须保留正 plot 高度`);
  assert.equal(viewport.plotAreaRatio > 0, true, `${description} 的 plotAreaRatio 必须为正`);
}

for (const [logicalSize, scale, description] of [
  [{ width: 80, height: 60 }, 1, '80x60 最小视觉尺寸'],
  [{ width: 80, height: 60 }, 4, '最高合法缩放'],
  [{ width: 400, height: 300 }, 0.22, '指挥屏最低缩放下的最小视觉尺寸'],
  [{ width: 80, height: 60 }, Number.NaN, 'NaN 缩放'],
  [{ width: 80, height: 60 }, 0, '零缩放'],
  [{ width: 80, height: 60 }, Number.POSITIVE_INFINITY, '无限缩放'],
]) {
  const tinyNavigationFixture = comboFixture({ ...logicalSize, categories: 163 });
  tinyNavigationFixture.renderScale = scale;
  tinyNavigationFixture.categoryNavigation = {
    categoryCount: 163,
    longestCategoryWidth: 48,
    longestValueLabelWidth: 54,
    labelHeight: 10,
  };
  const tinyViewport = resolveChartViewport(tinyNavigationFixture);
  assertSafeTinyViewport(tinyViewport, description, logicalSize);
  assert.equal(tinyViewport.navigator.enabled, true, `${description}的极小图必须保留单类目导航，不能回退全集`);
  assert.equal(tinyViewport.navigator.visibleCount >= 1, true, `${description}的极小图必须展示至少一个完整类目`);
  assert.deepEqual(
    [tinyViewport.navigator.option.startValue, tinyViewport.navigator.option.endValue],
    [0, tinyViewport.navigator.visibleCount - 1],
    `${description}的导航首窗必须与动态容量一致`,
  );
}

const compressedNavigatorFixture = comboFixture({ width: 598, height: 322, categories: 163 });
compressedNavigatorFixture.renderScale = 0.485;
compressedNavigatorFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const compressedNavigatorViewport = resolveChartViewport(compressedNavigatorFixture);
const compressedNavigatorBaseline = resolveChartViewport({
  ...compressedNavigatorFixture,
  categoryNavigation: undefined,
});
assert.equal(compressedNavigatorViewport.navigator.enabled, true, '163 个类目的纵向图必须启用横向类目导航');
assert.equal(compressedNavigatorViewport.navigator.orientation, 'horizontal');
assert.equal(compressedNavigatorViewport.navigator.visibleCount < 163, true);
const semanticStarvedFixture = comboFixture({ width: 598, height: 202, categories: 25 });
semanticStarvedFixture.renderScale = 344.89 / 598;
semanticStarvedFixture.legend.height = Math.ceil(24 / semanticStarvedFixture.renderScale);
semanticStarvedFixture.axes.yLeft.labels = ['0.00万', '1,000.00万'];
semanticStarvedFixture.axes.yRight.labels = ['0.00%', '80.00%'];
semanticStarvedFixture.categoryNavigation = {
  categoryCount: 25,
  seriesCount: 3,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const semanticStarvedViewport = resolveChartViewport(semanticStarvedFixture);
assert.equal(semanticStarvedViewport.legend.visible, false, '空间受压时必须由统一几何策略隐藏视觉图例，优先保留核心数据和导航');
assert.equal(semanticStarvedViewport.legend.position, 'none');
assert.equal(semanticStarvedViewport.legend.mode, 'plain');
assert.equal(semanticStarvedViewport.legend.band, 0);
assert.equal(semanticStarvedViewport.navigator.enabled, true, '空间受压仍必须保留完整类目导航');
const moderateSemanticStarvedFixture = comboFixture({ width: 741, height: 313.5, categories: 25 });
moderateSemanticStarvedFixture.renderScale = 427.22 / 741;
moderateSemanticStarvedFixture.legend.height = Math.ceil(24 / moderateSemanticStarvedFixture.renderScale);
moderateSemanticStarvedFixture.axes.yLeft.labels = ['0.00万', '1,000.00万'];
moderateSemanticStarvedFixture.axes.yRight.labels = ['0.00%', '80.00%'];
moderateSemanticStarvedFixture.categoryNavigation = {
  categoryCount: 25,
  seriesCount: 3,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const moderateSemanticStarvedViewport = resolveChartViewport(moderateSemanticStarvedFixture);
assert.equal(moderateSemanticStarvedViewport.legend.visible, true, '宽度足够且底部带可容纳时，紧凑 slider 图仍必须保留视觉图例');
assert.equal(moderateSemanticStarvedViewport.legend.position, 'bottom');
assert.equal(moderateSemanticStarvedViewport.legend.mode, 'scroll');
assert.equal(moderateSemanticStarvedViewport.navigator.enabled, true);
const tallSemanticNavigatorFixture = {
  ...moderateSemanticStarvedFixture,
  logicalSize: { width: 741, height: 520 },
};
const tallSemanticNavigatorViewport = resolveChartViewport(tallSemanticNavigatorFixture);
assert.equal(tallSemanticNavigatorViewport.navigator.enabled, true, '高度充足但宽度仍不足时必须继续保留 slider');
assert.equal(tallSemanticNavigatorViewport.legend.visible, true, '高度充足时多系列视觉图例必须恢复显示');
assert.equal(tallSemanticNavigatorViewport.legend.position, 'bottom');
assert.equal(tallSemanticNavigatorViewport.legend.mode, 'scroll');
const axisCapacityBaselineFixture = {
  ...compressedNavigatorFixture,
  legend: { visible: false, position: 'none', height: 0 },
};
const axisCapacityBaselineViewport = resolveChartViewport(axisCapacityBaselineFixture);
const wideInsideAxisFixture = {
  ...axisCapacityBaselineFixture,
  axes: {
    ...axisCapacityBaselineFixture.axes,
    yLeft: { visible: true, type: 'value', labels: ['0.00万', '250.00万'], fontSize: 10 },
    yRight: { visible: true, type: 'value', labels: ['0.00%', '1,000.00%'], fontSize: 10 },
  },
};
const wideInsideAxisViewport = resolveChartViewport(wideInsideAxisFixture);
assert.ok(
  wideInsideAxisViewport.safePlot.width < axisCapacityBaselineViewport.safePlot.width,
  '更宽的双数值轴 gutter 必须从最终 safePlot 宽度中扣除',
);
const compressedNavigatorExpectedSlotWidth = (
  compressedNavigatorFixture.logicalSize.width
  - compressedNavigatorViewport.grid.left
  - compressedNavigatorViewport.grid.right
) / compressedNavigatorViewport.navigator.visibleCount;
assert.equal(
  Math.abs(compressedNavigatorViewport.axes.x.slotWidth - compressedNavigatorExpectedSlotWidth) < 0.01,
  true,
  '导航启用后横轴槽宽必须按最终 plot 宽度与可见类目数重算',
);
assert.equal(
  compressedNavigatorViewport.axes.x.slotWidth > 20,
  true,
  '导航启用后横轴槽宽不得继续停留在约 3.5px 的全量类目结果',
);
assert.equal(
  compressedNavigatorViewport.grid.bottom > compressedNavigatorBaseline.grid.bottom,
  true,
  '横向类目导航必须从底部 grid 预留独立交互带',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.band * compressedNavigatorFixture.renderScale - 28) < 0.01,
  true,
  '横向导航带在屏幕上必须保留约 28px 的可拖动空间',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.option.height * compressedNavigatorFixture.renderScale - 28) < 0.01,
  true,
  '横向导航 option 高度必须提供更易拖动的 28px 视觉值',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.option.left - compressedNavigatorViewport.grid.left) < 0.01,
  true,
  '横向导航 option 左侧必须与最终 plot 左侧对齐',
);
assert.equal(
  Math.abs(compressedNavigatorViewport.navigator.option.right - compressedNavigatorViewport.grid.right) < 0.01,
  true,
  '横向导航 option 右侧必须与最终 plot 右侧对齐',
);
const compressedNavigatorLegendBand = compressedNavigatorViewport.legend.visible
  ? compressedNavigatorViewport.legend.band
  : 0;
assert.equal(
  compressedNavigatorViewport.navigator.option.bottom
    >= compressedNavigatorLegendBand,
  true,
  '横向导航 option 必须位于最终可见底部图例上方，不能与图例相交',
);
assert.equal(
  compressedNavigatorViewport.navigator.option.bottom
    + compressedNavigatorViewport.navigator.option.height
    <= compressedNavigatorViewport.grid.bottom + 0.01,
  true,
  '横向导航 option 必须完整落在最终底部 grid 带内',
);
assert.equal(
  compressedNavigatorViewport.grid.bottom * compressedNavigatorFixture.renderScale
    >= 4
      + compressedNavigatorViewport.axes.x.labelBand * compressedNavigatorFixture.renderScale
      + compressedNavigatorLegendBand * compressedNavigatorFixture.renderScale
      + 20
      - 0.01,
  true,
  '最终底部 grid 必须容纳紧凑安全间隔、横轴标签、可见底部图例和固定导航带',
);
if (compressedNavigatorViewport.legend.visible) {
  assert.equal(
    Math.abs(
      compressedNavigatorViewport.navigator.option.bottom * compressedNavigatorFixture.renderScale
        - compressedNavigatorLegendBand * compressedNavigatorFixture.renderScale,
    ) >= 4,
    true,
    '紧凑横向导航器必须与可见底部图例保留至少 4px 几何间隔',
  );
} else {
  assert.equal(compressedNavigatorViewport.legend.band, 0, '隐藏图例不得继续占用底部空间');
}

const compactPortalComboFixture = comboFixture({ width: 758, height: 319, categories: 25 });
compactPortalComboFixture.renderScale = 0.4574;
compactPortalComboFixture.legend.height = Math.ceil(20 / compactPortalComboFixture.renderScale);
compactPortalComboFixture.categoryNavigation = {
  categoryCount: 25,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 13.117,
};
const compactPortalComboViewport = resolveChartViewport(compactPortalComboFixture);
assert.equal(compactPortalComboViewport.navigator.enabled, true, '门户紧凑组合图必须保留横向滑动轴');
assert.equal(
  compactPortalComboViewport.safePlot.width > 0 && compactPortalComboViewport.safePlot.height > 0,
  true,
  '门户紧凑组合图为轴、标签、导航和图例分带后仍必须保留正 safePlot',
);

const narrowDensePortalComboFixture = comboFixture({ width: 598, height: 319, categories: 163 });
narrowDensePortalComboFixture.renderScale = 0.4574;
narrowDensePortalComboFixture.legend.height = Math.ceil(20 / narrowDensePortalComboFixture.renderScale);
narrowDensePortalComboFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 112,
  longestValueLabelWidth: 54,
  labelHeight: 13.117,
};
const narrowDensePortalComboViewport = resolveChartViewport(narrowDensePortalComboFixture);
assert.equal(narrowDensePortalComboViewport.navigator.enabled, true, '163 类目窄组合图必须保留横向滑动轴');
assert.equal(
  narrowDensePortalComboViewport.safePlot.width > 0 && narrowDensePortalComboViewport.safePlot.height > 0,
  true,
  '163 类目窄组合图必须保留正 safePlot',
);

const expandedPortalComboFixture = comboFixture({ width: 758, height: 342, categories: 25 });
expandedPortalComboFixture.renderScale = 0.7537;
expandedPortalComboFixture.legend.height = Math.ceil(24 / expandedPortalComboFixture.renderScale);
expandedPortalComboFixture.axes.x.fontSize = 10;
expandedPortalComboFixture.categoryNavigation = {
  categoryCount: 25,
  longestCategoryWidth: 48,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const expandedPortalComboViewport = resolveChartViewport(expandedPortalComboFixture);
assert.equal(expandedPortalComboViewport.navigator.enabled, false, '门户放大组合图可容纳 25 类目时不得机械保留滑动轴');
assert.equal(expandedPortalComboViewport.legend.visible, true, '宽扁且底部带可容纳时，门户组合图必须保留视觉图例');
assert.equal(expandedPortalComboViewport.legend.position, 'bottom');
assert.equal(expandedPortalComboViewport.legend.mode, 'scroll');
assert.equal(
  expandedPortalComboViewport.legend.band * expandedPortalComboFixture.renderScale <= 73,
  true,
  '视觉图例必须被压缩在门户底部语义带预算内',
);
assert.equal(expandedPortalComboViewport.legend.band > 0, true, '显示视觉图例时 legend band 必须为正');
assert.equal(
  expandedPortalComboViewport.safePlot.width > 0 && expandedPortalComboViewport.safePlot.height > 0,
  true,
  '门户放大组合图必须保留正 safePlot',
);

const expandedDensePortalComboFixture = comboFixture({ width: 598, height: 342, categories: 163 });
expandedDensePortalComboFixture.renderScale = 0.7537;
expandedDensePortalComboFixture.legend.height = Math.ceil(24 / expandedDensePortalComboFixture.renderScale);
expandedDensePortalComboFixture.axes.x.fontSize = 10;
expandedDensePortalComboFixture.categoryNavigation = {
  categoryCount: 163,
  longestCategoryWidth: 112,
  longestValueLabelWidth: 54,
  labelHeight: 10,
};
const expandedDensePortalComboViewport = resolveChartViewport(expandedDensePortalComboFixture);
assert.equal(expandedDensePortalComboViewport.navigator.enabled, true, '门户放大 163 类目图必须保留横向滑动轴');
assert.equal(
  expandedDensePortalComboViewport.safePlot.width > 0 && expandedDensePortalComboViewport.safePlot.height > 0,
  true,
  '门户放大 163 类目图必须保留正 safePlot',
);

const horizontalNavigatorFixture = {
  chartType: 'horizontalBar',
  logicalSize: { width: 598, height: 322 },
  renderScale: 0.485,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '706万'], fontSize: 10 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 163 }, (_, index) => `主产品-${index + 1}`),
      fontSize: 10,
    },
  },
  dataLabels: { visible: true, placement: 'right', labels: [], fontSize: 10, laneCount: 1 },
  categoryNavigation: {
    categoryCount: 163,
    longestCategoryWidth: 48,
    longestValueLabelWidth: 54,
    labelHeight: 10,
  },
};
const horizontalNavigatorViewport = resolveChartViewport(horizontalNavigatorFixture);
const horizontalNavigatorBaseline = resolveChartViewport({
  ...horizontalNavigatorFixture,
  categoryNavigation: undefined,
});
assert.equal(horizontalNavigatorViewport.navigator.enabled, true, '163 个类目的横条图必须启用纵向类目导航');
assert.equal(horizontalNavigatorViewport.navigator.orientation, 'vertical');
const horizontalNavigatorExpectedSlotWidth = (
  horizontalNavigatorFixture.logicalSize.width
  - horizontalNavigatorViewport.grid.left
  - horizontalNavigatorViewport.grid.right
) / horizontalNavigatorFixture.axes.x.labels.length;
assert.equal(
  Math.abs(horizontalNavigatorViewport.axes.x.slotWidth - horizontalNavigatorExpectedSlotWidth) < 0.01,
  true,
  '横条图 value 轴指标必须基于扣除纵向导航后的最终 plot 宽度重算',
);
assert.equal(
  horizontalNavigatorViewport.grid.right > horizontalNavigatorBaseline.grid.right,
  true,
  '纵向类目导航必须从右侧 grid 预留独立交互带',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.band * horizontalNavigatorFixture.renderScale - 18) < 0.01,
  true,
  '纵向导航带必须保持约 18px，避免极小横条图 right 标签被导航区挤压隐藏',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.option.width * horizontalNavigatorFixture.renderScale - 18) < 0.01,
  true,
  '纵向导航 option 宽度必须保持约 18px，拖拽易用性主要由手柄比例提升承担',
);
assert.equal(
  Math.abs(
    (
      horizontalNavigatorViewport.grid.right
        - horizontalNavigatorViewport.navigator.option.right
        - horizontalNavigatorViewport.navigator.option.width
    ) * horizontalNavigatorFixture.renderScale
      - 5,
  ) < 0.01,
  true,
  '纵向导航 option 与 safePlot 之间必须保留 5px 实际几何安全带',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.option.top - horizontalNavigatorViewport.grid.top) < 0.01,
  true,
  '纵向导航 option 顶部必须与最终 plot 顶部对齐',
);
assert.equal(
  Math.abs(horizontalNavigatorViewport.navigator.option.bottom - horizontalNavigatorViewport.grid.bottom) < 0.01,
  true,
  '纵向导航 option 底部必须与最终 plot 底部对齐',
);

const regularInlineHorizontalFixture = {
  chartType: 'horizontalBar',
  logicalSize: { width: 720, height: 360 },
  renderScale: 1,
  title: { visible: false, height: 0 },
  legend: { visible: false, position: 'none', height: 0 },
  axes: {
    x: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 10 },
    yLeft: {
      visible: true,
      type: 'category',
      labels: Array.from({ length: 21 }, (_, index) => `类目-${index + 1}`),
      fontSize: 10,
    },
  },
  dataLabels: {
    visible: true,
    placement: 'inside',
    labels: Array.from({ length: 105 }, (_, index) => `${index + 1}`),
    fontSize: 12,
    laneCount: 5,
  },
  categoryNavigation: {
    categoryCount: 21,
    longestCategoryWidth: 54,
    longestValueLabelWidth: 38,
    labelHeight: 12,
  },
};
const regularInlineHorizontalViewport = resolveChartViewport(regularInlineHorizontalFixture);
assert.equal(regularInlineHorizontalViewport.mode, 'regular');
assert.equal(regularInlineHorizontalViewport.navigator.enabled, false, '数据标签 lane 不得替代 barSeriesCount 参与横条容量');

const roomyBarFixture = comboFixture({ width: 720, height: 360, categories: 6 });
roomyBarFixture.chartType = 'bar';
roomyBarFixture.categoryNavigation = {
  categoryCount: 6,
  longestCategoryWidth: 32,
  longestValueLabelWidth: 38,
  labelHeight: 10,
};
const roomyBarViewport = resolveChartViewport(roomyBarFixture);
const roomyBarBaseline = resolveChartViewport({ ...roomyBarFixture, categoryNavigation: undefined });
assert.equal(roomyBarViewport.navigator.enabled, false, '宽松的少类目柱状图不得显示类目导航');
assert.deepEqual(
  roomyBarViewport,
  roomyBarBaseline,
  '禁用导航时不得改变既有 viewport 的任何输出',
);

const invalidNavigatorViewport = resolveChartViewport({
  ...roomyBarFixture,
  categoryNavigation: { ...roomyBarFixture.categoryNavigation, categoryCount: Number.NaN },
});
assert.equal(invalidNavigatorViewport.navigator.enabled, false, '无效类目数不得启用导航');
assert.equal(invalidNavigatorViewport.navigator.visibleCount, 0, '无效类目数必须归一化为空集合');

const resizedNavigatorFixture = {
  ...compressedNavigatorFixture,
  logicalSize: { width: 1100, height: 520 },
};
const resizedNavigatorViewport = resolveChartViewport(resizedNavigatorFixture);
const navigatorRoundTrip = resolveChartViewport(compressedNavigatorFixture);
assert.deepEqual(
  navigatorRoundTrip,
  compressedNavigatorViewport,
  'A→B→A resize 往返后，两个 A 的完整 viewport 必须确定',
);
assert.equal(
  resizedNavigatorViewport.navigator.visibleCount !== compressedNavigatorViewport.navigator.visibleCount
    || JSON.stringify(resizedNavigatorViewport.grid) !== JSON.stringify(compressedNavigatorViewport.grid),
  true,
  '更宽更高的 B 尺寸必须改变可见类目容量或 grid',
);

assert.match(
  runtimeRendererSource,
  /@datazoom="handleCategoryDataZoom"/,
  'RuntimeChartRenderer 必须监听系统 navigator 的 datazoom 事件',
);
assert.match(
  runtimeRendererSource,
  /applyCategoryNavigatorRuntimeOption/,
  'RuntimeChartRenderer 必须通过纯函数协调交互窗口和过滤后的标签索引',
);
assert.match(
  runtimeRendererSource,
  /selectCategoryNavigatorWindowEvent/,
  'RuntimeChartRenderer 必须严格选择系统 navigator 的 datazoom 事件',
);
assert.match(
  runtimeRendererSource,
  /categoryWindowState/,
  'RuntimeChartRenderer 必须在 slider 隐藏期间保留源索引窗口',
);
assert.match(
  runtimeRendererSource,
  /function handleChartClick[\s\S]*focusCategoryNavigatorWindow\(\{[\s\S]*previous:\s*categoryWindowState\.value[\s\S]*focusValue:\s*sourceIndex[\s\S]*categoryWindowState\.value\s*=\s*focusedWindow/,
  'RuntimeChartRenderer 点击处理必须把 raw source index 写回焦点窗口状态',
);
assert.match(
  runtimeRendererSource,
  /runtime-chart-series-summary/,
  'micro 图例隐藏后必须保留系列可访问摘要',
);

console.log('chart viewport tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
