import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-auto-beautify-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardBeautify.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardBeautify.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const beautify = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.deepEqual(
  beautify.DASHBOARD_BEAUTIFY_PRESETS.map((preset) => preset.id),
  ['clear-operations', 'vibrant-commerce', 'business-management'],
  '一键美化必须提供清透运营、活力电商、商务管理三套方案',
);
assert.deepEqual(
  beautify.DASHBOARD_BEAUTIFY_PRESETS.map((preset) => preset.label),
  ['清透运营', '活力电商', '商务管理'],
);
assert.equal(
  beautify.DASHBOARD_BEAUTIFY_PRESETS.every((preset) => (
    preset.protectsDataBinding
    && preset.protectsLinkage
    && preset.protectsLayout
    && preset.unifiesChartStyle
  )),
  true,
  '一键美化方案必须显式保护数据绑定、联动和布局，并统一图表样式',
);

const sourceConfig = {
  canvasStyle: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundColor: '#ffffff',
    backgroundImage: '/legacy/background.png',
    backgroundOverlay: 'rgba(0,0,0,.2)',
    themeId: 'clean-light',
  },
  components: [{
    id: 'chart-1',
    x: 4,
    y: 5,
    sizeX: 20,
    sizeY: 10,
    pageId: 'overview',
    viewConfig: {
      datasetId: 'dataset-1',
      analysisTableId: 'analysis-1',
      chartType: 'bar',
      xField: ['category'],
      yFields: [{ field: 'sales', aggregation: 'SUM' }],
      clickLinkage: {
        enabled: true,
        sourceField: 'category',
        targets: [{ componentId: 'metric-1', targetField: 'category' }],
      },
    },
    filterConfig: {
      field: 'category',
      contextKey: 'category',
      targetMappings: [{ componentId: 'metric-1', field: 'category' }],
    },
  }],
  filters: [{ id: 'filter-1', field: 'category' }],
  interactions: [{ source: 'chart-1', target: 'metric-1' }],
  drilldowns: [{ componentId: 'chart-1', field: 'product' }],
};
const original = structuredClone(sourceConfig);
const result = beautify.applyDashboardBeautifyPreset(sourceConfig, 'vibrant-commerce');

assert.equal(result.canvasStyle.themeId, 'commerce-command-dark');
assert.equal(result.canvasStyle.backgroundColor, '#1a1018');
assert.equal(result.canvasStyle.backgroundImage, null);
assert.deepEqual(sourceConfig, original, '一键美化不能修改传入对象');
assert.deepEqual(result.components, original.components, '一键美化不能改写组件数据绑定、位置和联动配置');
assert.deepEqual(result.filters, original.filters, '一键美化不能改写筛选配置');
assert.deepEqual(result.interactions, original.interactions, '一键美化不能改写联动配置');
assert.deepEqual(result.drilldowns, original.drilldowns, '一键美化不能改写下钻配置');

const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const storeSource = await readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8');
assert.match(editorSource, /一键美化当前页/);
assert.match(editorSource, /DASHBOARD_BEAUTIFY_PRESETS/);
assert.match(editorSource, /preset\.label/);
assert.match(editorSource, /保留数据绑定/);
assert.match(editorSource, /保留联动关系/);
assert.match(editorSource, /自动整理布局/);
assert.match(editorSource, /统一图表样式/);
assert.match(editorSource, /applyBeautifyPreset/);
assert.match(storeSource, /applyDashboardBeautifyPreset/);

console.log('dashboard auto beautify tests passed');
