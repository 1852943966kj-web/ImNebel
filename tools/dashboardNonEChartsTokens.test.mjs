import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sources = {
  chart: await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8'),
  runtimeRenderer: await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8'),
  filter: await readFile('apps/admin/src/editor-components/filter/Component.vue', 'utf8'),
  text: await readFile('apps/admin/src/editor-components/text/Component.vue', 'utf8'),
  group: await readFile('apps/admin/src/editor-components/group/Component.vue', 'utf8'),
  portal: await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
  metric: await readFile('apps/shared/components/MetricCardRenderer.vue', 'utf8'),
  state: await readFile('apps/shared/components/DashboardComponentState.vue', 'utf8'),
  renderer: await readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8'),
  editorComponent: await readFile('apps/admin/src/editor-components/canvas/EditorComponent.vue', 'utf8'),
  preview: await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8'),
  templatePreview: await readFile('apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue', 'utf8'),
};

const matrix = [
  [
    'table',
    sources.chart,
    [
      'surface.plot',
      'surface.tint',
      'text.primary',
      'text.secondary',
      'border.divider',
      'table.headerBackground',
      'table.rowBackground',
      'table.zebraBackground',
      'table.border',
      'state.selectedSurface',
      'focus.ring',
    ],
  ],
  [
    'filter',
    sources.filter,
    [
      'surface.component',
      'text.primary',
      'text.secondary',
      'border.subtle',
      'focus.ring',
      'state.selectedSurface',
      'state.invalidSurface',
    ],
  ],
  [
    'text',
    sources.text,
    ['surface.component', 'text.primary', 'text.secondary', 'focus.ring'],
  ],
  [
    'group',
    sources.group,
    ['surface.component', 'surface.tint', 'text.secondary', 'border.subtle'],
  ],
  [
    'portal',
    sources.portal,
    [
      'canvas.background',
      'surface.component',
      'surface.plot',
      'text.primary',
      'text.secondary',
      'border.subtle',
      'table.headerBackground',
      'table.rowBackground',
      'table.zebraBackground',
      'table.border',
      'state.selectedSurface',
      'focus.ring',
    ],
  ],
];

for (const [name, source, requiredTokens] of matrix) {
  for (const token of requiredTokens) {
    assert.match(source, new RegExp(escapeRegExp(token)), `${name} should consume ${token}`);
  }
  assert.match(
    source,
    /resolveDashboardRenderTokens|getDashboardTheme|dashboardTheme|themeRuntime|DashboardThemeRuntime/,
    `${name} should derive visual values from the shared theme contract`,
  );
}

