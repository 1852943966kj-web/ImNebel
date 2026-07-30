import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-interactions-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardInteractions.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardInteractions.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
const runtimeOutfile = new URL('dashboardRuntime.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardRuntime.ts'],
  outfile: fileURLToPath(runtimeOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildInteractionFilters,
  buildInteractionLinkageRelations,
  nextDrillState,
  drillBreadcrumbItems,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);
const { DashboardRequestCoordinator } = await import(pathToFileURL(fileURLToPath(runtimeOutfile)).href);

const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const portalApiSource = await readFile('apps/portal/src/services/api.ts', 'utf8');
const adminPreviewSource = await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const adminEditorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
assert.match(portalSource, /affectedComponentIds\(changes\)/, 'portal 联动应只刷新 affected component ids');
assert.match(portalSource, /componentIds\.length\s*\?\s*componentIds/, 'portal 不应把局部联动退化为整板刷新');
assert.doesNotMatch(portalSource, /CLICK_LINKAGE_BATCH_MS\s*=\s*50/, 'portal 点击联动不能固定等待 50ms 才请求');
assert.doesNotMatch(adminPreviewSource, /CLICK_LINKAGE_BATCH_MS\s*=\s*50/, '管理端预览点击联动不能固定等待 50ms 才请求');
assert.match(portalSource, /queueMicrotask[\s\S]*handleFilterChange/, 'portal 点击联动应在当前事件循环末尾合并后请求');
assert.match(adminPreviewSource, /queueMicrotask[\s\S]*refreshPreviewData/, '管理端预览点击联动应在当前事件循环末尾合并后请求');
assert.match(adminEditorSource, /scheduleEditorInteractionRefresh/, '看板编辑端也必须有选择/下钻联动刷新调度，不能只更新本地高亮');
assert.match(
  adminEditorSource,
  /JSON\.stringify\(\{\s*selections:\s*store\.chartSelections,\s*drills:\s*store\.drillStates\s*\}\)[\s\S]*scheduleEditorInteractionRefresh/,
  '看板编辑端必须监听 chartSelections/drillStates，并通过同一联动调度刷新受影响目标组件',
);
assert.match(adminEditorSource, /queueMicrotask[\s\S]*refreshEditorData/, '看板编辑端点击联动应在当前事件循环末尾合并后请求');
assert.match(adminPreviewSource, /previewDashboard\([^)]*\{[^}]*signal[^}]*suppressErrorMessage:\s*true/s, '管理端预览主动 abort 的联动请求不得弹全局网络错误');
assert.match(adminEditorSource, /previewDashboard\([^)]*\{[^}]*signal[^}]*suppressErrorMessage:\s*true/s, '看板编辑端主动 abort 的联动请求不得弹全局网络错误');
assert.match(
  portalApiSource,
  /catch\s*\(cause\)\s*{\s*if\s*\(isAbortError\(cause\)\)\s*throw cause;\s*throw createApiError\(\{\s*status:\s*0/s,
  'Portal 服务层必须保留 AbortError 取消语义，不能包装成普通 ApiError(status=0)',
);
const portalDataFetchBody = portalSource.slice(
  portalSource.indexOf('async function fetchComponentData'),
  portalSource.indexOf('function switchToPrevPage'),
);
assert.ok(
  portalDataFetchBody.indexOf('if (isAbortError(e)) return;') >= 0
    && portalDataFetchBody.indexOf('if (isAbortError(e)) return;') < portalDataFetchBody.indexOf('console.error("[PortalDashboard] Data fetch failed:'),
  'Portal 联动数据刷新主动 abort 必须在 console.error 前静默返回',
);

const staleCoordinator = new DashboardRequestCoordinator();
const tokenA = staleCoordinator.beginComponentRequest(['target']);
let resolveA;
const oldAResponse = staleCoordinator.runAbortable('target:A', ['target'], async () => {
  await new Promise((resolve) => { resolveA = resolve; });
  return { code: 500, message: 'old A failed after B', components: [{ id: 'target', rows: [{ value: 'stale-A' }] }] };
});
const tokenB = staleCoordinator.beginComponentRequest(['target']);
const bResponse = await staleCoordinator.runAbortable('target:B', ['target'], async () => ({
  code: 0,
  components: [{ id: 'target', rows: [{ value: 'fresh-B' }] }],
}));
assert.deepEqual(
  staleCoordinator.currentComponentsFromResponse(tokenB, bResponse.components, ['target']),
  [{ id: 'target', rows: [{ value: 'fresh-B' }] }],
  '快 B 成功响应必须仍然是 target 的当前组件响应',
);
resolveA();
const aResponse = await oldAResponse;
const currentComponentsFromOldA = staleCoordinator.currentComponentsFromResponse(tokenA, aResponse.components, ['target']);
const oldAStillCurrent = staleCoordinator.isCurrentForComponents(tokenA, ['target']);
let staleApplicationError = null;
if (currentComponentsFromOldA.length === 0 || !oldAStillCurrent) {
  staleCoordinator.discardStaleForComponents(tokenA, ['target']);
} else if (aResponse.code !== 0) {
  staleApplicationError = new Error(aResponse.message);
}
assert.equal(oldAStillCurrent, false, '旧 A 的组件代际必须在 B 请求开始后失效');
assert.deepEqual(currentComponentsFromOldA, [], '旧 A 返回的 target 组件必须被 currentComponentsFromResponse 过滤掉');
assert.equal(staleApplicationError, null, '旧 A 应用层失败必须在解释 code 前被丢弃，不能覆盖快 B 成功状态');

const components = [
  {
    id: 'source',
    innerType: 'chart',
    pageId: 'page_1',
    label: 'Source chart',
    viewConfig: {
      xField: ['department'],
      clickLinkage: {
        enabled: true,
        sourceField: 'department',
        targets: [{ componentId: 'target', targetField: '归属部门' }],
      },
    },
  },
  {
    id: 'target',
    innerType: 'chart',
    pageId: 'page_1',
    label: 'Target chart',
    viewConfig: { xField: ['owner'], tableFields: ['归属部门'] },
  },
  {
    id: 'bad_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      xField: ['city'],
      clickLinkage: {
        enabled: true,
        sourceField: 'city',
        targets: [
          { componentId: 'missing_target', targetField: 'city' },
          { componentId: 'target', targetField: '' },
        ],
      },
    },
  },
];

const filters = buildInteractionFilters(components, {
  source: { field: 'department', value: '天猫部' },
});

assert.deepEqual(filters, {
  target: [{ field: '归属部门', operator: 'eq', value: '天猫部', sourceComponentId: 'source' }],
});

const nullCategoryFilters = buildInteractionFilters(components, {
  source: { field: 'department', value: null },
});

assert.deepEqual(
  nullCategoryFilters,
  {
    target: [{ field: '归属部门', operator: 'eq', value: null, sourceComponentId: 'source' }],
  },
  '真实空类目是有效图表点击值，必须进入联动筛选；undefined 才代表字段缺失',
);

const autoSourceComponents = [
  {
    id: 'auto_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { datasetId: 'dataset_a', xField: ['department'], clickLinkage: { enabled: true, sourceField: 'department' } },
  },
  {
    id: 'auto_same_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { datasetId: 'dataset_a', xField: ['department'], yFields: ['sales'] },
  },
  {
    id: 'auto_other_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { datasetId: 'dataset_b', xField: ['department'], yFields: ['sales'] },
  },
];

assert.deepEqual(
  buildInteractionFilters(autoSourceComponents, { auto_source: { field: 'department', value: '销售部' } }, 'page_1'),
  { auto_same_source: [{ field: 'department', operator: 'eq', value: '销售部', sourceComponentId: 'auto_source' }] },
  '未显式配置目标时，图表点击联动应只自动影响同来源表图表',
);

const strictAutoSourceComponents = [
  {
    id: 'strict_auto_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_mix',
      xField: ['store_name'],
      clickLinkage: {
        enabled: true,
        sourceField: 'store_name',
        targets: [],
        autoGenerated: true,
        autoDiscovery: { candidates: [{ componentId: 'strict_other_source', status: 'skipped', reason: '不同数据源' }] },
      },
    },
  },
  {
    id: 'strict_other_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', xField: ['store_name'] },
  },
];
assert.deepEqual(
  buildInteractionFilters(strictAutoSourceComponents, { strict_auto_source: { field: 'store_name', value: '三青旗舰店' } }, 'page_1'),
  {},
  '自动发现已生成空目标时，不得回退到按分析表 ID 猜测的旧隐式联动',
);

