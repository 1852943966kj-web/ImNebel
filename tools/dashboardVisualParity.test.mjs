import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const editorMetric = await readFile('apps/admin/src/editor-components/metricCard/Component.vue', 'utf8');
const editorChart = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const analysisEditor = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const management = await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const managementRenderer = await readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8');
const portal = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const runtimeRenderer = await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8').catch(() => '');
const visualCheck = await readFile('scripts/dashboard_soft_signal_visual_check.mjs', 'utf8');

assert.ok(runtimeRenderer, 'shared RuntimeChartRenderer.vue must exist');
for (const token of [
  'buildRuntimeChartOption',
  'DashboardComponentState',
  'MetricCardRenderer',
  'a-table',
  'v-chart',
  'container',
  'tokens',
]) {
  assert.match(runtimeRenderer, new RegExp(token), `RuntimeChartRenderer must cover ${token}`);
}

for (const [name, source] of [
  ['runtime renderer', runtimeRenderer],
]) {
  assert.match(source, /MetricCardRenderer/, `${name} should render metrics with shared MetricCardRenderer`);
  assert.doesNotMatch(source, /class=\["metric-card"|class="metric-card"/, `${name} should not own copied metric-card DOM`);
  assert.doesNotMatch(source, /\.metric-card\s*\{/, `${name} should not own copied metric-card CSS`);
}
assert.match(editorMetric, /RuntimeChartRenderer/, 'editor metric should use shared RuntimeChartRenderer');
assert.match(editorMetric, /resolveDashboardComponentRenderState/, 'editor metric should use shared orthogonal render state');
assert.doesNotMatch(editorMetric, /<MetricCardRenderer/, 'editor metric should not render MetricCardRenderer directly');
assert.doesNotMatch(editorMetric, /from\s+['"]@shared\/components\/MetricCardRenderer\.vue['"]/, 'editor metric should not import MetricCardRenderer directly');
assert.match(portal, /RuntimeChartRenderer/, 'portal should render charts and metric cards through shared RuntimeChartRenderer');
assert.match(portal, /resolveDashboardComponentRenderState/, 'portal should use shared orthogonal render state');
assert.doesNotMatch(portal, /class=\["metric-card"|class="metric-card"/, 'portal should not own copied metric-card DOM');
assert.doesNotMatch(portal, /\.metric-card\s*\{/, 'portal should not own copied metric-card CSS');

assert.match(editorChart, /runtimeState:\s*chartResult/, 'editor chart should expose ChartDataResult state to the shared state shell');
assert.match(editorMetric, /runtimeState:\s*metricResult/, 'editor metric card should expose ChartDataResult state to the shared state shell');

for (const [name, source] of [
  ['editor chart', editorChart],
  ['analysis editor', analysisEditor],
  ['portal', portal],
]) {
  assert.match(source, /RuntimeChartRenderer/, `${name} should use shared RuntimeChartRenderer`);
  assert.doesNotMatch(source, /<DashboardComponentState[\s\S]*kind=["']chart["']/, `${name} should not own chart state shell DOM`);
  assert.doesNotMatch(source, /buildRuntimeChartOption/, `${name} should not build runtime chart options outside RuntimeChartRenderer`);
  assert.doesNotMatch(source, /buildAxisChartOption/, `${name} should not use legacy split axis option path`);
  assert.doesNotMatch(source, /buildResponsiveGaugeOption/, `${name} should not use legacy split gauge option path`);
}

for (const [name, source] of [
  ['management preview renderer', managementRenderer],
  ['portal', portal],
]) {
  assert.match(source, /deriveDashboardComponentThemeRuntime/, `${name} should derive component material from the page theme runtime`);
  assert.match(source, /dashboardVisualOverrides/, `${name} should apply component visual overrides through whitelist`);
  assert.doesNotMatch(source, /SOFT_CARD_SHADOW|polishedShadow|polishedBorderColor/, `${name} should not force polished shadow fallback`);
  assert.doesNotMatch(source, /background(Color)?:\s*["']#fff["']|background:\s*#fff\b/, `${name} should not force white wrapper backgrounds`);
}
assert.match(managementRenderer, /themeRuntime:\s*DashboardThemeRuntime/, 'management renderer must receive one page theme runtime');
assert.doesNotMatch(managementRenderer, /resolveDashboardRenderTokens/, 'management renderer must not re-resolve wrapper tokens per component');
assert.match(portal, /const portalThemeRuntime = computed/, 'portal must resolve the published page theme once');
assert.match(management, /DashboardCanvasRenderer/, 'management preview should delegate canvas rendering to the shared renderer');

assert.match(
  portal,
  /const detailRes = await apiGet[\s\S]*const revision = revisionIdentityFromDetail[\s\S]*const dataRes = await requestCoordinator\.run/,
  'portal should request data only after detail exposes publishRevision',
);

for (const field of [
  '店铺销售完成率',
  '人员销售完成率',
  '品类销售完成率',
  '人员费比_含短视频',
  '人员费比_不含短视频',
  '实际销售额',
  '销售目标',
]) {
  assert.match(visualCheck, new RegExp(field), `Dashboard 20 visual check should assert ${field}`);
}
assert.match(visualCheck, /assertDashboard20RuntimeEvidence/, 'visual check should validate live ratio and gauge evidence');
assert.match(visualCheck, /collectChartRuntimeSurfaceEvidence/, 'visual check should inspect every chart-like component on each surface');
assert.match(visualCheck, /expectedChartIds/, 'visual check should compare ECharts instances with expected chart component ids');
assert.match(
  portal,
  /publishRevision:\s*revision\.publishRevision/,
  'portal initial data request should include detail publishRevision',
);

console.log('dashboard visual parity tests passed');
