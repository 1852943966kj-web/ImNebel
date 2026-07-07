import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const chartAttrSource = await readFile('apps/admin/src/editor-components/chart/Attr.vue', 'utf8');

assert.equal(
  editorSource.includes('sourceTableName: cfg.sourceTableName || selectedTable || undefined'),
  false,
  '导入分析表图表时不能把分析表 selectedTable 写成 sourceTableName，否则 Flow v2 中间结果会被错误查询为主来源表',
);

assert.match(
  editorSource,
  /chartInputNodeId:\s*step\.inputNodeId|inputNodeId:\s*step\.inputNodeId/,
  '导入分析表图表时必须把图表节点 inputNodeId 保存到看板 viewConfig',
);

assert.match(
  editorSource,
  /roles\.barMeasures\s*\|\|\s*cfg\.barMeasures|cfg\.barMeasures\s*\|\|\s*roles\.barMeasures/,
  '导入组合图时必须兼容根配置 barMeasures，不能只读取 roles.barMeasures',
);

assert.match(
  editorSource,
  /roles\.lineMeasures\s*\|\|\s*cfg\.lineMeasures|cfg\.lineMeasures\s*\|\|\s*roles\.lineMeasures/,
  '导入组合图时必须兼容根配置 lineMeasures，不能只读取 roles.lineMeasures',
);

assert.match(
  chartComponentSource,
  /inputNodeId:\s*\(vc as any\)\.inputNodeId|chartInputNodeId:\s*\(vc as any\)\.chartInputNodeId/,
  '看板图表查询分析表时必须把保存的 inputNodeId/chartInputNodeId 传给后端',
);

assert.match(
  chartComponentSource,
  /viewConfigFilters|vc\.filters/,
  '看板图表查询时应保留分析表图表自身筛选条件，不能只发送看板筛选器',
);

assert.equal(
  chartAttrSource.includes('vcAny.sourceTableName = detail.selectedTable'),
  false,
  '右侧属性面板重新关联分析表图表时，也不能把 selectedTable 写成 sourceTableName',
);

assert.match(
  chartAttrSource,
  /vcAny\.inputNodeId\s*=\s*step\.inputNodeId|vcAny\.chartInputNodeId\s*=\s*step\.inputNodeId/,
  '右侧属性面板重新关联分析表图表时必须保存该图表节点 inputNodeId',
);

assert.match(
  chartAttrSource,
  /roles\.barMeasures\s*\|\|\s*cfg\.barMeasures|cfg\.barMeasures\s*\|\|\s*roles\.barMeasures/,
  '右侧属性面板关联组合图时必须兼容根配置 barMeasures',
);

assert.match(
  chartAttrSource,
  /roles\.lineMeasures\s*\|\|\s*cfg\.lineMeasures|cfg\.lineMeasures\s*\|\|\s*roles\.lineMeasures/,
  '右侧属性面板关联组合图时必须兼容根配置 lineMeasures',
);

console.log('dashboardChartImport tests passed');
