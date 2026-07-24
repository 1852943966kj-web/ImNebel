import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-chart-import-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const syncOutfile = new URL('dashboard-sync.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-sync.ts'],
  outfile: fileURLToPath(syncOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const syncContract = await import(`${pathToFileURL(fileURLToPath(syncOutfile)).href}?v=${Date.now()}`);

const legacyAsset = {
  id: 'legacy-import-asset',
  title: '旧散点资产',
  chartType: 'scatter',
  sourceRef: {
    kind: 'analysisChart',
    analysisTableId: 'analysis-1',
    analysisStepId: 'chart-1',
    chartAssetId: 'legacy-import-asset',
    sourceRevision: '7',
    sourceFingerprint: 'legacy-fingerprint',
  },
  chartSpec: {
    id: 'legacy-scatter-spec',
    version: 2,
    chartType: 'scatter',
    title: '旧散点资产',
    dataSource: { kind: 'analysis', analysisTableId: 'analysis-1', inputNodeId: 'step-output', datasetId: 'dataset-1' },
    dimensions: [{ id: 'x', field: '投入值', displayName: '投入值' }],
    measures: [{
      id: 'sales', kind: 'value', field: '销售额', aggregation: 'SUM', displayName: '销售额',
      format: { unitSuffix: '元', decimalPlaces: 0 },
    }],
    encodings: { x: ['x'], y: ['sales'] },
    visual: { themeRole: 'hero', label: { visible: true }, series: { sales: { color: '#123456' } } },
    interaction: { brush: true },
  },
  queryPlan: { chartId: 'legacy-scatter-spec', dimensions: [], measures: [], filters: [], requiredFields: [], cacheFields: [], fingerprint: 'query-fingerprint' },
  outputFields: ['投入值', '销售额'],
  displayName: '旧散点资产',
  visualDefaults: { themeRole: 'compact', label: { visible: true } },
  referenceCount: 0,
  fieldsLockedInDashboard: true,
  previewModes: ['analysis', 'dashboard-panel', 'dashboard-hero', 'compact-card'],
};
const untouchedLegacyAsset = structuredClone(legacyAsset);
assert.equal(typeof syncContract.chartSpecForNewWrite, 'function',
  'schema 必须提供整个 ChartSpec 的纯新写入清洗器');
const newWriteSpec = syncContract.chartSpecForNewWrite(legacyAsset.chartSpec);
assert.equal(Object.hasOwn(newWriteSpec.visual, 'themeRole'), false,
  'legacy asset 导入生成的新 ChartSpec 不得保留 visual.themeRole');
assert.deepEqual(newWriteSpec, {
  ...legacyAsset.chartSpec,
  visual: { label: { visible: true }, series: { sales: { color: '#123456' } } },
}, 'whole-spec 清洗只能删除 visual.themeRole，必须保留 id/title/dataSource/encoding/interaction 和其它 visual');
assert.deepEqual(legacyAsset, untouchedLegacyAsset, 'whole-spec 清洗不得修改 legacy asset 输入');

const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const registrySource = await readFile('apps/admin/src/editor-components/registry.ts', 'utf8');
const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const chartAttrSource = await readFile('apps/admin/src/editor-components/chart/Attr.vue', 'utf8');
const layoutSource = await readFile('apps/shared/dashboardLayout.ts', 'utf8');
const dashboardResolutionSource = await readFile('apps/backend/src/modules/dashboard-resolution/dashboard-resolution.service.ts', 'utf8');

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
  /getAnalysisChartAssets/,
  '导入分析表图表必须优先读取分析表图表资产接口，而不是只从编辑器 flowConfig 临时解析图表步骤',
);

