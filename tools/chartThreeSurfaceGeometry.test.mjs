import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const read = (path) => readFile(path, 'utf8');

const [
  renderer,
  dashboard,
  analysis,
  portal,
] = await Promise.all([
  read('apps/shared/components/RuntimeChartRenderer.vue'),
  read('apps/admin/src/editor-components/chart/Component.vue'),
  read('apps/admin/src/views/analysis/AnalysisTableEditorView.vue'),
  read('apps/portal/src/views/portal/PortalDashboardView.vue'),
]);

for (const [name, source] of [
  ['dashboard', dashboard],
  ['analysis', analysis],
  ['portal', portal],
]) {
  assert.match(source, /RuntimeChartRenderer/, `${name} must render charts through the shared runtime renderer`);
  assert.doesNotMatch(
    source,
    /from ['"][^'"]*(chartGeometry|chartViewport|categoryNavigator|chartRenderedMeasurement|horizontalBarLabelGeometry)/,
    `${name} must not import competing chart geometry, viewport, navigator, or measurement rules`,
  );
  assert.doesNotMatch(
    source,
    /\b(barWidth|minimumCategorySpan|safe-rail|readableLabelColor|labelPlacement)\b/,
    `${name} must not own chart geometry or label placement thresholds`,
  );
}

assert.match(
  renderer,
  /:data-geometry-signature="runtimeGeometrySignature"/,
  'RuntimeChartRenderer must expose the final shared geometry signature for browser QA parity checks',
);
assert.match(
  renderer,
  /__dashboardGeometrySignature/,
  'RuntimeChartRenderer must fall back to shared runtime option geometry signature for non-measured chart types',
);
assert.doesNotMatch(
  renderer,
  /\b(surfaceName|surfaceId|surfaceRole)\b/,
  'RuntimeChartRenderer must not pass caller surface identity into geometry decisions',
);

const outdir = resolve('.tmp-chart-three-surface-geometry-test');
const outfile = resolve(outdir, 'chartGeometry.mjs');
const chartConfigOutfile = resolve(outdir, 'chartConfig.mjs');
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
  await build({
    entryPoints: [resolve('apps/shared/chartConfig.ts')],
    outfile: chartConfigOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const { resolveChartGeometry } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
  const { buildDashboardChartOption } = await import(`${pathToFileURL(chartConfigOutfile).href}?v=${Date.now()}`);
  const sharedFixture = {
    chartType: 'horizontalBar',
    fontFamily: 'SimSun, "宋体", STSong, serif',
    logicalSize: { width: 600, height: 320 },
    renderScale: 1,
    categories: Array.from({ length: 163 }, (_, index) => `主产品${index + 1}`),
    totalSeriesCount: 2,
    barSeriesCount: 2,
    legendRequested: true,
    categoryGapPercent: 18,
    seriesGapPercent: 10,
    longestValueLabelWidth: 72,
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
    rendered: {
      generation: 'g-tail',
      plotRect: { x: 40, y: 12, width: 520, height: 260 },
      visibleWindow: { startRawIndex: 150, endRawIndex: 162 },
      marks: [
        {
          seriesId: 'cost',
          rawIndex: 150,
          categoryIndex: 150,
          barRect: { x: 40, y: 24, width: 210, height: 12 },
          barHostSamples: [{ status: 'sampled', r: 32, g: 96, b: 160, a: 1 }],
        },
        {
          seriesId: 'revenue',
          rawIndex: 150,
          categoryIndex: 150,
          barRect: { x: 40, y: 42, width: 280, height: 12 },
          barHostSamples: [{ status: 'sampled', r: 13, g: 148, b: 136, a: 1 }],
        },
      ],
      labels: [
        {
          seriesId: 'cost',
          rawIndex: 150,
          text: '2,103',
          fontFamily: 'SimSun, "宋体", STSong, serif',
          fontSize: 11,
          measuredWidth: 34,
          measuredHeight: 12,
        },
        {
          seriesId: 'revenue',
          rawIndex: 150,
          text: '2,806',
          fontFamily: 'SimSun, "宋体", STSong, serif',
          fontSize: 11,
          measuredWidth: 34,
          measuredHeight: 12,
        },
      ],
      surfaceHostSamples: [{ status: 'sampled', r: 255, g: 255, b: 255, a: 1 }],
    },
  };

  const signatures = ['dashboard', 'analysis', 'portal'].map(() =>
    resolveChartGeometry(sharedFixture).signature,
  );
  assert.deepEqual(signatures, [signatures[0], signatures[0], signatures[0]]);

  const changedGenerationSignature = resolveChartGeometry({
    ...sharedFixture,
    rendered: {
      ...sharedFixture.rendered,
      generation: 'g-next-render-same-geometry',
    },
  }).signature;
  assert.equal(
    changedGenerationSignature,
    signatures[0],
    'geometry signature must ignore runtime measurement generation when geometry facts are unchanged',
  );

  const renderTokens = {
    text: { primary: '#1f2329', secondary: '#596E67', muted: '#5D726B' },
    border: { subtle: '#DDE9E4' },
    surface: { plot: 'transparent' },
    chart: { axis: '#BFD0CA', grid: '#E5EFEB', palette: ['#4D87C7', '#0d9488'], barRadius: 6 },
    tooltip: { background: '#F8FCFA', text: '#18352E', border: '#DDE9E4' },
  };
  const rows = [
    { category: '华东', revenue: 120, profit: 32, rate: 0.23, x: 12 },
    { category: '华南', revenue: 96, profit: 18, rate: 0.18, x: 18 },
    { category: '华北', revenue: 132, profit: 42, rate: 0.31, x: 24 },
  ];
  const cartesianConfig = {
    xField: ['category'],
    yFields: [{ field: 'revenue', displayName: '收入', aggregation: 'SUM' }],
  };
  for (const [chartType, config] of [
    ['bar', { ...cartesianConfig, chartType: 'bar' }],
    ['line', { ...cartesianConfig, chartType: 'line' }],
    ['combo', {
      chartType: 'combo',
      xField: ['category'],
      barMeasures: [{ field: 'revenue', displayName: '收入', aggregation: 'SUM' }],
      lineMeasures: [{ field: 'rate', displayName: '利润率', aggregation: 'SUM' }],
    }],
    ['scatter', {
      chartType: 'scatter',
      xField: ['x'],
      yFields: [{ field: 'profit', displayName: '利润', aggregation: 'SUM' }],
    }],
  ]) {
    const option = buildDashboardChartOption({
      config,
      rows,
      size: { width: 600, height: 320 },
      renderTokens,
    });
    assert.match(
      String(option.__dashboardGeometrySignature || ''),
      /^\{/,
      `${chartType} runtime option must carry a shared geometry signature for DOM QA`,
    );
  }
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('three-surface chart geometry parity tests passed');
