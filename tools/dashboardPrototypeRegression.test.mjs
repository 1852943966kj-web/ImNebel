import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-prototype-regression-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const [runtimeOutfile, themeOutfile] = [
  new URL('chartRuntimeOption.mjs', outdir),
  new URL('dashboard-theme.mjs', outdir),
];

await Promise.all([
  build({
    entryPoints: ['apps/shared/chartRuntimeOption.ts'],
    outfile: fileURLToPath(runtimeOutfile),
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
]);

const { buildRuntimeChartOption } = await import(pathToFileURL(fileURLToPath(runtimeOutfile)).href);
const {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardThemeSnapshot,
} = await import(pathToFileURL(fileURLToPath(themeOutfile)).href);

const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const dashboardCanvasRendererSource = await readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8');
const analysisSource = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const runtimeRendererSource = await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8');
const realPageQaSource = await readFile('tools/prototypeRealPageQa.mjs', 'utf8').catch(() => '');
const dashboardServiceSource = await readFile('apps/backend/src/modules/dashboard/dashboard.service.ts', 'utf8');

const commandCanvas = normalizeDashboardCanvasStyleForLayout({
  width: 1920,
  height: 1080,
  layoutMode: 'commandScreen',
  themeId: 'platform-operations-light',
  backgroundColor: '#f2f6fd',
  backgroundImage: null,
});
assert.equal(commandCanvas.themeId, 'commerce-command-dark');
assert.equal(commandCanvas.backgroundColor, '#031B31');
assert.equal(commandCanvas.backgroundImage, '/dashboard-templates/backgrounds/tmall-command-screen.webp');

const businessCanvas = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'business',
  themeId: 'commerce-command-dark',
  backgroundColor: '#031B31',
  backgroundImage: '/dashboard-templates/backgrounds/tmall-command-screen.webp',
});
assert.equal(businessCanvas.themeId, 'business-management-light');
assert.equal(businessCanvas.backgroundColor, '#FFFFFF');
assert.equal(businessCanvas.backgroundImage, null);

const posterCanvas = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'poster',
  themeId: 'platform-operations-light',
  backgroundColor: '#f2f6fd',
  backgroundImage: null,
});
assert.equal(posterCanvas.layoutMode, 'commandScreen', 'legacy poster-like mode 必须按命令屏安全归一化');
assert.equal(posterCanvas.backgroundColor, '#031B31');
assert.equal(posterCanvas.backgroundImage, '/dashboard-templates/backgrounds/tmall-command-screen.webp');

const unknownModeCanvas = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'unexpected-layout',
  themeId: 'unknown-theme',
  backgroundColor: '#f2f6fd',
  backgroundImage: null,
});
assert.equal(unknownModeCanvas.layoutMode, 'commandScreen');
assert.equal(unknownModeCanvas.backgroundColor, '#f2f6fd',
  'unknown themeId 的显式背景必须按用户定制保留，即使 layoutMode 需要安全归一化');

for (const customized of [
  {
    layoutMode: 'business', themeId: 'business-management-light',
    backgroundColor: '#123456', backgroundImage: '/custom-business.png', backgroundFit: 'contain',
  },
  {
    layoutMode: 'commandScreen', themeId: 'commerce-command-dark',
    backgroundColor: '#102030', backgroundImage: '/custom-command.png', backgroundFit: 'fill',
  },
]) {
  const normalized = normalizeDashboardCanvasStyleForLayout(customized);
  assert.equal(normalized.backgroundColor, customized.backgroundColor,
    '源 theme 已属于目标布局时必须保留显式背景色');
  assert.equal(normalized.backgroundImage, customized.backgroundImage,
    '源 theme 已属于目标布局时必须保留显式背景图');
  assert.equal(normalized.backgroundFit, customized.backgroundFit,
    '源 theme 已属于目标布局时必须保留显式背景适配');
}

