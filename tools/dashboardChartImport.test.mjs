import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { reactive, ref } from 'vue';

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

const interactionFormatter = () => 'preserved formatter';
const interactionDate = new Date('2026-07-25T00:00:00.000Z');
const dashboardAssetRef = ref({
  chartSpec: reactive({
    ...legacyAsset.chartSpec,
    visual: reactive({
      ...legacyAsset.chartSpec.visual,
      label: reactive({ visible: true, position: 'inside' }),
    }),
    interaction: reactive({
      ...legacyAsset.chartSpec.interaction,
      formatter: interactionFormatter,
      refreshedAt: interactionDate,
    }),
  }),
});
const reactiveInput = dashboardAssetRef.value.chartSpec;
const reactiveNewWriteSpec = syncContract.chartSpecForNewWrite(reactiveInput);
assert.notEqual(reactiveNewWriteSpec, reactiveInput,
  'Dashboard ref 中的真实 Vue reactive ChartSpec 必须被复制而不是原样复用');
assert.notEqual(reactiveNewWriteSpec.visual, reactiveInput.visual,
  'nested Vue reactive visual 必须通过可枚举属性递归复制');
assert.notEqual(reactiveNewWriteSpec.visual.label, reactiveInput.visual.label,
  'nested Vue reactive label 必须通过可枚举属性递归复制');
assert.equal(reactiveNewWriteSpec.interaction.formatter, interactionFormatter,
  'ChartSpec 合同外的函数值必须确定性保留引用且不得导致 DataCloneError');
assert.notEqual(reactiveNewWriteSpec.interaction.refreshedAt, interactionDate,
  'Date 必须生成独立值，不能泄漏输入对象引用');
assert.equal(reactiveNewWriteSpec.interaction.refreshedAt.toISOString(), interactionDate.toISOString());
assert.equal(Object.hasOwn(reactiveNewWriteSpec.visual, 'themeRole'), false);
assert.equal(Object.hasOwn(reactiveInput.visual, 'themeRole'), true,
  '清洗 reactive 输入不得修改 Dashboard ref 中的原始资产');
assert.doesNotThrow(() => syncContract.chartSpecForNewWrite(reactiveNewWriteSpec),
  'Analysis/Dashboard 重复 normalize 必须幂等且不得因前一次复制结果崩溃');

const normalizedReactiveVisual = syncContract.chartVisualSpecForNewWrite(reactiveInput.visual);
assert.doesNotThrow(() => syncContract.chartVisualSpecForNewWrite(normalizedReactiveVisual),
  'Analysis visual 重复 normalize 必须支持 reactive nested 值');

const throwingArray = [1];
Object.defineProperty(throwingArray, '1', {
  enumerable: true,
  get() { throw new Error('array accessor failed'); },
});
const throwingObject = { stable: 'kept', values: throwingArray };
Object.defineProperty(throwingObject, 'unreadable', {
  enumerable: true,
  get() { throw new Error('object accessor failed'); },
});
let accessorSafeSpec;
assert.doesNotThrow(() => {
  accessorSafeSpec = syncContract.chartSpecForNewWrite({
    ...legacyAsset.chartSpec,
    interaction: { ...legacyAsset.chartSpec.interaction, external: throwingObject },
  });
}, '合同外对象或数组的 getter 读取失败必须确定性跳过，不能中断 ChartSpec 写入');
assert.equal(accessorSafeSpec.interaction.external.stable, 'kept');
assert.equal(Object.hasOwn(accessorSafeSpec.interaction.external, 'unreadable'), false);
assert.equal(accessorSafeSpec.interaction.external.values?.[0], 1,
  '数组中可读的索引必须保留，不能因另一个索引读取失败而丢弃整个数组');
assert.equal(Object.hasOwn(accessorSafeSpec.interaction.external.values || [], '1'), false);

const trapOutcomes = {};
const throwingVisual = {
  themeRole: 'hero',
  label: { visible: true, position: 'inside' },
};
Object.defineProperty(throwingVisual, 'unreadable', {
  enumerable: true,
  get() { throw new Error('top-level visual getter failed'); },
});
try {
  const clonedVisual = syncContract.chartVisualSpecForNewWrite(throwingVisual);
  trapOutcomes.topLevelGetter = {
    threw: false,
    labelCopied: clonedVisual.label !== throwingVisual.label,
    unreadableSkipped: !Object.hasOwn(clonedVisual, 'unreadable'),
    themeRoleRemoved: !Object.hasOwn(clonedVisual, 'themeRole'),
  };
} catch (error) {
  trapOutcomes.topLevelGetter = { threw: true, message: String(error?.message || error) };
}

