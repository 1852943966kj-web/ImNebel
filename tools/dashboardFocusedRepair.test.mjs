import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const canvasComponentSource = await readFile('apps/admin/src/editor-components/canvas/EditorComponent.vue', 'utf8');
const metricCardComponentSource = await readFile('apps/admin/src/editor-components/metricCard/Component.vue', 'utf8');
const dashboardPreviewSource = await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');

assert.doesNotMatch(
  editorSource,
  /已同步远端看板配置/,
  '管理端自动重载草稿不应提示“已同步远端看板配置”，避免误导为用户端已发布同步',
);
assert.match(
  editorSource,
  /草稿配置已重新加载|草稿已重新加载/,
  '管理端自动重载配置时应使用草稿语义提示',
);

assert.match(
  canvasComponentSource,
  /clampDashboardComponentRect/,
  '画布拖拽和缩放必须通过统一边界钳制函数，不能只限制 x/y 最小值',
);
assert.doesNotMatch(
  canvasComponentSource,
  /overflow:\s*visible/,
  '画布组件自身不应允许内容视觉溢出到画布边界外',
);

assert.doesNotMatch(
  metricCardComponentSource,
  /if\s*\(!vc\?\.datasetId\)\s*return/,
  '指标卡分析表来源不能因为缺少 datasetId 跳过数据加载',
);
assert.match(
  metricCardComponentSource,
  /analysisTableId[\s\S]{0,220}sourceId|sourceId[\s\S]{0,220}analysisTableId/,
  '指标卡应把 analysisTableId 作为可用数据源，避免分析表指标卡一直显示 --',
);
assert.match(
  dashboardPreviewSource,
  /ChartDataResult/,
  '管理预览应把组件查询结果建模为 ChartDataResult',
);
assert.match(
  dashboardPreviewSource,
  /normalizeChartDataResult/,
  '管理预览应先标准化组件结果再注入 previewData',
);

assert.doesNotMatch(
  metricCardComponentSource,
  /createRenderMetrics\(\s*logicalSize\.value\s*,\s*props\.renderScale/,
  '编辑器指标卡内部布局不能二次使用画布缩放比例，否则三端几何不一致',
);
assert.match(
  metricCardComponentSource,
  /createRenderMetrics\(\s*logicalSize\.value\s*,\s*1\s*,/,
  '编辑器指标卡内部布局应按逻辑画布尺寸计算，再由外层画布统一缩放',
);
assert.doesNotMatch(
  portalSource,
  /createRenderMetrics\(\s*componentLogicalSize\(comp\)\s*,\s*scaleVal\.value/,
  'Portal 指标卡内部布局不能二次使用画布缩放比例，否则与编辑器/管理预览不一致',
);

console.log('dashboard focused repair tests passed');