const implicitAnalysisComponents = [
  {
    id: 'implicit_analysis_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_mix',
      inputNodeId: 'sales_out',
      xField: ['store_name'],
      clickLinkage: { enabled: true, sourceField: 'store_name' },
    },
  },
  {
    id: 'implicit_same_input',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', inputNodeId: 'sales_out', xField: ['store_name'] },
  },
  {
    id: 'implicit_other_input',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', inputNodeId: 'target_out', xField: ['store_name'] },
  },
  {
    id: 'implicit_unknown_input',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', xField: ['store_name'] },
  },
];
assert.deepEqual(
  buildInteractionFilters(implicitAnalysisComponents, { implicit_analysis_source: { field: 'store_name', value: '三青旗舰店' } }, 'page_1'),
  { implicit_same_input: [{ field: 'store_name', operator: 'eq', value: '三青旗舰店', sourceComponentId: 'implicit_analysis_source' }] },
  '旧的空目标兼容路径也必须按 analysis flow input 区分，缺少 input 时不得猜测',
);
assert.deepEqual(
  buildInteractionLinkageRelations(implicitAnalysisComponents, 'page_1')
    .filter((relation) => relation.sourceComponentId === 'implicit_analysis_source')
    .map((relation) => relation.targetComponentId),
  ['implicit_same_input'],
  '联动管理图谱必须与运行时使用相同的 flow input 同源规则',
);

