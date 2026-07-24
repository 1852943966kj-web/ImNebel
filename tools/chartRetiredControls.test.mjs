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

const sourceOf = (path) => sources[sourcePaths.indexOf(path)];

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

const rendererSource = sourceOf('apps/shared/components/RuntimeChartRenderer.vue');
const presentationSource = sourceOf('apps/shared/chartPresentation.ts');
assert.match(rendererSource, /DataZoomComponent/, '仅系统生成的类目导航器可以注册 ECharts DataZoomComponent');
assert.match(rendererSource, /__dashboardAccessibleSummary/,
  '共享 renderer 必须把极小画布隐藏图例后的 option 摘要暴露给辅助技术');
assert.doesNotMatch(rendererSource, /runtime-chart-disclosure/);
assert.doesNotMatch(presentationSource, /topN|buildReadingDataZoom|applyCategoryDisclosure/);
assert.doesNotMatch(joined, /showDataZoom/, '退役的 zoom 配置外壳不得保留');

const chartConfigSource = sourceOf('apps/shared/chartConfig.ts');
assert.doesNotMatch(chartConfigSource, /label:\s*\{[\s\S]{0,120}\bdensity\??:/, 'chart label token 不得保留密度类型');

const attrSource = sourceOf('apps/admin/src/editor-components/chart/Attr.vue');
assert.doesNotMatch(attrSource, /主题角色|dashboardThemeRoleOptions|setDashboardThemeRole/,
  '图表属性面板不得继续暴露用户可配置主题角色');

for (const path of [
  'apps/admin/src/editor-components/chart/Attr.vue',
  'apps/admin/src/editor-components/chart/Component.vue',
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/portal/src/views/portal/PortalDashboardView.vue',
  'apps/shared/dashboardLayoutVariants.ts',
  'apps/shared/components/RuntimeChartRenderer.vue',
]) {
  assert.doesNotMatch(sourceOf(path), /themeRole|overrideThemeRole/,
    `${path} 不得读取或新增写入已退役主题角色`);
}

const outdir = new URL('../.tmp-chart-retired-controls-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const themeOutfile = new URL('dashboard-theme.mjs', outdir);
const syncOutfile = new URL('dashboard-sync.mjs', outdir);
const runtimeOutfile = new URL('chart-runtime.mjs', outdir);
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
  build({
    entryPoints: ['packages/schemas/src/chart-runtime.ts'],
    outfile: fileURLToPath(runtimeOutfile),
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
const runtimeContract = await import(`${pathToFileURL(fileURLToPath(runtimeOutfile)).href}?v=${Date.now()}`);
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

const migratedNewSpec = runtimeContract.migrateLegacyChartConfigToSpec({
  chartId: 'new-chart-without-theme-role',
  viewConfig: {
    chartType: 'bar',
    xField: ['region'],
    yFields: [{ field: 'sales', aggregation: 'SUM' }],
  },
  dataSource: { kind: 'dataset', datasetId: 'dataset-retired-controls' },
});
assert.equal(Object.hasOwn(migratedNewSpec.visual, 'themeRole'), false,
  '新 ChartSpec 不得默认补写 panel 角色');

const legacyVisual = {
  themeRole: 'hero',
  label: { visible: true },
  axis: { showGrid: false },
};
const newWriteVisual = syncContract.chartVisualSpecForNewWrite(legacyVisual);
assert.deepEqual(newWriteVisual, {
  label: { visible: true },
  axis: { showGrid: false },
});
assert.equal(legacyVisual.themeRole, 'hero', '新写入清洗不得修改旧快照输入');

const normalizedLegacyVisualDefinition = syncContract.normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-legacy-theme-role',
  analysisStepId: 'chart-legacy-theme-role',
  datasetId: 'dataset-retired-controls',
  step: {
    nodeId: 'chart-legacy-theme-role',
    nodeType: 'chart',
    config: {
      chartType: 'bar',
      visual: legacyVisual,
    },
  },
});
assert.deepEqual(normalizedLegacyVisualDefinition.analysisVisualDefaults, {
  label: { visible: true },
  axis: { showGrid: false },
}, '分析图表新资产不得从旧配置扩散主题角色');

const legacyOverrides = {
  themeRole: 'hero',
  layoutSlot: 'store',
  visual: { themeRole: 'compact', label: { visible: true } },
};
const normalizedLegacyOverrides = syncContract.normalizeStoredDashboardChartOverrides(
  JSON.parse(JSON.stringify(legacyOverrides)),
);
assert.deepEqual(normalizedLegacyOverrides, legacyOverrides,
  '旧 dashboard override 必须按兼容读取路径原样保留');
assert.deepEqual(
  syncContract.validateDashboardChartOverrides(normalizedLegacyOverrides),
  { valid: true, diagnostics: [] },
  '旧 dashboard override 必须继续通过解析与发布校验',
);

const legacySnapshot = JSON.parse(JSON.stringify({
  ...migratedNewSpec,
  dataSource: { kind: 'dataset', datasetId: 'legacy-dataset' },
  visual: { ...migratedNewSpec.visual, themeRole: 'hero' },
}));
assert.equal(legacySnapshot.visual.themeRole, 'hero', '旧 ChartSpec JSON roundtrip 必须保留未知兼容字段');
assert.equal(legacySnapshot.dataSource.datasetId, 'legacy-dataset', '兼容读取不得改变数据绑定');
assert.deepEqual(
  legacySnapshot.encodings,
  JSON.parse(JSON.stringify(migratedNewSpec.encodings)),
  '兼容读取不得改变 encoding 的持久化语义',
);

await rm(outdir, { recursive: true, force: true });

console.log('retired chart controls tests passed');