assert.match(
  editorSource,
  /sourceRef:\s*\{[\s\S]*kind:\s*['"]analysisChart['"]/,
  '导入组件 viewConfig 必须保存 analysisChart sourceRef，三端才能关联同一个图表资产',
);

assert.match(
  editorSource,
  /chartSpecSnapshot:\s*[^,\n]+/,
  '导入组件 viewConfig 必须保存 chartSpecSnapshot，发布前编辑器预览不能依赖实时分析表定义',
);

assert.match(
  editorSource,
  /queryPlanSnapshot:\s*[^,\n]+/,
  '导入组件 viewConfig 必须保存 queryPlanSnapshot，发布和用户端才能冻结查询语义',
);

assert.doesNotMatch(
  editorSource,
  /themeRole/,
  '导入组件不得从分析资产快照向 dashboardOverrides 或 visual 扩散已退役主题角色',
);
assert.match(
  editorSource,
  /chartVisualSpecForNewWrite/,
  '导入组件必须通过 schema 新写入清洗器生成视觉覆盖',
);
assert.match(
  editorSource,
  /const\s+chartSpecSnapshot\s*=\s*chartSpecForNewWrite\(asset\.chartSpec\)/,
  '导入组件必须在 chartSpec 和 chartSpecSnapshot 持久化前清洗整个 legacy spec',
);

assert.match(
  editorSource,
  /chartAssetId:\s*[^,\n]+/,
  '导入组件 sourceRef 必须包含 chartAssetId，不能只靠 analysisStepId 模糊引用',
);

assert.match(
  editorSource,
  /chartType === "gauge" \|\| chartType === "gaugeFull"[\s\S]*roles\.currentValue[\s\S]*roles\.targetValue/,
  '导入仪表图时必须从 roles.currentValue/targetValue 生成当前值和目标值查询指标',
);

assert.match(
  editorSource,
  /chartType === "metricCard"[\s\S]*normalizeMetricCardConfig[\s\S]*metricItems[\s\S]*yFields\s*=\s*metricItems/,
  '导入指标卡时必须归一化并保存全部 metricItems，同时投影到 yFields 供后端一次查询',
);

assert.match(editorSource, /metricCardLayout:\s*metricCardLayout/, '导入指标卡时必须保留所选布局');
assert.match(editorSource, /metricCardSchemaVersion:\s*metricCardSchemaVersion/, '导入指标卡时必须保留布局版本');

assert.match(
  editorSource,
  /gaugeDisplayMode:\s*cfg\.gaugeDisplayMode\s*\|\|\s*'value'[\s\S]*gaugePercentLabel:\s*cfg\.gaugePercentLabel\s*\|\|\s*'完成率'/,
  '导入仪表图时必须同步显示内容和百分比标签配置',
);

assert.match(
  editorSource,
  /dashboardValueConfigFromAnalysis\(cfg,\s*yFields\)/,
  '导入分析表图表时必须通过共享转换器同步顶层数据标签格式',
);

assert.match(
  editorSource,
  /valuePrefix:\s*y\.valuePrefix|prefix:\s*y\.prefix/,
  '导入指标卡主指标时必须保留指标级前缀',
);

assert.match(
  editorSource,
  /valueSuffix:\s*y\.valueSuffix|suffix:\s*y\.suffix/,
  '导入指标卡主指标时必须保留指标级后缀',
);

assert.match(
  editorSource,
  /const primaryValueFormat = yFields\[0\][\s\S]*valuePrefix:[\s\S]*primaryValueFormat\.valuePrefix/,
  '指标卡顶层格式必须以第一个 metricItem 的格式作为兼容回退',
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

for (const [chartType, registryKey] of [
  ['area', 'chart-area'],
  ['funnel', 'chart-funnel'],
  ['bubble', 'chart-bubble'],
  ['miniTrend', 'chart-miniTrend'],
]) {
  assert.match(registrySource, new RegExp(`['"]${registryKey}['"]`), `组件注册表必须注册 ${registryKey}`);
  assert.match(registrySource, new RegExp(`chartType:\\s*['"]${chartType}['"]`), `组件注册表必须声明 ${chartType} 的 chartType`);
  assert.match(editorSource, new RegExp(`${chartType}:\\s*["']${registryKey}["']`), `分析表图表导入必须映射 ${chartType} 到 ${registryKey}`);
}

assert.match(
  editorSource,
  /axisChartTypes\s*=\s*\[[\s\S]*["']area["'][\s\S]*["']funnel["'][\s\S]*["']scatter["'][\s\S]*["']bubble["'][\s\S]*["']miniTrend["']/,
  '导入分析表图表时必须把面积、漏斗、散点、气泡、迷你趋势纳入维度指标映射路径',
);

assert.match(
  editorSource,
  /chartType === ["']line["'][\s\S]*chartType === ["']area["'][\s\S]*chartType === ["']miniTrend["']/,
  '导入面积图和迷你趋势图时必须像折线图一样保留 lineMeasures',
);

assert.doesNotMatch(
  editorSource,
  /sortField:\s*queryPlan\.sort/,
  '看板编辑器导入分析表图表资产时不能把 queryPlan.sort 写成顶层 viewConfig.sortField',
);

assert.doesNotMatch(
  editorSource,
  /sortDirection:\s*queryPlan\.sort/,
  '看板编辑器导入分析表图表资产时不能把 queryPlan.sort 写成顶层 viewConfig.sortDirection',
);

assert.doesNotMatch(
  editorSource,
  /sortField:\s*canonical\.sortField/,
  '看板编辑器从分析表步骤回退导入时也不能把排序写成看板自有 sortField',
);

assert.match(
  chartComponentSource,
  /inputNodeId:\s*String\(viewConfig\.inputNodeId\s*\|\|\s*viewConfig\.chartInputNodeId/,
  '看板图表必须把保存的 inputNodeId/chartInputNodeId 归一化到 ChartSpec 数据源',
);
assert.match(
  chartComponentSource,
  /queryPlan:\s*runtimeQueryPlan\.value/,
  '分析表查询必须把包含 inputNodeId 的冻结 queryPlanSnapshot 叠加运行态筛选后传给后端',
);

assert.match(
  chartComponentSource,
  /measures:\s*vc\.chartType === 'table' \? \[\] : measures/,
  '看板仪表查询分析表时必须把当前值和目标值 measures 传给后端',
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
  /sourceRef/,
  '右侧属性面板必须识别来源绑定图表的 sourceRef，并按图表资产展示只读来源信息',
);

assert.match(
  chartAttrSource,
  /<a-form-item\s+v-if="!isInherited"\s+label="排序方式">/,
  '来源绑定图表的排序方式必须由分析表查询计划继承，右侧属性面板不能继续开放看板侧排序覆盖',
);

assert.match(
  chartAttrSource,
  /<a-form-item\s+v-if="!isInherited"\s+label="排序依据">/,
  '来源绑定图表的排序依据必须由分析表查询计划继承，右侧属性面板不能继续开放看板侧排序覆盖',
);

assert.doesNotMatch(
  chartAttrSource,
  /vcAny\.sortDirection\s*=\s*cfg\.sortOrder/,
  '右侧属性面板重新关联分析表图表时不能把分析表排序写成看板自有 sortDirection',
);

assert.doesNotMatch(
  chartAttrSource,
  /vcAny\.sortField\s*=\s*rawYFields/,
  '右侧属性面板重新关联分析表图表时不能把分析表排序写成看板自有 sortField',
);

assert.match(
  chartComponentSource,
  /isAnalysisChartSource/,
  '看板图表运行时必须显式识别 analysisChart 来源绑定状态',
);

assert.match(
  chartComponentSource,
  /runtimeSort[\s\S]*isAnalysisChartSource\.value[\s\S]*return undefined/,
  '来源绑定图表不能从 viewConfig.sortField/sortDirection 生成运行态排序',
);

assert.match(
  chartComponentSource,
  /mergeRuntimeQueryPlan\(snapshot,\s*rebuilt,\s*isAnalysisChartSource\.value\)/,
  '来源绑定图表叠加运行态筛选时必须保留 queryPlanSnapshot 内的分析表排序',
);

assert.doesNotMatch(
  chartComponentSource,
  /sort:\s*runtime\.sort,\s*fingerprint:/,
  '合并 queryPlanSnapshot 时不能无条件用看板运行态排序覆盖分析表排序',
);

assert.match(
  dashboardResolutionSource,
  /resolveLockedSnapshotDefinition[\s\S]*lockSourceRevision[\s\S]*chartSpecSnapshot[\s\S]*queryPlanSnapshot/,
  '后端解析必须在锁定快照时保留 chartSpecSnapshot 和 queryPlanSnapshot，而不是重建为最新分析表定义',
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

assert.match(
  layoutSource,
  /export function arrangeImportedComponents/,
  '批量导入图表应使用共享排布函数，便于测试无重叠合同',
);

assert.match(
  editorSource,
  /arrangeImportedComponents/,
  '看板编辑器批量添加图表必须调用共享无重叠排布函数',
);

assert.match(
  editorSource,
  /placeDashboardComponentWithoutOverlap/,
  '单个添加或拖拽图表时也必须查找不覆盖的位置',
);

assert.match(
  editorSource,
  /message\.warning\([^)]*空间不足[\s\S]*未添加/,
  '画布空间不足时应明确提示未添加，而不是覆盖已有组件',
);

await rm(outdir, { recursive: true, force: true });

console.log('dashboardChartImport tests passed');
