import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-analysis-chart-asset-producer-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const syncOutfile = new URL('dashboard-sync.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-sync.ts'],
  outfile: fileURLToPath(syncOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const { normalizeAnalysisChartDefinition } = await import(
  pathToFileURL(fileURLToPath(syncOutfile)).href
);

const editor = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const dataCenterService = await readFile('apps/admin/src/services/dataCenter.ts', 'utf8');
const syncSchema = await readFile('packages/schemas/src/dashboard-sync.ts', 'utf8');

const normalizedBarAsset = normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-geometry',
  analysisStepId: 'chart-geometry',
  datasetId: 'dataset-geometry',
  step: {
    nodeId: 'chart-geometry',
    nodeType: 'chart',
    inputNodeId: 'source-geometry',
    config: {
      chartType: 'bar',
      roles: {
        dimension: 'month',
        measures: [{ field: 'sales', aggregation: 'SUM' }],
      },
      visual: {
        bar: {
          categoryGapPercent: 60,
          seriesGapPercent: 80,
          widthMode: 'fixed',
          fixedWidth: 72,
        },
      },
    },
  },
});
assert.deepEqual(normalizedBarAsset.analysisVisualDefaults.bar, {
  categoryGapPercent: 60,
  seriesGapPercent: 80,
  widthMode: 'fixed',
  fixedWidth: 72,
});

const normalizedLegacyBarAsset = normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-legacy-geometry',
  analysisStepId: 'chart-legacy-geometry',
  datasetId: 'dataset-geometry',
  step: {
    nodeId: 'chart-legacy-geometry',
    nodeType: 'chart',
    inputNodeId: 'source-geometry',
    config: {
      chartType: 'bar',
      roles: {
        dimension: 'month',
        measures: [{ field: 'sales', aggregation: 'SUM' }],
      },
      barGap: '140%',
      barCategoryGap: '-10%',
      barWidthMode: 'fixed',
      customStyle: {
        barRadius: -5,
        barMaxWidth: 120,
        barFillMode: 'glass',
      },
    },
  },
});
assert.deepEqual(normalizedLegacyBarAsset.analysisVisualDefaults.bar, {
  radius: 0,
  seriesGapPercent: 100,
  categoryGapPercent: 0,
  widthMode: 'fixed',
  fixedWidth: 96,
  fillMode: 'glass',
});
for (const legacyKey of ['barGap', 'barCategoryGap', 'barWidthMode', 'barMaxWidth']) {
  assert.equal(
    Object.prototype.hasOwnProperty.call(normalizedLegacyBarAsset.analysisVisualDefaults, legacyKey),
    false,
    `分析图表资产不得继续生成 legacy ${legacyKey}`,
  );
}

const normalizedRetiredThemeRoleAsset = normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-legacy-theme-role',
  analysisStepId: 'chart-legacy-theme-role',
  datasetId: 'dataset-geometry',
  step: {
    nodeId: 'chart-legacy-theme-role',
    nodeType: 'chart',
    config: {
      chartType: 'bar',
      visual: {
        themeRole: 'hero',
        label: { visible: true },
      },
    },
  },
});
assert.deepEqual(normalizedRetiredThemeRoleAsset.analysisVisualDefaults, {
  label: { visible: true },
}, '分析图表新资产不得继续写入旧主题角色');
assert.doesNotMatch(editor, /themeRole/, '分析编辑器生产与运行时 spec 不得显式写入旧主题角色');

const normalizedSortOrderAsset = normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-sort-order',
  analysisStepId: 'chart-sort-order',
  datasetId: 'dataset-sort',
  step: {
    nodeId: 'chart-sort-order',
    nodeType: 'chart',
    inputNodeId: 'source-sort',
    config: {
      chartType: 'bar',
      roles: {
        dimension: '店铺',
        measures: [{ field: '销售额', aggregation: 'SUM' }],
      },
      sortField: '销售额',
      sortOrder: 'asc',
    },
  },
});
assert.equal(
  normalizedSortOrderAsset.sortDirection,
  'asc',
  '分析图表资产必须读取 UI 正在写入的 sortOrder，而不是只读取旧 sortDirection',
);

