import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-selection-feedback-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('chartRuntimeOption.mjs', outdir);

await build({
  entryPoints: ['apps/shared/chartRuntimeOption.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { buildRuntimeChartOption } = await import(
  pathToFileURL(fileURLToPath(outfile)).href
);

const renderTokens = {
  text: { primary: '#18352E', secondary: '#596E67', muted: '#5D726B' },
  border: { subtle: '#DDE9E4' },
  surface: { plot: '#FFFFFF' },
  chart: { axis: '#BFD0CA', grid: '#E5EFEB', palette: ['#4D87C7'], barRadius: 6 },
  tooltip: { background: '#F8FCFA', text: '#18352E', border: '#DDE9E4' },
  state: { accent: '#0D9488' },
};

function barSpec() {
  return {
    id: 'sales-by-month',
    version: 2,
    chartType: 'bar',
    dataSource: { kind: 'analysis', analysisTableId: 'analysis-1' },
    dimensions: [{ id: 'month', field: 'month', displayName: '月份' }],
    measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
    encodings: { x: ['month'], y: ['sales'] },
    visual: {},
    interaction: {},
  };
}

function result() {
  return {
    chartId: 'sales-by-month',
    state: 'ready',
    rows: [
      { month: '1月', sales: 10 },
      { month: '2月', sales: 20 },
      { month: '3月', sales: 30 },
    ],
    categories: ['1月', '2月', '3月'],
    series: [{ id: 'sales', name: '销售额', data: [10, 20, 30] }],
    diagnostics: [],
    sourceFingerprint: 'fixture',
  };
}

function comboSpec() {
  return {
    ...barSpec(),
    id: 'sales-target-completion',
    chartType: 'combo',
    measures: [
      { id: 'target', kind: 'value', field: 'target', displayName: '销售目标', aggregation: 'SUM' },
      { id: 'actual', kind: 'value', field: 'actual', displayName: '实际销售额', aggregation: 'SUM' },
      {
        id: 'completion',
        kind: 'value',
        field: 'completion',
        displayName: '人员销售完成率',
        aggregation: 'AVG',
        format: { unitSuffix: '%' },
      },
    ],
    encodings: {
      x: ['month'],
      y: ['target', 'actual', 'completion'],
      bar: ['target', 'actual'],
      line: ['completion'],
    },
  };
}

function comboResult() {
  const rows = [
    { month: '一月销售店', target: 5000, actual: 834, completion: 731.63 },
    { month: '二月销售店', target: 12786, actual: 3726, completion: 343.12 },
    { month: '三月销售店', target: 3606, actual: 1087, completion: 331.7 },
  ];
  return {
    chartId: 'sales-target-completion',
    state: 'ready',
    rows,
    categories: rows.map((row) => row.month),
    series: [
      { id: 'target', name: '销售目标', data: rows.map((row) => row.target) },
      { id: 'actual', name: '实际销售额', data: rows.map((row) => row.actual) },
      { id: 'completion', name: '人员销售完成率', data: rows.map((row) => row.completion) },
    ],
    diagnostics: [],
    sourceFingerprint: 'combo-fixture',
  };
}

test('联动来源值在统一图表 option 中保持选中并弱化其他数据点', () => {
  const option = buildRuntimeChartOption({
    spec: barSpec(),
    result: result(),
    renderTokens,
    selection: { field: 'month', value: '2月' },
  });

  assert.equal(option.grid.outerBoundsMode, 'none');
  assert.equal(option.grid.containLabel, false);
  assert.equal(option.series[0].selectedMode, 'single');
  assert.deepEqual(
    option.series[0].data.map((item) => item.selected),
    [false, true, false],
  );
  assert.equal(option.series[0].data[1].itemStyle.opacity, 1);
  assert.equal(option.series[0].data[1].itemStyle.borderColor, '#0D9488');
  assert.ok(option.series[0].data[0].itemStyle.opacity < 1);
  const tooltip = option.tooltip.formatter([{
    axisValueLabel: '2月',
    name: '2月',
    seriesIndex: 0,
    seriesName: option.series[0].name,
    value: 20,
    data: option.series[0].data[1],
  }]);
  assert.match(tooltip, /20/);
});

test('未选中时保持原始数值数组，避免影响 tooltip 与运行时数据语义', () => {
  const option = buildRuntimeChartOption({
    spec: barSpec(),
    result: result(),
    renderTokens,
  });
  assert.deepEqual(option.series[0].data, [10, 20, 30]);
});

test('紧凑双轴图为左右数值标签、横轴标签和图例保留独立安全区', () => {
  const option = buildRuntimeChartOption({
    spec: comboSpec(),
    result: comboResult(),
    size: { width: 479, height: 201 },
    renderTokens,
  });

  assert.equal(option.grid.outerBoundsMode, 'none');
  assert.equal(option.grid.containLabel, false);
  assert.ok(option.grid.left <= 10, `左轴必须内置并贴边：${option.grid.left}px`);
  assert.ok(option.grid.right <= 10, `右轴必须内置并贴边：${option.grid.right}px`);
  assert.ok(option.grid.bottom <= 201 * 0.22 + 10, `横轴与图例文字带过大：${option.grid.bottom}px`);
  assert.ok(option.legend.bottom >= 4, `图例贴底：${option.legend.bottom}px`);
  assert.ok(option.xAxis.axisLabel.margin <= 8, `横轴标签间距异常：${option.xAxis.axisLabel.margin}px`);
  assert.equal(option.xAxis.axisLabel.width, undefined, '少量横轴标签应完整显示，不能无条件截断');
  assert.notEqual(option.xAxis.axisLabel.show, false, '横轴标签不能被隐藏');
  assert.ok(option.xAxis.axisLabel.color, '横轴标签必须使用主题文字色');
  assert.ok(option.xAxis.axisLabel.fontSize >= 9, `横轴标签字号过小：${option.xAxis.axisLabel.fontSize}`);
  assert.ok(
    option.yAxis.every((axis) => axis.axisLabel?.show !== false && axis.axisLabel?.inside === true && axis.axisLabel?.color && axis.axisLabel?.fontSize >= 9),
    '双轴图左右纵轴标签必须可见，并使用足够字号和主题文字色',
  );
});

test('横向条形图的分类标签列计入左侧网格边距', () => {
  const spec = {
    ...barSpec(),
    chartType: 'horizontalBar',
  };
  const option = buildRuntimeChartOption({
    spec,
    result: result(),
    size: { width: 353, height: 479 },
    renderTokens,
  });

  assert.ok(option.yAxis.axisLabel.width > 0, `分类标签列必须保留信息带：${option.yAxis.axisLabel.width}px`);
  assert.ok(option.yAxis.axisLabel.width <= 353 * 0.32, `分类标签列不得超过视觉宽度 32%：${option.yAxis.axisLabel.width}px`);
  assert.ok(
    option.grid.left >= option.yAxis.axisLabel.width + 4,
    `左侧网格 ${option.grid.left}px 未覆盖 ${option.yAxis.axisLabel.width}px 分类标签列`,
  );
  assert.ok(option.grid.right <= 10, `横条图右侧只能保留边缘安全区：${option.grid.right}px`);
  assert.notEqual(option.yAxis.axisLabel.show, false, '横向条形图类目轴标签不能被隐藏');
  assert.ok(option.yAxis.axisLabel.color, '横向条形图类目轴标签必须使用主题文字色');
  assert.ok(option.yAxis.axisLabel.fontSize >= 9, `横向条形图类目轴字号过小：${option.yAxis.axisLabel.fontSize}`);
  assert.notEqual(option.xAxis.axisLabel.show, false, '横向条形图数值轴标签不能被隐藏');
  assert.ok(option.xAxis.axisLabel.color, '横向条形图数值轴标签必须使用主题文字色');
});

test('三个运行表面都消费同一 selection，高亮可通过明确入口清除', async () => {
  const editorChartSource = await readFile(
    'apps/admin/src/editor-components/chart/Component.vue',
    'utf8',
  );
  const runtimeRendererSource = await readFile(
    'apps/shared/components/RuntimeChartRenderer.vue',
    'utf8',
  );
  const editorSource = await readFile(
    'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
    'utf8',
  );
  const previewSource = await readFile(
    'apps/admin/src/views/dashboard-center/DashboardPreviewView.vue',
    'utf8',
  );
  const routerSource = await readFile(
    'apps/admin/src/router/index.ts',
    'utf8',
  );
  const editorStoreSource = await readFile(
    'apps/admin/src/stores/dashboardEditor.ts',
    'utf8',
  );
  const portalSource = await readFile(
    'apps/portal/src/views/portal/PortalDashboardView.vue',
    'utf8',
  );

  assert.match(editorChartSource, /:selection="selectedCondition"/);
  assert.doesNotMatch(
    editorChartSource,
    /showLinkedOutline\s*=\s*computed\(\(\)\s*=>\s*store\.editMode\s*===\s*['"]edit['"]/,
    '图表联动来源高亮不能只在编辑态可见，Admin 预览也必须看得见点击选择',
  );
  assert.doesNotMatch(
    editorChartSource,
    /showFilteredOutline\s*=\s*computed\(\(\)\s*=>\s*store\.editMode\s*===\s*['"]edit['"]/,
    '图表被联动筛选外框不能只在编辑态可见，Admin 预览也必须看得见筛选影响',
  );
  assert.match(portalSource, /:selection="selectionFor\(comp\)"/);
  assert.match(portalSource, /toggleActiveChartSelection/);
  assert.match(portalSource, /chartSelectionChangeComponentIds/);
  assert.match(portalSource, /selectChartDataPoint[\s\S]*return chartSelectionChangeComponentIds/);
  assert.match(editorStoreSource, /toggleActiveChartSelection/);
  assert.match(previewSource, /chartSelectionChangeComponentIds|selectionChanges/);
  assert.match(
    routerSource,
    /name:\s*["']DashboardPreview["'][\s\S]*focusMode:\s*true/,
    'Admin 看板预览应进入 focus mode，不能继续嵌在管理端全局壳层内',
  );
  assert.match(
    previewSource,
    /preview-interaction-chip-bar/,
    'Admin 预览应在画布附近展示联动条件 chip，而不是只在顶部显示一个数量标签',
  );
  assert.doesNotMatch(runtimeRendererSource, /runtime-chart-disclosure|chartViewportTopInset|disclosureTopInset/, '旧数据披露 DOM 和顶部 inset 链路必须删除');
  assert.match(
    runtimeRendererSource,
    /Math\.max\(0\.4,\s*Math\.min\(1,\s*presentationRenderScale\.value\)\)/,
    '编辑画布缩放到 40% 时，运行时图表必须补偿轴标签字号，避免横纵轴文字看起来消失',
  );
  assert.match(
    runtimeRendererSource,
    /Math\.max\(12,\s*Math\.min\(16,\s*Math\.round\(12 \/ displayScale\)\)\)/,
    '展示层字号补偿必须保留可读下限，并由 viewport 继续负责密集横轴缩放',
  );
  assert.match(runtimeRendererSource, /runtimeTitleText[\s\S]*chartPlotContainer/, '标题高度必须由共享运行时纳入 viewport');
  assert.match(
    editorChartSource,
    /presentationMode === 'dashboard' \|\| store\.editMode === 'edit'/,
    '编辑端和用户端都必须进入共享 presentation 图表规则，避免编辑端像贴上去的原始 ECharts',
  );
  assert.doesNotMatch(editorChartSource, /disclosureTopInset/);
  assert.doesNotMatch(portalSource, /disclosureTopInset/);
  assert.match(editorSource, /清除联动/);
  assert.match(editorSource, /store\.clearDashboardInteractions\(\)/);
  assert.match(previewSource, /清除来源[\s\S]*清除全部/);
  assert.match(portalSource, /清除来源[\s\S]*清除全部/);
});
