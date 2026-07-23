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
  assert.equal(regular.text.titleFontSize >= 11, true);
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
  assert.deepEqual(micro.legend, { visible: false, position: 'none', mode: 'plain' });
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

  console.log('chart adaptive layout tests passed (7 cases)');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