for (const source of [
  {
    name: 'missing theme id',
    value: {
      layoutMode: 'business',
      backgroundColor: '#445566',
      backgroundImage: '/custom/missing-theme.webp',
      backgroundFit: 'contain',
      backgroundPosition: 'left top',
      backgroundImageHeight: 360,
      backgroundOverlay: 'rgba(0,0,0,0.12)',
    },
  },
  {
    name: 'unknown theme id',
    value: {
      layoutMode: 'commandScreen',
      themeId: 'third-party-theme',
      backgroundColor: '#112233',
      backgroundImage: '/custom/unknown-theme.webp',
      backgroundFit: 'fill',
      backgroundPosition: 'right bottom',
      backgroundImageHeight: 420,
      backgroundOverlay: 'rgba(1,2,3,0.2)',
    },
  },
]) {
  const normalized = normalizeDashboardCanvasStyleForLayout(source.value);
  for (const key of [
    'backgroundColor', 'backgroundImage', 'backgroundFit', 'backgroundPosition',
    'backgroundImageHeight', 'backgroundOverlay',
  ]) {
    assert.equal(normalized[key], source.value[key],
      `${source.name} 的显式 ${key} 必须视为用户定制并跨 normalize 保留`);
  }
}

const sameCompatibleLegacyCanvas = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'business',
  themeId: 'clean-light',
  backgroundColor: '#ABCDEF',
  backgroundImage: '/custom/compatible.webp',
  backgroundFit: 'contain',
});
assert.equal(sameCompatibleLegacyCanvas.backgroundColor, '#ABCDEF',
  '已知且兼容目标 layout 的 legacy theme 不得因 canonical themeId 变化清理用户背景');
assert.equal(sameCompatibleLegacyCanvas.backgroundImage, '/custom/compatible.webp');

const imageOnlyCanvas = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  backgroundImage: '/custom/image-only.webp',
  backgroundFit: 'contain',
});
assert.equal(imageOnlyCanvas.backgroundColor, '#F4FBFC',
  'same-layout 只有 image/fit 时仍必须输出目标主题必需 backgroundColor fallback');

const backgroundImageTriState = [
  { label: 'missing', source: {}, expected: '/dashboard-templates/backgrounds/business-mist-light.webp' },
  { label: 'null', source: { backgroundImage: null }, expected: null },
  { label: 'undefined', source: { backgroundImage: undefined }, expected: '/dashboard-templates/backgrounds/business-mist-light.webp' },
].map(({ label, source, expected }) => {
  const normalized = normalizeDashboardCanvasStyleForLayout({
    layoutMode: 'business',
    themeId: 'business-mist-light',
    ...source,
  });
  return {
    label,
    backgroundImage: normalized.backgroundImage,
    expected,
    runtimeTypeValid: normalized.backgroundImage === null || typeof normalized.backgroundImage === 'string',
  };
});
assert.deepEqual(backgroundImageTriState, [
  {
    label: 'missing',
    backgroundImage: '/dashboard-templates/backgrounds/business-mist-light.webp',
    expected: '/dashboard-templates/backgrounds/business-mist-light.webp',
    runtimeTypeValid: true,
  },
  { label: 'null', backgroundImage: null, expected: null, runtimeTypeValid: true },
  {
    label: 'undefined',
    backgroundImage: '/dashboard-templates/backgrounds/business-mist-light.webp',
    expected: '/dashboard-templates/backgrounds/business-mist-light.webp',
    runtimeTypeValid: true,
  },
], 'backgroundImage missing/null/undefined 必须保持 registry fallback、显式清空、无效值回填三态');

for (const method of ['coerceConfig', 'normalizeConfig']) {
  assert.match(
    dashboardServiceSource,
    new RegExp(`private ${method}[\\s\\S]*?normalizeDashboardCanvasStyleForLayout`),
    `backend ${method} save/coerce 路径必须经过共享 canvas ownership 规则`,
  );
}

