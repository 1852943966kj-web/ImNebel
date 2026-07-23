import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [
  rendererSource,
  previewSource,
  templatePreviewSource,
  adminChartSource,
  runtimeRendererSource,
  portalSource,
] = await Promise.all([
  readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8'),
  readFile('apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue', 'utf8'),
  readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8'),
  readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8'),
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
]);

assert.match(rendererSource, /DashboardReadingGrid/, '管理端 renderer 必须使用共享阅读 Grid');
assert.match(rendererSource, /resolveAdaptiveDashboardLayout/, '管理端 renderer 必须使用共享自适应投影');
assert.match(rendererSource, /layoutMode[^\n]*'canvas'[^\n]*'adaptive'|layoutMode[^\n]*"canvas"[^\n]*"adaptive"/);
assert.match(rendererSource, /presentationMode[\s\S]*props\.readonly[\s\S]*dashboard/, '管理端只读画布必须显式传给图表组件 dashboard 展示模式');

assert.match(previewSource, /:layout-mode="previewCanvasRenderMode"/, '管理预览必须按看板布局模式选择只读画布渲染方式');
assert.match(
  previewSource,
  /previewCanvasRenderMode[\s\S]*previewLayoutMode\.value\s*===\s*['"]commandScreen['"][\s\S]*\?\s*['"]canvas['"][\s\S]*:\s*['"]adaptive['"]/,
  '管理预览必须让大屏模式保留固定画布，让常规业务布局进入 adaptive 阅读模式',
);
assert.match(previewSource, /:scale="previewCanvasScale"/, '管理预览必须缩放整张编辑画布以看全局');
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

assert.match(portalSource, /portal-presentation-stage/, 'Portal 必须使用固定发布画布舞台');
assert.match(portalSource, /portal-presentation-canvas/, 'Portal 必须渲染编辑端同源画布');
assert.match(portalSource, /presentationFitScale/, 'Portal 必须缩放整张发布画布以看全局');
assert.doesNotMatch(portalSource, /DashboardReadingGrid/, 'Portal 不应再使用阅读 Grid 重排看板');
assert.doesNotMatch(portalSource, /resolveAdaptiveDashboardLayout/, 'Portal 不应再使用自适应投影改动编辑端布局');
assert.match(portalSource, /class="portal-reading-shell"[^>]*:style="readingShellStyle"/, 'Portal 自适应外壳必须继承发布画布背景');
assert.match(portalSource, /RuntimeChartRenderer/, 'Portal 必须通过共享 renderer 使用结果型 chart presentation');
assert.match(portalSource, /resolveChartLabelVisibility/, 'Portal 图表桥接必须复用严格 false 标签语义');
assert.match(portalSource, /const visible = resolveChartLabelVisibility\(viewConfig\.showLabel\)/);
assert.doesNotMatch(portalSource, /Boolean\(viewConfig\.showLabel\)/);
assert.doesNotMatch(portalSource, /buildChartPresentationResult|sourceIndexMap/, 'Portal 页面不得直接维护 presentation 和点击映射');
assert.doesNotMatch(portalSource, /resolvePortalPresentationLayout/);
assert.doesNotMatch(portalSource, /resolvePortalWidgetChrome/);
assert.doesNotMatch(portalSource, /const workbenchStyle/);
assert.doesNotMatch(portalSource, /const canvasStyle\s*=\s*computed/);

assert.match(
  portalSource,
  /function presentationWidgetStyle[\s\S]*position:\s*['"]absolute['"][\s\S]*left:[\s\S]*top:[\s\S]*width:[\s\S]*height:/,
  'Portal 固定画布组件必须保留编辑端绝对定位语义',
);

console.log('dashboard reading parity tests passed');
