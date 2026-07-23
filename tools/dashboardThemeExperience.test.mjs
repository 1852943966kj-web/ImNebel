import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const drawer = await readFile('apps/admin/src/views/dashboard-center/DashboardThemeDrawer.vue', 'utf8').catch(() => '');
const preview = await readFile('apps/admin/src/views/dashboard-center/DashboardThemePreview.vue', 'utf8').catch(() => '');
const list = await readFile('apps/admin/src/views/dashboard-center/DashboardsView.vue', 'utf8');
const editor = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const managementPreview = await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const portal = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const store = await readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8');

assert.match(list, /主题设置/);
assert.match(editor, /主题设置/);
assert.match(editor, /DashboardThemeDrawer/);
assert.match(drawer, /placement="right"/);
assert.match(drawer, /仪表板样式/);
assert.doesNotMatch(drawer, /v-for="theme in DASHBOARD_THEMES"/, '主题抽屉不能绕过布局过滤直接渲染全部主题');
assert.match(drawer, /DashboardThemePreview/);
assert.match(drawer, /themesForDashboardLayout/);
assert.match(drawer, /layoutMode/);
assert.match(drawer, /availableThemes/);
assert.match(drawer, /主题样式/);
assert.match(drawer, /画布和背景/);
assert.match(drawer, /面板材质/);
assert.match(drawer, /图表主体/);
assert.match(drawer, /指标卡/);
assert.match(drawer, /表格/);
assert.match(drawer, /交互状态/);
assert.match(drawer, /发布预览/);
assert.match(drawer, /将覆盖所有图表的主题样式，不影响数据与布局/);
assert.match(drawer, /tokensPreviewSections/, '主题抽屉应以 token 分区方式展示正式配置项，而不是把设置散落到 customStyle');
assert.match(drawer, /tokenControlSections/, '主题抽屉配置分区必须提供真实可编辑控件');
assert.match(drawer, /applyTokenControl/, '主题抽屉配置控件必须写入类型化视觉覆盖');
assert.match(drawer, /update-visual-overrides/, '主题抽屉应把配置分区变更交回编辑器保存，而不只是展示文案');
assert.match(drawer, /a-select|a-switch|a-input-number/, '主题抽屉配置分区应包含选择、开关或数值控件');
assert.match(editor, /@update-visual-overrides="applyThemeVisualOverrides"/, '看板编辑器应接收主题抽屉的类型化视觉覆盖');
assert.match(editor, /:layout-mode="store\.canvasStyle\.layoutMode/, '编辑器主题抽屉必须按当前布局过滤主题');
assert.match(list, /normalizeDashboardCanvasStyleForLayout/, '列表页必须用共享规则归一化旧看板布局');
assert.match(list, /resolveDashboardLayoutMode/, '列表页不能自行硬编码旧看板布局推断');
assert.match(list, /themedDashboardConfig\.value\s*=\s*\{[\s\S]*canvasStyle:\s*normalizedCanvasStyle/, '列表页保存主题时必须携带规范化后的 layoutMode');
assert.match(preview, /mini-metric/);
assert.match(preview, /mini-bars/);
assert.match(preview, /mini-line/);
assert.match(preview, /mini-axis/);
assert.match(preview, /backgroundImage/, '主题预览必须展示主题背景图，而不只是底色');
assert.match(preview, /preview-panel/, '主题预览必须同时展示主题面板材质');
assert.doesNotMatch(preview, /v-chart|echarts/i);

assert.match(store, /themeTrialSnapshot/);
assert.match(store, /themeSnapshot:\s*DashboardRenderTokens/, '主题试用快照必须保存完整运行时 token');
assert.match(store, /const themeSnapshot = ref<DashboardRenderTokens>/, '编辑器必须持有当前完整主题快照');
assert.match(store, /function beginThemeTrial/);
assert.match(store, /function trialTheme/);
assert.match(store, /applyDashboardTheme/);
assert.match(
  store,
  /applyDashboardTheme\(\{\s*canvasStyle:\s*deepCopy\(canvasStyle\.value\),\s*components:\s*deepCopy\(componentData\.value\),?\s*\}/s,
  '主题试预览传给 structuredClone 前必须移除 Vue 响应式 Proxy',
);
assert.match(store, /function commitThemeTrial/);
assert.match(store, /function cancelThemeTrial/);
assert.match(store, /themeSnapshot\.value = deepCopy\(snapshot\.themeSnapshot\)/, '取消主题试用必须恢复完整运行时 token');
assert.match(store, /componentVisuals/);
assert.match(store, /dashboardVisualOverrides:\s*deepCopy\(component\.viewConfig\?\.dashboardVisualOverrides/, '主题试用快照应保存组件级视觉覆盖，取消时才能完整回滚');
assert.match(store, /barRadius:[\s\S]*component\.viewConfig[\s\S]*barRadius/, '主题试用快照应保存柱体圆角覆盖');
assert.match(store, /dashboardVisualOverrides:\s*deepCopy\(visual\.dashboardVisualOverrides\)/, '取消主题试用应恢复组件级视觉覆盖');
assert.match(store, /barRadius:\s*visual\.barRadius/, '取消主题试用应恢复柱体圆角覆盖');

assert.match(managementPreview, /resolveDashboardRenderTokens/);
assert.match(managementPreview, /themeId/);
assert.match(portal, /resolveDashboardRenderTokens/);
assert.match(portal, /themeId/);

console.log('dashboard theme experience tests passed');
