import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const editorComponent = read('apps/admin/src/editor-components/canvas/EditorComponent.vue');
const chartComponent = read('apps/admin/src/editor-components/chart/Component.vue');
const metricCardComponent = read('apps/admin/src/editor-components/metricCard/Component.vue');
const dashboardEditor = read('apps/admin/src/views/dashboard-center/DashboardEditorView.vue');
const dashboardPreview = read('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue');
const dashboardCanvasRenderer = read('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue');
const portalPreview = read('apps/portal/src/views/portal/PortalDashboardView.vue');
const editorStore = read('apps/admin/src/stores/dashboardEditor.ts');
const runtimeChartRenderer = read('apps/shared/components/RuntimeChartRenderer.vue');

assert.match(
  editorComponent,
  /:render-scale="scale"/,
  '编辑画布必须把当前缩放比例传入图表内容组件',
);
assert.match(
  chartComponent,
  /renderScale\??:\s*number/,
  '图表组件必须接收可见缩放比例',
);
assert.doesNotMatch(
  chartComponent,
  /new ResizeObserver|getBoundingClientRect\(\)|chartResizeObserver/,
  '图表适配层不得与共享 renderer 重复测量同一个 plot',
);
assert.doesNotMatch(
  chartComponent,
  /watch\(\(\) => props\.renderScale[\s\S]*refreshVisibleChartSize/,
  '图表适配层不应在 renderScale 变化时维护第二套测量状态',
);
assert.match(
  runtimeChartRenderer,
  /new ResizeObserver/,
  '共享图表 renderer 必须是 ECharts plot 的唯一尺寸观察者',
);
assert.match(
  runtimeChartRenderer,
  /requestAnimationFrame/,
  '共享图表 renderer 必须按浏览器帧合并尺寸更新',
);
assert.match(
  runtimeChartRenderer,
  /cancelAnimationFrame/,
  '共享图表 renderer 卸载时必须取消待执行尺寸帧',
);
assert.match(
  runtimeChartRenderer,
  /plotResizeGeneration/,
  '共享图表 renderer 必须丢弃旧 plot 或卸载后排队到达的观察回调',
);
assert.match(
  metricCardComponent,
  /if \(resizeFrame[^)]*\) return;[\s\S]*requestAnimationFrame/,
  '指标卡尺寸调度必须确保每帧最多提交一次',
);
assert.match(
  metricCardComponent,
  /cancelAnimationFrame\(resizeFrame\)/,
  '指标卡卸载时必须取消待执行尺寸帧',
);
assert.match(
  metricCardComponent,
  /sizeTrackingActive/,
  '指标卡卸载后必须拒绝旧观察回调重新排帧',
);
assert.match(
  dashboardPreview,
  /framing="optimize"[\s\S]*:viewport="previewBodySize"|:viewport="previewBodySize"[\s\S]*framing="optimize"/,
  '管理预览必须通过共享 optimize framing 和真实 viewport 驱动画布适配',
);
assert.match(
  dashboardCanvasRenderer,
  /renderScale:\s*mode\s*===\s*['"]adaptive['"]\s*\?\s*1\s*:\s*widget\.runtimePresentation\.renderScale/,
  '共享画布渲染器必须使用 widget 提供的稳定逻辑 renderScale',
);
assert.match(
  chartComponent,
  /store\.editMode\s*===\s*['"]edit['"][\s\S]*selectedCondition|selectedCondition[\s\S]*store\.editMode\s*===\s*['"]edit['"]/,
  '联动外围边框只能出现在看板编辑态',
);
assert.match(
  metricCardComponent,
  /store\.editMode\s*===\s*['"]edit['"][\s\S]*hasInteractionFilters|hasInteractionFilters[\s\S]*store\.editMode\s*===\s*['"]edit['"]/,
  '指标卡联动外围边框只能出现在看板编辑态',
);
assert.doesNotMatch(
  portalPreview,
  /portal-chart-linked/,
  '门户真实预览不应显示图表联动外围边框',
);
assert.match(
  portalPreview,
  /function runtimeContainer\(comp:[\s\S]*\.\.\.widget\.runtimeContainer/,
  '门户图表 option 必须使用共享 widget 的逻辑容器尺寸',
);
assert.match(
  portalPreview,
  /createRenderMetrics\(widget\.runtimeContainer,\s*1,\s*window\.devicePixelRatio/,
  '门户指标卡必须用逻辑尺寸计算排版，避免外层画布缩放造成三端布局漂移',
);
assert.match(
  runtimeChartRenderer,
  /createRenderMetrics\(containerSize\.value,\s*geometryContext\.value\.renderScale/,
  '共享图表渲染器必须基于统一逻辑几何上下文生成尺寸指标',
);
assert.match(
  runtimeChartRenderer,
  /buildBaseChartOption\(chartPlotContainer\.value\)/,
  '共享图表基础 option 必须使用唯一观察者生成的可见 plot 尺寸',
);
assert.match(
  runtimeChartRenderer,
  /buildRuntimeChartOption\(\{[\s\S]*categoryWindow:\s*categoryWindowState\.value/,
  '共享 renderer 必须把当前 categoryWindow 重新输入共享 option 构建链',
);
assert.match(
  runtimeChartRenderer,
  /createCategoryWindowFrameScheduler\([\s\S]*requestFrame:[\s\S]*commit:/,
  '共享 renderer 必须消费可执行的逐帧窗口调度器',
);
assert.match(
  runtimeChartRenderer,
  /cancelPendingCategoryWindow\(\)[\s\S]*categoryWindowScheduler\.cancel\(\)/,
  '共享 renderer 卸载时必须通过共享调度器取消待提交的窗口重算帧',
);
assert.match(
  runtimeChartRenderer,
  /watch\(categoryDataSignature,[\s\S]*categoryWindowScheduler\.reset\(\)/,
  '数据类目身份变化时必须清理旧窗口，不能沿用上一份数据的索引范围',
);
assert.match(
  runtimeChartRenderer,
  /__dashboardCartesianLabelLayout:\s*option\.__dashboardCartesianLabelLayout/,
  '运行时调试快照必须暴露共享标签布局证据',
);
assert.match(
  runtimeChartRenderer,
  /logicalWidth:\s*geometryContext\.value\.logicalSize\.width[\s\S]*logicalHeight:\s*geometryContext\.value\.logicalSize\.height/,
  '共享图表阅读策略必须使用统一适配器输出的逻辑 plot 尺寸',
);

assert.match(editorStore, /rememberPreviewSnapshot/, '看板 store 必须保存最近一次成功预览快照');
assert.match(editorStore, /getPreviewSnapshot/, '看板 store 必须支持按看板和组件读取旧数据');
assert.match(
  dashboardEditor,
  /getPreviewSnapshot\(id/,
  '重新进入编辑器时应先复用同一看板的旧预览数据',
);
assert.match(
  dashboardEditor,
  /rememberPreviewSnapshot\(/,
  '编辑器收到新 preview 后应更新短期快照',
);

console.log('dashboard responsive performance regression passed');
