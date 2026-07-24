import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const filterAttrSource = await readFile('apps/admin/src/editor-components/filter/Attr.vue', 'utf8');
const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const runtimeChartRendererSource = await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8');
const analysisEditorSource = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const portalDashboardSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');

assert.match(
  filterAttrSource,
  /scopedFieldOptionsForChart/,
  '筛选器每个图表字段下拉必须按图表真实来源表收敛',
);
assert.match(
  filterAttrSource,
  /filterFieldsForChartSource/,
  '筛选器字段下拉必须复用共享来源解析，允许同来源表隐藏过滤字段',
);
assert.doesNotMatch(
  filterAttrSource,
  /filterFields\.value\s*=\s*\[\.\.\.union\.values\(\)\]/,
  '筛选器字段下拉不应把多个来源表字段合并为无边界并集',
);
assert.match(
  runtimeChartRendererSource,
  /buildRuntimeChartOption/,
  '看板刻度盘仪表应由统一运行时提供进度路径和目标完成百分比',
);
assert.match(
  analysisEditorSource,
  /RuntimeChartRenderer/,
  '分析表刻度盘仪表预览应和看板共用运行时渲染器',
);
assert.match(
  analysisEditorSource,
  /function commitChartConfig\(\)[\s\S]*gaugeDisplayMode:\s*cfg\.gaugeDisplayMode[\s\S]*gaugePercentLabel:\s*cfg\.gaugePercentLabel/,
  '分析表刷新预览写回配置时必须保留仪表显示内容和百分比标签',
);
assert.match(
  analysisEditorSource,
  /function analysisRuntimeFormatValue[\s\S]*resolveUnit\(configuredMeasure\?\.unit, configuredMeasure\?\.unitSuffix\)/,
  '分析表刻度盘仪表刻度应跟随当前值指标单位格式化，例如万元单位',
);
assert.match(
  analysisEditorSource,
  /analysisRuntimeChartSpec[\s\S]*gaugeDisplayMode:\s*cfg\.gaugeDisplayMode[\s\S]*gaugePercentLabel:\s*cfg\.gaugePercentLabel/,
  '分析表仪表详情应返回真实多行文本，不能把换行转义成字面量',
);
assert.match(
  runtimeChartRendererSource,
  /buildBaseChartOption\(chartPlotContainer\.value\)/,
  '看板刻度盘仪表刻度应跟随当前值指标单位格式化',
);
assert.match(
  runtimeChartRendererSource,
  /new ResizeObserver/,
  '看板仪表详情应返回真实多行文本，不能把换行转义成字面量',
);
assert.match(
  analysisEditorSource,
  /target:\s*gaugeTargetId/,
  '分析表仪表应先按显示单位缩放 value，避免刻度回退为原始大数',
);
assert.match(
  chartComponentSource,
  /migrateLegacyChartConfigToSpec/,
  '看板仪表应通过统一 ChartSpec 稳定识别当前值和目标值',
);
assert.doesNotMatch(
  chartComponentSource,
  /chart-diagnostics|diag-item|diag-mode/,
  '看板图表组件不应显示调试诊断标注条',
);
assert.match(
  portalDashboardSource,
  /RuntimeChartRenderer/,
  '门户端仪表盘应复用统一图表运行时渲染器',
);

console.log('dashboard gauge and filter regression tests passed');
