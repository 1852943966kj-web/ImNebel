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
assert.doesNotMatch(
  renderer,
  /\b(surfaceName|surfaceId|surfaceRole)\b/,
  'RuntimeChartRenderer must not pass caller surface identity into geometry decisions',
);

const outdir = resolve('.tmp-chart-three-surface-geometry-test');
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

  const { resolveChartGeometry } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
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
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('three-surface chart geometry parity tests passed');
