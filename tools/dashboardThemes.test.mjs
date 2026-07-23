import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-themes-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardThemes.mjs', outdir);
const canonicalOutfile = new URL('dashboard-theme.mjs', outdir);
const canonicalBrowserOutfile = new URL('dashboard-theme-browser.mjs', outdir);
const schemasIndexOutfile = new URL('schemas-index.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
  outfile: fileURLToPath(canonicalOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
  outfile: fileURLToPath(canonicalBrowserOutfile),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
});
await build({
  entryPoints: ['packages/schemas/src/index.ts'],
  outfile: fileURLToPath(schemasIndexOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: ['apps/shared/dashboardThemes.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  DASHBOARD_THEMES,
  getDashboardTheme,
  applyDashboardTheme,
  migrateLegacyDashboardVisuals,
  normalizeDashboardVisualOverrides,
  resolveDashboardRenderTokens,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);
const canonical = await import(pathToFileURL(fileURLToPath(canonicalOutfile)).href);
const schemasIndex = await import(pathToFileURL(fileURLToPath(schemasIndexOutfile)).href);

const expectedThemeIds = [
  'clean-light',
  'fresh-multicolor',
  'calm-bluegray',
  'bright-simple',
  'classic-elegant',
  'default-dark',
  'smart-data',
  'modern-business',
  'soft-calm',
  'amber-finance',
  'soft-signal',
  'platform-operations-light',
  'business-management-light',
  'business-mist-light',
  'commerce-command-dark',
];

assert.deepEqual(DASHBOARD_THEMES.map((theme) => theme.id), expectedThemeIds);
assert.equal(new Set(DASHBOARD_THEMES.map((theme) => theme.name)).size, 15);
assert.equal(getDashboardTheme('missing').id, 'clean-light');
assert.deepEqual(getDashboardTheme('fresh-multicolor'), {
  ...getDashboardTheme('fresh-multicolor'),
  palette: ['#30a46c', '#4c8bf5', '#ffb020', '#ef6461', '#8e6bd8', '#2ab7ca'],
  canvas: {
    backgroundColor: '#f2f8f6',
    backgroundImage: null,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: null,
  },
  component: {
    backgroundColor: '#ffffff',
    borderColor: '#dceee7',
    borderRadius: 16,
    boxShadow: '0 10px 28px rgba(34, 112, 84, 0.08)',
  },
  text: { primary: '#18352e', secondary: '#557169', muted: '#8aa198' },
  chart: {
    ...getDashboardTheme('fresh-multicolor').chart,
    axisColor: '#d7dde8',
    splitLineColor: '#e2efe9',
    showGridLines: true,
    roundedBars: true,
    barRadius: 4,
    tooltipBackground: '#172033',
    tooltipText: '#ffffff',
  },
});
assert.equal(getDashboardTheme('bright-simple').chart.showGridLines, false);
assert.equal(getDashboardTheme('soft-calm').component.borderRadius, 18);
assert.deepEqual(
  getDashboardTheme('platform-operations-light').palette.slice(0, 5),
  ['#7799ea', '#516cb6', '#55b9b3', '#8fd0d5', '#f2ab45'],
);
assert.equal(getDashboardTheme('platform-operations-light').canvas.backgroundColor, '#f2f6fd');
assert.equal(getDashboardTheme('business-management-light').canvas.backgroundColor, '#ffffff');
assert.equal(getDashboardTheme('business-management-light').canvas.backgroundImage, null);
assert.equal(getDashboardTheme('business-management-light').component.backgroundColor, '#ffffff');
assert.deepEqual(
  getDashboardTheme('business-management-light').palette.slice(0, 5),
  ['#2f6b9a', '#238675', '#c38a2e', '#6677b8', '#c45d67'],
);
assert.equal(getDashboardTheme('business-management-light').component.borderRadius, 8);
assert.equal(getDashboardTheme('business-management-light').chart.barRadius, 5);
assert.equal(getDashboardTheme('business-mist-light').canvas.backgroundColor, '#f4fbfc');
assert.equal(
  getDashboardTheme('business-mist-light').canvas.backgroundImage,
  '/dashboard-templates/backgrounds/business-mist-light.webp',
);
assert.deepEqual(
  getDashboardTheme('business-mist-light').palette.slice(0, 5),
  ['#2d7ff9', '#18b8a6', '#f5a342', '#e65f70', '#7ec8ff'],
);
assert.equal(getDashboardTheme('commerce-command-dark').canvas.backgroundColor, '#031b31');
assert.equal(getDashboardTheme('commerce-command-dark').canvas.backgroundImage, '/dashboard-templates/backgrounds/tmall-command-screen.webp');
assert.notEqual(
  getDashboardTheme('commerce-command-dark').canvas.backgroundColor,
  '#071520',
  '电商指挥主题不能继续使用传统深蓝黑底色',
);
assert.deepEqual(
  getDashboardTheme('commerce-command-dark').palette.slice(0, 6),
  ['#4db5ff', '#32e0c4', '#ffd075', '#ff6a7a', '#7cf4ff', '#8f6dff'],
);
assert.equal(getDashboardTheme('commerce-command-dark').component.borderColor, 'rgba(125, 237, 247, 0.40)');
assert.equal(getDashboardTheme('commerce-command-dark').component.borderRadius, 8);
assert.equal(canonical.DEFAULT_NEW_DASHBOARD_THEME_ID, 'platform-operations-light');

const commandThemedConfig = applyDashboardTheme({
  canvasStyle: { width: 1920, height: 1080, backgroundColor: '#f4f7fb', backgroundImage: null },
  components: [],
}, 'commerce-command-dark');
assert.equal(
  commandThemedConfig.canvasStyle.backgroundImage,
  '/dashboard-templates/backgrounds/tmall-command-screen.webp',
  '大屏主题必须把背景资源带入画布，避免只剩纯色换肤',
);

for (const themeId of ['commerce-command-dark', 'business-management-light']) {
  const tokens = canonical.resolveDashboardThemeSnapshot({ themeId });
  const sharedTokens = resolveDashboardRenderTokens({ themeId });
  assert.match(tokens.panel.material, /glass|solid|soft/, `${themeId} must define panel material`);
  assert.ok(tokens.panel.radius >= 0, `${themeId} must define panel radius`);
  assert.equal(tokens.panel.titleColor, tokens.text.primary, `${themeId} panel title must align with text token`);
  assert.equal(sharedTokens.component.radius, tokens.panel.radius, `${themeId} component chrome radius must derive from panel token`);
  assert.equal(sharedTokens.component.shadow, tokens.panel.shadow, `${themeId} component chrome shadow must derive from panel token`);
  assert.equal(sharedTokens.component.border, tokens.panel.innerBorder, `${themeId} component chrome border must derive from panel token`);
  assert.equal(sharedTokens.panel.material, tokens.panel.material, `${themeId} shared render tokens must preserve panel material`);
  assert.ok(tokens.chart.bar.gradientStops.length > 1, `${themeId} bar gradients must be theme-owned`);
  assert.ok(tokens.chart.bar.maxWidth > 0, `${themeId} bar max width must be theme-owned`);
  assert.ok(tokens.chart.line.width > 0, `${themeId} line width must be theme-owned`);
  assert.equal(tokens.chart.label.color, tokens.text.secondary, `${themeId} chart label color must reuse text token`);
  assert.equal(tokens.chart.legend.color, tokens.text.secondary, `${themeId} legend color must reuse text token`);
  assert.ok(tokens.table.headerBackground, `${themeId} table header background must be defined`);
  assert.ok(tokens.gauge.progress.length >= 2, `${themeId} gauge progress colors must be defined`);
  assert.equal(tokens.metric.valueColor, tokens.text.primary, `${themeId} metric value color must reuse text token`);
}

const normalizedLegacyTheme = canonical.normalizeDashboardThemeSnapshot({
  id: 'legacy-theme',
  mode: 'dark',
  version: 1,
  chart: { axis: '#111111', grid: '#222222', palette: ['#123456'], barRadius: 3 },
});
assert.equal(normalizedLegacyTheme.chart.axis, '#111111');
assert.equal(normalizedLegacyTheme.chart.bar.radius, 3, 'legacy barRadius must hydrate typed bar token');
assert.ok(normalizedLegacyTheme.chart.bar.gradientStops.length > 1, 'legacy theme snapshots must hydrate chart.bar');
assert.equal(normalizedLegacyTheme.surface.plot, 'transparent');

const proxiedThemeSnapshot = new Proxy({
  id: 'proxied-theme',
  mode: 'light',
  version: 1,
  chart: {
    palette: new Proxy(['#123456', '#abcdef'], {}),
    bar: new Proxy({ gradientStops: new Proxy(['#101010', '#202020'], {}) }, {}),
  },
  gauge: {
    progress: new Proxy(['#303030', '#404040'], {}),
  },
}, {});
const normalizedProxyTheme = canonical.normalizeDashboardThemeSnapshot(proxiedThemeSnapshot);
assert.deepEqual(
  normalizedProxyTheme.chart.palette.slice(0, 2),
  ['#123456', '#ABCDEF'],
  'theme snapshots from Vue reactive proxies must be cloned as plain arrays',
);
assert.deepEqual(normalizedProxyTheme.chart.bar.gradientStops, ['#101010', '#202020']);
assert.deepEqual(normalizedProxyTheme.gauge.progress, ['#303030', '#404040']);

const baselineSafeTheme = canonical.normalizeDashboardThemeSnapshot({});
const malformedThemeSnapshot = JSON.parse(`{
  "id": "malformed-theme",
  "mode": "light",
  "version": 1,
  "__proto__": { "polluted": true },
  "constructor": { "prototype": { "polluted": true } },
  "chart": {
    "palette": "not-an-array",
    "bar": "not-an-object",
    "label": { "__proto__": { "polluted": true }, "color": "#123456" }
  },
  "gauge": {
    "progress": "not-an-array"
  }
}`);
const normalizedMalformedTheme = canonical.normalizeDashboardThemeSnapshot(malformedThemeSnapshot);
assert.deepEqual(
  normalizedMalformedTheme.chart.palette,
  baselineSafeTheme.chart.palette,
  'malformed chart.palette must fall back to the safe palette instead of throwing',
);
assert.deepEqual(
  normalizedMalformedTheme.chart.bar,
  baselineSafeTheme.chart.bar,
  'malformed chart.bar must fall back to the safe bar token object',
);
assert.deepEqual(
  normalizedMalformedTheme.gauge.progress,
  baselineSafeTheme.gauge.progress,
  'malformed gauge.progress must fall back to safe progress colors',
);
assert.equal(Object.prototype.polluted, undefined, 'theme normalization must not allow prototype pollution');

for (const contract of [canonical, schemasIndex]) {
  assert.equal(typeof contract.normalizeDashboardThemeSnapshot, 'function');
  assert.equal(typeof contract.resolveDashboardThemeSnapshot, 'function');
  assert.equal(typeof contract.dashboardThemeFingerprint, 'function');
  assert.ok(Array.isArray(contract.DASHBOARD_THEME_REGISTRY));
}

const softSignal = DASHBOARD_THEMES.find((theme) => theme.id === 'soft-signal');
assert.ok(softSignal, 'soft-signal theme must be registered');
assert.deepEqual(softSignal.tokens, {
  id: 'soft-signal',
  mode: 'light',
  version: 1,
  font: {
    family: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    numericFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    lineHeight: { compact: 1.2, normal: 1.4 },
    weight: { regular: 400, medium: 500, metric: 700 },
  },
  canvas: { background: '#F2F7F5', groupSurface: '#EAF3EF' },
  panel: {
    material: 'soft',
    radius: 8,
    shadow: '0 10px 28px rgba(34, 112, 84, 0.06)',
    innerBorder: '#DDE9E4',
    titleColor: '#18352E',
  },
  surface: { component: '#FBFDFC', plot: 'transparent', tint: '#F0F7F3' },
  text: { primary: '#18352E', secondary: '#596E67', muted: '#5D726B' },
  border: { subtle: '#DDE9E4', divider: '#E6EFEB' },
  spacing: { compact: 12, normal: 20, roomy: 24 },
  metric: { itemGap: 12, divider: '#E6EFEB', unitRatio: 0.44, valueColor: '#18352E', labelColor: '#596E67' },
  chart: {
    axis: '#BFD0CA',
    grid: '#E5EFEB',
    palette: ['#4D87C7', '#4FA27A', '#D9A441', '#D06F62', '#8D78B8', '#49A7AE'],
    barRadius: 6,
    bar: {
      radius: 6,
      maxWidth: 42,
      fillMode: 'gradient',
      gradientStops: ['#4D87C7', '#87B6DA'],
      glow: 'rgba(77, 135, 199, 0.16)',
    },
    line: { width: 2, glow: 'rgba(79, 162, 122, 0.2)', areaOpacity: 0.12, symbolSize: 5 },
    label: { color: '#596E67', fontSize: 11, density: 'auto' },
    legend: { color: '#596E67', inactiveColor: '#9BAEA7', itemWidth: 12, itemHeight: 8 },
  },
  table: {
    headerBackground: '#F0F7F3',
    rowBackground: '#FBFDFC',
    zebraBackground: '#F5FAF8',
    border: '#E6EFEB',
  },
  gauge: { track: '#E5EFEB', progress: ['#4FA27A', '#D9A441', '#D06F62'], pointer: '#4D87C7' },
  tooltip: { background: '#F8FCFA', text: '#18352E', border: '#DDE9E4' },
  focus: { ring: '#1D7652', width: 2, offset: 2 },
  state: {
    accent: '#1D7652',
    positive: '#1D7652',
    warning: '#A85A10',
    negative: '#B43F46',
    selectedSurface: '#E4F2EC',
    refreshingSurface: '#EDF7F3',
    staleSurface: '#FFF5E8',
    invalidSurface: '#FDECEE',
    skeleton: '#E7F0EC',
    skeletonHighlight: '#F5FAF8',
  },
});

const resolved = resolveDashboardRenderTokens({
  themeId: 'soft-signal',
  analysisDefaults: { chart: { grid: '#111111' } },
  dashboardOverrides: { component: { background: '#FEFEFE', shadow: 'none' } },
  semanticState: { text: { primary: '#B43F46' } },
});
assert.equal(resolved.chart.grid, '#E5EFEB', 'theme wins over analysis defaults');
assert.equal(resolved.surface.component, '#FEFEFE', 'whitelisted dashboard override wins over theme');
assert.equal(resolved.component.shadow, 'none', 'none is a real shadow value');
assert.equal(resolved.text.primary, '#B43F46', 'semantic state wins last');
assert.deepEqual(normalizeDashboardVisualOverrides({
  component: { background: '#fefefe', shadow: 'none', radius: 99, forbidden: true },
  barRadius: 99,
  unknown: 'drop',
}), {
  component: { background: '#FEFEFE', radius: 24, shadow: 'none' },
  barRadius: 6,
});
const layoutResolvedAgainstLegacySnapshot = resolveDashboardRenderTokens({
  themeId: 'commerce-command-dark',
  themeSnapshot: {
    id: 'clean-light',
    mode: 'light',
    version: 1,
    canvas: { background: '#F4F7FB' },
    surface: { component: '#FFFFFF' },
    chart: { palette: ['#2F6BFF'], axis: '#D7DDE8', grid: '#E9EDF3' },
  },
});
assert.equal(
  layoutResolvedAgainstLegacySnapshot.id,
  'commerce-command-dark',
  '旧发布快照不能覆盖按布局推断出的大屏主题',
);
assert.equal(layoutResolvedAgainstLegacySnapshot.surface.component, 'rgba(3, 70, 103, 0.68)');
assert.deepEqual(layoutResolvedAgainstLegacySnapshot.chart.bar.gradientStops, ['#7CF4FF', '#1687DE']);

const explicitSnapshotStillWins = resolveDashboardRenderTokens({
  themeId: 'modern-business',
  themeSnapshot: {
    id: 'soft-signal',
    mode: 'light',
    version: 1,
    chart: { palette: ['#123456'], axis: '#111111', grid: '#222222' },
  },
});
assert.equal(explicitSnapshotStillWins.id, 'soft-signal', '非布局升级场景仍应保留发布快照稳定性');

const wrappedCommandSnapshot = resolveDashboardRenderTokens({
  themeSnapshot: {
    tokens: {
      ...canonical.resolveDashboardThemeSnapshot({ themeId: 'commerce-command-dark' }),
    },
  },
});
assert.equal(
  wrappedCommandSnapshot.id,
  'commerce-command-dark',
  '兼容入口必须从包裹主题快照推断大屏布局，不能回退成业务主题',
);

const source = {
  canvasStyle: {
    width: 1920,
    height: 1080,
    scale: 100,
    grid: 10,
    backgroundColor: '#ff00ff',
    backgroundImage: 'legacy-image',
  },
  pages: [{ id: 'page-1', name: '首页', order: 0 }],
  currentPageId: 'page-1',
  filters: [{ id: 'dashboard-filter', field: 'region' }],
  interactions: [{ source: 'chart-1', target: 'chart-2' }],
  drilldowns: [{ componentId: 'chart-1', field: 'city' }],
  components: [{
    id: 'chart-1',
    x: 3,
    y: 4,
    sizeX: 8,
    sizeY: 6,
    pageId: 'page-1',
    style: {
      width: 800,
      height: 600,
      rotate: 0,
      opacity: 1,
      borderRadius: 0,
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: '#ff00ff',
      backgroundColor: '#00ffff',
      backgroundImage: null,
      boxShadow: 'none',
      fontSize: 14,
      color: '#111111',
      fontWeight: '400',
      textAlign: 'left',
    },
    viewConfig: {
      datasetId: 'dataset-1',
      chartType: 'bar',
      title: '销售额',
      xField: ['month'],
      yFields: [{ field: 'sales', aggregation: 'SUM', color: '#ff00ff' }],
      filters: [{ field: 'year', operator: 'eq', value: 2026 }],
      customStyle: { palette: ['#ff00ff'], untouchedBusinessKey: 'keep' },
      clickLinkage: {
        enabled: true,
        sourceField: 'month',
        mode: 'single',
        targets: [{ componentId: 'chart-2', targetField: 'month' }],
      },
    },
  }],
};
const original = structuredClone(source);
const themed = applyDashboardTheme(source, 'soft-signal');
const theme = getDashboardTheme('soft-signal');

assert.deepEqual(source, original, '主题应用不能修改传入对象');
assert.notEqual(themed, source);
assert.equal(themed.canvasStyle.themeId, 'soft-signal');
assert.equal(themed.canvasStyle.themeVersion, theme.version);
assert.equal(themed.canvasStyle.backgroundColor, theme.canvas.backgroundColor);
assert.deepEqual(themed.components, source.components, '主题切换不能改写组件业务或视觉覆盖');

assert.equal(themed.components[0].id, original.components[0].id);
assert.deepEqual(
  [themed.components[0].x, themed.components[0].y, themed.components[0].sizeX, themed.components[0].sizeY, themed.components[0].pageId],
  [original.components[0].x, original.components[0].y, original.components[0].sizeX, original.components[0].sizeY, original.components[0].pageId],
);
assert.equal(themed.components[0].viewConfig.datasetId, 'dataset-1');
assert.deepEqual(themed.components[0].viewConfig.xField, ['month']);
assert.deepEqual(themed.components[0].viewConfig.yFields.map(({ color, ...measure }) => measure), [{ field: 'sales', aggregation: 'SUM' }]);
assert.deepEqual(themed.components[0].viewConfig.filters, original.components[0].viewConfig.filters);
assert.deepEqual(themed.components[0].viewConfig.clickLinkage, original.components[0].viewConfig.clickLinkage);
assert.deepEqual(themed.filters, original.filters);
assert.deepEqual(themed.interactions, original.interactions);
assert.deepEqual(themed.drilldowns, original.drilldowns);
assert.equal(themed.components[0].viewConfig.customStyle.untouchedBusinessKey, 'keep');

const migratedOnce = migrateLegacyDashboardVisuals({
  ...source,
  canvasStyle: { ...source.canvasStyle, themeId: 'modern-business', themeVersion: 1 },
});
assert.deepEqual(migrateLegacyDashboardVisuals(migratedOnce), migratedOnce, 'legacy migration must be idempotent');

console.log('dashboardThemes tests passed');