assert.match(
  portalSource,
  /function\s+detailThemeSnapshot[\s\S]*resolveDashboardLayoutThemeId/,
  '门户详情必须在运行时修正旧发布包 themeSnapshot，不能让 clean-light 覆盖大屏布局主题',
);
assert.match(
  portalSource,
  /themeSnapshot:\s*detailThemeSnapshot\(detailRes\.data\)/,
  '门户加载详情时必须把修正后的 themeSnapshot 写入 dashboard 状态',
);
assert.match(
  editorSource,
  /:aria-pressed="store\.canvasStyle\.layoutMode === option\.value"/,
  '大屏布局和业务布局按钮必须暴露真实按下状态，便于用户和自动化验证状态切换',
);
assert.match(
  editorSource,
  /layoutModeSwitchKey/,
  '布局模式切换后应刷新分段按钮 key，避免 Ant Design Vue 旧按钮状态滞留',
);

assert.match(
  analysisSource,
  /function\s+analysisRuntimeDimensionDisplayName/,
  '分析表运行图表需要单独保留字段显示名，避免别名/查询字段错配后标签消失',
);
assert.match(
  analysisSource,
  /displayName:\s*analysisRuntimeDimensionDisplayName\(cfg,\s*field\)/,
  '分析表图表 spec 的维度显示名必须从字段原名解析，而不是把空别名当标签',
);
assert.doesNotMatch(
  analysisSource,
  /analysisRuntimeDefaultPolicy|defaultPolicy:|readingPolicy:\s*analysisRuntimeReadingPolicy\.value/,
  '分析表预览不得恢复已退役的阅读策略或标签密度链路',
);

