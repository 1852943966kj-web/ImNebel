import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const sourcePaths = [
  'apps/admin/src/editor-components/chart/Attr.vue',
  'apps/admin/src/editor-components/chart/Component.vue',
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/admin/src/types/dashboard-center.ts',
  'apps/portal/src/views/portal/PortalDashboardView.vue',
  'apps/shared/chartConfig.ts',
  'apps/shared/chartRuntimeOption.ts',
  'apps/shared/dashboardLayoutVariants.ts',
  'apps/shared/dashboardValueFormat.ts',
  'apps/shared/metricCard.ts',
  'apps/shared/components/RuntimeChartRenderer.vue',
  'apps/shared/chartPresentation.ts',
  'packages/schemas/src/chart-runtime.ts',
  'packages/schemas/src/dashboard-sync.ts',
  'packages/schemas/src/dashboard-theme.ts',
];

const sources = await Promise.all(sourcePaths.map((file) => readFile(file, 'utf8')));
const joined = sources.join('\n');

for (const retired of [
  'readingPolicy',
  'labelDensity',
  'categoryMode',
  'labelMode',
  'allowFullData',
  'defaultPolicy',
  'resolveDataLabelMode',
  'DataLabelMode',
  'key-points',
  '图表阅读策略',
  '标签密度',
]) {
  assert.doesNotMatch(joined, new RegExp(retired), `运行链路不得保留 ${retired}`);
}

const rendererSource = sources[sourcePaths.indexOf('apps/shared/components/RuntimeChartRenderer.vue')];
const presentationSource = sources[sourcePaths.indexOf('apps/shared/chartPresentation.ts')];
assert.match(rendererSource, /DataZoomComponent/, '仅系统生成的类目导航器可以注册 ECharts DataZoomComponent');
assert.doesNotMatch(rendererSource, /runtime-chart-disclosure/);
assert.doesNotMatch(presentationSource, /topN|buildReadingDataZoom|applyCategoryDisclosure/);
assert.doesNotMatch(joined, /showDataZoom/, '退役的 zoom 配置外壳不得保留');

const chartConfigSource = sources[sourcePaths.indexOf('apps/shared/chartConfig.ts')];
assert.doesNotMatch(chartConfigSource, /label:\s*\{[\s\S]{0,120}\bdensity\??:/, 'chart label token 不得保留密度类型');

const outdir = new URL('../.tmp-chart-retired-controls-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const themeOutfile = new URL('dashboard-theme.mjs', outdir);
const syncOutfile = new URL('dashboard-sync.mjs', outdir);
await Promise.all([
  build({
    entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
    outfile: fileURLToPath(themeOutfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
  build({
    entryPoints: ['packages/schemas/src/dashboard-sync.ts'],
    outfile: fileURLToPath(syncOutfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
]);

const themeContract = await import(`${pathToFileURL(fileURLToPath(themeOutfile)).href}?v=${Date.now()}`);
const normalizedTheme = themeContract.normalizeDashboardThemeSnapshot({
  chart: {
    labelDensity: 'none',
    readingPolicy: { categoryMode: 'topN' },
    label: { density: 'none' },
  },
});
assert.equal('labelDensity' in normalizedTheme.chart, false);
assert.equal('readingPolicy' in normalizedTheme.chart, false);
assert.equal('density' in normalizedTheme.chart.label, false);

const syncContract = await import(`${pathToFileURL(fileURLToPath(syncOutfile)).href}?v=${Date.now()}`);
const normalizedDefinition = syncContract.normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-retired-controls',
  analysisStepId: 'chart-retired-controls',
  datasetId: 'dataset-retired-controls',
  step: {
    nodeId: 'chart-retired-controls',
    nodeType: 'chart',
    config: {
      chartType: 'bar',
      customStyle: {
        axisColor: '#123456',
        labelDensity: 'none',
        readingPolicy: { categoryMode: 'topN' },
      },
    },
  },
});
assert.deepEqual(normalizedDefinition.analysisVisualDefaults, { axisColor: '#123456' });

await rm(outdir, { recursive: true, force: true });

console.log('retired chart controls tests passed');
