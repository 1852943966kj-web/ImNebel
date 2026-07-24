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
    ...horizontalShort.input,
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
    ...narrowColumns.input,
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
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('chartGeometry tests passed');
