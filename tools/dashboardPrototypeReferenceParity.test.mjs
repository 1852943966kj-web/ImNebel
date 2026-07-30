import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';

const commandPrototypePath = 'D:/AI/BI/artifacts/tmall-dashboard-unified-prototype/index.html';
const businessPrototypePath = 'D:/AI/BI/artifacts/tmall-dashboard-unified-prototype/business-layout.html';

assert.ok(existsSync(commandPrototypePath), '大屏主题优化版原型必须作为正式开发布局验收输入存在');
assert.ok(existsSync(businessPrototypePath), '常规业务布局版原型必须作为用户端布局验收输入存在');

const [
  commandPrototype,
  businessPrototype,
  editorSource,
  portalSource,
  canvasRendererSource,
  sharedCanvasRendererSource,
  readingViewportSource,
  runtimeRendererSource,
  chartConfigSource,
  chartRuntimeSource,
  visualQaSource,
] = await Promise.all([
  readFile(commandPrototypePath, 'utf8'),
  readFile(businessPrototypePath, 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8'),
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8'),
  readFile('apps/shared/components/DashboardCanvasPresentationRenderer.vue', 'utf8'),
  readFile('apps/shared/dashboardReadingViewport.ts', 'utf8'),
  readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8'),
  readFile('apps/shared/chartConfig.ts', 'utf8'),
  readFile('packages/schemas/src/chart-runtime.ts', 'utf8'),
  readFile('scripts/dashboard_soft_signal_visual_check.mjs', 'utf8'),
]);

assert.match(commandPrototype, /tmall|天猫|销售|看板/i, '大屏原型必须保留天猫销售看板基准语义');
assert.match(businessPrototype, /business|业务|看板|销售/i, '常规业务原型必须保留业务看板基准语义');

assert.match(editorSource, /grid-template-columns:\s*260px\s+minmax\(0,\s*1fr\)\s+320px/, '管理端应保留左中右 PC 工作台，左侧目录贴近最左侧，中间画布吃满剩余宽度');
assert.match(editorSource, /\.dashboard-editor\s*\{[\s\S]*?--editor-page-background:\s*#f5f7fb/, '看板编辑器必须回到白色/中性工作台，不能沿用主页青绿色玻璃底');
assert.match(editorSource, /\.analysis-source-panel\s*\{[\s\S]*?background:\s*var\(--editor-panel-background\)[\s\S]*?border-right:\s*1px solid var\(--editor-border\)/, '管理端左侧来源面板必须是白色编辑器面板边界');
assert.match(editorSource, /\.editor-right\s*\{[\s\S]*?background:\s*var\(--editor-panel-background\)[\s\S]*?border-left:\s*1px solid var\(--editor-border\)/, '管理端右侧属性面板必须是白色编辑器面板，不能继续使用玻璃材质');
assert.doesNotMatch(editorSource, /\.editor-right\s*\{[\s\S]*?backdrop-filter:/, '看板编辑器右侧属性面板不得保留主页玻璃 blur');
assert.doesNotMatch(editorSource, />\s*图\s*</, '顶部工具栏不得出现含义不明的“图”字入口');
assert.doesNotMatch(editorSource, />\s*筛\s*</, '顶部工具栏不得出现含义不明的“筛”字入口');
assert.match(editorSource, /分析表来源/, '看板编辑器必须保留“图表来源于分析表”的产品逻辑入口');
assert.match(editorSource, /可引用图表资产/, '左侧主入口应是分析表图表资产，而不是编辑器内新建图表');
assert.match(editorSource, /\.canvas-workbench\s*\{[\s\S]*?flex:\s*1/, '管理端画布工作区必须占满中间区域');
assert.match(editorSource, /\.canvas-scroll\s*\{[\s\S]*?width:\s*100%[\s\S]*?height:\s*100%/, '管理端画布滚动层必须使用完整可用宽高');

assert.match(portalSource, /portalLayoutMode\s*===\s*["']business["'][\s\S]*class="dashboard-toolbar"/, '用户端常规业务布局必须保留顶部看板信息、筛选和分页区域');
assert.match(portalSource, /dashboard-layout--business\s+\.dashboard-canvas-panel\s*\{[\s\S]*?overflow:\s*hidden/, '用户端常规业务布局内容区不得成为额外纵向滚动所有者');
assert.match(portalSource, /dashboard-layout--business\s+\.portal-reading-shell\s*\{[\s\S]*?overflow:\s*hidden/, '用户端常规业务布局阅读壳必须通过缩放适配，不再用固定 min-height 撑出滚动');
assert.match(portalSource, /framing="optimize"/, '用户端常规业务布局必须把阅读 camera 委托给共享约束求解器');
assert.match(
  readingViewportSource,
  /Math\.min\([\s\S]*viewportWidth\s*\/\s*sourceBounds\.width[\s\S]*viewportHeight\s*\/\s*sourceBounds\.height/,
  '共享阅读 camera 必须同时使用剩余宽高求最大不裁切等比缩放',
);
assert.doesNotMatch(portalSource, /Math\.max\(0\.62,\s*availableWidth\s*\/\s*canvasWidth\)/, '用户端常规业务布局不得保留只按宽度放大的旧缩放下限');
assert.match(portalSource, /RuntimeChartRenderer/, '用户端必须使用共享图表运行时渲染器');

assert.match(sharedCanvasRendererSource, /DashboardCanvasBackground/, '正式画布必须使用共享背景层，而不是独立白底容器');
assert.match(canvasRendererSource, /themeRuntime:\s*DashboardThemeRuntime/, '正式画布必须接收页面级主题运行时');
assert.match(canvasRendererSource, /deriveDashboardComponentThemeRuntime/, '正式画布组件外壳必须从页面主题纯派生材质');
assert.doesNotMatch(canvasRendererSource, /resolveDashboardRenderTokens/, '正式画布不得逐组件重新解析主题 token');
assert.match(canvasRendererSource, /dashboardVisualOverrides/, '正式画布必须通过类型化视觉覆盖控制局部样式');
assert.doesNotMatch(canvasRendererSource, /background(?:Color)?:\s*['"]#fff['"]|background:\s*#fff\b/i, '正式画布组件不得硬编码白底外壳');

assert.match(runtimeRendererSource, /runtime-chart-renderer-shell/, '共享运行时渲染器必须存在');
assert.match(runtimeRendererSource, /MetricCardRenderer/, '指标卡必须走共享运行时路径');
assert.match(runtimeRendererSource, /a-table/, '主题化明细表必须走共享运行时路径');
assert.match(runtimeRendererSource, /FunnelChart/, '漏斗图必须注册到共享 ECharts 渲染器');
assert.match(runtimeRendererSource, /ScatterChart/, '散点图和气泡图必须注册到共享 ECharts 渲染器');
assert.doesNotMatch(runtimeRendererSource, /horizontalAxisOverlayLabels|runtime-chart-axis-labels--y|axisOverlayLabelText/, '原生 ECharts 轴标签恢复后不能叠加 DOM 类目轴兜底');
assert.match(runtimeRendererSource, /runtimeTitleText/, '共享运行时必须保留 DOM 标题兜底，避免 ECharts 紧凑标题被隐藏后页面无标题');
assert.match(runtimeRendererSource, /chartPlotContainer/, '共享运行时必须把 DOM 标题高度纳入图表 viewport 输入');
assert.match(runtimeRendererSource, /axisFontSize\s*=\s*(?:12|Math\.max\(12)/, '展示态轴标签字号必须有 12px 下限，缩放后仍可读');

for (const requiredChartType of ['bar', 'horizontalBar', 'line', 'area', 'combo', 'pie', 'gauge', 'gaugeFull', 'metricCard', 'table', 'funnel', 'scatter', 'bubble', 'miniTrend']) {
  assert.match(chartRuntimeSource, new RegExp(`['"]${requiredChartType}['"]`), `ChartType 必须覆盖 ${requiredChartType}`);
}
for (const requiredBranch of ['funnel', 'scatter', 'bubble', 'miniTrend', 'area']) {
  assert.match(chartConfigSource, new RegExp(requiredBranch), `chartConfig 必须有 ${requiredBranch} 的统一主题化配置路径`);
}
for (const [chartType, fixtureId] of [
  ['area', 'visual_qa_area'],
  ['funnel', 'visual_qa_funnel'],
  ['scatter', 'visual_qa_scatter'],
  ['bubble', 'visual_qa_bubble'],
  ['miniTrend', 'visual_qa_miniTrend'],
]) {
  assert.match(visualQaSource, new RegExp(`id:\\s*['"]${fixtureId}['"]`), `真实页面视觉 fixture 必须包含 ${fixtureId}`);
  assert.match(visualQaSource, new RegExp(`chartType:\\s*['"]${chartType}['"]`), `真实页面视觉 fixture 必须实际渲染 ${chartType}`);
}
assert.doesNotMatch(visualQaSource, /new Date\(0\)/, '真实页面视觉证据不得使用 1970 epoch 时间戳');

const outdir = new URL('../.tmp-dashboard-prototype-reference-parity-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const typeCheckFile = new URL('chart-type-coverage.ts', outdir);
await writeFile(typeCheckFile, `
  import type { ChartType } from '../packages/schemas/src/chart-runtime.js';
  const requiredTypes: ChartType[] = [
    'bar',
    'horizontalBar',
    'line',
    'area',
    'combo',
    'pie',
    'gauge',
    'gaugeFull',
    'metricCard',
    'table',
    'funnel',
    'scatter',
    'bubble',
    'miniTrend',
  ];
  void requiredTypes;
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
assert.deepEqual(
  typeDiagnostics.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')),
  [],
  'ChartType 类型必须覆盖任务八要求的正式图表类型',
);

const runtimeOptionOutfile = new URL('chartRuntimeOption.mjs', outdir);
const themeOutfile = new URL('dashboard-theme.mjs', outdir);
const presentationOutfile = new URL('chartPresentation.mjs', outdir);
await Promise.all([
  build({
    entryPoints: ['apps/shared/chartRuntimeOption.ts'],
    outfile: fileURLToPath(runtimeOptionOutfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
  build({
    entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
    outfile: fileURLToPath(themeOutfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
  build({
    entryPoints: ['apps/shared/chartPresentation.ts'],
    outfile: fileURLToPath(presentationOutfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
]);

const { buildRuntimeChartOption } = await import(pathToFileURL(fileURLToPath(runtimeOptionOutfile)).href);
const { resolveDashboardThemeSnapshot } = await import(pathToFileURL(fileURLToPath(themeOutfile)).href);
const { buildChartPresentationResult } = await import(pathToFileURL(fileURLToPath(presentationOutfile)).href);

const commandTokens = resolveDashboardThemeSnapshot({ themeId: 'commerce-command-dark' });
const businessTokens = resolveDashboardThemeSnapshot({ themeId: 'business-management-light' });

function spec(chartType, overrides = {}) {
  return {
    id: `${chartType}-fixture`,
    version: 2,
    chartType,
    title: `${chartType} 主题图表`,
    dataSource: { kind: 'analysis', analysisTableId: 'analysis_tmall_sales', inputNodeId: 'node_sales_daily' },
    dimensions: overrides.dimensions || [{ id: 'month', field: 'month', displayName: '月份' }],
    measures: overrides.measures || [
      { id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM', displayName: '销售额', format: { unit: 'wan', unitSuffix: '万', decimalPlaces: 2 } },
      { id: 'target', kind: 'value', field: 'target', aggregation: 'SUM', displayName: '目标', format: { unit: 'wan', unitSuffix: '万', decimalPlaces: 2 } },
      { id: 'rate', kind: 'value', field: 'rate', aggregation: 'AVG', displayName: '完成率', format: { unitSuffix: '%', decimalPlaces: 2 } },
    ],
    encodings: overrides.encodings || { x: ['month'], y: ['sales'], bar: ['sales'], line: [], value: 'sales', target: 'target' },
    visual: { themeRole: 'panel', showLabel: true, label: { visible: true, density: 'auto' }, ...(overrides.visual || {}) },
    interaction: {},
  };
}

function result(rows) {
  return {
    chartId: 'fixture',
    state: 'ready',
    rows,
    categories: rows.map((row) => String(row.month ?? row.stage ?? row.shop ?? row.adSpend ?? '')),
    series: [],
    diagnostics: [],
    sourceFingerprint: 'sha256:fixture',
  };
}

const rows = [
  { month: '1月', stage: '曝光', shop: '华东旗舰店', adSpend: 120, sales: 240, target: 300, rate: 80 },
  { month: '2月', stage: '访问', shop: '华南旗舰店', adSpend: 180, sales: 320, target: 360, rate: 88 },
  { month: '3月', stage: '成交', shop: '华北旗舰店', adSpend: 240, sales: 390, target: 420, rate: 92 },
];

const optionCases = [
  {
    name: '纵向柱状图',
    option: buildRuntimeChartOption({ spec: spec('bar'), result: result(rows), renderTokens: commandTokens, container: { width: 520, height: 300, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'bar');
      assert.equal(option.backgroundColor, 'transparent');
      assert.equal(option.series[0].itemStyle.color.type, 'linear');
    },
  },
  {
    name: '横向排名条形图',
    option: buildRuntimeChartOption({ spec: spec('horizontalBar', { dimensions: [{ id: 'shop', field: 'shop' }], encodings: { x: ['shop'], y: ['sales'], bar: ['sales'] } }), result: result(rows), renderTokens: commandTokens, container: { width: 520, height: 320, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.yAxis.type, 'category');
      assert.deepEqual(option.series[0].itemStyle.borderRadius, [0, commandTokens.chart.bar.radius, commandTokens.chart.bar.radius, 0]);
    },
  },
  {
    name: '折线图',
    option: buildRuntimeChartOption({ spec: spec('line', { encodings: { x: ['month'], y: ['rate'], line: ['rate'] } }), result: result(rows), renderTokens: commandTokens, container: { width: 520, height: 300, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'line');
      assert.equal(option.series[0].lineStyle.width, commandTokens.chart.line.width);
    },
  },
  {
    name: '面积趋势图',
    option: buildRuntimeChartOption({ spec: spec('area', { encodings: { x: ['month'], y: ['sales'], line: ['sales'] } }), result: result(rows), renderTokens: commandTokens, container: { width: 520, height: 300, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'line');
      assert.ok(Number(option.series[0].areaStyle?.opacity) > 0, '面积图必须启用主题化 areaStyle');
    },
  },
  {
    name: '双轴组合图',
    option: buildRuntimeChartOption({ spec: spec('combo', { encodings: { x: ['month'], y: ['sales', 'rate'], bar: ['sales'], line: ['rate'] } }), result: result(rows), renderTokens: commandTokens, container: { width: 560, height: 340, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'bar');
      assert.equal(option.series[1].type, 'line');
      assert.equal(option.yAxis.length, 2);
      assert.equal(option.yAxis[1].position, 'right', '组合图的次轴必须明确服务于折线');
      assert.equal(option.yAxis[1].axisLine.show, false, '次轴不应重复绘制右侧轴线');
      assert.equal(option.yAxis[1].axisTick.show, false, '次轴不应重复绘制右侧刻度线');
      assert.equal(option.yAxis[1].splitLine.show, false, '次轴不应重复绘制网格线');
      assert.equal(option.grid.containLabel, false, '分类轴标签空间必须由 ChartViewport 唯一计算');
      assert.equal(option.grid.outerBoundsMode, 'none', '必须显式禁止 ECharts 外边界二次扩张');
      assert.equal(option.grid.left <= 48 && option.grid.right <= 48, true, '普通尺寸纵向双轴只应保留实际轴文本预算，紧凑贴边由专门双轴测试覆盖');
      assert.notEqual(option.yAxis[0].axisLabel.show, false, '左 value axis 标签必须保持可见');
      assert.notEqual(option.yAxis[1].axisLabel.show, false, '右 value axis 标签必须保持可见');
    },
  },
  {
    name: '饼图和环图',
    option: buildRuntimeChartOption({ spec: spec('pie', { dimensions: [{ id: 'shop', field: 'shop' }], encodings: { x: ['shop'], y: ['sales'], value: 'sales' } }), result: result(rows), renderTokens: commandTokens, container: { width: 420, height: 280, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'pie');
      const innerRadius = option.series[0].radius[0];
      const innerRadiusPercent = String(innerRadius).match(/^(\d+(?:\.\d+)?)%$/);
      const numericInnerRadius = Number(innerRadius);
      assert.equal(
        (Number.isFinite(numericInnerRadius) && numericInnerRadius > 0)
          || (innerRadiusPercent !== null && Number.isFinite(Number(innerRadiusPercent[1])) && Number(innerRadiusPercent[1]) > 0 && Number(innerRadiusPercent[1]) <= 100),
        true,
        '饼图必须保留合法内半径',
      );
      assert.equal(option.legend.textStyle.color, commandTokens.chart.legend.color);
    },
  },
  {
    name: '仪表盘和进度环',
    option: buildRuntimeChartOption({ spec: spec('gaugeFull', { dimensions: [], encodings: { y: ['sales', 'target'], value: 'sales', target: 'target' } }), result: result(rows.slice(0, 1)), renderTokens: commandTokens, container: { width: 360, height: 260, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'gauge');
      assert.equal(option.series[0].progress.itemStyle.color, commandTokens.gauge.progress[0]);
    },
  },
  {
    name: '主题化明细表',
    option: null,
    assertOption() {
      assert.match(runtimeRendererSource, /--runtime-table-header-surface/, '明细表表头必须消费 table token');
      assert.match(runtimeRendererSource, /--runtime-table-zebra-surface/, '明细表斑马纹必须消费 table token');
    },
  },
  {
    name: '漏斗图',
    option: buildRuntimeChartOption({ spec: spec('funnel', { dimensions: [{ id: 'stage', field: 'stage' }], encodings: { x: ['stage'], y: ['sales'], value: 'sales' } }), result: result(rows), renderTokens: commandTokens, container: { width: 420, height: 300, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'funnel');
      assert.equal(option.backgroundColor, 'transparent');
      assert.equal(option.series[0].label.color, commandTokens.chart.label.color);
    },
  },
  {
    name: '散点图',
    option: buildRuntimeChartOption({ spec: spec('scatter', { dimensions: [{ id: 'adSpend', field: 'adSpend' }], encodings: { x: ['adSpend'], y: ['sales'] } }), result: result(rows), renderTokens: commandTokens, container: { width: 440, height: 300, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'scatter');
      assert.equal(option.series[0].itemStyle.color, commandTokens.chart.palette[0]);
    },
  },
  {
    name: '气泡图',
    option: buildRuntimeChartOption({ spec: spec('bubble', { dimensions: [{ id: 'adSpend', field: 'adSpend' }], encodings: { x: ['adSpend'], y: ['sales', 'target'] } }), result: result(rows), renderTokens: commandTokens, container: { width: 440, height: 300, role: 'panel', density: 'normal' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'scatter');
      assert.equal(typeof option.series[0].symbolSize, 'function');
    },
  },
  {
    name: '迷你趋势图',
    option: buildRuntimeChartOption({ spec: spec('miniTrend', { encodings: { x: ['month'], y: ['sales'], line: ['sales'] } }), result: result(rows), renderTokens: businessTokens, container: { width: 220, height: 92, role: 'compact', density: 'compact' } }),
    assertOption(option) {
      assert.equal(option.series[0].type, 'line');
      assert.equal(option.xAxis.show, false);
      assert.equal(option.yAxis.show, false);
      assert.equal(option.backgroundColor, 'transparent');
    },
  },
];

for (const { name, option, assertOption } of optionCases) {
  assertOption(option);
  if (option) {
    assert.notEqual(option.backgroundColor, '#fff', `${name} 不得生成白色 plot 背景`);
    assert.notEqual(option.backgroundColor, '#ffffff', `${name} 不得生成白色 plot 背景`);
  }
}

const compactThreePointOption = buildRuntimeChartOption({
  spec: spec('combo', { encodings: { x: ['month'], y: ['sales', 'rate'], bar: ['sales'], line: ['rate'] } }),
  result: result(rows),
  renderTokens: commandTokens,
  container: { width: 360, height: 180, role: 'panel', density: 'compact' },
});
const compactThreePointPresentation = buildChartPresentationResult(compactThreePointOption, {
  mode: 'presentation',
  viewMode: 'summary',
  textColor: commandTokens.text.primary,
  fontWeight: 650,
  axisFontSize: 18,
  labelFontSize: 16,
});
assert.ok(
  compactThreePointPresentation.option.series.every((series) => series.label?.show === true),
  '组合图默认必须显示全部 series 数据标签，不能因容器紧凑而退化为旧 more 模式',
);

console.log('dashboard prototype reference parity tests passed');
