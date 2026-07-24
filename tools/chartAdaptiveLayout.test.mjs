import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-chart-adaptive-layout-test');
const adaptiveOutfile = resolve(outdir, 'chartAdaptiveLayout.mjs');
const viewportOutfile = resolve(outdir, 'chartViewport.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/shared/chartAdaptiveLayout.ts')],
    outfile: adaptiveOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  await build({
    entryPoints: [resolve('apps/shared/chartViewport.ts')],
    outfile: viewportOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const { resolveChartAdaptiveLayout } = await import(
    `${pathToFileURL(adaptiveOutfile).href}?v=${Date.now()}`
  );
  const { resolveChartViewport } = await import(
    `${pathToFileURL(viewportOutfile).href}?v=${Date.now()}`
  );

  const regularInput = {
    chartType: 'combo',
    categoryAxis: 'x',
    visualWidth: 720,
    visualHeight: 360,
    plotWidth: 640,
    plotHeight: 276,
    categoryCount: 6,
    seriesCount: 3,
    longestCategoryWidth: 32,
    longestValueLabelWidth: 38,
  };
  const regular = resolveChartAdaptiveLayout(regularInput);
  assert.equal(regular.mode, 'regular');
  assert.deepEqual(regular.legend, { visible: true, position: 'right', mode: 'plain' });
  assert.equal(regular.axis.valueSplitNumber, 5);
  assert.equal(regular.text.axisFontSize >= 9, true);
  assert.equal(regular.text.labelFontSize >= 9, true);
  assert.equal(regular.text.titleFontSize, 13);
  assert.deepEqual(regular.bar, { autoWidth: true, targetOccupancy: 0.68, minimumWidth: 4 });
  assert.equal(regular.minimumVisibleCategories, 1);
  assert.deepEqual(
    { categoryAxis: regular.navigator.categoryAxis, orientation: regular.navigator.orientation },
    { categoryAxis: 'x', orientation: 'horizontal' },
  );

  const denseRegular = resolveChartAdaptiveLayout({ ...regularInput, categoryCount: 163 });
  assert.equal(
    denseRegular.mode,
    'regular',
    '模式必须由视觉绘图区决定，不能因固定类目数量切换',
  );

  const singleSeriesRegular = resolveChartAdaptiveLayout({ ...regularInput, seriesCount: 1 });
  assert.equal(singleSeriesRegular.legend.visible, false, '单系列 regular 不得显示图例');
  assert.equal(singleSeriesRegular.legend.position, 'none');

  const regularBottom = resolveChartAdaptiveLayout({
    ...regularInput,
    visualWidth: 320,
    visualHeight: 240,
    plotWidth: 320,
    plotHeight: 240,
  });
  assert.equal(regularBottom.mode, 'regular');
  assert.deepEqual(regularBottom.legend, { visible: true, position: 'bottom', mode: 'plain' });

  const boundaryInput = {
    ...regularInput,
    visualWidth: 400,
    visualHeight: 200,
  };
  assert.equal(
    resolveChartAdaptiveLayout({ ...boundaryInput, plotWidth: 95, plotHeight: 64 }).mode,
    'micro',
  );
  assert.equal(
    resolveChartAdaptiveLayout({ ...boundaryInput, plotWidth: 96, plotHeight: 64 }).mode,
    'compact',
  );
  assert.equal(
    resolveChartAdaptiveLayout({ ...boundaryInput, plotWidth: 280, plotHeight: 150 }).mode,
    'regular',
  );

  const compact = resolveChartAdaptiveLayout({
    ...regularInput,
    visualWidth: 240,
    visualHeight: 170,
    plotWidth: 184,
    plotHeight: 98,
    categoryCount: 21,
  });
  assert.equal(compact.mode, 'compact');
  assert.equal(compact.legend.visible, true);
  assert.equal(compact.legend.mode, 'scroll');
  assert.equal(compact.axis.valueSplitNumber, 3);
  assert.equal(compact.navigator.orientation, 'horizontal');
  assert.equal(compact.navigator.minimumCategorySpan >= 32, true);
  assert.deepEqual(compact.bar, { autoWidth: true, targetOccupancy: 0.78, minimumWidth: 4 });
  assert.equal(compact.minimumVisibleCategories, 1);

  const wideCompact = resolveChartAdaptiveLayout({
    ...regularInput,
    visualWidth: 368,
    visualHeight: 156,
    plotWidth: 265,
    plotHeight: 87,
    categoryCount: 25,
  });
  assert.equal(wideCompact.mode, 'compact');
  assert.deepEqual(
    wideCompact.legend,
    { visible: true, position: 'right', mode: 'scroll' },
    '宽扁 compact 图必须把图例移到右侧，避免与横轴和 slider 争夺纵向空间',
  );

  const horizontalSeriesSpans = [1, 3, 5, 8].map((seriesCount) => (
    resolveChartAdaptiveLayout({
      ...regularInput,
      visualWidth: 420,
      visualHeight: 260,
      plotWidth: 320,
      plotHeight: 180,
      categoryCount: 21,
      seriesCount,
      longestCategoryWidth: 48,
      longestValueLabelWidth: 58,
    }).navigator.minimumCategorySpan
  ));
  assert.equal(
    horizontalSeriesSpans.every((span, index) => index === 0 || span >= horizontalSeriesSpans[index - 1]),
    true,
    'X 类目轴的最小槽位必须随真实系列数单调不减',
  );
  assert.equal(
    horizontalSeriesSpans.at(-1) > horizontalSeriesSpans[0],
    true,
    '5+ 系列必须对首次容量产生可观察的保守影响',
  );

  const verticalSeriesSpans = [1, 3, 5].map((seriesCount) => (
    resolveChartAdaptiveLayout({
      ...regularInput,
      chartType: 'horizontalBar',
      categoryAxis: 'y',
      seriesCount,
    }).navigator.minimumCategorySpan
  ));
  assert.equal(
    verticalSeriesSpans.every((span, index) => index === 0 || span >= verticalSeriesSpans[index - 1]),
    true,
    'Y 类目轴的最小槽位必须随同类目系列标签行数单调不减',
  );
  assert.equal(verticalSeriesSpans[2] > verticalSeriesSpans[0], true);

  const normalizedSeriesCount = resolveChartAdaptiveLayout({ ...regularInput, seriesCount: 0 });
  assert.equal(
    normalizedSeriesCount.navigator.minimumCategorySpan,
    resolveChartAdaptiveLayout({ ...regularInput, seriesCount: 1 }).navigator.minimumCategorySpan,
    '0/负系列数必须按至少一个系列归一化',
  );

  const singleSeriesCompact = resolveChartAdaptiveLayout({
    ...boundaryInput,
    plotWidth: 200,
    plotHeight: 100,
    seriesCount: 1,
  });
  assert.equal(singleSeriesCompact.legend.visible, false, '单系列 compact 不得显示图例');
  assert.equal(singleSeriesCompact.legend.position, 'none');

  const micro = resolveChartAdaptiveLayout({
    ...regularInput,
    visualWidth: 100,
    visualHeight: 100,
    plotWidth: 72,
    plotHeight: 48,
    categoryCount: 163,
    seriesCount: 2,
  });
  assert.equal(micro.mode, 'micro');
  assert.deepEqual(micro.legend, { visible: false, position: 'none', mode: 'scroll' });
  assert.deepEqual(micro.bar, { autoWidth: true, targetOccupancy: 0.82, minimumWidth: 4 });
  assert.equal(micro.minimumVisibleCategories, 1);
  assert.equal(micro.preserveAllSeries, true);

  const horizontalBar = resolveChartAdaptiveLayout({
    ...compact,
    ...regularInput,
    chartType: 'horizontalBar',
    categoryAxis: 'y',
  });
  assert.deepEqual(
    { categoryAxis: horizontalBar.navigator.categoryAxis, orientation: horizontalBar.navigator.orientation },
    { categoryAxis: 'y', orientation: 'vertical' },
  );

  const invalid = resolveChartAdaptiveLayout({
    chartType: '',
    categoryAxis: 'x',
    visualWidth: Number.NaN,
    visualHeight: -1,
    plotWidth: Number.POSITIVE_INFINITY,
    plotHeight: -100,
    categoryCount: Number.NaN,
    seriesCount: -3,
    longestCategoryWidth: Number.NEGATIVE_INFINITY,
    longestValueLabelWidth: -20,
  });
  assert.equal(invalid.mode, 'micro');
  assert.equal(invalid.navigator.orientation, 'horizontal');
  assert.equal(invalid.navigator.minimumCategorySpan >= 0, true);
  assert.equal(
    JSON.stringify(invalid).includes('null'),
    false,
    '无效数值降级后不能泄漏 JSON 非有限数值',
  );

  const viewport = resolveChartViewport({
    chartType: 'combo',
    logicalSize: { width: 480, height: 340 },
    renderScale: 0.5,
    title: { visible: false, height: 0 },
    legend: { visible: true, position: 'bottom', height: 24 },
    axes: {
      x: { visible: true, type: 'category', labels: ['一', '二', '三'], fontSize: 10 },
      yLeft: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 10 },
    },
    dataLabels: { visible: false, placement: 'above', labels: [], fontSize: 10, laneCount: 1 },
    adaptiveLayout: compact,
  });
  assert.equal(viewport.mode, 'compact');
  assert.deepEqual(
    viewport.safePlot,
    {
      left: viewport.grid.left,
      top: viewport.grid.top,
      right: 480 - viewport.grid.right,
      bottom: 340 - viewport.grid.bottom,
      width: 480 - viewport.grid.left - viewport.grid.right,
      height: 340 - viewport.grid.top - viewport.grid.bottom,
    },
  );
  assert.equal(Object.values(viewport.safePlot).every((value) => Number.isFinite(value) && value >= 0), true);

  const fallbackViewport = resolveChartViewport({
    chartType: 'combo',
    logicalSize: { width: 598, height: 322 },
    renderScale: 0.485,
    title: { visible: false, height: 0 },
    legend: { visible: true, position: 'bottom', height: 24 },
    axes: {
      x: { visible: true, type: 'category', labels: ['一', '二', '三'], fontSize: 10 },
      yLeft: { visible: true, type: 'value', labels: ['0', '100'], fontSize: 10 },
    },
    dataLabels: { visible: false, placement: 'above', labels: [], fontSize: 10, laneCount: 1 },
  });
  assert.equal(
    fallbackViewport.mode,
    'compact',
    '兼容 fallback 必须用最终视觉 safePlot 判档，不能用整个组件容器判档',
  );

  console.log('chart adaptive layout tests passed (14 cases)');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