const normalizedSortDescAsset = normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-sort-desc',
  analysisStepId: 'chart-sort-desc',
  datasetId: 'dataset-sort',
  step: {
    nodeId: 'chart-sort-desc',
    nodeType: 'chart',
    inputNodeId: 'source-sort',
    config: {
      chartType: 'bar',
      roles: {
        dimension: '店铺',
        measures: [{ field: '销售额', aggregation: 'SUM' }],
      },
      sortField: '销售额',
      sortOrder: 'desc',
    },
  },
});
assert.equal(normalizedSortDescAsset.sortDirection, 'desc', 'sortOrder=desc 必须进入资产排序方向');

const normalizedSortNoneAsset = normalizeAnalysisChartDefinition({
  analysisTableId: 'analysis-sort-none',
  analysisStepId: 'chart-sort-none',
  datasetId: 'dataset-sort',
  step: {
    nodeId: 'chart-sort-none',
    nodeType: 'chart',
    inputNodeId: 'source-sort',
    config: {
      chartType: 'bar',
      roles: {
        dimension: '店铺',
        measures: [{ field: '销售额', aggregation: 'SUM' }],
      },
      sortField: '销售额',
      sortOrder: 'none',
    },
  },
});
assert.equal(normalizedSortNoneAsset.sortDirection, '', 'sortOrder=none 不得写入旧排序方向');
assert.equal(normalizedSortNoneAsset.sortField, '', 'sortOrder=none 不得保留旧排序字段');

function assertLiteralContains(source, literalName, expectedValues) {
  const match = source.match(new RegExp(`${literalName}\\s*=\\s*(?:new Set<[^>]+>\\()?\\[([\\s\\S]*?)\\]`));
  assert.ok(match, `${literalName} literal must exist`);
  for (const value of expectedValues) {
    assert.match(match[1], new RegExp(`['"]${value}['"]`), `${literalName} must include ${value}`);
  }
}

for (const token of [
  '面积趋势图',
  '漏斗图',
  '散点图',
  '气泡图',
  '迷你趋势图',
]) {
  assert.match(editor, new RegExp(token), `analysis editor must expose chart asset producer contract: ${token}`);
}

for (const chartType of ['area', 'funnel', 'scatter', 'bubble', 'miniTrend']) {
  assert.match(
    editor,
    new RegExp(`<a-select-option\\s+value="${chartType}"`),
    `analysis editor chart type selector must expose ${chartType}`,
  );
}

assertLiteralContains(editor, 'axisChartTypes', ['bar', 'line', 'horizontalBar', 'combo', 'area', 'funnel', 'scatter', 'bubble', 'miniTrend']);
assertLiteralContains(editor, 'runtimeChartTypes', ['bar', 'horizontalBar', 'line', 'area', 'combo', 'pie', 'funnel', 'scatter', 'bubble', 'gauge', 'gaugeFull', 'metricCard', 'table', 'miniTrend']);