const crossAnalysisExplicitComponents = [
  {
    id: 'cross_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_sales',
      inputNodeId: 'sales_out',
      xField: ['store_name'],
      clickLinkage: {
        enabled: true,
        sourceField: 'store_name',
        targets: [
          { componentId: 'cross_target_missing', targetField: 'shop_name' },
          {
            componentId: 'cross_target_unknown',
            targetComponentId: 'cross_target_unknown',
            targetField: 'shop_name',
            sourceComponentId: 'cross_source',
            sourceAnalysisTableId: 'analysis_sales',
            targetAnalysisTableId: 'analysis_inventory',
            sourceInputNodeId: 'sales_out',
            targetInputNodeId: 'inventory_out',
            compatibilityStatus: 'unknown',
            explicit: true,
          },
          {
            componentId: 'cross_target_complete',
            targetComponentId: 'cross_target_complete',
            targetField: 'shop_name',
            sourceComponentId: 'cross_source',
            sourceAnalysisTableId: 'analysis_sales',
            targetAnalysisTableId: 'analysis_inventory',
            sourceInputNodeId: 'sales_out',
            targetInputNodeId: 'inventory_out',
            compatibilityStatus: 'compatible',
            explicit: true,
          },
        ],
      },
    },
  },
  {
    id: 'cross_target_missing',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_inventory',
      inputNodeId: 'inventory_out',
      xField: ['shop_name'],
      availableFilterFields: ['shop_name'],
    },
  },
  {
    id: 'cross_target_complete',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_inventory',
      inputNodeId: 'inventory_out',
      xField: ['shop_name'],
      availableFilterFields: ['shop_name'],
    },
  },
  {
    id: 'cross_target_unknown',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_inventory',
      inputNodeId: 'inventory_out',
      xField: ['shop_name'],
      availableFilterFields: ['shop_name'],
    },
  },
];