assert.match(
  runtimeRendererSource,
  /data-runtime-chart-option/,
  '共享图表渲染器必须把运行 option 暴露给真实页面 QA，防止三端只做源码契约测试',
);
assert.ok(
  realPageQaSource,
  '真实页面 prototype QA 必须固化在 tools/prototypeRealPageQa.mjs，不能只留在 .tmp 临时脚本里',
);
for (const token of [
  'portalEvidence',
  'editorEvidence',
  'analysisEvidence',
  'data-runtime-chart-option',
  'axisLabel',
  'itemStyle',
  'layout-mode-switch',
]) {
  assert.match(realPageQaSource, new RegExp(token), `真实页面 QA 必须覆盖 ${token}`);
}
for (const [name, source] of [
  ['portal', portalSource],
  ['admin canvas renderer', dashboardCanvasRendererSource],
]) {
  assert.doesNotMatch(source, /background:\s*#f0fdfa|background:\s*rgba\(245,\s*255,\s*253,\s*0\.94\)/, `${name} 联动刷新提示不能使用浅色硬编码背景`);
  assert.match(source, /state\.refreshingSurface|--portal-state-refreshing-surface|--dashboard-state-refreshing-surface/, `${name} 联动刷新提示必须使用主题刷新状态 token`);
}

const commandTokens = resolveDashboardThemeSnapshot({ themeId: 'commerce-command-dark' });
const horizontalSpec = {
  id: 'tmall-product-rank',
  version: 2,
  chartType: 'horizontalBar',
  title: '主产品销售额',
  dataSource: { kind: 'analysis', analysisTableId: '3', inputNodeId: 'step_13_out', datasetId: '4' },
  dimensions: [{ id: '主产品', field: '主产品', displayName: '主产品' }],
  measures: [{
    id: '实际销售额',
    kind: 'value',
    field: '实际销售额',
    aggregation: 'SUM',
    displayName: '实际销售额',
    format: { unit: '万', decimalPlaces: 2 },
  }],
  encodings: { x: ['主产品'], y: ['实际销售额'], bar: ['实际销售额'], line: [] },
  visual: { themeRole: 'panel', showLabel: true, label: { visible: true, density: 'auto' } },
  interaction: {},
};
const rows = [
  { 主产品: '经典木器漆-木器漆', 实际销售额: 7060244.62 },
  { 主产品: '水性瓷砖漆-瓷砖漆', 实际销售额: 4414700.12 },
  { 主产品: '水性木蜡油-木蜡油', 实际销售额: 2905300.87 },
];
const horizontalOption = buildRuntimeChartOption({
  spec: horizontalSpec,
  result: {
    chartId: horizontalSpec.id,
    state: 'ready',
    rows,
    categories: rows.map((row) => row.主产品),
    series: [],
    diagnostics: [],
    sourceFingerprint: 'fixture',
  },
  renderTokens: commandTokens,
  container: { width: 720, height: 360, role: 'panel', density: 'normal' },
});

assert.equal(horizontalOption.backgroundColor, 'transparent');
assert.deepEqual(horizontalOption.yAxis.data, rows.map((row) => row.主产品));
assert.equal(horizontalOption.yAxis.axisLabel.show, true);
assert.equal(horizontalOption.yAxis.axisLabel.interval, 0);
assert.equal(horizontalOption.yAxis.axisLabel.color, commandTokens.text.secondary);
assert.equal(horizontalOption.xAxis.axisLabel.show, true);
assert.equal(horizontalOption.series[0].label.show, true);
assert.equal(horizontalOption.series[0].itemStyle.color.type, 'linear');
assert.deepEqual(
  horizontalOption.series[0].itemStyle.color.colorStops.map((stop) => stop.color),
  commandTokens.chart.bar.gradientStops,
);

const comboSpec = {
  id: 'tmall-store-sales',
  version: 2,
  chartType: 'combo',
  title: '店铺销售',
  dataSource: { kind: 'analysis', analysisTableId: '3', inputNodeId: 'step_10_out', datasetId: '4' },
  dimensions: [{ id: '店铺名称', field: '店铺名称', displayName: '店铺名称' }],
  measures: [
    {
      id: '销售额',
      kind: 'value',
      field: '销售额',
      aggregation: 'SUM',
      displayName: '销售额',
      format: { unit: '万', decimalPlaces: 2 },
    },
    {
      id: '销售目标',
      kind: 'value',
      field: '销售目标',
      aggregation: 'SUM',
      displayName: '销售目标',
      format: { unit: '万', decimalPlaces: 2 },
    },
    {
      id: '人员销售完成率',
      kind: 'ratio',
      numerator: { field: '销售额', aggregation: 'SUM' },
      denominator: { field: '销售目标', aggregation: 'SUM' },
      multiplier: 100,
      displayName: '人员销售完成率',
      format: { unitSuffix: '%', decimalPlaces: 2 },
    },
  ],
  encodings: {
    x: ['店铺名称'],
    y: ['销售额', '销售目标', '人员销售完成率'],
    bar: ['销售额', '销售目标'],
    line: ['人员销售完成率'],
  },
  visual: { themeRole: 'panel', showLabel: true, label: { visible: true, density: 'all' } },
  interaction: {},
};
const comboRows = [
  { 店铺名称: '三青漆旗舰店', 销售额: 127862414.74, 销售目标: 37264500 },
  { 店铺名称: '三青旗舰店', 销售额: 36060595.94, 销售目标: 10871400 },
  { 店铺名称: '三青漆优庭专卖店', 销售额: 8340586.29, 销售目标: 1140000 },
];
const comboOption = buildRuntimeChartOption({
  spec: comboSpec,
  result: {
    chartId: comboSpec.id,
    state: 'ready',
    rows: comboRows,
    categories: comboRows.map((row) => row.店铺名称),
    series: [],
    diagnostics: [],
    sourceFingerprint: 'fixture-combo',
  },
  renderTokens: commandTokens,
  container: { width: 720, height: 360, role: 'panel', density: 'normal' },
});
const comboBarColors = comboOption.series
  .filter((series) => series.type === 'bar')
  .map((series) => JSON.stringify(series.itemStyle.color));
assert.equal(
  new Set(comboBarColors).size,
  comboBarColors.length,
  '同一图表内多个柱状系列必须使用主题分层颜色，不能两组柱子都长成同一根渐变',
);
assert.ok(
  comboOption.series.find((series) => series.type === 'line')?.itemStyle?.color,
  '折线系列必须明确吃到主题线条色，避免和柱状主体脱节',
);
assert.notEqual(
  JSON.stringify(comboOption.series.find((series) => series.type === 'line')?.itemStyle?.color),
  comboBarColors[0],
  '折线系列颜色必须与柱状主体分离，体现图表类型级视觉规则',
);

console.log('dashboard prototype regression tests passed');