for (const name of ['chart', 'filter', 'text', 'group', 'portal']) {
  const source = sources[name];
  assert.doesNotMatch(source, /background:\s*#fff\b|backgroundColor:\s*["']#fff["']/, `${name} should not force white inner surfaces`);
}

for (const tokenName of [
  '--chart-table-header-surface',
  '--chart-table-row-surface',
  '--chart-table-zebra-surface',
  '--chart-table-border',
  '--chart-table-text',
  '--chart-table-pagination-surface',
]) {
  assert.match(sources.chart, new RegExp(escapeRegExp(tokenName)), `Admin table must expose ${tokenName}`);
}
assert.match(
  sources.chart,
  /'--chart-table-header-surface':\s*renderTokens\.value\.table\.headerBackground/,
  'Admin table header CSS variable must read renderTokens.table.headerBackground',
);
assert.match(
  sources.chart,
  /'--chart-table-row-surface':\s*renderTokens\.value\.table\.rowBackground/,
  'Admin table row CSS variable must read renderTokens.table.rowBackground',
);
assert.match(
  sources.chart,
  /'--chart-table-zebra-surface':\s*renderTokens\.value\.table\.zebraBackground/,
  'Admin table zebra CSS variable must read renderTokens.table.zebraBackground',
);
assert.match(
  sources.chart,
  /'--chart-table-border':\s*renderTokens\.value\.table\.border/,
  'Admin table border CSS variable must read renderTokens.table.border',
);
assert.match(sources.chart, /RuntimeChartRenderer/);
assert.match(sources.chart, /:table-columns="tableColumns"/);
assert.match(sources.chart, /:table-rows="rawChartData"/);
assert.match(sources.runtimeRenderer, /--runtime-table-header-surface/);
assert.match(sources.runtimeRenderer, /--runtime-table-row-surface/);
assert.match(sources.runtimeRenderer, /--runtime-table-zebra-surface/);
assert.match(sources.runtimeRenderer, /--runtime-table-border/);
assert.match(sources.runtimeRenderer, /theme:\s*DashboardThemeRuntime/);
assert.match(sources.runtimeRenderer, /const tokens = computed\(\(\) => props\.theme\.tokens\)/);
assert.match(sources.runtimeRenderer, /theme:\s*props\.theme/);
assert.match(sources.runtimeRenderer, /tokens\.value\.table\.headerBackground/);
assert.match(sources.runtimeRenderer, /tokens\.value\.table\.rowBackground/);
assert.match(sources.runtimeRenderer, /tokens\.value\.table\.zebraBackground/);
assert.match(sources.runtimeRenderer, /tokens\.value\.table\.border/);
assert.match(sources.runtimeRenderer, /ant-table-thead/);
assert.match(sources.runtimeRenderer, /ant-pagination-item-active/);

for (const tokenName of [
  '--filter-control-height',
  '--filter-control-surface',
  '--filter-control-border',
  '--filter-control-text',
  '--filter-focus-ring',
]) {
  assert.match(sources.filter, new RegExp(escapeRegExp(tokenName)), `Admin filter must expose ${tokenName}`);
}
assert.match(sources.filter, /mode\s*===\s*['"]dark['"]\s*\?\s*['"]36px['"]\s*:\s*['"]38px['"]/);
assert.match(sources.filter, /ant-select-selector/);
assert.match(sources.filter, /ant-picker/);
assert.match(sources.filter, /background:\s*['"]transparent['"]/);
assert.match(sources.filter, /border:\s*['"]0px solid transparent['"]/);
assert.match(sources.filter, /'--filter-control-surface':\s*renderTokens\.value\.surface\.component/);
assert.match(sources.filter, /'--filter-label-text':\s*renderTokens\.value\.text\.primary/);
assert.match(sources.filter, /\.filter-component\s*\{[^}]*background:\s*transparent/s);
assert.match(sources.filter, /\.filter-label\s*\{[^}]*color:\s*var\(--filter-label-text\)/s);

for (const token of ['metric.divider', 'metric.valueColor', 'text.primary', 'state.positive', 'state.warning', 'state.negative']) {
  assert.match(sources.metric, new RegExp(escapeRegExp(token)), `Metric renderer must consume ${token}`);
}
assert.match(sources.metric, /metric-status--positive/);
assert.match(sources.metric, /metric-status--warning/);
assert.match(sources.metric, /metric-status--negative/);
assert.match(sources.metric, /DashboardComponentState[^>]*kind="chart"/);
assert.match(sources.metric, /'--metric-label':\s*props\.tokens\.text\.primary/);
assert.doesNotMatch(sources.metric, /\.metric-item\s*\{[^}]*box-shadow|\.metric-item\s*\{[^}]*border-radius/s, 'Metric strip items must not become nested cards');

for (const runtimeState of ['loading', 'empty', 'invalid-config', 'query-error', 'stale-data']) {
  assert.match(sources.state, new RegExp(runtimeState), `Component state must expose ${runtimeState}`);
}
for (const visibleAction of ['正在加载数据', '暂无数据', '重试', '返回分析表修复']) {
  assert.match(sources.state, new RegExp(visibleAction));
}
assert.match(sources.state, /\.component-state-panel\s*\{[^}]*position:\s*absolute[^}]*inset:\s*0/s);

for (const tokenName of [
  '--portal-table-header-surface',
  '--portal-table-row-surface',
  '--portal-table-zebra-surface',
  '--portal-table-border',
  '--portal-table-text',
  '--portal-table-pagination-surface',
  '--portal-filter-control-height',
  '--portal-filter-control-surface',
  '--portal-filter-control-border',
  '--portal-filter-control-text',
  '--portal-page-active-surface',
  '--portal-page-inactive-surface',
  '--portal-page-active-text',
  '--portal-page-inactive-text',
]) {
  assert.match(sources.portal, new RegExp(escapeRegExp(tokenName)), `Portal must expose ${tokenName}`);
}
assert.match(
  sources.portal,
  /'--portal-table-header-surface':\s*portalRenderTokens\.value\.table\.headerBackground/,
  'Portal table header CSS variable must read dashboardRenderTokens.table.headerBackground',
);
assert.match(
  sources.portal,
  /'--portal-table-row-surface':\s*portalRenderTokens\.value\.table\.rowBackground/,
  'Portal table row CSS variable must read dashboardRenderTokens.table.rowBackground',
);
assert.match(
  sources.portal,
  /'--portal-table-zebra-surface':\s*portalRenderTokens\.value\.table\.zebraBackground/,
  'Portal table zebra CSS variable must read dashboardRenderTokens.table.zebraBackground',
);
assert.match(
  sources.portal,
  /'--portal-table-border':\s*portalRenderTokens\.value\.table\.border/,
  'Portal table border CSS variable must read dashboardRenderTokens.table.border',
);
assert.match(
  sources.portal,
  /const theme = componentTheme\(comp\)[\s\S]*const surface = resolveDashboardComponentSurface\(\{[\s\S]*componentKind: comp\.innerType[\s\S]*backgroundColor: surface\.backgroundColor/,
  'Portal widgets must consume component material and chart tokens from the same theme runtime',
);
assert.match(
  sources.renderer,
  /const surface = resolveDashboardComponentSurface\(\{[\s\S]*componentKind: comp\.innerType[\s\S]*backgroundColor: surface\.backgroundColor/,
  'Dashboard canvas widgets must consume the shared component surface policy',
);
assert.match(
  sources.editorComponent,
  /resolveDashboardComponentSurface\(\{[\s\S]*?componentKind: el\.innerType,[\s\S]*?chartType: resolveDashboardChartType\(\{\s*innerType: el\.innerType,\s*viewConfig: el\.viewConfig\s*\}\)/,
  'Dashboard editor widgets must pass the semantic chart type to the shared surface policy',
);
assert.equal(
  [...sources.renderer.matchAll(/resolveDashboardComponentSurface\(\{[\s\S]*?componentKind: comp\.innerType,[\s\S]*?chartType: resolveDashboardChartType\(\{\s*innerType: comp\.innerType,\s*viewConfig: comp\.viewConfig\s*\}\)/g)].length,
  2,
  'Dashboard canvas fixed and adaptive widgets must both pass the semantic chart type',
);
assert.match(
  sources.portal,
  /resolveDashboardComponentSurface\(\{[\s\S]*?componentKind: comp\.innerType,[\s\S]*?chartType: chartType\(comp\)/,
  'Portal widgets must pass the semantic chart type to the shared surface policy',
);
assert.match(
  sources.portal,
  /function chartType\(comp: EditorComponent\)[\s\S]*?return resolveDashboardChartType\(\{[\s\S]*?innerType: comp\.innerType,[\s\S]*?viewConfig: comp\.viewConfig/,
  'Portal chart semantics must use the shared snapshot/canonical/legacy precedence contract',
);
assert.match(
  sources.portal,
  /<a-modal[\s\S]*class="portal-chart-focus-modal"[\s\S]*:get-container="false"/,
  'Portal focus detail modal must render inside dashboard-view so portal table tokens inherit at runtime',
);
for (const selector of [
  String.raw`\.portal-chart-focus-modal__table\s*\{[^}]*border:\s*1px solid var\(--product-glass-border\)`,
  String.raw`\.portal-chart-focus-modal__table :deep\(\.ant-table-thead > tr > th\)\s*\{[^}]*var\(--product-glass-table-header-background\)`,
  String.raw`\.portal-chart-focus-modal__table :deep\(\.ant-table-tbody > tr > td\)\s*\{[^}]*var\(--product-glass-table-row-background\)`,
  String.raw`\.portal-chart-focus-modal__table :deep\(\.ant-table-tbody > tr\.ant-table-row:hover > td\)\s*\{[^}]*var\(--product-glass-table-row-hover-background\)`,
]) {
  assert.match(sources.portal, new RegExp(selector, 's'), `Portal focus detail table must consume product glass table token: ${selector}`);
}
for (const tokenName of [
  '--product-glass-table-header-background',
  '--product-glass-table-row-background',
  '--product-glass-table-row-hover-background',
  '--product-glass-control-background',
  '--product-glass-border',
  '--product-glass-inner-border',
  '--product-text-primary',
  '--product-text-secondary',
]) {
  assert.match(sources.portal, new RegExp(escapeRegExp(tokenName)), `Portal focus detail table must consume ${tokenName}`);
}
assert.match(sources.portal, /mode\s*===\s*["']dark["']\s*\?\s*["']36px["']\s*:\s*["']38px["']/);
assert.match(sources.portal, /\.filter-component\s*\{[^}]*background:\s*transparent/s);
assert.match(sources.portal, /\.filter-component :deep\([^)]*\)[\s\S]*background:\s*var\(--portal-filter-control-surface\)/);
assert.doesNotMatch(sources.portal, /\.filter-component\s*\{[^}]*background:\s*rgba\(255,\s*255,\s*255/s);
assert.doesNotMatch(sources.portal, /\.page-switcher\s*\{[^}]*background:\s*rgba\(255,\s*255,\s*255/s);

for (const sourceName of ['preview', 'templatePreview']) {
  for (const tokenName of [
    '--dashboard-page-active-surface',
    '--dashboard-page-inactive-surface',
    '--dashboard-page-active-text',
    '--dashboard-page-inactive-text',
  ]) {
    assert.match(sources[sourceName], new RegExp(escapeRegExp(tokenName)), `${sourceName} must expose ${tokenName}`);
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

console.log('dashboard non-echarts token matrix tests passed');