assert.deepEqual(
  buildInteractionFilters(crossAnalysisExplicitComponents, {
    cross_source: { field: 'store_name', value: '三青旗舰店' },
  }, 'page_1'),
  {
    cross_target_complete: [{
      field: 'shop_name',
      operator: 'eq',
      value: '三青旗舰店',
      sourceComponentId: 'cross_source',
    }],
  },
  '跨分析表点击联动必须有完整显式字段映射，缺分析表或输入节点身份时不得下发过滤',
);

assert.deepEqual(
  buildInteractionFilters(components, {
    source: { field: 'department', value: '天猫部' },
  }, 'page_2'),
  {},
);

const chart = {
  id: 'chart1',
  innerType: 'chart',
  pageId: 'page_1',
  viewConfig: {
    xField: ['department'],
    tableFields: ['department', 'owner'],
    drilldown: {
      enabled: true,
      levels: [
        { field: 'department', label: '部门' },
        { field: 'owner', label: '负责人' },
      ],
    },
  },
};

const drilled = nextDrillState(chart, undefined, '天猫部');
assert.deepEqual(drilled, {
  levelIndex: 1,
  path: [{ field: 'department', label: '部门', value: '天猫部', granularity: 'none' }],
});
assert.deepEqual(drillBreadcrumbItems(chart, drilled).map((item) => item.label), ['全部', '天猫部']);

const interactionRelations = buildInteractionLinkageRelations([
  ...components,
  {
    id: 'hidden_filter_source',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      xField: ['store'],
      clickLinkage: {
        enabled: true,
        sourceField: 'store',
        targets: [{ componentId: 'hidden_filter_target', targetField: 'store' }],
      },
    },
  },
  {
    id: 'hidden_filter_target',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { xField: ['owner'], yFields: ['sales'], availableFilterFields: ['store'] },
  },
  chart,
  {
    id: 'broken_drill',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      xField: ['region'],
      drilldown: {
        enabled: true,
        levels: [
          { field: 'region', label: '区域' },
          { field: '', label: '空层级' },
          { field: 'missing_owner', label: '缺失字段' },
        ],
      },
    },
  },
]);
const interactionById = new Map(interactionRelations.map((relation) => [relation.id, relation]));
assert.equal(interactionById.get('click:source:target')?.status, 'ok');
assert.equal(interactionById.get('click:hidden_filter_source:hidden_filter_target')?.status, 'ok');
assert.equal(interactionById.get('click:bad_source:missing_target')?.reason, '目标组件不存在');
assert.equal(interactionById.get('click:bad_source:target')?.reason, '目标字段未配置');
assert.equal(interactionById.get('drill:chart1:department:0')?.status, 'ok');
assert.equal(interactionById.get('drill:chart1:owner:1')?.status, 'ok');
assert.equal(interactionById.get('drill:broken_drill:level_1')?.reason, '下钻字段未配置');
assert.equal(interactionById.get('drill:broken_drill:missing_owner:2')?.reason, '下钻字段不存在');

