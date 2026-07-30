import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [
  rendererSource,
  previewSource,
  templatePreviewSource,
  adminChartSource,
  runtimeRendererSource,
  portalSource,
  sharedPresentationSource,
] = await Promise.all([
  readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue', 'utf8'),
  readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8'),
  readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8'),
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
  readFile('apps/shared/components/DashboardCanvasPresentationRenderer.vue', 'utf8'),
]);

assert.match(rendererSource, /DashboardCanvasPresentationRenderer/, '管理端 renderer 必须委托共享画布承载器');
assert.match(sharedPresentationSource, /DashboardReadingGrid/, '共享承载器必须统一提供阅读 Grid');
assert.match(sharedPresentationSource, /resolveAdaptiveDashboardLayout/, '共享承载器必须统一解析自适应投影');
assert.match(
  sharedPresentationSource,
  /props\.layoutMode\s*===\s*['"]adaptive['"]\s*\?\s*['"]adaptive['"]\s*:\s*['"]canvas['"]/,
  '共享承载器必须是 adaptive/canvas 模式归一化的唯一所有者',
);
assert.match(rendererSource, /presentationMode[\s\S]*props\.readonly[\s\S]*dashboard/, '管理端只读画布必须显式传给图表组件 dashboard 展示模式');

assert.match(previewSource, /:layout-mode="previewCanvasRenderMode"/, '管理预览必须按看板布局模式选择只读画布渲染方式');
assert.match(
  previewSource,
  /previewCanvasRenderMode\s*=\s*computed\(\(\)\s*=>\s*['"]canvas['"]\s+as\s+const\)/,
  '管理预览必须保持发布坐标，并通过共享 framing 提供适应与 1:1 两条路径',
);
assert.match(
  previewSource,
  /:framing="previewActualSize\s*\?\s*['"]authored['"]\s*:\s*['"]optimize['"]"/,
  '管理预览必须把全局适应与 1:1 检查交给共享 framing',
);
assert.match(previewSource, /:viewport="previewBodySize"/, '管理预览必须传入真实容器尺寸');
assert.match(templatePreviewSource, /layout-mode="canvas"/, '模板市场必须显式保留固定画布模式');

assert.match(adminChartSource, /RuntimeChartRenderer/, '管理阅读图表必须使用共享 renderer');
assert.match(adminChartSource, /resolveChartLabelVisibility/, '管理端图表桥接必须复用严格 false 标签语义');
assert.match(adminChartSource, /const visible = resolveChartLabelVisibility\(viewConfig\.showLabel\)/);
assert.doesNotMatch(adminChartSource, /Boolean\(viewConfig\.showLabel\)/);
assert.match(runtimeRendererSource, /DataZoomComponent/, '共享 renderer 必须注册系统类目导航器所需的 DataZoomComponent');
assert.doesNotMatch(runtimeRendererSource, /runtime-chart-disclosure/, '共享 renderer 不得保留“显示 n/N”披露层');
assert.match(runtimeRendererSource, /buildChartPresentationResult/, '共享 renderer 必须执行共享 presentation');
assert.match(runtimeRendererSource, /sourceIndexMap/, '共享 renderer 点击必须映射回完整数据');

assert.match(portalSource, /DashboardCanvasPresentationRenderer/, 'Portal 必须复用共享画布/自适应阅读承载器');
assert.match(portalSource, /:layout-mode="portalCanvasLayoutMode"/, 'Portal 必须显式切换共享 adaptive 与 authored 布局路径');
assert.match(portalSource, /:framing="portalCanvasFraming"/, 'Portal authored 路径必须复用共享 framing');
assert.match(portalSource, /:scale-override="portalCanvasScaleOverride"/, 'Portal authored 路径必须提供不缩小字号的 1:1 检查');
assert.match(portalSource, /portal-reading-shell--adaptive/, 'Portal adaptive 外壳必须有明确模式标记');
assert.match(portalSource, /portal-reading-shell--authored/, 'Portal authored 外壳必须有明确模式标记');
assert.match(portalSource, /RuntimeChartRenderer/, 'Portal 必须通过共享 renderer 使用结果型 chart presentation');
assert.match(portalSource, /resolveChartLabelVisibility/, 'Portal 图表桥接必须复用严格 false 标签语义');
assert.match(portalSource, /const visible = resolveChartLabelVisibility\(viewConfig\.showLabel\)/);
assert.doesNotMatch(portalSource, /Boolean\(viewConfig\.showLabel\)/);
assert.doesNotMatch(portalSource, /buildChartPresentationResult|sourceIndexMap/, 'Portal 页面不得直接维护 presentation 和点击映射');
assert.doesNotMatch(portalSource, /resolvePortalPresentationLayout/);
assert.doesNotMatch(portalSource, /resolvePortalWidgetChrome/);
assert.doesNotMatch(portalSource, /const workbenchStyle/);
assert.doesNotMatch(portalSource, /const canvasStyle\s*=\s*computed/);

assert.doesNotMatch(portalSource, /function presentationWidgetStyle/, 'Portal 页面不得复制共享 renderer 的组件定位规则');

console.log('dashboard reading parity tests passed');