const ownKeysTarget = {
  ...legacyAsset.chartSpec,
  visual: { ...legacyAsset.chartSpec.visual, themeRole: 'hero' },
};
const ownKeysProxy = new Proxy(ownKeysTarget, {
  ownKeys() { throw new Error('root ownKeys failed'); },
});
try {
  const clonedOwnKeys = syncContract.chartSpecForNewWrite(ownKeysProxy);
  trapOutcomes.ownKeys = {
    threw: false,
    detached: clonedOwnKeys !== ownKeysProxy,
    inputThemeRole: ownKeysTarget.visual.themeRole,
  };
} catch (error) {
  trapOutcomes.ownKeys = { threw: true, message: String(error?.message || error) };
}

const getPrototypeTarget = {
  ...legacyAsset.chartSpec,
  visual: { ...legacyAsset.chartSpec.visual, themeRole: 'hero' },
};
const getPrototypeProxy = new Proxy(getPrototypeTarget, {
  getPrototypeOf() { throw new Error('root getPrototypeOf failed'); },
});
try {
  const clonedGetPrototype = syncContract.chartSpecForNewWrite(getPrototypeProxy);
  trapOutcomes.getPrototype = {
    threw: false,
    detached: clonedGetPrototype !== getPrototypeProxy,
    inputThemeRole: getPrototypeTarget.visual.themeRole,
  };
} catch (error) {
  trapOutcomes.getPrototype = { threw: true, message: String(error?.message || error) };
}

const sharedCycleNode = { name: 'shared-cycle' };
const cyclicSpec = {
  ...legacyAsset.chartSpec,
  visual: {
    ...legacyAsset.chartSpec.visual,
    themeRole: 'hero',
    primary: sharedCycleNode,
    secondary: sharedCycleNode,
  },
  interaction: { ...legacyAsset.chartSpec.interaction, shared: sharedCycleNode },
  self: null,
};
cyclicSpec.self = cyclicSpec;
cyclicSpec.visual.root = cyclicSpec;
sharedCycleNode.visual = cyclicSpec.visual;
const clonedCycle = syncContract.chartSpecForNewWrite(cyclicSpec);
trapOutcomes.cycles = {
  rootSelf: clonedCycle.self === clonedCycle,
  visualRoot: clonedCycle.visual.root === clonedCycle,
  visualAlias: clonedCycle.visual.primary === clonedCycle.visual.secondary,
  crossAlias: clonedCycle.visual.primary === clonedCycle.interaction.shared,
  nestedCycle: clonedCycle.visual.primary.visual === clonedCycle.visual,
  inputUntouched: cyclicSpec.visual.themeRole === 'hero',
  themeRoleRemoved: !Object.hasOwn(clonedCycle.visual, 'themeRole'),
};

assert.deepEqual(trapOutcomes, {
  topLevelGetter: {
    threw: false,
    labelCopied: true,
    unreadableSkipped: true,
    themeRoleRemoved: true,
  },
  ownKeys: { threw: false, detached: true, inputThemeRole: 'hero' },
  getPrototype: { threw: false, detached: true, inputThemeRole: 'hero' },
  cycles: {
    rootSelf: true,
    visualRoot: true,
    visualAlias: true,
    crossAlias: true,
    nestedCycle: true,
    inputUntouched: true,
    themeRoleRemoved: true,
  },
}, 'ChartSpec clone 必须对顶层 traps 容错、保持纯度，并在同一个 seen 图中保留 cycle/alias');

class ExternalVisualState {
  constructor() {
    this.themeRole = 'hero';
    this.label = { visible: true, position: 'inside' };
  }
}
const statefulVisualSource = new ExternalVisualState();
const statefulVisualSpec = { ...legacyAsset.chartSpec };
let statefulVisualReads = 0;
Object.defineProperty(statefulVisualSpec, 'visual', {
  enumerable: true,
  get() {
    statefulVisualReads += 1;
    if (statefulVisualReads === 1) throw new Error('first visual read rejected');
    return statefulVisualSource;
  },
});
const statefulVisualOutput = syncContract.chartSpecForNewWrite(statefulVisualSpec);
const directDateVisualSource = new Date('2026-07-25T01:02:03.000Z');
const directDateVisualOutput = syncContract.chartVisualSpecForNewWrite(directDateVisualSource);
const directClassVisualSource = new ExternalVisualState();
const directClassVisualOutput = syncContract.chartVisualSpecForNewWrite(directClassVisualSource);
const nestedVisualDate = new Date('2026-07-25T04:05:06.000Z');
const nestedDateVisualOutput = syncContract.chartVisualSpecForNewWrite({
  themeRole: 'hero',
  refreshedAt: nestedVisualDate,
});
const isPlainOutput = (value) => (
  Boolean(value)
  && typeof value === 'object'
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
);
assert.deepEqual({
  stateful: {
    reads: statefulVisualReads,
    outputPlain: isPlainOutput(statefulVisualOutput.visual),
    outputDetached: statefulVisualOutput.visual !== statefulVisualSource,
    inputThemeRole: statefulVisualSource.themeRole,
    outputThemeRoleRemoved: !Object.hasOwn(statefulVisualOutput.visual, 'themeRole'),
  },
  directDate: {
    outputPlain: isPlainOutput(directDateVisualOutput),
    outputIsDate: directDateVisualOutput instanceof Date,
  },
  directClass: {
    outputPlain: isPlainOutput(directClassVisualOutput),
    outputDetached: directClassVisualOutput !== directClassVisualSource,
    labelCopied: directClassVisualOutput.label !== directClassVisualSource.label,
    inputThemeRole: directClassVisualSource.themeRole,
    outputThemeRoleRemoved: !Object.hasOwn(directClassVisualOutput, 'themeRole'),
  },
  nestedDate: {
    outputPlain: isPlainOutput(nestedDateVisualOutput),
    datePreserved: nestedDateVisualOutput.refreshedAt instanceof Date,
    dateDetached: nestedDateVisualOutput.refreshedAt !== nestedVisualDate,
    timestamp: nestedDateVisualOutput.refreshedAt?.toISOString(),
  },
}, {
  stateful: {
    reads: 1,
    outputPlain: true,
    outputDetached: true,
    inputThemeRole: 'hero',
    outputThemeRoleRemoved: true,
  },
  directDate: { outputPlain: true, outputIsDate: false },
  directClass: {
    outputPlain: true,
    outputDetached: true,
    labelCopied: true,
    inputThemeRole: 'hero',
    outputThemeRoleRemoved: true,
  },
  nestedDate: {
    outputPlain: true,
    datePreserved: true,
    dateDetached: true,
    timestamp: '2026-07-25T04:05:06.000Z',
  },
}, 'visual 根属性必须只读一次并输出新的 plain record，嵌套 Date 仍按值复制');