const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
assert.match(chartComponentSource, /handleRuntimeChartClick/, '编辑器图表应接入运行时图表点击事件');
assert.match(chartComponentSource, /isClickableChartType/, '编辑器图表点击应通过图表类型白名单控制');
assert.match(
  chartComponentSource,
  /isClickableChartType[\s\S]*area[\s\S]*funnel[\s\S]*scatter[\s\S]*bubble[\s\S]*miniTrend/,
  '新增可视化图表类型也应能作为点击联动来源',
);
assert.match(
  chartComponentSource,
  /Object\.prototype\.hasOwnProperty\.call\(row,\s*valueField\)[\s\S]*row\[valueField\][\s\S]*params\?\.name/,
  '编辑端图表点击必须用字段存在性决定是否回退，不能把真实 null 类目替换成可见分类名',
);
assert.doesNotMatch(
  chartComponentSource,
  /row\[valueField\]\s*\?\?\s*params\?\.name/,
  '编辑端图表点击不能用 ?? fallback；null 是有效空类目，不是字段缺失',
);
assert.match(
  portalSource,
  /Object\.prototype\.hasOwnProperty\.call\(row,\s*valueField\)[\s\S]*row\[valueField\][\s\S]*\(params as any\)\?\.name/,
  'Portal 图表点击必须用字段存在性决定是否回退，不能把真实 null 类目替换成可见分类名',
);
assert.doesNotMatch(
  portalSource,
  /row\[valueField\]\s*\?\?\s*\(params as any\)\?\.name/,
  'Portal 图表点击不能用 ?? fallback；null 是有效空类目，不是字段缺失',
);
assert.ok(
  portalDataFetchBody.indexOf('currentComponentsFromResponse') >= 0
    && portalDataFetchBody.indexOf('currentComponentsFromResponse') < portalDataFetchBody.indexOf('dataRes.code !== 0'),
  'Portal 必须先做组件代际检查，再解释 dataRes.code；旧失败响应不能越过 latest-wins 门禁',
);
assert.ok(
  portalDataFetchBody.indexOf('isCurrentForComponents') >= 0
    && portalDataFetchBody.indexOf('isCurrentForComponents') < portalDataFetchBody.indexOf('dataRes.code !== 0'),
  'Portal 旧请求 token 失效时必须在 dataRes.code 抛错前静默丢弃',
);
assert.match(
  chartComponentSource,
  /function\s+invalidatePendingChartDataRequest\(/,
  '看板编辑器必须提供“立即使旧请求失效”的代际入口，不能只在 fetchData 开始时递增',
);
const filterWatchBody = chartComponentSource.slice(
  chartComponentSource.indexOf('watch(filterFingerprint'),
  chartComponentSource.indexOf('onMounted('),
);
assert.match(
  filterWatchBody,
  /invalidatePendingChartDataRequest\(['"]filter-change['"]\)/,
  '联动筛选变化必须在 debounce 等待前立即失效旧请求，避免慢 A 覆盖新 B',
);
assert.ok(
  filterWatchBody.indexOf('invalidatePendingChartDataRequest') >= 0
    && filterWatchBody.indexOf('invalidatePendingChartDataRequest') < filterWatchBody.indexOf('setTimeout'),
  '联动筛选变化的旧请求失效必须早于 300ms setTimeout',
);
assert.ok(
  filterWatchBody.indexOf('invalidatePendingChartDataRequest') >= 0
    && filterWatchBody.indexOf('invalidatePendingChartDataRequest') < filterWatchBody.indexOf('if (hasData.value)'),
  '联动筛选变化即使让图表进入无效配置，也必须先失效旧请求',
);
const queryWatchBody = chartComponentSource.slice(
  chartComponentSource.indexOf('watch(queryFingerprint'),
  chartComponentSource.indexOf('// KEY FIX: filter change triggers data re-fetch'),
);
assert.match(
  queryWatchBody,
  /invalidatePendingChartDataRequest\(['"]query-change['"]\)/,
  '图表查询语义变化也必须立即失效旧请求，避免旧配置响应短暂覆盖新配置',
);
assert.ok(
  queryWatchBody.indexOf('invalidatePendingChartDataRequest') >= 0
    && queryWatchBody.indexOf('invalidatePendingChartDataRequest') < queryWatchBody.indexOf('if (hasData.value)'),
  '查询配置变化即使让图表进入无效配置，也必须先失效旧请求',
);

console.log('dashboardInteractions tests passed');
