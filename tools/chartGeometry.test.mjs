import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-chart-geometry-test');
const outfile = resolve(outdir, 'chartGeometry.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/shared/chartGeometry.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const {
    CHART_FONT_FAMILY,
    resolveBarGroupGeometry,
    resolveChartGeometry,
  } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

  assert.equal(CHART_FONT_FAMILY, 'SimSun, "宋体", STSong, serif');

  const denseCategories = Array.from({ length: 163 }, (_, index) => (
    index === 91 ? '华东区域高端环保净味抗菌全效内墙乳胶漆重点经销商专项销售目标' : `类目-${index + 1}`
  ));
  const denseColumn = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 560, height: 360 },
    renderScale: 1,
    categories: denseCategories,
    totalSeriesCount: 3,
    barSeriesCount: 3,
    longestValueLabelWidth: 56,
  });
  assert.equal(denseColumn.navigator.orientation, 'horizontal');
  assert.equal(denseColumn.navigator.visibleCount < denseCategories.length, true);
  assert.equal(denseColumn.bar.minimumSlotSpan >= 48, true);
  assert.equal(denseColumn.bar.minimumSlotSpan <= 96, true);
  assert.deepEqual(denseColumn.legend, { visible: true, position: 'bottom', mode: 'scroll' });

  const horizontalShort = resolveChartGeometry({
    chartType: 'horizontalBar',
    logicalSize: { width: 520, height: 180 },
    renderScale: 1,
    categories: denseCategories,
    totalSeriesCount: 1,
    barSeriesCount: 1,
    longestValueLabelWidth: 56,
  });
  const horizontalTall = resolveChartGeometry({
    ...horizontalShort.normalizedInput,
    logicalSize: { width: 520, height: 520 },
  });
  assert.equal(horizontalShort.navigator.orientation, 'vertical');
  assert.equal(horizontalShort.navigator.visibleCount >= 3, true);
  assert.equal(horizontalTall.navigator.visibleCount > horizontalShort.navigator.visibleCount, true);
  assert.equal(horizontalShort.bar.minimumSlotSpan, horizontalTall.bar.minimumSlotSpan);

  const narrowColumns = resolveChartGeometry({
    chartType: 'bar',
    logicalSize: { width: 260, height: 280 },
    renderScale: 1,
    categories: denseCategories,
    totalSeriesCount: 2,
    barSeriesCount: 2,
  });
  const wideColumns = resolveChartGeometry({
    ...narrowColumns.normalizedInput,
    logicalSize: { width: 880, height: 280 },
  });
  assert.equal(wideColumns.navigator.visibleCount > narrowColumns.navigator.visibleCount, true);

  const oneBar = resolveBarGroupGeometry({ categorySlotSpan: 72, barSeriesCount: 1 });
  assert.equal(oneBar.seriesGap, 0);
  const threeBars = resolveBarGroupGeometry({ categorySlotSpan: 72, barSeriesCount: 3 });
  assert.equal(threeBars.categoryGap > 0, true);
  assert.equal(threeBars.seriesGap > 0, true);
  assert.equal(threeBars.groupSpan < 72, true);
  assert.equal(threeBars.barMaxWidth * 3 + threeBars.seriesGap * 2 <= threeBars.groupSpan + 0.001, true);

  const singleSeries = resolveChartGeometry({
    chartType: 'line', logicalSize: { width: 480, height: 300 }, renderScale: 1,
    categories: ['一月'], totalSeriesCount: 1, barSeriesCount: 0,
  });
  assert.deepEqual(singleSeries.legend, { visible: false, position: 'none', mode: 'plain' });

  const invalid = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: Number.NaN, height: Infinity }, renderScale: -1,
    categories: denseCategories, totalSeriesCount: Number.NaN, barSeriesCount: Infinity,
    longestValueLabelWidth: Number.NaN,
  });
  assert.equal(Object.values(invalid.viewport.grid).filter((value) => typeof value === 'number').every(Number.isFinite), true);
  assert.equal(Number.isFinite(invalid.navigator.visibleCount), true);
  assert.equal(Number.isFinite(invalid.bar.minimumSlotSpan), true);

  const horizontalNames = Array.from({ length: 163 }, (_, index) => `项${index + 1}`);
  const horizontalOutlier = horizontalNames.map((label, index) => (
    index === 47 ? '超长类目名称'.repeat(80) : label
  ));
  const horizontalExtreme = horizontalNames.map(() => '极长类目名称'.repeat(80));
  const horizontalCapacity = [horizontalNames, horizontalOutlier, horizontalExtreme].map((categories) => (
    resolveChartGeometry({
      chartType: 'horizontalBar',
      logicalSize: { width: 720, height: 240 },
      renderScale: 1,
      categories,
      totalSeriesCount: 9,
      barSeriesCount: 1,
    }).navigator.visibleCount
  ));
  assert.deepEqual(
    horizontalCapacity,
    [horizontalCapacity[0], horizontalCapacity[0], horizontalCapacity[0]],
    '横条容量只能由 plot 高度、barSeriesCount 与最小字号决定',
  );

  const twoLineCappedLabels = Array.from({ length: 163 }, (_, index) => (
    index < 129 ? 'X'.repeat(12) : '超长标签'.repeat(80)
  ));
  const twoLineGeometry = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 720, height: 320 }, renderScale: 1,
    categories: twoLineCappedLabels, totalSeriesCount: 2, barSeriesCount: 2,
  });
  assert.equal(
    twoLineGeometry.bar.minimumSlotSpan < 96,
    true,
    '每个标签必须先应用两行阅读宽度上限，再取 80 分位',
  );

  const denseGap = resolveBarGroupGeometry({
    categorySlotSpan: 100,
    barSeriesCount: 3,
    categoryGapPercent: '10%',
    seriesGapPercent: '10%',
    widthMode: 'auto',
  });
  const sparseGap = resolveBarGroupGeometry({
    categorySlotSpan: 100,
    barSeriesCount: 3,
    categoryGapPercent: '80%',
    seriesGapPercent: '100%',
    widthMode: 'auto',
  });
  assert.notEqual(denseGap.groupSpan, sparseGap.groupSpan);
  assert.notEqual(denseGap.seriesGap, sparseGap.seriesGap);
  const fixedBar = resolveBarGroupGeometry({
    categorySlotSpan: 5,
    barSeriesCount: 3,
    categoryGapPercent: '80%',
    seriesGapPercent: '100%',
    widthMode: 'fixed',
    fixedWidth: 96,
  });
  assert.equal(fixedBar.barWidth * 3 + fixedBar.seriesGap * 2 <= fixedBar.groupSpan + 0.001, true);
  for (const categorySlotSpan of [0, 0.1, 1, 5]) {
    const geometry = resolveBarGroupGeometry({
      categorySlotSpan,
      barSeriesCount: 3,
      categoryGapPercent: '80%',
      seriesGapPercent: '100%',
      widthMode: 'auto',
    });
    assert.equal(geometry.barWidth * 3 + geometry.seriesGap * 2 <= geometry.groupSpan + 0.001, true);
  }

  const microMulti = resolveChartGeometry({
    chartType: 'bar', logicalSize: { width: 100, height: 100 }, renderScale: 1,
    categories: denseCategories, totalSeriesCount: 3, barSeriesCount: 3,
  });
  assert.deepEqual(microMulti.legend, { visible: true, position: 'bottom', mode: 'scroll' });

  function assertFiniteTree(value) {
    if (typeof value === 'number') assert.equal(Number.isFinite(value), true, `必须是有限数值：${value}`);
    if (Array.isArray(value)) value.forEach(assertFiniteTree);
    if (value && typeof value === 'object') Object.values(value).forEach(assertFiniteTree);
  }
  assertFiniteTree(invalid);
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('chartGeometry tests passed');
