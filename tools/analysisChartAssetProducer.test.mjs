import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const editor = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const dataCenterService = await readFile('apps/admin/src/services/dataCenter.ts', 'utf8');
const syncSchema = await readFile('packages/schemas/src/dashboard-sync.ts', 'utf8');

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
assert.match(editor, /<div v-if="!isCartesianChart" class="style-row">\s*<span>显示标签<\/span>\s*<a-switch v-model:checked="stepConfig\.chart\.showLabel"/, '笛卡尔图不得显示关闭数据标签入口');
assert.match(editor, /<div v-if="stepConfig\.chart\.chartType === 'horizontalBar'" class="style-row"[^>]*>\s*<span>显示横轴刻度<\/span>\s*<a-switch v-model:checked="stepConfig\.chart\.showXAxisLabels"/, '分析表条形图必须提供独立横轴刻度开关');
assert.match(editor, /showXAxisLabels:\s*raw\.showXAxisLabels\s*!==\s*false/, '分析表配置归一化必须默认显示横轴标签');
assert.match(editor, /xLabelsVisible:\s*cfg\.showXAxisLabels\s*!==\s*false/, '分析表生成 ChartSpec 时必须传递横轴标签开关');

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