assert.match(editor, /const cartesianChartTypes\s*=\s*\[[^\]]*'bar'[^\]]*'horizontalBar'[^\]]*'line'[^\]]*'area'[^\]]*'combo'/s, '分析表编辑器必须明确识别笛卡尔图标签硬契约');
assert.doesNotMatch(editor, /v-if="isCartesianChart"[^>]*>[\s\S]{0,160}v-model:checked="stepConfig\.chart\.showLabel"/, '笛卡尔图不得显示关闭数据标签入口');
assert.match(editor, /showXAxisLabels:\s*raw\.showXAxisLabels\s*!==\s*false/, '分析表配置归一化必须默认显示横轴标签');
assert.match(editor, /xLabelsVisible:\s*cfg\.showXAxisLabels\s*!==\s*false/, '分析表生成 ChartSpec 时必须传递横轴标签开关');
assert.match(
  editor,
  /<ChartBarGeometryControls[\s\S]*v-model="barGeometryModel"[\s\S]*:bar-series-count="barSeriesCount"/,
  '分析表编辑器必须使用共享柱形几何控件和共享规范 model',
);
assert.match(editor, /import ChartBarGeometryControls from ['"]@\/components\/chart\/ChartBarGeometryControls\.vue['"]/, '分析表编辑器必须导入共享柱形几何控件');
assert.doesNotMatch(editor, /function setPercentConfig|function setBarGapPercent|function setBarCategoryGapPercent/, '分析表编辑器不得保留端侧柱形间距 setter');
assert.match(editor, /visual:\s*cfg\.visual/, '分析表步骤保存对象必须持久化 ChartVisualSpec.visual');
assert.match(editor, /bar:\s*cfg\.visual\?\.bar/, '分析表运行 ChartSpec 必须直接消费规范 ChartVisualSpec.bar');
assert.match(editor, /raw\.visual\.bar\.widthMode/, '旧版嵌套柱形字段不得绕过分析表规范化');
assert.match(editor, /raw\.visual\.bar\.seriesGapPercent/, '分析表已规范化判断必须锁定规范组内间距字段');
assert.match(
  editor,
  /function normalizeChartConfig[\s\S]*mergeChartVisual\([\s\S]*legacyBar[\s\S]*savedVisual[\s\S]*mergeBarVisualGeometry/,
  '分析表必须先合并 legacy 转换结果与局部 canonical bar，再结构保留式覆盖几何字段',
);
assert.match(editor, /buildChartQueryPlan/, '分析编辑器图表查询必须消费共享 QueryPlan 排序合同');
assert.match(
  editor,
  /sortField:\s*raw\.sortOrder\s*===\s*'none'\s*\?\s*''\s*:/,
  '分析编辑器归一化配置时，sortOrder=none 必须清空旧 sortField',
);
assert.match(
  editor,
  /chartType\s*===\s*'table'\s*\?\s*normalizedRoles\.tableFields\[0\]/,
  '分析编辑器归一化 table 排序时必须用第一个表格字段作为默认持久化排序字段',
);
assert.match(
  editor,
  /sortField:\s*cfg\.sortOrder\s*===\s*'none'\s*\?\s*''\s*:/,
  '分析编辑器持久化步骤时，sortOrder=none 不能继续写回 sortField',
);
assert.match(
  editor,
  /cfg\.chartType\s*===\s*'table'\s*\?\s*cfg\.roles\.tableFields\[0\]/,
  '分析编辑器持久化 table 排序时必须保留 tableFields 中的排序字段',
);
assert.match(
  editor,
  /if\s*\(cfg\.chartType\s*===\s*'table'\)\s*return\s*\(roles\.tableFields/,
  '分析编辑器 table 排序字段选项必须来自 tableFields，而不是空的指标列表',
);
assert.match(
  editor,
  /const sortField = cfg\.chartType === 'table'\s*\?\s*\(cfg\.sortField \|\| tableFields\[0\]\)/,
  '分析编辑器 table 预览查询必须优先使用用户选择的 sortField，仅在为空时回退第一个表格字段',
);
assert.doesNotMatch(
  editor,
  /payload\.orderBy\s*=\s*\[\{\s*field:\s*sortField,\s*direction:\s*cfg\.sortOrder\s*\}\]/,
  '分析编辑器不得继续手写端侧 orderBy，必须使用 buildChartQueryPlan(...).orderBy',
);
assert.match(
  editor,
  /const barGeometryModel = computed\([\s\S]*mergeBarVisualGeometry/,
  '分析表共享控件 setter 必须基于现有 canonical bar 仅覆盖几何字段',
);
assert.match(
  editor,
  /raw\.visual\.bar\.fixedWidth === undefined[\s\S]*raw\.visual\.bar\.fixedWidth >= 8[\s\S]*raw\.visual\.bar\.fixedWidth <= 96/,
  '自动模式保留的固定宽度记忆值也必须通过 8..96 规范化门禁',
);
assert.match(syncSchema, /config\.visual[\s\S]*structuredClone/, '图表资产同步必须保留规范 ChartVisualSpec.visual');

assert.match(
  editor,
  /<RuntimeChartRenderer[\s\S]*:container="analysisRuntimeContainer"/,
  'analysis chart asset previews must use RuntimeChartRenderer with container context',
);
assert.match(
  editor,
  /<RuntimeChartRenderer[\s\S]*:presentation="analysisRuntimePresentation"/,
  'analysis chart previews must use shared presentation rules so axis and data labels stay visible',
);
assert.match(
  editor,
  /<RuntimeChartRenderer[\s\S]*:theme="analysisThemeRuntime"/,
  'analysis chart previews must pass the complete shared theme runtime to RuntimeChartRenderer',
);
assert.match(
  editor,
  /const analysisThemeRuntime = computed\(\(\) => resolveDashboardThemeRuntime\(\{[\s\S]*themeId:\s*analysisRuntimeThemeId\.value[\s\S]*\}\)\)/,
  'analysis chart previews must resolve the complete dashboard theme runtime',
);
assert.match(
  editor,
  /const analysisRenderTokens = computed\(\(\) => analysisThemeRuntime\.value\.tokens\)/,
  'analysis chart preview surfaces must derive tokens from the same theme runtime as the chart',
);
assert.match(
  editor,
  /class="canvas-chart-area chart-canvas-host"/,
  'analysis chart canvas host must expose a stable white editor preview surface',
);
assert.match(
  editor,
  /:style="analysisRuntimePreviewStyle"/,
  'analysis chart canvas host must bind the same dashboard surface tokens as the chart option',
);
assert.match(
  editor,
  /const analysisRuntimePreviewStyle = computed\(\(\) => \(\{[\s\S]*background:\s*'transparent'[\s\S]*color:\s*analysisRenderTokens\.value\.text\.primary/s,
  'analysis preview must stay transparent while sharing the RuntimeChartRenderer theme text color',
);
assert.match(
  editor,
  /const analysisRuntimePresentation = computed\(\(\) => \(\{[\s\S]*enabled:\s*true[\s\S]*fontWeight:\s*650/,
  'analysis chart previews must keep presentation labels enabled with dashboard font weight',
);
assert.doesNotMatch(
  editor,
  /class="[^"]*product-glass-(?:shell|header|panel)/,
  'analysis editor shell must return to the white editor workspace instead of inheriting homepage glass classes',
);
assert.doesNotMatch(
  editor,
  /product-glass-/,
  'analysis editor local styles must not reuse homepage glass variables; the workbench must stay in the white editor system',
);
assert.match(
  editor,
  /\.analysis-editor[^{]*\{[\s\S]*--analysis-editor-page-background:\s*#f5f7fb/,
  'analysis editor must define a neutral white workspace background',
);
assert.match(
  editor,
  /\.analysis-editor\s+:deep\(\.ant-input[\s\S]*background:\s*var\(--analysis-editor-input-background\)/,
  'analysis editor must locally override global glass Ant input backgrounds',
);
assert.match(
  editor,
  /\.analysis-editor\s+:deep\(\.ant-select[^\n]*\.ant-select-selector[\s\S]*background:\s*var\(--analysis-editor-input-background\)/,
  'analysis editor must locally override global glass Ant select backgrounds',
);
for (const token of [
  'data-step-index',
  'data-step-type',
  'data-chart-type',
  'data-chart-title',
]) {
  assert.match(editor, new RegExp(token), `pipeline chart steps must expose ${token} for stable PC selection and QA`);
}
for (const token of [
  'chartQueryCache',
  'chartQueryCacheKey',
  'chartQueryCacheTtlMs',
  'cancelActiveChartQuery',
  'new AbortController()',
  'signal: controller.signal',
  'suppressErrorMessage: true',
]) {
  assert.match(editor, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `analysis chart query refresh must support fast cache/abort behavior: ${token}`);
}
for (const selector of ['field-type-label', 'config-section-title', 'mini-label']) {
  assert.doesNotMatch(
    editor,
    new RegExp(`\\.${selector}[^{}]*\\{[^}]*display:\\s*none`),
    `${selector} must not be hidden in analysis editor`,
  );
  assert.doesNotMatch(
    editor,
    new RegExp(`\\.${selector}[^{}]*\\{[^}]*visibility:\\s*hidden`),
    `${selector} must not be visibility-hidden in analysis editor`,
  );
}
assert.match(
  editor,
  /\.field-type-label,[\s\S]*?\.mini-label,[\s\S]*?\{[\s\S]*color:\s*var\(--analysis-editor-text-muted\)/,
  'analysis editor labels must be restored by neutral editor text tokens',
);
assert.match(
  editor,
  /function analysisRuntimeContainerForMode[\s\S]*activeChartKind === 'table'[\s\S]*return \{ \.\.\.analysisPreviewSize, role: roleForMode\('panel'\), density: 'normal' \}/,
  'analysis preview must provide the shared renderer with an explicit runtime container role',
);
assert.doesNotMatch(
  editor,
  /analysis-chart-assets-panel|analysisChartAssetPreviewMode|refreshAnalysisChartAssets/,
  'analysis editor must not restore the removed chart asset panel or its preview-mode controls',
);

assert.match(
  dataCenterService,
  /getAnalysisChartAssets[\s\S]*\/api\/admin\/analysis-tables\/\$\{analysisTableId\}\/chart-assets/,
  'admin dataCenter service must expose the chart-assets endpoint',
);

for (const field of [
  'AnalysisChartAsset',
  'fieldsLockedInDashboard: true',
  'previewModes: ["analysis", "dashboard-panel", "dashboard-hero", "compact-card"]',
]) {
  assert.match(syncSchema, new RegExp(field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
}

console.log('analysis chart asset producer tests passed');
