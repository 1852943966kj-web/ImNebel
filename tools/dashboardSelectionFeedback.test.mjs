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

const { buildRuntimeChartOption, runtimeChartSelectionDataIndex } = await import(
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
  assert.equal(option.series[0].selectedMode, undefined, '联动高亮必须由运行时受控样式表达，不能再启用 ECharts 内部 selectedMode');
  assert.deepEqual(
    option.series[0].data.map((item) => item.selected),
    [undefined, undefined, undefined],
    '运行时不能把 data.selected 写入 option，避免受控 selection 与 ECharts 内部选择状态并存',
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

test('连续切换 selection 时旧高亮消失，新高亮唯一，清除后恢复原始数据形态', () => {
  const first = buildRuntimeChartOption({
    spec: barSpec(),
    result: result(),
    renderTokens,
    selection: { field: 'month', value: '1月' },
  });
  const second = buildRuntimeChartOption({
    spec: barSpec(),
    result: result(),
    renderTokens,
    selection: { field: 'month', value: '2月' },
  });
  const cleared = buildRuntimeChartOption({
    spec: barSpec(),
    result: result(),
    renderTokens,
  });

  assert.deepEqual(
    first.series[0].data.map((item) => item.itemStyle?.opacity),
    [1, 0.38, 0.38],
  );
  assert.deepEqual(
    second.series[0].data.map((item) => item.itemStyle?.opacity),
    [0.38, 1, 0.38],
  );
  assert.equal(second.series[0].data.filter((item) => item.itemStyle?.borderColor === '#0D9488').length, 1);
  assert.deepEqual(cleared.series[0].data, [10, 20, 30]);
});

test('selection 字段名与运行态维度字段不一致时按行内精确分类值高亮', () => {
  const selectedIndex = runtimeChartSelectionDataIndex({
    chartId: 'runtime-field-alias',
    state: 'ready',
    rows: [
      { display_category: '三青漆旗舰店', sales: 10 },
      { display_category: '三青旗舰店', sales: 20 },
    ],
    categories: ['三青漆优庭专卖店', '三青官方旗舰店'],
    series: [{ id: 'sales', name: '销售额', data: [10, 20] }],
    diagnostics: [],
    sourceFingerprint: 'fixture',
  }, {
    field: '店铺名称',
    value: '三青旗舰店',
  });

  assert.equal(selectedIndex, 1);
});

test('null 类目选中必须按行内原始值匹配，不能退化为空字符串显示值', () => {
  const selectedIndex = runtimeChartSelectionDataIndex({
    chartId: 'runtime-null-category',
    state: 'ready',
    rows: [
      { department: '', sales: 10 },
      { department: null, sales: 20 },
      { department: '未分组', sales: 30 },
    ],
    categories: ['', '', '未分组'],
    series: [{ id: 'sales', name: '销售额', data: [10, 20, 30] }],
    diagnostics: [],
    sourceFingerprint: 'fixture',
  }, {
    field: 'department',
    value: null,
  });

  assert.equal(selectedIndex, 1);
});

test('折线联动来源即使关闭数据标签也保留稳定点击点', () => {
  const option = buildRuntimeChartOption({
    spec: {
      ...comboSpec(),
      visual: { showLabel: false },
    },
    result: comboResult(),
    renderTokens,
  });
  const lineSeries = option.series.find((series) => series.type === 'line');

  assert.equal(lineSeries.showSymbol, true, '折线 symbol 是联动点击目标，不能跟随数据标签一起关闭');
  assert.ok(lineSeries.symbolSize >= 7, `折线默认点击点过小：${lineSeries.symbolSize}`);
  assert.equal(lineSeries.triggerEvent, 'line', '折线联动只应命中线段/点，不能把面积填充区域当成点击来源');
  assert.equal(lineSeries.triggerLineEvent, undefined, 'triggerLineEvent 已废弃，不能继续写入运行时 option');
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
    /const displayScale = geometryContext\.value\.renderScale/,
    '三个运行表面必须从统一逻辑几何上下文读取图表 scale',
  );
  assert.match(
    runtimeRendererSource,
    /const axisFontSize = 12/,
    '外层画布缩放不得反向放大逻辑轴字号',
  );
  assert.match(runtimeRendererSource, /runtimeTitleText[\s\S]*chartPlotContainer/, '标题高度必须由共享运行时纳入 viewport');
  assert.doesNotMatch(
    runtimeRendererSource,
    /buildRuntimeChartOption\(\{[\s\S]*selection:\s*props\.selection[\s\S]*\}\)/,
    'selection 是交互视觉状态，不能参与 base option 构建，否则每次点击都会重算数据/几何导致反馈变慢',
  );
  assert.match(
    runtimeRendererSource,
    /function\s+currentNavigatedBaseOption\(\)\s*\{[\s\S]*applyCategoryNavigatorRuntimeOption\(/,
    '类目窗口和标题抑制必须先形成稳定 base option，再进入 selection 视觉叠加',
  );
  assert.match(
    runtimeRendererSource,
    /const\s+chartOption\s*=\s*computed\(\(\)\s*=>[\s\S]*applyRuntimeChartSelection\([\s\S]*currentNavigatedBaseOption\(\)/,
    'selection 必须在最终 chartOption 层轻量叠加，保持数据/几何 option 稳定',
  );
  assert.match(
    runtimeRendererSource,
    /paintImmediateSelection[\s\S]*showImmediateSelectionFeedback/,
    '点击阶段必须先补轻量即时反馈；不能等待整张图重新构建才反馈',
  );
  assert.match(
    runtimeRendererSource,
    /function\s+paintImmediateSelectionOption[\s\S]*applyRuntimeChartSelectionAtIndex\([\s\S]*currentNavigatedBaseOption\(\)[\s\S]*chart\.setOption\(\s*\{\s*series:\s*selectedOption\.series\s*\}/,
    '新增或替换选择的即时 chart-option 提交必须复用共享 selection helper 和同一 base option，不能手写第二套高亮规则',
  );
  assert.match(
    runtimeRendererSource,
    /paintImmediateSelectionClear[\s\S]*currentNavigatedBaseOption\(\)[\s\S]*chart\.setOption\(\s*\{\s*series:\s*baseOption\.series\s*\}/,
    '清除选择不是新增高亮，必须从同一 base option 派生一次轻量 series 投影，否则旧 canvas 高亮会滞留到下一轮 Vue/ECharts 完整刷新',
  );
  const paintImmediateSelectionBody = runtimeRendererSource.slice(
    runtimeRendererSource.indexOf('function paintImmediateSelection('),
    runtimeRendererSource.indexOf('function paintImmediateSelectionClear('),
  );
  assert.ok(paintImmediateSelectionBody.includes('showImmediateSelectionFeedback'));
  assert.match(
    paintImmediateSelectionBody,
    /paintImmediateSelectionOption\(sourceIndex\)/,
    '新增或替换选择需要同步推进 DOM overlay 和 ECharts 实例高亮，确保三端持久视觉反馈都及时',
  );
  assert.match(
    runtimeRendererSource,
    /ensureImmediateSelectionFeedbackElement[\s\S]*document\.createElement\(['"]div['"]\)[\s\S]*runtime-chart-immediate-selection[\s\S]*showImmediateSelectionFeedback/,
    '真实页面中 ECharts/Vue 更新可能超过两帧，运行时必须用不改业务状态的 imperative 轻量 DOM 层提供即时点击反馈',
  );
  assert.match(
    runtimeRendererSource,
    /@pointerdown\.capture="handleChartNativePointerDown"[\s\S]*handleChartNativePointerDown[\s\S]*showImmediateSelectionFeedback/,
    '即时反馈应在原生 pointerdown 捕获阶段出现；click 只负责提交业务 selection，不能把视觉反馈绑定到较慢的 ECharts click 分发',
  );
  assert.match(
    runtimeRendererSource,
    /@click\.capture="handleChartNativeClick"[\s\S]*pendingNativeChartClickFallback[\s\S]*handleChartNativeClick[\s\S]*emit\(['"]chart-click['"]/,
    'Portal 等表面可能收不到 ECharts click，原生 zrender 命中必须提供一次不双触发的 chart-click 兜底',
  );
  const pointerDownBody = runtimeRendererSource.slice(
    runtimeRendererSource.indexOf('function handleChartNativePointerDown('),
    runtimeRendererSource.indexOf('function handleChartClick('),
  );
  assert.match(
    runtimeRendererSource,
    /function\s+interactiveChartPointerHit\(/,
    '原生 pointerdown 必须先做真实图元命中检测，不能把画布空白区投影到最近类目',
  );
  assert.match(
    runtimeRendererSource,
    /selfType\s*===\s*['"]area['"][\s\S]*return\s+null/,
    '折线面积填充层不是可交互数据来源，不能触发最近类目 fallback',
  );
  assert.match(
    runtimeRendererSource,
    /findHover\([^)]*offsetX[^)]*offsetY[^)]*\)/,
    '空白区、图例或缩放条点击必须通过 zrender hit-test 排除，不能只靠坐标反推类目',
  );
  assert.match(
    pointerDownBody,
    /const\s+hit\s*=\s*interactiveChartPointerHit\(pointer\)[\s\S]*if\s*\(!hit\)\s*return/,
    'handleChartNativePointerDown 必须在计算 sourceIndex 和清除高亮前先确认命中真实可交互图元',
  );
  assert.match(
    pointerDownBody,
    /queueNativeChartClickFallback\(sourceIndex,\s*hit,\s*pointer,\s*sequence\)/,
    '原生命中检测得到的真实数据点必须排队作为 ECharts click 失效时的业务 selection 兜底',
  );
  assert.match(
    runtimeRendererSource,
    /function\s+handleChartClick\([\s\S]*clearNativeChartClickFallback\(\)/,
    'ECharts click 正常到达时必须清理原生兜底，避免同一次点击被提交两次',
  );
  assert.match(
    runtimeRendererSource,
    /nativeChartClickSequence[\s\S]*lastNativeChartClickFallback[\s\S]*sequence/,
    '原生兜底去重必须绑定点击序号，不能只按 sourceIndex + 时间，否则连续点击同一点清除会被误吞',
  );
  assert.match(
    runtimeRendererSource,
    /lastNativeChartClickFallback\.sequence\s*===\s*nativeChartClickSequence/,
    'ECharts click 去重只能压掉同一次 native fallback，不能压掉下一次用户点击同一数据点',
  );
  assert.match(
    runtimeRendererSource,
    /key\.startsWith\(['"]__ec['"]\)/,
    'ECharts 元数据前缀不稳定，真实图元命中不能只识别 __ec_inner_',
  );
  assert.match(
    runtimeRendererSource,
    /function\s+rawDataIndexForChartHit\([\s\S]*getRawIndex/,
    '原生 zrender 命中拿到的是 ECharts 渲染索引，必须有共享 helper 通过 getRawIndex 映射回源数据索引',
  );
  assert.match(
    runtimeRendererSource,
    /function\s+interactiveChartPointerHit\([\s\S]*rawDataIndexForChartHit\([\s\S]*dataIndex:\s*rawIndex/,
    '原生 zrender 命中进入 selection 前必须返回 raw/source index，否则 dataZoom/过滤后点击会选错行',
  );
  assert.ok(
    pointerDownBody.indexOf('interactiveChartPointerHit(pointer)') >= 0
      && pointerDownBody.indexOf('interactiveChartPointerHit(pointer)') < pointerDownBody.indexOf('sourceIndexForPointerOffsets('),
    '原生 pointerdown 的真实图元命中检测必须早于最近类目 fallback，否则空白区仍会触发即时反馈',
  );
  assert.match(
    runtimeRendererSource,
    /convertFromPixel[\s\S]*sourceIndexForParams/,
    'ECharts 点击事件缺少 dataIndex 时，运行时必须用点击坐标反推类目，保证线段点击也能进入同一 selection 状态机',
  );
  assert.match(
    runtimeRendererSource,
    /function\s+categoryProjectionCoordinate[\s\S]*convertToPixel[\s\S]*function\s+nearestCategoryIndexFromPixel/,
    'convertFromPixel 在组合图线段点击上可能返回 null，运行时必须用各类目的投影像素选择最近类目作为第二级 fallback',
  );
  assert.match(
    runtimeRendererSource,
    /event\?\.event[\s\S]*(clientX|offsetX|layerX)/,
    'ECharts 线段点击可能只在嵌套原生事件中携带坐标，fallback 必须读取 nested event 坐标',
  );
  assert.match(
    runtimeRendererSource,
    /Array\.isArray\(axis\?\.data\)[\s\S]*axis\.data\.length\s*>\s*0/,
    'value 轴可能被 ECharts 规范化为空 data 数组，类目轴判断必须要求 data 非空，避免 fallback 直接返回 -1',
  );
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