const bubbleSizeSnapshot = syncContract.chartSpecForNewWrite(reactive({
  ...legacyAsset.chartSpec,
  id: 'bubble-size-dashboard-ref',
  chartType: 'bubble',
  measures: [
    { id: '销售额', kind: 'value', field: '销售额', aggregation: 'SUM' },
    { id: '利润率', kind: 'value', field: '利润率', aggregation: 'AVG' },
    { id: '订单量', kind: 'value', field: '订单量', aggregation: 'SUM' },
  ],
  encodings: { x: ['x'], y: ['销售额', '利润率'], size: '订单量' },
}));
assert.equal(bubbleSizeSnapshot.encodings.size, '订单量',
  'Dashboard ref 导入的新写入快照必须保留正式 size encoding');

const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const registrySource = await readFile('apps/admin/src/editor-components/registry.ts', 'utf8');
const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const chartAttrSource = await readFile('apps/admin/src/editor-components/chart/Attr.vue', 'utf8');
const layoutSource = await readFile('apps/shared/dashboardLayout.ts', 'utf8');
const dashboardResolutionSource = await readFile('apps/backend/src/modules/dashboard-resolution/dashboard-resolution.service.ts', 'utf8');
const analysisSource = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');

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
assert.match(editorSource, /bubbleSizeField:\s*spec\.encodings\?\.size/,
  'Dashboard 真实资产导入路径必须把正式 size encoding 投影到兼容 viewConfig');
assert.match(analysisSource, /encodings:\s*\{[\s\S]*\.\.\.migrated\.encodings/,
  'Analysis runtime spec 必须从 migrate 结果扩展 encodings，保留正式 size');
assert.match(portalSource, /encodings:\s*\{\s*\.\.\.existing\.encodings,\s*x:/,
  'Portal 必须从冻结 existing snapshot 扩展 encodings，不能重建并丢失 size');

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
  /mergeRuntimeQueryPlan\(snapshot,\s*rebuilt,\s*isAnalysisChartSource\.value,\s*spec\.chartType\)/,
  '来源绑定图表叠加运行态筛选时必须保留 queryPlanSnapshot 内的分析表排序',
);

assert.doesNotMatch(
  chartComponentSource,
  /sort:\s*runtime\.sort,\s*fingerprint:/,
  '合并 queryPlanSnapshot 时不能无条件用看板运行态排序覆盖分析表排序',
);

assert.match(
  chartComponentSource,
  /orderBy:\s*plan\.orderBy/,
  '看板编辑器数据查询必须把共享 QueryPlan.orderBy 交给查询层',
);

assert.match(
  chartComponentSource,
  /allowExplicitWithoutDimensions:\s*chartType\s*===\s*'table'/,
  '看板编辑器合并无维度表格快照时必须保留 table 的显式 orderBy',
);

assert.match(
  chartComponentSource,
  /chartType:\s*spec\.chartType/,
  '看板编辑器向后端分析查询发送 QueryPlan 时必须携带 chartType，避免 table orderBy 被误清空',
);

assert.doesNotMatch(
  chartComponentSource,
  /\.sort\(\(a:\s*any,\s*b:\s*any\)/,
  '看板编辑器不得在收到 rows 后端侧二次排序',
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
