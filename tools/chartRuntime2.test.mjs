import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as echarts from 'echarts';
import ts from 'typescript';

const outdir = new URL('../.tmp-chart-runtime2-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const typeCheckFile = new URL('visual-type-check.ts', outdir);
await writeFile(typeCheckFile, `
  import type { ChartVisualSpec, QuerySort } from '../packages/schemas/src/chart-runtime.js';
  const validVisual: ChartVisualSpec = { label: { visible: true } };
  const invalidVisual: ChartVisualSpec = { yFields: ['sales'] };
  const validSort: QuerySort = { field: 'sales', direction: 'asc' };
  const invalidMissingDirection: QuerySort = { field: 'sales' };
  const invalidSortDirection: QuerySort = { field: 'sales', direction: 'sideways' };
  void validVisual;
  void invalidVisual;
  void validSort;
  void invalidMissingDirection;
  void invalidSortDirection;
`);
const typeProgram = ts.createProgram([fileURLToPath(typeCheckFile)], {
  noEmit: true,
  strict: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
});
const typeDiagnostics = ts.getPreEmitDiagnostics(typeProgram);
assert.ok(
  typeDiagnostics.some((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n').includes('yFields')),
  'ChartVisualSpec 类型层必须拒绝 yFields 等查询语义字段',
);
assert.ok(
  typeDiagnostics.some((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n').includes('direction')),
  'QuerySort 类型层必须要求 direction 为必填规范字段',
);
assert.ok(
  typeDiagnostics.some((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n').includes('sideways')),
  'QuerySort 类型层必须拒绝 asc/desc 之外的方向',
);

const outfile = new URL('chartRuntime.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/chart-runtime.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const runtime = await import(pathToFileURL(fileURLToPath(outfile)).href);

const dashboardSyncOutfile = new URL('dashboardSync.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-sync.ts'],
  outfile: fileURLToPath(dashboardSyncOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const dashboardSyncProbe = await import(pathToFileURL(fileURLToPath(dashboardSyncOutfile)).href);
assert.equal(typeof runtime.migrateLegacyChartConfigToSpec, 'function');
assert.equal(typeof dashboardSyncProbe.normalizeAnalysisChartDefinition, 'function');
const [chartRuntimeSource, dashboardSyncSource] = await Promise.all([
  readFile('packages/schemas/src/chart-runtime.ts', 'utf8'),
  readFile('packages/schemas/src/dashboard-sync.ts', 'utf8'),
]);
assert.doesNotMatch(
  dashboardSyncSource,
  /import\s*\{[^}]*barVisualOverridesFromViewConfig[^}]*\}\s*from\s*["']\.\/chart-runtime\.js["']/s,
  'dashboard-sync 不得从 chart-runtime value-import bar converter 形成运行时循环',
);
assert.match(chartRuntimeSource, /from\s*["']\.\/chart-bar-visual\.js["']/);
assert.match(dashboardSyncSource, /from\s*["']\.\/chart-bar-visual\.js["']/);

const optionOutfile = new URL('chartRuntimeOption.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartRuntimeOption.ts'],
  outfile: fileURLToPath(optionOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const {
  buildRuntimeChartOption,
  resolveChartLabelVisibility,
  resolveRuntimeChartGeometryContext,
  resolveRuntimeTableScroll,
  runtimeSpecToLegacyChartConfig,
} = await import(pathToFileURL(fileURLToPath(optionOutfile)).href);

const runtimeGeometryContexts = [0.65, 0.8, 1].map((renderScale) =>
  resolveRuntimeChartGeometryContext({ width: 580, height: 460, renderScale }),
);
assert.deepEqual(runtimeGeometryContexts[0], runtimeGeometryContexts[1]);
assert.deepEqual(runtimeGeometryContexts[1], runtimeGeometryContexts[2]);
assert.deepEqual(runtimeGeometryContexts[0], {
  logicalSize: { width: 580, height: 460 },
});
const runtimeTableScrolls = [0.65, 0.8, 1].map((renderScale) =>
  resolveRuntimeTableScroll({ width: 580, height: 460, renderScale }),
);
assert.deepEqual(runtimeTableScrolls[0], runtimeTableScrolls[1]);
assert.deepEqual(runtimeTableScrolls[1], runtimeTableScrolls[2]);
assert.deepEqual(runtimeTableScrolls[0], { x: 'max-content', y: 396 });

const [
  runtimeRendererTableSource,
  dashboardChartTableSource,
  analysisTableSource,
  portalTableSource,
  editorComponentSource,
  dashboardEditorSource,
  dashboardCanvasRendererSource,
  dashboardPreviewSource,
  horizontalBarLabelLayerSource,
] = await Promise.all([
  readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8'),
  readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8'),
  readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8'),
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
  readFile('apps/admin/src/editor-components/canvas/EditorComponent.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8'),
  readFile('apps/shared/components/HorizontalBarLabelLayer.vue', 'utf8'),
]);
assert.doesNotMatch(
  runtimeRendererTableSource,
  /type RuntimeChartPresentation\s*=\s*\{[^}]*renderScale/s,
  'presentation contract must not carry editor viewport scale into the runtime chart',
);
assert.doesNotMatch(
  dashboardChartTableSource,
  /renderScale:\s*props\.renderScale|renderScale\?:\s*number/,
  'dashboard chart adapter must not forward an outer canvas scale into chart layout',
);
assert.match(
  editorComponentSource,
  /editorViewportScale:\s*props\.scale/,
  'editor wrapper must name outer observation scale explicitly and keep it outside chart geometry',
);
assert.match(dashboardEditorSource, /1:1检查/);
assert.match(dashboardEditorSource, /resolveChartEditorReadability/);
assert.match(dashboardPreviewSource, /1:1检查/);
assert.match(
  dashboardPreviewSource,
  /:framing="previewActualSize\s*\?\s*['"]authored['"]\s*:\s*['"]optimize['"]"/,
  'Admin 预览必须在适应视图低于阅读字号时提供不改保存几何的 1:1 路径',
);
assert.match(
  dashboardPreviewSource,
  /preview-body--actual-size[\s\S]*overflow:\s*auto/,
  '1:1 预览只能由单一画布容器承担滚动',
);
assert.match(
  runtimeRendererTableSource,
  /const runtimeTypography = computed\(\(\) => resolveChartTypography\(normalizedContainer\.value\)\)/,
  '真实组件尺寸必须只解析一次共享语义字号',
);
assert.match(
  runtimeRendererTableSource,
  /typography:\s*runtimeTypography\.value/,
  'ECharts option 必须消费与 DOM 标题完全相同的共享语义字号结果',
);
assert.match(
  editorComponentSource,
  /runtimeContainer:\s*\{\s*width:\s*logicalFrame\.value\.width,\s*height:\s*logicalFrame\.value\.height,/,
  'Admin 编辑器必须把真实逻辑 frame 传给共享图表运行时',
);
assert.match(
  dashboardCanvasRendererSource,
  /runtimeContainer:\s*widget\.runtimeContainer/,
  'Admin 预览必须透传共享 presentation widget 的真实运行时容器',
);
assert.match(
  analysisTableSource,
  /ref="analysisChartHostRef"/,
  '分析表编辑器必须测量真实图表内容区，而不是使用固定预览尺寸',
);
assert.match(
  analysisTableSource,
  /new ResizeObserver\(\(\[entry\]\)/,
  '分析表编辑器必须在容器变化时更新共享运行时尺寸',
);
assert.match(
  analysisTableSource,
  /return\s*\{\s*\.\.\.analysisRuntimeSize\.value,\s*role:/,
  '分析表运行时容器必须直接消费 ResizeObserver 解析的真实尺寸',
);
assert.doesNotMatch(
  analysisTableSource,
  /const analysisPreviewSize = \{ width: 760, height: 420 \}/,
  '分析表不得把固定 760x420 作为正常运行时尺寸源',
);
assert.match(
  dashboardChartTableSource,
  /runtimeContainer\?:\s*RuntimeChartContainer/,
  'Admin 图表薄适配层必须显式接收上层解析的逻辑容器',
);
assert.match(
  runtimeRendererTableSource,
  /function resolveRenderedGeometry[\s\S]*?resolveChartGeometry\(\{[\s\S]*?typography:\s*runtimeTypography\.value/,
  'horizontal bar 二阶段几何必须复用完整组件已经解析的共享字号',
);
assert.match(
  runtimeRendererTableSource,
  /<HorizontalBarLabelLayer[\s\S]*?:typography="runtimeTypography"/,
  'horizontal bar DOM 标签层必须消费完整组件的共享字号对象',
);
assert.match(
  horizontalBarLabelLayerSource,
  /typography:\s*ChartTypographyScale/,
  'horizontal bar DOM 标签层必须以 ChartTypographyScale 为唯一字号输入',
);
assert.match(
  horizontalBarLabelLayerSource,
  /fontSize:\s*`\$\{props\.typography\.dataLabel\}px`/,
  'horizontal bar DOM 标签必须渲染共享 dataLabel 语义字号',
);
assert.match(
  horizontalBarLabelLayerSource,
  /itemStyle\(item,\s*decision\.rail\.rect,\s*decision\.rail\.contentWidth\)/,
  'safe rail 标签必须保留完整测量宽度，由轨道视口负责滚动',
);
assert.match(
  horizontalBarLabelLayerSource,
  /width:\s*`\$\{Math\.max\(item\.rect\.width,\s*minimumWidth\s*\|\|\s*0\)\}px`/,
  'safe rail 标签不得把自身宽度压缩为狭窄轨道视口宽度',
);
assert.doesNotMatch(
  runtimeRendererTableSource,
  /const runtimeTitleMetrics = computed\(\(\) => \(\{[\s\S]{0,160}fontSize:\s*13/,
  '真实可见标题不得保留独立的固定 13px 规则',
);
assert.match(
  dashboardCanvasRendererSource,
  /comp\.innerType === ['"]chart['"]\s*\?\s*\{\}\s*:\s*\{\s*renderScale:/,
  'preview and Portal adapters must not inject authored canvas scale into chart layout',
);
assert.match(
  runtimeRendererTableSource,
  /replaceMerge:\s*\[[^\]]*'series'[^\]]*'graphic'[^\]]*\]/s,
  'every complete runtime option replacement must remove routed guide graphics from the previous navigator window',
);
assert.doesNotMatch(
  runtimeRendererTableSource,
  /replaceMerge:\s*props\.selection\s*\?/s,
  'selection may change series styling, but it must not weaken complete option ownership of routed graphics',
);
assert.match(
  runtimeRendererTableSource,
  /GraphicComponent/,
  'the modular ECharts runtime must register the graphic component used by routed guides',
);

const selectedNavigatorGraphicChart = echarts.init(null, null, {
  renderer: 'svg',
  ssr: true,
  width: 220,
  height: 140,
});
const routedGraphic = (labelId, x) => ({
  id: `dashboard-label-guide:${labelId}`,
  name: `dashboard-label-guide:${labelId}`,
  type: 'polyline',
  silent: true,
  shape: { points: [[x, 20], [x, 60], [x + 24, 42]] },
  style: { stroke: '#1677ff', lineWidth: 1, opacity: 0.72, fill: null },
});
const renderedRoutedGraphicIds = () => selectedNavigatorGraphicChart.getZr().storage
  .getDisplayList(true)
  .map((item) => String(item?.name || ''))
  .filter((name) => name.startsWith('dashboard-label-guide:'));
try {
  selectedNavigatorGraphicChart.setOption({ graphic: [routedGraphic('s1:d1', 20)] });
  selectedNavigatorGraphicChart.getZr().refreshImmediately(true);
  assert.deepEqual(renderedRoutedGraphicIds(), ['dashboard-label-guide:s1:d1']);

  selectedNavigatorGraphicChart.setOption(
    { graphic: [routedGraphic('s1:d68', 80)] },
    { notMerge: false, lazyUpdate: false, replaceMerge: ['graphic'] },
  );
  selectedNavigatorGraphicChart.getZr().refreshImmediately(true);
  assert.deepEqual(
    renderedRoutedGraphicIds(),
    ['dashboard-label-guide:s1:d68'],
    'a selected chart moving to a different navigator window must replace the previous routed guide',
  );

  selectedNavigatorGraphicChart.setOption(
    { graphic: [] },
    { notMerge: false, lazyUpdate: false, replaceMerge: ['graphic'] },
  );
  selectedNavigatorGraphicChart.getZr().refreshImmediately(true);
  assert.deepEqual(
    renderedRoutedGraphicIds(),
    [],
    'a selected chart moving to a window without routed guides must clear the previous routed guide',
  );
} finally {
  selectedNavigatorGraphicChart.dispose();
}
assert.match(runtimeRendererTableSource, /resolveRuntimeTableScroll\(chartPlotContainer\.value\)/);
for (const source of [dashboardChartTableSource, analysisTableSource, portalTableSource]) {
  assert.doesNotMatch(source, /:table-scroll=/, '运行表面不得覆盖共享表格视口几何');
  assert.doesNotMatch(source, /:table-pagination=/, '运行表面不得覆盖共享表格分页参数');
}

const visualConfigOutfile = new URL('chartVisualConfig.mjs', outdir);
const schemasSourceEntry = fileURLToPath(
  new URL('../packages/schemas/src/index.ts', import.meta.url),
);
await build({
  entryPoints: ['apps/shared/chartVisualConfig.ts'],
  outfile: fileURLToPath(visualConfigOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  alias: { '@sanqingqi/schemas': schemasSourceEntry },
});
const {
  barVisualOverridesFromViewConfig,
  barGeometryModelFromVisual,
  mergeBarVisualGeometry,
  mergeDashboardBarGeometryOverride,
  mergeChartVisual,
  normalizeBarGeometryModel,
  optionalBarMaxWidth,
  optionalPercentNumber,
  resolveDashboardBarGeometryModel,
  resolveDashboardChartVisual,
  resolveBarWidthMode,
} = await import(pathToFileURL(fileURLToPath(visualConfigOutfile)).href);

assert.deepEqual(
  normalizeBarGeometryModel({
    categoryGapPercent: -1,
    seriesGapPercent: -1,
    widthMode: 'fixed',
    fixedWidth: -1,
  }),
  { categoryGapPercent: 0, seriesGapPercent: 0, widthMode: 'fixed', fixedWidth: 8 },
);
assert.deepEqual(
  normalizeBarGeometryModel({
    categoryGapPercent: Number.NaN,
    seriesGapPercent: Number.POSITIVE_INFINITY,
    widthMode: 'fixed',
    fixedWidth: Number.NaN,
  }),
  { categoryGapPercent: 20, seriesGapPercent: 30, widthMode: 'fixed', fixedWidth: 24 },
);
assert.deepEqual(
  normalizeBarGeometryModel({
    categoryGapPercent: 80,
    seriesGapPercent: 100,
    widthMode: 'fixed',
    fixedWidth: 96,
  }),
  { categoryGapPercent: 80, seriesGapPercent: 100, widthMode: 'fixed', fixedWidth: 96 },
);
assert.deepEqual(
  normalizeBarGeometryModel({
    categoryGapPercent: 0,
    seriesGapPercent: 0,
    widthMode: 'fixed',
    fixedWidth: 8,
  }),
  { categoryGapPercent: 0, seriesGapPercent: 0, widthMode: 'fixed', fixedWidth: 8 },
);
const preservedGeometry = normalizeBarGeometryModel({
  categoryGapPercent: 60,
  seriesGapPercent: 80,
  widthMode: 'auto',
  fixedWidth: 72,
});
assert.deepEqual(
  normalizeBarGeometryModel({
    ...normalizeBarGeometryModel({ ...preservedGeometry, widthMode: 'fixed' }),
    widthMode: 'auto',
  }),
  preservedGeometry,
  '自动/固定模式往返必须保留间距和固定宽度输入值',
);

assert.deepEqual(
  barVisualOverridesFromViewConfig({
    barGap: '10%',
    barCategoryGap: '60%',
    barWidthMode: 'fixed',
    customStyle: { barMaxWidth: 72 },
  }),
  {
    categoryGapPercent: 60,
    seriesGapPercent: 10,
    widthMode: 'fixed',
    fixedWidth: 72,
  },
  '旧版柱形字段必须只通过共享入口转换为规范 ChartVisualSpec.bar',
);
assert.equal(
  typeof runtime.barVisualOverridesFromViewConfig,
  'function',
  'schema 迁移必须公开并复用唯一的 legacy 柱形配置转换入口',
);
for (const [legacyInput, expected] of [
  [
    { barGap: '10%', barCategoryGap: '60%', barWidthMode: 'fixed', customStyle: { barMaxWidth: 72 } },
    { categoryGapPercent: 60, seriesGapPercent: 10, widthMode: 'fixed', fixedWidth: 72 },
  ],
  [
    { barWidthMode: ' AUTO ', customStyle: { barMaxWidth: 72 } },
    { widthMode: 'auto' },
  ],
  [
    { barWidthMode: 'invalid', customStyle: { barMaxWidth: 72 } },
    { widthMode: 'fixed', fixedWidth: 72 },
  ],
]) {
  assert.deepEqual(barVisualOverridesFromViewConfig(legacyInput), expected);
  assert.deepEqual(runtime.barVisualOverridesFromViewConfig(legacyInput), expected);
}

const canonicalBarGeometrySpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'canonical-bar-geometry',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    visual: {
      bar: {
        radius: 9,
        categoryGapPercent: 60,
        seriesGapPercent: 80,
        widthMode: 'fixed',
        fixedWidth: 72,
        fillMode: 'glass',
      },
    },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(canonicalBarGeometrySpec.visual.bar.categoryGapPercent, 60);
assert.equal(canonicalBarGeometrySpec.visual.bar.seriesGapPercent, 80);
assert.equal(canonicalBarGeometrySpec.visual.bar.widthMode, 'fixed');
assert.equal(canonicalBarGeometrySpec.visual.bar.fixedWidth, 72);
assert.equal(canonicalBarGeometrySpec.visual.bar.radius, 9);
assert.equal(canonicalBarGeometrySpec.visual.bar.fillMode, 'glass');
const canonicalBarLegacyConfig = runtimeSpecToLegacyChartConfig(canonicalBarGeometrySpec);
assert.equal(canonicalBarLegacyConfig.barCategoryGap, '60%');
assert.equal(canonicalBarLegacyConfig.barGap, '80%');
assert.equal(canonicalBarLegacyConfig.barWidthMode, 'fixed');
assert.equal(canonicalBarLegacyConfig.customStyle.barMaxWidth, 72);

const missingCanonicalModeSchemaSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'missing-canonical-width-mode-source',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    visual: { bar: { fixedWidth: 72 } },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const missingCanonicalModeDirectSpec = {
  ...canonicalBarGeometrySpec,
  id: 'missing-canonical-width-mode-adapter',
  visual: {
    ...canonicalBarGeometrySpec.visual,
    bar: { fixedWidth: 72 },
  },
};
const invalidCanonicalModeDirectSpec = {
  ...missingCanonicalModeDirectSpec,
  id: 'invalid-canonical-width-mode-adapter',
  visual: {
    ...missingCanonicalModeDirectSpec.visual,
    bar: { widthMode: 'invalid', fixedWidth: 72 },
  },
};
const legacyMaxWidthSchemaSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'legacy-max-width-source',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    visual: { bar: { maxWidth: 72 } },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const legacyMaxWidthDirectSpec = {
  ...canonicalBarGeometrySpec,
  id: 'legacy-max-width-adapter',
  visual: {
    ...canonicalBarGeometrySpec.visual,
    bar: { maxWidth: 72 },
  },
};
const legacyMaxWidthRoundtrippedSpec = JSON.parse(JSON.stringify(legacyMaxWidthDirectSpec));
for (const [sourceName, sourceSpec] of [
  ['schema SOURCE', legacyMaxWidthSchemaSpec],
  ['raw runtime adapter', legacyMaxWidthDirectSpec],
  ['JSON roundtrip runtime adapter', legacyMaxWidthRoundtrippedSpec],
]) {
  const legacyConfig = runtimeSpecToLegacyChartConfig(sourceSpec);
  assert.equal(legacyConfig.barWidthMode, 'fixed', `${sourceName} 必须把 deprecated maxWidth 解释为 fixed`);
  assert.equal(legacyConfig.customStyle?.barMaxWidth, 72, `${sourceName} 必须保留 deprecated maxWidth 数值`);
}
assert.equal(legacyMaxWidthSchemaSpec.visual.bar.widthMode, 'fixed');
assert.equal(legacyMaxWidthSchemaSpec.visual.bar.fixedWidth, 72);
const explicitAutoLegacyWidthSpec = {
  ...legacyMaxWidthDirectSpec,
  id: 'legacy-max-width-explicit-auto',
  visual: {
    ...legacyMaxWidthDirectSpec.visual,
    bar: { widthMode: 'auto', maxWidth: 72 },
  },
};
assert.equal(runtimeSpecToLegacyChartConfig(explicitAutoLegacyWidthSpec).barWidthMode, 'auto');
assert.equal(runtimeSpecToLegacyChartConfig(explicitAutoLegacyWidthSpec).customStyle?.barMaxWidth, undefined);
const mixedDeprecatedAutoSchemaSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'mixed-deprecated-auto-source',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    customStyle: { barMaxWidth: 72 },
    visual: { bar: { maxWidth: 'auto' } },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const mixedDeprecatedAutoDirectSpec = {
  ...canonicalBarGeometrySpec,
  id: 'mixed-deprecated-auto-adapter',
  visual: {
    ...canonicalBarGeometrySpec.visual,
    bar: { maxWidth: 'auto' },
  },
};
const mixedDeprecatedAutoRoundtrippedSpec = JSON.parse(JSON.stringify(mixedDeprecatedAutoDirectSpec));
const mixedDeprecatedAutoSchemaRoundtrippedSpec = JSON.parse(JSON.stringify(mixedDeprecatedAutoSchemaSpec));
for (const [sourceName, sourceSpec] of [
  ['schema SOURCE', mixedDeprecatedAutoSchemaSpec],
  ['schema JSON roundtrip', mixedDeprecatedAutoSchemaRoundtrippedSpec],
  ['raw runtime adapter', mixedDeprecatedAutoDirectSpec],
  ['raw JSON roundtrip', mixedDeprecatedAutoRoundtrippedSpec],
]) {
  const legacyConfig = runtimeSpecToLegacyChartConfig(sourceSpec);
  assert.equal(legacyConfig.barWidthMode, 'auto', `${sourceName} 必须保留 deprecated auto`);
  assert.equal(legacyConfig.customStyle?.barMaxWidth, undefined, `${sourceName} deprecated auto 不得发送宽度`);
}
assert.equal(mixedDeprecatedAutoSchemaSpec.visual.bar.widthMode, 'auto');
assert.equal(
  mixedDeprecatedAutoSchemaSpec.visual.bar.fixedWidth,
  undefined,
  '高层 deprecated auto 不得继承低层 legacy 数值为记忆宽度',
);
for (const precedenceCase of [
  {
    name: 'canonical auto wins',
    viewConfig: {
      customStyle: { barMaxWidth: 32 },
      visual: { bar: { widthMode: 'auto', maxWidth: 72 } },
    },
    expected: { widthMode: 'auto', fixedWidth: 72, emittedWidth: undefined },
  },
  {
    name: 'canonical fixed wins',
    viewConfig: {
      customStyle: { barMaxWidth: 72 },
      visual: { bar: { widthMode: 'fixed', maxWidth: 'auto', fixedWidth: 40 } },
    },
    expected: { widthMode: 'fixed', fixedWidth: 40, emittedWidth: 40 },
  },
  {
    name: 'deprecated auto beats lower numeric',
    viewConfig: {
      analysisVisualDefaults: { bar: { maxWidth: 64 } },
      customStyle: { barMaxWidth: 72 },
      visual: { bar: { maxWidth: 'auto' } },
    },
    expected: { widthMode: 'auto', fixedWidth: undefined, emittedWidth: undefined },
  },
  {
    name: 'deprecated auto preserves canonical memory',
    viewConfig: {
      customStyle: { barMaxWidth: 72 },
      visual: { bar: { maxWidth: 'auto', fixedWidth: 40 } },
    },
    expected: { widthMode: 'auto', fixedWidth: 40, emittedWidth: undefined },
  },
  {
    name: 'deprecated numeric beats lower legacy',
    viewConfig: {
      customStyle: { barMaxWidth: 32 },
      visual: { bar: { maxWidth: 72 } },
    },
    expected: { widthMode: 'fixed', fixedWidth: 72, emittedWidth: 72 },
  },
  {
    name: 'legacy fallback without higher signal',
    viewConfig: { customStyle: { barMaxWidth: 72 } },
    expected: { widthMode: 'fixed', fixedWidth: 72, emittedWidth: 72 },
  },
]) {
  const precedenceSpec = runtime.migrateLegacyChartConfigToSpec({
    chartId: `bar-width-precedence-${precedenceCase.name}`,
    viewConfig: {
      chartType: 'bar',
      xField: ['月份'],
      yFields: [{ field: '销售额', aggregation: 'SUM' }],
      ...precedenceCase.viewConfig,
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  });
  assert.equal(precedenceSpec.visual.bar.widthMode, precedenceCase.expected.widthMode, precedenceCase.name);
  assert.equal(precedenceSpec.visual.bar.fixedWidth, precedenceCase.expected.fixedWidth, precedenceCase.name);
  const precedenceLegacyConfig = runtimeSpecToLegacyChartConfig(precedenceSpec);
  assert.equal(precedenceLegacyConfig.barWidthMode, precedenceCase.expected.widthMode, precedenceCase.name);
  assert.equal(
    precedenceLegacyConfig.customStyle?.barMaxWidth,
    precedenceCase.expected.emittedWidth,
    precedenceCase.name,
  );
}
const missingCanonicalModeGeometry = barGeometryModelFromVisual({ fixedWidth: 72 });
const missingCanonicalModeAdapterConfig = runtimeSpecToLegacyChartConfig(missingCanonicalModeDirectSpec);
assert.deepEqual(
  {
    schemaSource: missingCanonicalModeSchemaSpec.visual.bar.widthMode,
    sharedHelper: missingCanonicalModeGeometry.widthMode,
    runtimeAdapter: missingCanonicalModeAdapterConfig.barWidthMode,
  },
  { schemaSource: 'auto', sharedHelper: 'auto', runtimeAdapter: 'auto' },
  'canonical widthMode 缺失时 schema SOURCE、编辑器 helper、runtime adapter 必须统一为 auto',
);
assert.equal(missingCanonicalModeSchemaSpec.visual.bar.fixedWidth, 72, 'schema auto 必须保留固定宽度记忆');
assert.equal(missingCanonicalModeGeometry.fixedWidth, 72, '编辑器 auto 必须保留固定宽度记忆');
assert.equal(
  missingCanonicalModeAdapterConfig.customStyle?.barMaxWidth,
  undefined,
  'raw canonical missing mode 不得由 runtime adapter 发送记忆宽度',
);
const invalidCanonicalModeAdapterConfig = runtimeSpecToLegacyChartConfig(invalidCanonicalModeDirectSpec);
assert.equal(invalidCanonicalModeAdapterConfig.barWidthMode, 'auto');
assert.equal(invalidCanonicalModeAdapterConfig.customStyle?.barMaxWidth, undefined);

const invalidFixedWidthSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'invalid-fixed-width',
  viewConfig: {
    chartType: 'bar',
    visual: { bar: { widthMode: 'fixed', fixedWidth: Number.NaN } },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(invalidFixedWidthSpec.visual.bar.widthMode, 'fixed');
assert.equal(invalidFixedWidthSpec.visual.bar.fixedWidth, 24);
assert.equal(runtimeSpecToLegacyChartConfig(invalidFixedWidthSpec).customStyle.barMaxWidth, 24);

const invalidCanonicalModeSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'invalid-canonical-width-mode',
  viewConfig: {
    chartType: 'bar',
    visual: {
      bar: {
        categoryGapPercent: -10,
        seriesGapPercent: 140,
        widthMode: 'invalid',
        fixedWidth: 72,
      },
    },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(invalidCanonicalModeSpec.visual.bar.categoryGapPercent, 0);
assert.equal(invalidCanonicalModeSpec.visual.bar.seriesGapPercent, 100);
assert.equal(invalidCanonicalModeSpec.visual.bar.widthMode, 'auto');
assert.equal(invalidCanonicalModeSpec.visual.bar.fixedWidth, 72, '自动模式必须保留固定宽度记忆值');
const invalidCanonicalGeometryModel = barGeometryModelFromVisual({
  categoryGapPercent: -10,
  seriesGapPercent: 140,
  widthMode: 'invalid',
  fixedWidth: 72,
});
assert.equal(
  invalidCanonicalGeometryModel.widthMode,
  invalidCanonicalModeSpec.visual.bar.widthMode,
  'schema 与共享表单入口必须把非法 canonical widthMode 统一归一为 auto',
);
assert.equal(invalidCanonicalGeometryModel.fixedWidth, 72, 'auto 必须跨入口保留固定宽度记忆值');
assert.equal(
  barGeometryModelFromVisual({ fixedWidth: 72 }).widthMode,
  'auto',
  '缺失 canonical widthMode 不得仅因记忆宽度存在而切换为 fixed',
);
assert.equal(
  runtimeSpecToLegacyChartConfig(invalidCanonicalModeSpec).customStyle?.barMaxWidth,
  undefined,
  '自动模式保留的记忆宽度不得发送给 ECharts 兼容配置',
);

assert.deepEqual(
  mergeChartVisual(
    {
      label: { visible: true, position: 'inside' },
      bar: { radius: 8, widthMode: 'fixed', fixedWidth: 72, fillMode: 'gradient' },
    },
    {
      label: { visible: false },
      bar: { seriesGapPercent: 12, categoryGapPercent: 8 },
    },
  ),
  {
    label: { visible: false, position: 'inside' },
    bar: {
      radius: 8,
      widthMode: 'fixed',
      fixedWidth: 72,
      fillMode: 'gradient',
      seriesGapPercent: 12,
      categoryGapPercent: 8,
    },
  },
  '视觉覆盖必须逐个嵌套域深合并，后层局部 bar 不能清空前层样式',
);
const mixedLegacyCanonicalBar = mergeChartVisual(
  {
    bar: barVisualOverridesFromViewConfig({
      customStyle: { barRadius: 6, barFillMode: 'glass' },
    }),
  },
  { bar: { seriesGapPercent: 12 } },
).bar;
assert.deepEqual(
  mergeBarVisualGeometry(
    mixedLegacyCanonicalBar,
    barGeometryModelFromVisual(mixedLegacyCanonicalBar),
  ),
  {
    radius: 6,
    fillMode: 'glass',
    categoryGapPercent: 20,
    seriesGapPercent: 12,
    widthMode: 'auto',
    fixedWidth: 24,
  },
  '混合 legacy 样式与局部 canonical 几何重建后必须保留 radius/fillMode',
);
for (const emptyWidth of [undefined, null, '', ' ', 'bad', Number.POSITIVE_INFINITY]) {
  assert.equal(optionalBarMaxWidth(emptyWidth), undefined);
}
assert.equal(optionalBarMaxWidth('24'), 24);
assert.equal(resolveBarWidthMode(undefined), 'auto');
assert.equal(resolveBarWidthMode('auto'), 'auto');
assert.equal(resolveBarWidthMode('fixed'), 'fixed');
assert.equal(barVisualOverridesFromViewConfig({}), undefined);
const emptyBarOverrides = barVisualOverridesFromViewConfig({});
assert.equal(
  mergeChartVisual(
    { bar: { radius: 8, maxWidth: 72, fillMode: 'gradient' } },
    emptyBarOverrides ? { bar: emptyBarOverrides } : undefined,
  ).bar.maxWidth,
  72,
  '空 current view config 不得生成 auto override 覆盖已有 fixed ChartSpec',
);
assert.deepEqual(
  mergeChartVisual(
    { series: { a: { color: '#111111' }, b: { color: '#222222' } } },
    { series: { a: { color: '#AAAAAA' } } },
  ).series,
  { a: { color: '#AAAAAA' }, b: { color: '#222222' } },
  'Dashboard 部分系列覆盖必须逐 series key 合并，不能删除未覆盖的分析系列色',
);
for (const emptyPercent of [undefined, null, '', ' ', '%', ' % ']) {
  assert.equal(optionalPercentNumber(emptyPercent, 100), undefined);
  assert.equal(
    barVisualOverridesFromViewConfig({ barGap: emptyPercent, barCategoryGap: emptyPercent }),
    undefined,
  );
}
assert.deepEqual(
  barVisualOverridesFromViewConfig({
    barGap: '12%',
    barCategoryGap: '8%',
    barWidthMode: 'fixed',
    customStyle: { barMaxWidth: 72, barRadius: 6, barFillMode: 'glass' },
  }),
  {
    radius: 6,
    widthMode: 'fixed',
    fixedWidth: 72,
    seriesGapPercent: 12,
    categoryGapPercent: 8,
    fillMode: 'glass',
  },
);
assert.deepEqual(
  barVisualOverridesFromViewConfig({ barWidthMode: 'auto' }),
  { widthMode: 'auto' },
);

for (const [value, expected] of [
  [undefined, true],
  [null, true],
  [0, true],
  ['', true],
  [true, true],
  [false, false],
]) {
  assert.equal(
    resolveChartLabelVisibility(value),
    expected,
    `showLabel=${String(value)} 必须仅在严格 false 时关闭`,
  );
}

const ratioSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'ratio-chart',
  viewConfig: {
    chartType: 'combo',
    xField: ['店铺'],
    xAxisName: '店铺',
    leftYAxisName: '销售额（元）',
    rightYAxisName: '完成率（%）',
    yFields: [
      { field: '销售额', aggregation: 'SUM' },
      {
        field: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        numeratorAggregation: 'SUM',
        denominatorAggregation: 'SUM',
        ratioMultiplier: 100,
        unitSuffix: '%',
        decimalPlaces: 2,
      },
    ],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20', inputNodeId: 'node_a' },
});

assert.equal(ratioSpec.version, 2);
assert.equal(ratioSpec.chartType, 'combo');
assert.deepEqual(ratioSpec.encodings.line, ['完成率']);
assert.equal(ratioSpec.measures[1].kind, 'ratio');
assert.equal(ratioSpec.measures[1].numerator.field, '实际销售额');
assert.equal(ratioSpec.measures[1].denominator.field, '销售目标');
assert.equal(ratioSpec.measures[1].format.unitSuffix, '%', '显式比例后缀必须原样保留');
assert.deepEqual(ratioSpec.visual.axis, {
  showGrid: true,
  softenAxis: true,
  xLabelsVisible: undefined,
  xName: '店铺',
  leftYName: '销售额（元）',
  rightYName: '完成率（%）',
});
const ratioLegacyConfig = runtimeSpecToLegacyChartConfig(ratioSpec);
assert.equal(ratioLegacyConfig.xAxisName, '店铺');
assert.equal(ratioLegacyConfig.leftYAxisName, '销售额（元）');
assert.equal(ratioLegacyConfig.rightYAxisName, '完成率（%）');
assert.equal(ratioSpec.visual.bar.widthMode, 'auto', '未配置柱宽时 ChartSpec 必须明确使用自动模式');
assert.equal(ratioLegacyConfig.barWidthMode, 'auto', '缺省 ChartSpec 回写后仍必须是自动柱宽');

const migratedBarGeometrySpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'legacy-bar-geometry',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    barGap: '12%',
    barCategoryGap: '8%',
    barWidthMode: 'fixed',
    customStyle: { barMaxWidth: 72 },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(migratedBarGeometrySpec.visual.bar.seriesGapPercent, 12);
assert.equal(migratedBarGeometrySpec.visual.bar.categoryGapPercent, 8);
assert.equal(migratedBarGeometrySpec.visual.bar.widthMode, 'fixed');
assert.equal(migratedBarGeometrySpec.visual.bar.fixedWidth, 72);

const legacyBarGeometryConfig = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: {
      radius: 6,
      widthMode: 'fixed',
      fixedWidth: 72,
      seriesGapPercent: 12,
      categoryGapPercent: 8,
      fillMode: 'glass',
    },
  },
});
assert.equal(legacyBarGeometryConfig.barGap, '12%');
assert.equal(legacyBarGeometryConfig.barCategoryGap, '8%');
assert.equal(legacyBarGeometryConfig.barWidthMode, 'fixed');
assert.equal(legacyBarGeometryConfig.customStyle.barMaxWidth, 72);
assert.equal(legacyBarGeometryConfig.customStyle.barRadius, 6);
assert.equal(legacyBarGeometryConfig.customStyle.barFillMode, 'glass');

const automaticBarGeometryConfig = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: { ...migratedBarGeometrySpec.visual.bar, widthMode: 'auto' },
  },
});
assert.equal(automaticBarGeometryConfig.barWidthMode, 'auto');
assert.equal(automaticBarGeometryConfig.customStyle?.barMaxWidth, undefined);

for (const [barGap, categoryGap, expectedGap, expectedCategoryGap] of [
  ['-45%', '-100%', 0, 0],
  ['140%', '95%', 100, 80],
]) {
  const boundarySpec = runtime.migrateLegacyChartConfigToSpec({
    chartId: `bar-geometry-${barGap}-${categoryGap}`,
    viewConfig: {
      chartType: 'bar',
      xField: ['月份'],
      yFields: [{ field: '销售额', aggregation: 'SUM' }],
      barGap,
      barCategoryGap: categoryGap,
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  });
  assert.equal(boundarySpec.visual.bar.seriesGapPercent, expectedGap);
  assert.equal(boundarySpec.visual.bar.categoryGapPercent, expectedCategoryGap);
}

const invalidBarGeometrySpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'invalid-bar-geometry',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    barGap: 'Infinity%',
    barCategoryGap: 'not-a-percent',
    customStyle: { barMaxWidth: Number.POSITIVE_INFINITY },
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(invalidBarGeometrySpec.visual.bar.seriesGapPercent, undefined);
assert.equal(invalidBarGeometrySpec.visual.bar.categoryGapPercent, undefined);
assert.equal(invalidBarGeometrySpec.visual.bar.fixedWidth, undefined);
assert.equal(invalidBarGeometrySpec.visual.bar.widthMode, 'auto');
assert.doesNotMatch(JSON.stringify(invalidBarGeometrySpec), /Infinity|NaN/);

for (const emptyPercent of [undefined, null, '', ' ', '%', ' % ']) {
  const emptyPercentSpec = runtime.migrateLegacyChartConfigToSpec({
    chartId: `empty-bar-percent-${String(emptyPercent)}`,
    viewConfig: {
      chartType: 'bar',
      xField: ['月份'],
      yFields: [{ field: '销售额', aggregation: 'SUM' }],
      barGap: emptyPercent,
      barCategoryGap: emptyPercent,
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  });
  assert.equal(emptyPercentSpec.visual.bar.seriesGapPercent, undefined);
  assert.equal(emptyPercentSpec.visual.bar.categoryGapPercent, undefined);
}

const clampedLegacyGeometry = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: {
      ...migratedBarGeometrySpec.visual.bar,
      seriesGapPercent: -25,
      categoryGapPercent: 120,
      widthMode: 'fixed',
      fixedWidth: Number.POSITIVE_INFINITY,
    },
  },
});
assert.equal(clampedLegacyGeometry.barGap, '0%');
assert.equal(clampedLegacyGeometry.barCategoryGap, '80%');
assert.equal(clampedLegacyGeometry.customStyle?.barMaxWidth, 24);
assert.doesNotMatch(JSON.stringify(clampedLegacyGeometry), /Infinity|NaN/);

const blankLegacyGeometry = runtimeSpecToLegacyChartConfig({
  ...migratedBarGeometrySpec,
  visual: {
    ...migratedBarGeometrySpec.visual,
    bar: { seriesGapPercent: null, categoryGapPercent: '', widthMode: 'auto', fixedWidth: null },
  },
});
assert.equal(blankLegacyGeometry.barGap, undefined);
assert.equal(blankLegacyGeometry.barCategoryGap, undefined);
assert.equal(blankLegacyGeometry.barWidthMode, 'auto');
assert.equal(blankLegacyGeometry.customStyle, undefined);

function migrateSingleRatioMeasure(overrides = {}) {
  return runtime.migrateLegacyChartConfigToSpec({
    chartId: 'ratio-format-contract',
    viewConfig: {
      chartType: 'combo',
      xField: ['店铺'],
      yFields: [{
        field: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        numeratorAggregation: 'SUM',
        denominatorAggregation: 'SUM',
        ...overrides,
      }],
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  }).measures[0];
}

const defaultPercentRatio = migrateSingleRatioMeasure();
assert.equal(defaultPercentRatio.multiplier, 100);
assert.equal(defaultPercentRatio.format.unitSuffix, '%', '缺省 multiplier=100 且无显式单位时应补百分号');

const nullishRatioFormats = [null, ''].map((ratioMultiplier) => (
  migrateSingleRatioMeasure({ ratioMultiplier, unit: '   ', unitSuffix: '   ' })
));
assert.deepEqual(
  nullishRatioFormats.map((measure) => ({
    multiplier: measure.multiplier,
    unit: measure.format.unit,
    unitSuffix: measure.format.unitSuffix,
  })),
  [
    { multiplier: 100, unit: undefined, unitSuffix: '%' },
    { multiplier: 100, unit: undefined, unitSuffix: '%' },
  ],
  'schema 迁移必须把 null、空字符串和空白单位统一为 ratio 缺省格式',
);

const scalarRatio = migrateSingleRatioMeasure({ ratioMultiplier: 1 });
assert.equal(scalarRatio.multiplier, 1);

const explicitlyUnitizedRatio = migrateSingleRatioMeasure({ ratioMultiplier: 100, unit: '倍' });
assert.equal(explicitlyUnitizedRatio.format.unit, '倍');
assert.deepEqual(
  {
    scalarSuffix: scalarRatio.format.unitSuffix,
    explicitUnitSuffix: explicitlyUnitizedRatio.format.unitSuffix,
  },
  {
    scalarSuffix: undefined,
    explicitUnitSuffix: undefined,
  },
  'multiplier=1 或显式 unit 存在时不得自动追加百分号',
);

const explicitlySuffixedRatio = migrateSingleRatioMeasure({ ratioMultiplier: 1, unitSuffix: 'pp' });
assert.equal(explicitlySuffixedRatio.format.unitSuffix, 'pp', '显式 unitSuffix 必须原样保留');
const zeroMultiplierRatio = migrateSingleRatioMeasure({ ratioMultiplier: 0 });
assert.equal(zeroMultiplierRatio.multiplier, 0, '显式数值 0 不能被空值规则覆盖');
assert.equal(zeroMultiplierRatio.format.unitSuffix, undefined, 'multiplier=0 不得获得默认百分号');

const richerRoleMeasureSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'richer-role-measure-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [
      { field: 'rate', displayName: '完成率', aggregation: 'AVG' },
      { field: 'sales', displayName: '销售额', aggregation: 'SUM' },
    ],
    barMeasures: [
      { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' },
      { field: 'rate', displayName: '完成率', aggregation: 'AVG' },
    ],
    lineMeasures: [{
      field: 'rate',
      displayName: '完成率',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: '实际销售额',
      denominatorField: '销售目标',
      ratioMultiplier: 100,
      unitSuffix: '%',
    }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const richerRateMeasure = richerRoleMeasureSpec.measures.find((measure) => measure.id === 'rate');
const richerSalesMeasure = richerRoleMeasureSpec.measures.find((measure) => measure.id === 'sales');
assert.deepEqual(
  {
    measureIds: richerRoleMeasureSpec.measures.map((measure) => measure.id),
    rateKind: richerRateMeasure?.kind,
    rateNumerator: richerRateMeasure?.kind === 'ratio' ? richerRateMeasure.numerator.field : undefined,
    rateSuffix: richerRateMeasure?.format?.unitSuffix,
    salesUnit: richerSalesMeasure?.format?.unit,
    y: richerRoleMeasureSpec.encodings.y,
    bar: richerRoleMeasureSpec.encodings.bar,
    line: richerRoleMeasureSpec.encodings.line,
  },
  {
    measureIds: ['rate', 'sales'],
    rateKind: 'ratio',
    rateNumerator: '实际销售额',
    rateSuffix: '%',
    salesUnit: 'wan',
    y: ['rate', 'sales'],
    bar: ['sales'],
    line: ['rate'],
  },
  '显式 role measure 必须覆盖 generic yFields 元数据，并保持唯一 series role',
);

const stringRoleReferenceSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'string-role-reference-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [
      {
        field: 'rate',
        displayName: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        ratioMultiplier: 100,
        unitSuffix: '%',
      },
      { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' },
    ],
    barMeasures: ['sales', 'rate'],
    lineMeasures: ['rate', 'orphan_rate'],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const referencedRateMeasure = stringRoleReferenceSpec.measures.find((measure) => measure.id === 'rate');
const orphanRoleMeasure = stringRoleReferenceSpec.measures.find((measure) => measure.id === 'orphan_rate');
assert.deepEqual(
  {
    measureIds: stringRoleReferenceSpec.measures.map((measure) => measure.id),
    rateKind: referencedRateMeasure?.kind,
    rateSuffix: referencedRateMeasure?.format?.unitSuffix,
    orphanKind: orphanRoleMeasure?.kind,
    orphanField: orphanRoleMeasure?.kind === 'value' ? orphanRoleMeasure.field : undefined,
    y: stringRoleReferenceSpec.encodings.y,
    bar: stringRoleReferenceSpec.encodings.bar,
    line: stringRoleReferenceSpec.encodings.line,
  },
  {
    measureIds: ['rate', 'sales', 'orphan_rate'],
    rateKind: 'ratio',
    rateSuffix: '%',
    orphanKind: 'value',
    orphanField: 'orphan_rate',
    y: ['rate', 'sales', 'orphan_rate'],
    bar: ['sales'],
    line: ['rate', 'orphan_rate'],
  },
  '字符串 role 只声明归属，不得覆盖已有 rich measure；未知引用仍须创建可查询 measure',
);

const objectRoleReferenceSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'object-role-reference-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [
      {
        field: 'rate',
        displayName: '完成率',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: '实际销售额',
        denominatorField: '销售目标',
        ratioMultiplier: 100,
        unitSuffix: '%',
      },
      { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan' },
    ],
    barMeasures: [{ field: 'sales' }, { id: 'rate-role', field: 'rate' }],
    lineMeasures: [{ field: 'rate' }, { id: 'orphan_rate' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const objectReferencedRate = objectRoleReferenceSpec.measures.find((measure) => measure.id === 'rate');
const objectReferencedSales = objectRoleReferenceSpec.measures.find((measure) => measure.id === 'sales');
const objectOrphanMeasure = objectRoleReferenceSpec.measures.find((measure) => measure.id === 'orphan_rate');
assert.deepEqual(
  {
    measureIds: objectRoleReferenceSpec.measures.map((measure) => measure.id),
    rateKind: objectReferencedRate?.kind,
    rateSuffix: objectReferencedRate?.format?.unitSuffix,
    salesUnit: objectReferencedSales?.format?.unit,
    orphanKind: objectOrphanMeasure?.kind,
    orphanField: objectOrphanMeasure?.kind === 'value' ? objectOrphanMeasure.field : undefined,
    y: objectRoleReferenceSpec.encodings.y,
    bar: objectRoleReferenceSpec.encodings.bar,
    line: objectRoleReferenceSpec.encodings.line,
  },
  {
    measureIds: ['rate', 'sales', 'orphan_rate'],
    rateKind: 'ratio',
    rateSuffix: '%',
    salesUnit: 'wan',
    orphanKind: 'value',
    orphanField: 'orphan_rate',
    y: ['rate', 'sales', 'orphan_rate'],
    bar: ['sales'],
    line: ['rate', 'orphan_rate'],
  },
  'field/id-only role 对象必须等同引用；未知 id 引用仍须创建可查询 measure',
);

const partialRoleMetadataSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'partial-role-metadata-contract',
  viewConfig: {
    chartType: 'combo',
    xField: ['月份'],
    yFields: [{
      field: 'rate',
      displayName: '完成率',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: '实际销售额',
      denominatorField: '销售目标',
      numeratorAggregation: 'SUM',
      denominatorAggregation: 'SUM',
      ratioMultiplier: 100,
      unitSuffix: '%',
      decimalPlaces: 2,
    }],
    lineMeasures: [{ field: 'rate', color: '#16a085' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const partiallyOverriddenRate = partialRoleMetadataSpec.measures.find((measure) => measure.id === 'rate');
assert.deepEqual(
  {
    kind: partiallyOverriddenRate?.kind,
    numerator: partiallyOverriddenRate?.kind === 'ratio' ? partiallyOverriddenRate.numerator.field : undefined,
    denominator: partiallyOverriddenRate?.kind === 'ratio' ? partiallyOverriddenRate.denominator.field : undefined,
    multiplier: partiallyOverriddenRate?.kind === 'ratio' ? partiallyOverriddenRate.multiplier : undefined,
    format: partiallyOverriddenRate?.format,
    displayName: partiallyOverriddenRate?.displayName,
    color: partiallyOverriddenRate?.color,
  },
  {
    kind: 'ratio',
    numerator: '实际销售额',
    denominator: '销售目标',
    multiplier: 100,
    format: { unit: undefined, unitSuffix: '%', decimalPlaces: 2 },
    displayName: '完成率',
    color: '#16a085',
  },
  'role 只显式覆盖 color 时，必须逐字段保留 generic ratio 的查询和格式元数据',
);

const validation = runtime.validateChartSpec(ratioSpec);
assert.equal(validation.state, 'valid');
assert.deepEqual(validation.diagnostics, []);

const plan = runtime.buildChartQueryPlan(ratioSpec, {
  filters: [{ field: '区域', operator: 'eq', value: '华东' }],
  sort: { field: '排序值', direction: 'desc' },
});
assert.deepEqual(plan.dimensions.map((item) => item.field), ['店铺']);
assert.deepEqual(
  plan.requiredFields.sort(),
  ['区域', '实际销售额', '店铺', '排序值', '销售目标', '销售额'].sort(),
);
assert.deepEqual(plan.sort, { field: '排序值', direction: 'desc' });
assert.deepEqual(
  plan.orderBy,
  [
    { field: '排序值', direction: 'desc' },
    { field: '店铺', direction: 'asc' },
  ],
  '显式排序必须补第一维度升序 tie-breaker，保证三端同值行顺序稳定',
);
assert.equal(
  runtime.buildChartQueryPlan(ratioSpec, { sort: { field: '排序值', direction: 'asc' } }).fingerprint === plan.fingerprint,
  false,
  'QueryPlan fingerprint 必须包含完整 orderBy，不同排序方向不能复用缓存',
);
assert.equal(plan.measures[1].kind, 'ratio');
assert.equal(plan.measures[1].numerator.field, '实际销售额');
assert.equal(plan.measures[1].denominator.field, '销售目标');

const defaultDimensionOrderPlan = runtime.buildChartQueryPlan(ratioSpec);
assert.deepEqual(
  defaultDimensionOrderPlan.orderBy,
  [{ field: '店铺', direction: 'asc' }],
  '无显式排序时必须用第一维度升序，而不是依赖数据库任意行序',
);
assert.deepEqual(defaultDimensionOrderPlan.sort, { field: '店铺', direction: 'asc' });

const metricIdSortSpec = {
  id: 'metric-id-sort-contract',
  version: 2,
  chartType: 'bar',
  dataSource: { kind: 'analysis', analysisTableId: '20' },
  dimensions: [{ id: 'category', field: 'category' }],
  measures: [{ id: 'metric_sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
  encodings: {
    x: ['category'],
    y: ['metric_sales'],
    bar: ['metric_sales'],
    line: [],
    value: 'metric_sales',
  },
};
const metricIdSortPlan = runtime.buildChartQueryPlan(metricIdSortSpec, {
  sort: { field: 'metric_sales', direction: 'desc' },
});
assert.deepEqual(
  metricIdSortPlan.orderBy,
  [
    { field: 'metric_sales', direction: 'desc' },
    { field: 'category', direction: 'asc' },
  ],
  '指标 id 排序必须保留输出列身份，供后端 ORDER BY 聚合输出列',
);
assert.deepEqual(
  metricIdSortPlan.cacheFields.sort(),
  ['category', 'sales'].sort(),
  'QueryPlan.cacheFields 必须只包含源字段依赖，不得把指标输出 id 当成源列物化',
);
assert.deepEqual(
  metricIdSortPlan.requiredFields.sort(),
  ['category', 'sales'].sort(),
  'QueryPlan.requiredFields 必须只包含权限/物化所需源字段，不得混入指标输出 id',
);

const metricOnlySpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'metric-without-dimension',
  viewConfig: {
    chartType: 'metricCard',
    metricItems: [{ field: '销售额', aggregation: 'SUM' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const metricOnlyPlan = runtime.buildChartQueryPlan(metricOnlySpec);
assert.deepEqual(metricOnlyPlan.orderBy, [], '无维度指标卡不应制造无意义排序');
assert.equal(metricOnlyPlan.sort, undefined);
const metricOnlyPlanWithResidualSort = runtime.buildChartQueryPlan(metricOnlySpec, {
  sort: { field: '销售额', direction: 'desc' },
});
assert.deepEqual(metricOnlyPlanWithResidualSort.orderBy, [], '无维度指标卡必须忽略残留显式排序');
assert.equal(metricOnlyPlanWithResidualSort.sort, undefined);

const multiDimensionSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'multi-dimension-order-chart',
  viewConfig: {
    chartType: 'bar',
    xField: ['区域', '店铺'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '21' },
});
assert.deepEqual(
  runtime.buildChartQueryPlan(multiDimensionSpec, {
    sort: { field: '销售额', direction: 'desc' },
  }).orderBy,
  [
    { field: '销售额', direction: 'desc' },
    { field: '区域', direction: 'asc' },
  ],
  '显式排序只补第一维度 tie-breaker，避免多维度无谓扩大查询语义',
);
assert.deepEqual(
  runtime.buildChartQueryPlan(multiDimensionSpec).orderBy,
  [{ field: '区域', direction: 'asc' }],
  '默认排序只使用第一维度升序',
);

const result = runtime.buildChartDataResult(ratioSpec, [
  { 店铺: 'A店', 实际销售额: 80, 销售目标: 100, 销售额: 80 },
  { 店铺: '零目标店', 实际销售额: 80, 销售目标: 0, 销售额: 80, 完成率: 9999 },
  { 店铺: '缺目标店', 实际销售额: 80, 销售目标: null, 销售额: 80, 完成率: 8888 },
]);
assert.equal(result.state, 'ready');
assert.equal(result.rows[0]['完成率'], 80);
assert.equal(result.rows[1]['完成率'], null, '零分母比例必须返回 null，不能回退到预计算字段或异常大数');
assert.equal(result.rows[2]['完成率'], null, '缺失分母比例必须返回 null，不能回退到预计算字段或异常大数');
assert.deepEqual(result.categories, ['A店', '零目标店', '缺目标店']);
assert.deepEqual(result.series[1].data, [80, null, null]);
assert.ok(
  result.diagnostics.some((item) => item.code === 'RATIO_DENOMINATOR_ZERO'),
  '零分母比例必须给出明确 diagnostic',
);
assert.ok(
  result.diagnostics.some((item) => item.code === 'RATIO_DENOMINATOR_MISSING'),
  '缺失分母比例必须给出明确 diagnostic',
);

const precomputedRatioResult = runtime.buildChartDataResult(ratioSpec, [
  { 店铺: 'B店', 销售额: 87.5, 完成率: 87.5 },
]);
assert.equal(precomputedRatioResult.rows[0]['完成率'], 87.5);

const partiallyProjectedRatioResult = runtime.buildChartDataResult(ratioSpec, [
  { 店铺: 'C店', 实际销售额: 80, 销售额: 87.5, 完成率: 87.5 },
]);
assert.equal(
  partiallyProjectedRatioResult.rows[0]['完成率'],
  87.5,
  '服务端已返回 ratio alias 时，不得因另一个指标复用了分子字段而误判缺失分母',
);
assert.ok(
  partiallyProjectedRatioResult.diagnostics.every((item) => item.code !== 'RATIO_DENOMINATOR_MISSING'),
  '服务端预计算 ratio 不应产生缺分母 diagnostic',
);

const aliasedValueSpec = {
  ...ratioSpec,
  id: 'aliased-value-chart',
  chartType: 'bar',
  measures: [{ id: 'sales-total', kind: 'value', field: '销售额', aggregation: 'SUM' }],
  encodings: { x: ['店铺'], y: ['sales-total'], bar: ['sales-total'], line: [] },
};
const aliasedValueResult = runtime.buildChartDataResult(aliasedValueSpec, [{ 店铺: 'C店', 销售额: 42 }]);
assert.equal(aliasedValueResult.series[0].data[0], 42);
const decimalStringValueResult = runtime.buildChartDataResult(aliasedValueSpec, [{ 店铺: 'D店', 销售额: '42.00' }]);
assert.equal(
  decimalStringValueResult.rows[0]['销售额'],
  42,
  '数值指标的明细行必须与系列值共用 number 语义，不能因数据库驱动差异保留 decimal string',
);
assert.equal(decimalStringValueResult.series[0].data[0], 42);

const emptyResult = runtime.buildChartDataResult(ratioSpec, []);
assert.equal(emptyResult.state, 'empty');
assert.deepEqual(emptyResult.rows, []);

const invalidRatio = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'bad-ratio',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '完成率', aggregation: 'RATIO', metricKind: 'ratio' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const invalidValidation = runtime.validateChartSpec(invalidRatio);
assert.equal(invalidValidation.state, 'invalid-config');
assert.match(invalidValidation.diagnostics[0].message, /分子|分母/);

const invalidResult = runtime.buildChartDataResult(invalidRatio, [
  { 月份: '1月', 完成率: 0 },
]);
assert.equal(invalidResult.state, 'invalid-config');
assert.deepEqual(invalidResult.rows, []);

const gaugeSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'gauge-chart',
  viewConfig: {
    chartType: 'gaugeFull',
    yFields: [
      { field: '实际销售额', aggregation: 'SUM' },
      { field: '销售目标', aggregation: 'SUM' },
    ],
    gaugeDisplayMode: 'both',
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(gaugeSpec.encodings.value, '实际销售额');
assert.equal(gaugeSpec.encodings.target, '销售目标');

const sharedRuntimeTokens = {
  text: { primary: '#FFF7EE', secondary: '#D9B8C5', muted: '#967887' },
  border: { subtle: 'rgba(255, 177, 74, 0.24)' },
  surface: { component: 'rgba(42, 18, 38, 0.84)', plot: 'transparent' },
  chart: {
    axis: '#8E7583',
    grid: 'rgba(255, 177, 74, 0.12)',
    palette: ['#35D0C3', '#FFB14A'],
    barRadius: 4,
    bar: {
      radius: 8,
      maxWidth: 26,
      fillMode: 'gradient',
      gradientStops: ['#35D0C3', '#176C69'],
      glow: 'rgba(53, 208, 195, 0.32)',
    },
    line: { width: 3, glow: 'rgba(255, 177, 74, 0.34)', areaOpacity: 0.18, symbolSize: 7 },
    label: { color: '#D9B8C5', fontSize: 12, density: 'auto' },
    legend: { color: '#D9B8C5', inactiveColor: '#7F6572', itemWidth: 14, itemHeight: 8 },
  },
  gauge: { track: 'rgba(255, 177, 74, 0.16)', progress: ['#35D0C3', '#FFB14A', '#FF6B45'], pointer: '#FFF7EE' },
  tooltip: { background: '#21111C', text: '#FFF7EE', border: 'rgba(255, 177, 74, 0.3)' },
};
const runtimeOptionInput = {
  spec: ratioSpec,
  result,
  renderTokens: sharedRuntimeTokens,
  container: { width: 520, height: 300, role: 'panel', density: 'normal' },
};

for (const [modeName, modeSpec] of [
  ['missing', missingCanonicalModeDirectSpec],
  ['invalid', invalidCanonicalModeDirectSpec],
  ['explicit auto legacy', explicitAutoLegacyWidthSpec],
  ['mixed deprecated auto schema SOURCE', mixedDeprecatedAutoSchemaSpec],
  ['mixed deprecated auto schema JSON roundtrip', mixedDeprecatedAutoSchemaRoundtrippedSpec],
  ['mixed deprecated auto raw adapter', mixedDeprecatedAutoDirectSpec],
  ['mixed deprecated auto raw JSON roundtrip', mixedDeprecatedAutoRoundtrippedSpec],
]) {
  const modeOption = buildRuntimeChartOption({
    spec: modeSpec,
    result: runtime.buildChartDataResult(modeSpec, [{ 月份: '7月', 销售额: 1280 }]),
    renderTokens: sharedRuntimeTokens,
    container: { width: 960, height: 420, role: 'panel', density: 'normal' },
  });
  assert.equal(modeOption.series[0].barWidth, undefined, `${modeName} mode 不得发送 barWidth`);
  assert.equal(modeOption.series[0].barMaxWidth, undefined, `${modeName} mode 不得发送 barMaxWidth`);
}
const explicitFixedModeOption = buildRuntimeChartOption({
  spec: canonicalBarGeometrySpec,
  result: runtime.buildChartDataResult(canonicalBarGeometrySpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 960, height: 420, role: 'panel', density: 'normal' },
});
assert.equal(explicitFixedModeOption.series[0].barWidth, undefined);
assert.equal(explicitFixedModeOption.series[0].barMaxWidth, 72, '显式 fixed 仍必须发送规范固定宽度');
for (const [sourceName, sourceSpec] of [
  ['legacy raw', legacyMaxWidthDirectSpec],
  ['legacy JSON roundtrip', legacyMaxWidthRoundtrippedSpec],
]) {
  const legacyWidthOption = buildRuntimeChartOption({
    spec: sourceSpec,
    result: runtime.buildChartDataResult(sourceSpec, [{ 月份: '7月', 销售额: 1280 }]),
    renderTokens: sharedRuntimeTokens,
    container: { width: 960, height: 420, role: 'panel', density: 'normal' },
  });
  assert.equal(legacyWidthOption.series[0].barWidth, undefined);
  assert.equal(legacyWidthOption.series[0].barMaxWidth, 72, `${sourceName} 必须把 maxWidth 发送为固定宽度`);
}

function stableOptionProjection(value) {
  if (typeof value === 'function') return `[Function:${value.name || 'anonymous'}]`;
  if (Array.isArray(value)) return value.map(stableOptionProjection);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stableOptionProjection(value[key])]),
  );
}

const runtimeOption = buildRuntimeChartOption(runtimeOptionInput);
const fullComponentTypography = {
  family: 'SimSun, "宋体", STSong, serif',
  title: 14,
  axis: 12,
  dataLabel: 12,
  legend: 12,
  annotation: 12,
  minimumVisual: 11,
};
const sharedTypographyOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  container: { width: 720, height: 270, role: 'panel', density: 'normal' },
  typography: fullComponentTypography,
});
assert.equal(
  sharedTypographyOption.title.textStyle.fontSize,
  fullComponentTypography.title,
  '扣除 DOM 标题后的绘图区不得重新计算并覆盖完整组件已经解析出的标题字号',
);
assert.deepEqual(
  stableOptionProjection(runtimeOption),
  stableOptionProjection(buildRuntimeChartOption(structuredClone(runtimeOptionInput))),
  '同一图表来源、结果、主题和容器输入必须生成稳定一致的运行 option',
);

const runtimeWindowRows = Array.from({ length: 84 }, (_unused, index) => ({
  店铺: `窗口类目${index + 1}`,
  实际销售额: 60 + (index % 9) * 3,
  销售目标: 100,
  销售额: 80 + (index % 7) * 4,
}));
const runtimeWindowResult = runtime.buildChartDataResult(ratioSpec, runtimeWindowRows);
const runtimeWindowContainer = { width: 520, height: 300, role: 'panel', density: 'normal' };
const initialRuntimeWindowOption = buildRuntimeChartOption({
  spec: ratioSpec,
  result: runtimeWindowResult,
  renderTokens: sharedRuntimeTokens,
  container: runtimeWindowContainer,
});
const initialRuntimeWindowEvidence = initialRuntimeWindowOption.__dashboardCartesianLabelLayout;
assert.equal(initialRuntimeWindowEvidence?.complete, true);
assert.equal(initialRuntimeWindowEvidence?.overlapCount, 0);
const runtimeVisibleCount = initialRuntimeWindowEvidence.window.endValue
  - initialRuntimeWindowEvidence.window.startValue
  + 1;
assert.equal(initialRuntimeWindowEvidence.maximumVisibleCount, runtimeVisibleCount);
assert.equal(initialRuntimeWindowEvidence.windowMaximal, true);
assert.equal(runtimeVisibleCount < runtimeWindowRows.length, true, '84 类目夹具必须启用共享窗口');
const runtimeWindowStarts = [
  0,
  Math.floor((runtimeWindowRows.length - runtimeVisibleCount) / 2),
  runtimeWindowRows.length - runtimeVisibleCount,
];
const runtimeWindowOptions = runtimeWindowStarts.map((startValue) => buildRuntimeChartOption({
  spec: ratioSpec,
  result: runtimeWindowResult,
  renderTokens: sharedRuntimeTokens,
  container: runtimeWindowContainer,
  categoryWindow: { startValue, endValue: startValue + runtimeVisibleCount - 1 },
}));
assert.deepEqual(
  runtimeWindowOptions.map((option) => option.__dashboardCartesianLabelLayout.window),
  runtimeWindowStarts.map((startValue) => ({
    startValue,
    endValue: startValue + runtimeVisibleCount - 1,
  })),
  '首窗、中窗和尾窗必须把 categoryWindow 重新输入共享 option 求解链',
);
assert.equal(
  new Set(runtimeWindowOptions.map((option) => option.__dashboardCartesianLabelLayout.signature)).size,
  runtimeWindowOptions.length,
  '不同数据窗口必须生成各自的共享标签布局签名',
);
for (const option of runtimeWindowOptions) {
  assert.equal(option.__dashboardCartesianLabelLayout.complete, true);
  assert.equal(option.__dashboardCartesianLabelLayout.overlapCount, 0);
  assert.equal(option.__dashboardCartesianLabelLayout.maximumVisibleCount, runtimeVisibleCount);
  assert.equal(option.__dashboardCartesianLabelLayout.windowMaximal, true);
  assert.equal(
    option.__dashboardCartesianLabelLayout.placements.length,
    runtimeVisibleCount * option.series.length,
  );
  assert.equal(
    option.series.every((series) => series.data.length === runtimeWindowRows.length),
    true,
    '切换窗口不得截断源系列数组',
  );
}
const runtimeScaleSignatures = [0.65, 0.8, 1].map((renderScale) => buildRuntimeChartOption({
  spec: ratioSpec,
  result: runtimeWindowResult,
  renderTokens: sharedRuntimeTokens,
  container: { ...runtimeWindowContainer, renderScale },
  categoryWindow: runtimeWindowOptions[1].__dashboardCartesianLabelLayout.window,
}).__dashboardCartesianLabelLayout.signature);
assert.deepEqual(runtimeScaleSignatures, [runtimeScaleSignatures[0], runtimeScaleSignatures[0], runtimeScaleSignatures[0]]);

assert.equal(runtimeOption.backgroundColor, 'transparent');
assert.equal(runtimeOption.series[0].itemStyle.color.type, 'linear');
assert.deepEqual(
  runtimeOption.series[0].itemStyle.color.colorStops.map((stop) => stop.color),
  ['#35D0C3', '#176C69'],
);
assert.equal(runtimeOption.series[0].barWidth, undefined);
assert.equal(
  runtimeOption.series[0].barMaxWidth,
  undefined,
  '缺省自动柱宽不得向 ECharts 发送会抵消动态间距的固定 maxWidth',
);

const emptyPaletteRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  renderTokens: {
    ...sharedRuntimeTokens,
    chart: {
      ...sharedRuntimeTokens.chart,
      palette: [],
      bar: {
        ...sharedRuntimeTokens.chart.bar,
        gradientStops: [],
      },
    },
  },
});
assert.deepEqual(
  emptyPaletteRuntimeOption.color.slice(0, 2),
  ['#1677ff', '#52c41a'],
  '真实 runtime 的空主题调色板必须回落系统默认色数组',
);
assert.equal(
  emptyPaletteRuntimeOption.series[0].itemStyle.color,
  '#1677ff',
  '空主题调色板下柱形必须使用系统默认首色，而不是 undefined',
);
assert.equal(
  emptyPaletteRuntimeOption.series[1].lineStyle.color,
  '#52c41a',
  '空主题调色板下折线必须使用系统默认次色，而不是 undefined',
);

const explicitColoredRuntimeSpec = {
  ...ratioSpec,
  measures: ratioSpec.measures.map((measure) => {
    if (measure.id === '销售额') return { ...measure, color: '#AA2255' };
    if (measure.id === '完成率') return { ...measure, color: '#22AA88' };
    return measure;
  }),
};
const explicitColoredRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  spec: explicitColoredRuntimeSpec,
});
assert.equal(
  explicitColoredRuntimeOption.series[0].itemStyle.color,
  '#AA2255',
  '运行态柱形显式系列色必须优先于主题渐变',
);
assert.equal(
  explicitColoredRuntimeOption.series[1].itemStyle.color,
  '#22AA88',
  '运行态折线 symbol 显式系列色必须优先于主题调色盘',
);
assert.equal(
  explicitColoredRuntimeOption.series[1].lineStyle.color,
  '#22AA88',
  '运行态折线主体必须与显式系列色一致',
);

const dashboardVisualColoredRuntimeSpec = {
  ...explicitColoredRuntimeSpec,
  id: 'dashboard-visual-series-color-priority',
  visual: {
    ...explicitColoredRuntimeSpec.visual,
    series: {
      销售额: { color: '#AABBCC' },
      完成率: { color: '#DDEEFF' },
    },
  },
};
const dashboardVisualColoredLegacyConfig = runtimeSpecToLegacyChartConfig(dashboardVisualColoredRuntimeSpec);
assert.deepEqual(
  dashboardVisualColoredLegacyConfig.yFields.map((measure) => [measure.id, measure.color]),
  [['销售额', '#AABBCC'], ['完成率', '#DDEEFF']],
  'Dashboard visual.series 显式色必须在共享 runtime adapter 中优先于分析指标色',
);
const dashboardVisualColoredRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  spec: dashboardVisualColoredRuntimeSpec,
});
assert.equal(
  dashboardVisualColoredRuntimeOption.series[0].itemStyle.color,
  '#AABBCC',
  'Dashboard 柱形覆盖色必须优先于分析指标色和主题渐变',
);
assert.equal(
  dashboardVisualColoredRuntimeOption.series[1].itemStyle.color,
  '#DDEEFF',
  'Dashboard 折线 symbol 覆盖色必须优先于分析指标色和主题调色盘',
);
assert.equal(
  dashboardVisualColoredRuntimeOption.series[1].lineStyle.color,
  '#DDEEFF',
  'Dashboard 折线主体必须与 Dashboard 覆盖色一致',
);

const dashboardOnlyVisualColoredRuntimeSpec = {
  ...ratioSpec,
  id: 'dashboard-only-visual-series-color-priority',
  visual: {
    ...ratioSpec.visual,
    series: {
      销售额: { color: '#77AA11' },
      完成率: { color: '#1177AA' },
    },
  },
};
const dashboardOnlyVisualColoredRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  spec: dashboardOnlyVisualColoredRuntimeSpec,
});
assert.equal(
  dashboardOnlyVisualColoredRuntimeOption.series[0].itemStyle.color,
  '#77AA11',
  '仅 Dashboard 提供柱形覆盖色时也必须优先于主题渐变',
);
assert.equal(
  dashboardOnlyVisualColoredRuntimeOption.series[1].lineStyle.color,
  '#1177AA',
  '仅 Dashboard 提供折线覆盖色时也必须优先于主题调色盘',
);

const dashboardVisualHorizontalBarSpecBase = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'dashboard-visual-horizontal-color-priority',
  viewConfig: {
    chartType: 'horizontalBar',
    xField: ['店铺'],
    yFields: [{ field: '销售额', aggregation: 'SUM', color: '#221144' }],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const dashboardVisualHorizontalBarSpec = {
  ...dashboardVisualHorizontalBarSpecBase,
  visual: {
    ...dashboardVisualHorizontalBarSpecBase.visual,
    series: {
      销售额: { color: '#BB6611' },
    },
  },
};
const dashboardVisualHorizontalBarOption = buildRuntimeChartOption({
  spec: dashboardVisualHorizontalBarSpec,
  result: runtime.buildChartDataResult(dashboardVisualHorizontalBarSpec, [{ 店铺: 'A店', 销售额: 42 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 520, height: 300, role: 'panel', density: 'normal' },
});
assert.equal(
  dashboardVisualHorizontalBarOption.series[0].itemStyle.color,
  '#BB6611',
  'Dashboard 横向条形覆盖色必须与柱形/折线共用同一优先级',
);

function projectedSeriesColors(option) {
  return option.series.map((series) => ({
    id: series.id,
    name: series.name,
    type: series.type,
    itemColor: series.itemStyle?.color,
    lineColor: series.lineStyle?.color,
  }));
}

const expectedDashboardVisualSeriesColors = [
  { id: 'measure:%E9%94%80%E5%94%AE%E9%A2%9D', name: '销售额', type: 'bar', itemColor: '#AABBCC', lineColor: undefined },
  { id: 'measure:%E5%AE%8C%E6%88%90%E7%8E%87', name: '完成率', type: 'line', itemColor: '#DDEEFF', lineColor: '#DDEEFF' },
];
const threeSurfaceColorOptions = {
  analysisEditor: buildRuntimeChartOption({
    ...runtimeOptionInput,
    spec: structuredClone(dashboardVisualColoredRuntimeSpec),
  }),
  dashboardEditor: buildRuntimeChartOption({
    ...runtimeOptionInput,
    spec: structuredClone(dashboardVisualColoredRuntimeSpec),
  }),
  portalReader: buildRuntimeChartOption({
    ...runtimeOptionInput,
    spec: structuredClone(dashboardVisualColoredRuntimeSpec),
  }),
};
assert.deepEqual(
  Object.fromEntries(
    Object.entries(threeSurfaceColorOptions).map(([surface, option]) => [
      surface,
      projectedSeriesColors(option),
    ]),
  ),
  {
    analysisEditor: expectedDashboardVisualSeriesColors,
    dashboardEditor: expectedDashboardVisualSeriesColors,
    portalReader: expectedDashboardVisualSeriesColors,
  },
  '同一合并后 ChartSpec 在分析编辑、看板编辑和用户端运行时必须得到深度相等的系列颜色数组',
);

const invalidRatioRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  selection: undefined,
});
const selectedInvalidRatioRuntimeOption = buildRuntimeChartOption({
  ...runtimeOptionInput,
  selection: { field: '店铺', value: '零目标店' },
});
const runtimeDatumValue = (datum) => (
  datum && typeof datum === 'object' && !Array.isArray(datum) && Object.prototype.hasOwnProperty.call(datum, 'value')
    ? datum.value
    : datum
);
assert.deepEqual(
  {
    lineData: invalidRatioRuntimeOption.series[1].data.map(runtimeDatumValue),
    nullLabel: invalidRatioRuntimeOption.series[1].label.formatter({ value: null, dataIndex: 1 }),
    nullTooltip: invalidRatioRuntimeOption.tooltip.formatter([{
      axisValueLabel: '零目标店',
      marker: '●',
      seriesName: '完成率',
      seriesIndex: 1,
      value: null,
      data: null,
    }]),
    selectedNullValue: runtimeDatumValue(selectedInvalidRatioRuntimeOption.series[1].data[1]),
  },
  {
    lineData: [80, null, null],
    nullLabel: '--',
    nullTooltip: '零目标店<br/>●完成率: --',
    selectedNullValue: null,
  },
  '不可计算比例必须以 ECharts 兼容的 null 贯穿 series 与选中态，并显示非数值占位符',
);

const visualOverrideProbeSpec = {
  ...ratioSpec,
  id: 'visual-override-probe',
  visual: {
    ...ratioSpec.visual,
    chartType: 'bar',
    yFields: [{ field: 'poison-y', aggregation: 'SUM' }],
    barMeasures: [{ field: 'poison-bar', aggregation: 'SUM' }],
    lineMeasures: [],
    readingPolicy: { categoryMode: 'topN' },
    labelDensity: 'none',
  },
};
const visualOverrideProjectedConfig = runtimeSpecToLegacyChartConfig(visualOverrideProbeSpec);
const visualOverrideOption = buildRuntimeChartOption({
  spec: visualOverrideProbeSpec,
  result,
  renderTokens: sharedRuntimeTokens,
  container: { width: 520, height: 300, role: 'panel', density: 'normal' },
});
assert.deepEqual(
  {
    chartType: visualOverrideProjectedConfig.chartType,
    yFields: visualOverrideProjectedConfig.yFields.map((measure) => measure.field),
    barMeasures: visualOverrideProjectedConfig.barMeasures.map((measure) => measure.field),
    lineMeasures: visualOverrideProjectedConfig.lineMeasures.map((measure) => measure.field),
    hasReadingPolicy: Object.hasOwn(visualOverrideProjectedConfig, 'readingPolicy'),
    hasLabelDensity: Object.hasOwn(visualOverrideProjectedConfig, 'labelDensity'),
    seriesRoles: visualOverrideOption.series.map((series) => [series.type, series.yAxisIndex]),
  },
  {
    chartType: 'combo',
    yFields: ['销售额', '完成率'],
    barMeasures: ['销售额'],
    lineMeasures: ['完成率'],
    hasReadingPolicy: false,
    hasLabelDensity: false,
    seriesRoles: [['bar', 0], ['line', 1]],
  },
  'visual 历史 JSON 不得覆盖 chartType、查询 measures 或 encoding 派生角色',
);

const typedVisualSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'typed-visual-chart',
  viewConfig: {
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '销售额', aggregation: 'SUM' }],
    showLabel: true,
    labelPosition: 'inside',
    showXAxisLabels: false,
    showGridLines: false,
    roundedBars: true,
    barRadius: 8,
    lineSmooth: true,
  },
  dataSource: { kind: 'analysis', analysisTableId: '20', inputNodeId: 'node_visual' },
});
assert.deepEqual(typedVisualSpec.visual.label, {
  visible: true,
  position: 'inside',
});
assert.deepEqual(typedVisualSpec.visual.axis, {
  showGrid: false,
  softenAxis: true,
  xLabelsVisible: false,
});
assert.equal(typedVisualSpec.visual.bar.radius, 8);
assert.equal(typedVisualSpec.visual.line.smooth, true);
assert.equal(Object.hasOwn(typedVisualSpec.visual, 'themeRole'), false,
  '新迁移 ChartSpec 不得默认写入 panel 主题角色');
assert.equal(typedVisualSpec.visual.showLabel, true, '旧版 showLabel 仍需保留，避免现有渲染链断裂');

const [
  chartAttrSource,
  chartComponentSource,
  barGeometryControlsSource,
  analysisEditorSource,
  portalDashboardSource,
] = await Promise.all([
  readFile('apps/admin/src/editor-components/chart/Attr.vue', 'utf8'),
  readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8'),
  readFile('apps/admin/src/components/chart/ChartBarGeometryControls.vue', 'utf8'),
  readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8'),
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
]);
assert.match(analysisEditorSource, /<RuntimeChartRenderer\b[\s\S]*:spec=/);
assert.match(chartComponentSource, /<RuntimeChartRenderer\b[\s\S]*:spec=/);
assert.match(portalDashboardSource, /<RuntimeChartRenderer\b[\s\S]*:spec=/);
assert.doesNotMatch(
  portalDashboardSource,
  /function mergeChartVisual/,
  'Portal 不得维护第二份 chart visual 合并逻辑，应复用 shared mergeChartVisual',
);
assert.match(chartAttrSource, /<ChartBarGeometryControls\s+v-model="barGeometryModel"\s+:bar-series-count="barSeriesCount"/);
assert.doesNotMatch(chartAttrSource, /function setPercentConfig|function setBarGapPercent|function setBarCategoryGapPercent/);
assert.doesNotMatch(
  chartAttrSource,
  /vcAny\.barGap\s*=|vcAny\.barCategoryGap\s*=|vcAny\.barWidthMode\s*=/,
  '看板端不得在链接分析图表时重新生成 legacy 柱形几何字段',
);
assert.match(
  chartAttrSource,
  /vcAny\.analysisVisualDefaults\s*=\s*normalized\.visual/,
  '看板端链接分析图表时必须把来源 visual 持久化到 analysisVisualDefaults',
);
assert.doesNotMatch(
  chartAttrSource,
  /bar:\s*normalized\.visual\.bar/,
  '看板端不得把来源 bar 默认值复制到 dashboard override',
);
assert.match(
  chartAttrSource,
  /normalizeAnalysisChartConfig[\s\S]*mergeChartVisual\([\s\S]*analysisVisualDefaults[\s\S]*savedVisual[\s\S]*mergeBarVisualGeometry/,
  '看板端必须先合并分析默认值和局部 visual，再结构保留式覆盖几何字段',
);
assert.match(
  chartAttrSource,
  /const barGeometryModel = computed\([\s\S]*resolveDashboardBarGeometryModel[\s\S]*mergeDashboardBarGeometryOverride/,
  '看板端共享控件必须从来源与 override 解析显示值，并只写几何 override',
);
const inheritedGeometryViewConfig = JSON.parse(JSON.stringify({
  analysisVisualDefaults: {
    bar: {
      categoryGapPercent: 60,
      seriesGapPercent: 80,
      widthMode: 'fixed',
      fixedWidth: 72,
      radius: 6,
      fillMode: 'glass',
    },
  },
  dashboardOverrides: {},
}));
const inheritedGeometryBeforeRead = JSON.stringify(inheritedGeometryViewConfig);
assert.deepEqual(
  resolveDashboardBarGeometryModel(inheritedGeometryViewConfig),
  { categoryGapPercent: 60, seriesGapPercent: 80, widthMode: 'fixed', fixedWidth: 72 },
  '无 bar override 时，Attr 必须显示分析来源的 canonical 几何',
);
assert.equal(
  JSON.stringify(inheritedGeometryViewConfig),
  inheritedGeometryBeforeRead,
  '读取来源几何不得创建或修改 dashboardOverrides.visual.bar',
);
const geometryOverrideVisual = mergeDashboardBarGeometryOverride(
  inheritedGeometryViewConfig,
  { seriesGapPercent: 30 },
);
assert.deepEqual(geometryOverrideVisual, {
  bar: {
    categoryGapPercent: 60,
    seriesGapPercent: 30,
    widthMode: 'fixed',
    fixedWidth: 72,
  },
});
const effectiveVisualAfterGeometryEdit = resolveDashboardChartVisual({
  ...inheritedGeometryViewConfig,
  dashboardOverrides: { visual: geometryOverrideVisual },
});
assert.deepEqual(effectiveVisualAfterGeometryEdit.bar, {
  categoryGapPercent: 60,
  seriesGapPercent: 30,
  widthMode: 'fixed',
  fixedWidth: 72,
  radius: 6,
  fillMode: 'glass',
}, '来源非几何样式必须通过有效 visual 合并保留，且不得被复制进 override');
const existingNonGeometryOverride = mergeDashboardBarGeometryOverride({
  ...inheritedGeometryViewConfig,
  dashboardOverrides: {
    visual: {
      label: { visible: false },
      bar: { radius: 3, fillMode: 'solid' },
    },
  },
}, { categoryGapPercent: 40 });
assert.equal(existingNonGeometryOverride.label.visible, false);
assert.equal(existingNonGeometryOverride.bar.radius, 3);
assert.equal(existingNonGeometryOverride.bar.fillMode, 'solid');
assert.match(barGeometryControlsSource, /类目组间距/);
assert.match(barGeometryControlsSource, /组内系列间距/);
assert.match(barGeometryControlsSource, /柱宽模式/);
assert.match(barGeometryControlsSource, /value:\s*["']auto["'][\s\S]*label:\s*["']自动["']/);
assert.match(barGeometryControlsSource, /value:\s*["']fixed["'][\s\S]*label:\s*["']固定["']/);
assert.doesNotMatch(
  barGeometryControlsSource,
  /<a-form-item\s+v-if=["']normalizedModel\.widthMode\s*===\s*['"]auto['"]["']\s+label=["']类目组间距["']/,
  '类目组间距必须在自动和固定柱宽模式下都可见',
);
assert.match(barGeometryControlsSource, /normalizedModel\.widthMode\s*===\s*["']fixed["']/);
assert.match(barGeometryControlsSource, /normalizedBarSeriesCount\s*>\s*1/);
assert.match(barGeometryControlsSource, /:min=["']0["'][^>]*:max=["']100["']/);
assert.match(barGeometryControlsSource, /:min=["']0["'][^>]*:max=["']80["']/);
assert.match(barGeometryControlsSource, /:min=["']8["'][^>]*:max=["']96["'][^>]*addon-after=["']px["']/);
assert.match(chartComponentSource, /mergeChartVisual/);
assert.match(chartComponentSource, /barVisualOverridesFromViewConfig/);
assert.match(chartAttrSource, /barGeometryModelFromVisual/);

const nestedVisualOnlySpec = {
  ...typedVisualSpec,
  id: 'nested-visual-only-chart',
  visual: {
    themeRole: 'panel',
    label: { visible: true, position: 'inside' },
    axis: { showGrid: false, softenAxis: true },
    bar: { radius: 8, maxWidth: 22, fillMode: 'gradient' },
  },
};
const nestedVisualOnlyOption = buildRuntimeChartOption({
  spec: nestedVisualOnlySpec,
  result: runtime.buildChartDataResult(nestedVisualOnlySpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(
  nestedVisualOnlyOption.series[0].label.show,
  true,
  'ChartSpec.visual.label.visible 必须映射到运行时 showLabel，不能只支持旧 viewConfig.showLabel',
);
assert.equal(
  nestedVisualOnlyOption.series[0].label.position,
  'inside',
  'ChartSpec.visual.label.position 必须映射到运行时标签位置',
);
assert.equal(
  nestedVisualOnlyOption.yAxis.splitLine.show,
  false,
  'ChartSpec.visual.axis.showGrid 必须映射到运行时网格线开关',
);
assert.equal(
  nestedVisualOnlyOption.xAxis.axisLabel.show,
  true,
  '运行时图表必须显式打开横轴标签，不能依赖 ECharts 默认值导致主题或展示层吞标签',
);
assert.equal(
  nestedVisualOnlyOption.yAxis.axisLabel.show,
  true,
  '运行时图表必须显式打开纵轴标签，不能依赖 ECharts 默认值导致主题或展示层吞标签',
);

const hiddenDataLabelsSpec = {
  ...nestedVisualOnlySpec,
  id: 'hidden-data-labels-chart',
  visual: {
    ...nestedVisualOnlySpec.visual,
    showLabel: true,
    label: { ...nestedVisualOnlySpec.visual.label, visible: false },
  },
};
const hiddenDataLabelsOption = buildRuntimeChartOption({
  spec: hiddenDataLabelsSpec,
  result: runtime.buildChartDataResult(hiddenDataLabelsSpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(
  hiddenDataLabelsOption.series[0].label.show,
  false,
  'ChartSpec.visual.label.visible=false 必须在运行时关闭数据标签，并优先于旧版 showLabel',
);

const legacyHiddenDataLabelsSpec = {
  ...nestedVisualOnlySpec,
  id: 'legacy-hidden-data-labels-chart',
  visual: {
    ...nestedVisualOnlySpec.visual,
    label: undefined,
    showLabel: false,
  },
};
const legacyHiddenDataLabelsOption = buildRuntimeChartOption({
  spec: legacyHiddenDataLabelsSpec,
  result: runtime.buildChartDataResult(legacyHiddenDataLabelsSpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(
  legacyHiddenDataLabelsOption.series[0].label.show,
  false,
  '旧版 showLabel=false 在缺少嵌套标签可见性时必须继续生效',
);

const hiddenXAxisLabelsSpec = {
  ...nestedVisualOnlySpec,
  id: 'hidden-x-axis-labels-chart',
  visual: {
    ...nestedVisualOnlySpec.visual,
    axis: { ...nestedVisualOnlySpec.visual.axis, xLabelsVisible: false },
  },
};
const hiddenXAxisLabelsOption = buildRuntimeChartOption({
  spec: hiddenXAxisLabelsSpec,
  result: runtime.buildChartDataResult(hiddenXAxisLabelsSpec, [{ 月份: '7月', 销售额: 1280 }]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 360, height: 220, role: 'panel', density: 'normal' },
});
assert.equal(hiddenXAxisLabelsOption.xAxis.axisLabel.show, true, '历史横轴隐藏值必须被运行时兼容为全量显示');
assert.equal(hiddenXAxisLabelsOption.series[0].label.show, true, '历史横轴隐藏值不得连带关闭数据标签');

const invalidGauge = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'bad-gauge',
  viewConfig: { chartType: 'gaugeFull', yFields: [] },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
const invalidGaugeValidation = runtime.validateChartSpec(invalidGauge);
assert.equal(invalidGaugeValidation.state, 'invalid-config');
assert.match(invalidGaugeValidation.diagnostics[0].message, /当前值|value/i);

const migratedBubbleSizeSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'bubble-size-migration',
  viewConfig: {
    chartType: 'bubble',
    xField: ['投入'],
    yFields: [
      { id: 'sales', field: '销售额', aggregation: 'SUM', displayName: '销售额' },
      { id: 'margin', field: '利润率', aggregation: 'AVG', displayName: '利润率' },
      { id: 'orders', field: '订单量', aggregation: 'SUM', displayName: '订单量' },
    ],
    bubbleSizeField: '订单量',
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(migratedBubbleSizeSpec.encodings.size, '订单量',
  'legacy bubbleSizeField 必须映射到正式规范 measure id');
const migratedBubbleLegacy = runtimeSpecToLegacyChartConfig(migratedBubbleSizeSpec);
assert.equal(migratedBubbleLegacy.bubbleSizeField, '订单量',
  '正式 encodings.size 必须投影回共享 runtime adapter');
assert.deepEqual(migratedBubbleLegacy.yFields.map((measure) => measure.field), ['销售额', '利润率', '订单量'],
  'runtime adapter 必须携带显式 size measure，供图表层解析但不丢失 Y series');
const migratedBubbleOption = buildRuntimeChartOption({
  spec: migratedBubbleSizeSpec,
  result: runtime.buildChartDataResult(migratedBubbleSizeSpec, [
    { 投入: 10, 销售额: 120, 利润率: 0.2, 订单量: 30 },
    { 投入: 20, 销售额: 180, 利润率: 0.3, 订单量: 50 },
  ]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 480, height: 280, role: 'panel', density: 'normal' },
});
assert.deepEqual(migratedBubbleOption.series.map((series) => series.name), ['销售额', '利润率'],
  '正式 size measure 必须端到端供所有 bubble series 使用但自身不成为 series');
assert.equal(migratedBubbleOption.series.every((series) => series.data[0][2] === 30), true);

const orthogonalBubbleSpec = {
  ...migratedBubbleSizeSpec,
  id: 'bubble-orthogonal-channel-precedence',
  measures: [
    { id: 'a', kind: 'value', field: '指标A', aggregation: 'SUM', displayName: 'A' },
    { id: 'b', kind: 'value', field: '指标B', aggregation: 'SUM', displayName: 'B' },
    { id: 's', kind: 'value', field: '气泡大小', aggregation: 'SUM', displayName: 'S' },
  ],
  encodings: { x: ['投入'], y: ['a', 'b'], bar: ['a', 'b'], size: 's' },
};
const bubbleChannelRows = [
  { 投入: 10, 指标A: 120, 指标B: 45, 气泡大小: 30 },
  { 投入: 20, 指标A: 180, 指标B: 62, 气泡大小: 50 },
];
function bubbleChannelOutcome(spec) {
  const validation = runtime.validateChartSpec(spec);
  const option = buildRuntimeChartOption({
    spec,
    result: runtime.buildChartDataResult(spec, bubbleChannelRows),
    renderTokens: sharedRuntimeTokens,
    container: { width: 480, height: 280, role: 'panel', density: 'normal' },
  });
  return {
    validation: validation.state,
    series: option.series.map((series) => series.name),
    symbolSizeTypes: option.series.map((series) => typeof series.symbolSize),
    sizeValues: option.series.map((series) => series.data.map((item) => item[2])),
  };
}
const orthogonalBubbleOutcome = bubbleChannelOutcome(orthogonalBubbleSpec);
const sizeAlsoInChannelsOutcome = bubbleChannelOutcome({
  ...orthogonalBubbleSpec,
  id: 'bubble-size-also-in-y-bar',
  encodings: { x: ['投入'], y: ['a', 'b', 's'], bar: ['a', 'b', 's'], size: 's' },
});
assert.deepEqual({ orthogonalBubbleOutcome, sizeAlsoInChannelsOutcome }, {
  orthogonalBubbleOutcome: {
    validation: 'valid',
    series: ['A', 'B'],
    symbolSizeTypes: ['function', 'function'],
    sizeValues: [[30, 50], [30, 50]],
  },
  sizeAlsoInChannelsOutcome: {
    validation: 'valid',
    series: ['A', 'B'],
    symbolSizeTypes: ['function', 'function'],
    sizeValues: [[30, 50], [30, 50]],
  },
}, 'bubble 必须以 y 为业务 series universe，并把 size 作为独立正交 encoding');

const emptyBubbleSizeOutcomes = [];
for (const [label, rawSize] of [['empty', ''], ['blank', '   ']]) {
  const migrated = runtime.migrateLegacyChartConfigToSpec({
    chartId: `bubble-size-${label}`,
    viewConfig: {
      chartType: 'bubble',
      xField: ['投入'],
      yFields: [
        { id: 'sales', field: '销售额', aggregation: 'SUM', displayName: '销售额' },
        { id: 'margin', field: '利润率', aggregation: 'AVG', displayName: '利润率' },
      ],
      bubbleSizeField: rawSize,
    },
    dataSource: { kind: 'analysis', analysisTableId: '20' },
  });
  const validation = runtime.validateChartSpec(migrated);
  const diagnostic = validation.diagnostics.find((item) => (
    item.code === 'ENCODING_MEASURE_MISSING' && item.field === 'encodings.size'
  ));
  const option = buildRuntimeChartOption({
    spec: migrated,
    result: runtime.buildChartDataResult(migrated, [
      { 投入: 10, 销售额: 120, 利润率: 0.2 },
      { 投入: 20, 销售额: 180, 利润率: 0.3 },
    ]),
    renderTokens: sharedRuntimeTokens,
    container: { width: 480, height: 280, role: 'panel', density: 'normal' },
  });
  emptyBubbleSizeOutcomes.push({
    label,
    hasOwnSize: Object.hasOwn(migrated.encodings, 'size'),
    size: migrated.encodings.size,
    validation: validation.state,
    diagnostic: diagnostic ? { code: diagnostic.code, field: diagnostic.field } : null,
    series: option.series.map((series) => series.name),
    numericSymbolSize: option.series.every((series) => typeof series.symbolSize === 'number'),
  });
}
assert.deepEqual(emptyBubbleSizeOutcomes, [
  {
    label: 'empty', hasOwnSize: true, size: '', validation: 'invalid-config',
    diagnostic: { code: 'ENCODING_MEASURE_MISSING', field: 'encodings.size' },
    series: ['销售额', '利润率'], numericSymbolSize: true,
  },
  {
    label: 'blank', hasOwnSize: true, size: '', validation: 'invalid-config',
    diagnostic: { code: 'ENCODING_MEASURE_MISSING', field: 'encodings.size' },
    series: ['销售额', '利润率'], numericSymbolSize: true,
  },
], '显式空/空白 size 必须保留 presence、输出一致诊断，并防御性保留全部 Y series');

const absentBubbleSizeSpec = runtime.migrateLegacyChartConfigToSpec({
  chartId: 'bubble-size-absent',
  viewConfig: {
    chartType: 'bubble',
    xField: ['投入'],
    yFields: [
      { id: 'sales', field: '销售额', aggregation: 'SUM', displayName: '销售额' },
      { id: 'margin', field: '利润率', aggregation: 'AVG', displayName: '利润率' },
    ],
  },
  dataSource: { kind: 'analysis', analysisTableId: '20' },
});
assert.equal(Object.hasOwn(absentBubbleSizeSpec.encodings, 'size'), false);
const absentBubbleSizeOption = buildRuntimeChartOption({
  spec: absentBubbleSizeSpec,
  result: runtime.buildChartDataResult(absentBubbleSizeSpec, [
    { 投入: 10, 销售额: 120, 利润率: 0.2 },
  ]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 480, height: 280, role: 'panel', density: 'normal' },
});
assert.deepEqual(absentBubbleSizeOption.series.map((series) => series.name), ['销售额'],
  '只有 size 属性完全缺失时才兼容使用第二个 Y 作为 legacy bubble size');
assert.equal(absentBubbleSizeOption.series[0].data[0][2], 0.2);

const explicitMissingSizeSpec = {
  ...migratedBubbleSizeSpec,
  id: 'bubble-size-missing',
  measures: migratedBubbleSizeSpec.measures.slice(0, 2),
  encodings: {
    ...migratedBubbleSizeSpec.encodings,
    y: migratedBubbleSizeSpec.measures.slice(0, 2).map((measure) => measure.id),
    size: 'missing-size',
  },
};
const explicitMissingSizeValidation = runtime.validateChartSpec(explicitMissingSizeSpec);
assert.equal(explicitMissingSizeValidation.state, 'invalid-config');
assert.equal(
  explicitMissingSizeValidation.diagnostics.some((item) => item.code === 'ENCODING_MEASURE_MISSING' && item.field === 'missing-size'),
  true,
  '显式 size 引用不存在时必须诊断 invalid-config',
);
const explicitMissingSizeOption = buildRuntimeChartOption({
  spec: explicitMissingSizeSpec,
  result: runtime.buildChartDataResult(explicitMissingSizeSpec, [
    { 投入: 10, 销售额: 120, 利润率: 0.2 },
    { 投入: 20, 销售额: 180, 利润率: 0.3 },
  ]),
  renderTokens: sharedRuntimeTokens,
  container: { width: 480, height: 280, role: 'panel', density: 'normal' },
});
assert.deepEqual(explicitMissingSizeOption.series.map((series) => series.name), ['销售额', '利润率'],
  '显式 missing size 不得 fallback 吞掉第二个 Y，所有 Y 必须继续成为 series');
assert.equal(explicitMissingSizeOption.series.every((series) => typeof series.symbolSize === 'number'), true,
  '显式 missing size 必须使用确定的默认 symbolSize');

const duplicateMeasureSpec = {
  ...migratedBubbleSizeSpec,
  id: 'duplicate-measure-id',
  chartType: 'scatter',
  dimensions: [{ id: 'x', field: '投入' }],
  measures: [
    { id: 'same', kind: 'value', field: '销售额', aggregation: 'SUM', displayName: 'A' },
    { id: 'same', kind: 'value', field: '利润率', aggregation: 'AVG', displayName: 'B' },
  ],
  encodings: { x: ['x'], y: ['same', 'same'] },
};
const duplicateValidation = runtime.validateChartSpec(duplicateMeasureSpec);
assert.equal(duplicateValidation.state, 'invalid-config');
assert.equal(duplicateValidation.diagnostics.some((item) => item.code === 'MEASURE_ID_DUPLICATE'), true,
  '重复 measure id 必须有明确诊断，同时兼容旧快照继续投影');
const duplicateLegacy = runtimeSpecToLegacyChartConfig(duplicateMeasureSpec);
assert.deepEqual(duplicateLegacy.yFields.map((measure) => measure.field), ['销售额', '利润率'],
  "encodings ['same','same'] 必须从同 id 队列依次消费 A/B，不能被 Map 静默覆盖");
const duplicateRows = [
  { 投入: 10, 销售额: 120, 利润率: 0.2 },
  { 投入: 20, 销售额: 180, 利润率: 0.3 },
];
const duplicateOption = buildRuntimeChartOption({
  spec: duplicateMeasureSpec,
  result: runtime.buildChartDataResult(duplicateMeasureSpec, duplicateRows),
  renderTokens: sharedRuntimeTokens,
  container: { width: 480, height: 280, role: 'panel', density: 'normal' },
});
const reorderedDuplicateSpec = {
  ...duplicateMeasureSpec,
  id: 'duplicate-measure-id-reordered',
  measures: [...duplicateMeasureSpec.measures].reverse(),
};
const reorderedDuplicateOption = buildRuntimeChartOption({
  spec: reorderedDuplicateSpec,
  result: runtime.buildChartDataResult(reorderedDuplicateSpec, duplicateRows),
  renderTokens: sharedRuntimeTokens,
  container: { width: 480, height: 280, role: 'panel', density: 'normal' },
});
const idsByName = (option) => Object.fromEntries(option.series.map((series) => [series.name, series.id]));
assert.deepEqual(idsByName(reorderedDuplicateOption), idsByName(duplicateOption),
  '重复 business id 的 series fallback 必须结合 field/occurrence，measure 重排后仍绑定同一业务字段');
