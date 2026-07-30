import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-runtime-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardRuntime.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardRuntime.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const runtimeModule = await import(pathToFileURL(fileURLToPath(outfile)).href);
const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const adminPreviewSource = await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const adminStoreSource = await readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8');
const adminFilterSource = await readFile('apps/admin/src/editor-components/filter/Component.vue', 'utf8');

assert.match(portalSource, /RuntimeChartRenderer/, 'portal 图表必须通过共享 RuntimeChartRenderer 使用 Chart Runtime 2.0');
assert.doesNotMatch(portalSource, /buildRuntimeChartOption/, 'portal 不得在页面内直接生成 runtime option');
assert.match(portalSource, /ChartDataResult/, 'portal previewData 必须标准化为 ChartDataResult');
assert.match(portalSource, /affectedRuntimeComponentIds/, 'portal 联动必须计算受影响组件');
assert.match(portalSource, /planDashboardRefresh/, 'portal 必须使用共享刷新计划计算局部组件范围');
assert.match(portalSource, /refreshReason/, 'portal 局部数据请求必须携带刷新原因');
assert.match(portalSource, /DashboardRequestCoordinator/, 'portal 必须阻止旧请求覆盖新结果');
assert.match(portalSource, /runAbortable[\s\S]*apiPost<DashboardData>[\s\S]*signal/, 'portal 新的组件级请求必须取消旧的重叠组件请求');
const portalCoordinatedRefresh = portalSource.match(/onRefreshData:\s*async\s*\(revision\)[\s\S]*?\n\s*},\n\s*onRevalidatePermission/)?.[0] || '';
assert.match(portalCoordinatedRefresh, /portalDashboardDataComponentIds\(activeLayoutComponents\.value\)/, 'portal revision sync 数据刷新必须覆盖跨页完整组件集合');
assert.match(portalCoordinatedRefresh, /buildAllPagesRuntimePayload\(componentIds,\s*["']dataRevision["']\)/, 'portal revision sync 数据刷新必须使用逐页求值的看板级运行时载荷');
assert.match(portalCoordinatedRefresh, /buildAllPagesRuntimePayload\([^\n]+\),\s*true,\s*\{/, 'portal revision sync 数据刷新必须原子替换完整 dataRevision 快照');
assert.match(portalSource, /buildDashboardRuntimePayloadForAllPages/, 'Portal 必须复用共享的逐页运行时载荷合并规则');
assert.doesNotMatch(portalSource, /currentPageId:\s*pageScope\s*===\s*["']allPages["']\s*\?\s*undefined/, '跨页刷新不能通过取消 currentPageId 来破坏页隔离');
assert.match(portalSource, /const initialPayload\s*=\s*\{[\s\S]*componentIds:\s*initialComponentIds[\s\S]*refreshReason:\s*["']initialLoad["'][\s\S]*publishRevision:\s*revision\.publishRevision/, 'portal 首屏数据请求必须携带当前页组件范围、initialLoad 原因和发布版本');
assert.match(
  portalSource,
  /handleFilterChange[\s\S]*componentIds[\s\S]*fetchComponentData/,
  'portal 常规筛选与联动必须把受影响 componentIds 传给后端',
);
assert.match(adminStoreSource, /dashboardFilterValueKey/);
assert.match(adminStoreSource, /function setFilterValue\(filter:\s*EditorComponent\s*\|\s*string/);
assert.match(adminFilterSource, /dashboardFilterValueKey/);
assert.match(adminFilterSource, /watch\([\s\S]*?store\.filterValues\[/);
assert.match(portalSource, /dashboardFilterValueKey/);
assert.doesNotMatch(portalSource, /filterValues\[comp\.id\]/);
assert.match(adminPreviewSource, /dashboardFilterValueKey/);
assert.match(adminPreviewSource, /planDashboardRefresh/, '管理端预览必须使用共享刷新计划计算局部组件范围');
assert.match(adminPreviewSource, /refreshReason/, '管理端预览请求必须携带刷新原因');
assert.match(adminPreviewSource, /runAbortable[\s\S]*previewDashboard[\s\S]*signal/, '管理端预览新的组件级请求必须取消旧的重叠组件请求');
assert.match(adminPreviewSource, /onRefreshData:\s*\(ids\)\s*=>\s*refreshPreviewData\(\[\],\s*ids,\s*["']dataRevision["']\)/, '管理端 live sync 局部刷新必须携带 dataRevision 原因');
assert.match(adminPreviewSource, /initialComponentIds[\s\S]*buildRuntimeFilterPayload\(initialComponentIds,\s*["']initialLoad["']\)[\s\S]*runAbortable[\s\S]*previewDashboard/, '管理端初始 preview 必须携带当前页组件范围、initialLoad 原因并支持取消');
assert.match(adminPreviewSource, /beginComponentRequest\(refreshingIds\)/, '管理端局部刷新必须创建组件级请求代际，不能刷新一次就让全局版本递增');
assert.match(adminPreviewSource, /isCurrentForComponents\([^)]*refreshingIds[\s\S]*mergePreviewComponents/, '管理端局部刷新必须按组件代际判断响应是否仍可落地');
assert.match(adminPreviewSource, /currentComponentsFromResponse\([^)]*initialComponentIds/, '管理端初始 preview 慢响应被局部刷新打断时，未受影响组件仍应能落地');
assert.doesNotMatch(adminPreviewSource, /const version = requestCoordinator\.nextVersion\(\);[\s\S]{0,220}setRefreshingComponents\(refreshingIds, version\)/, '管理端局部刷新不能使用全局 nextVersion 作为组件刷新版本');
assert.match(adminPreviewSource, /filterChangesForValueKeys[\s\S]*?currentComponents\.value/);
assert.match(adminPreviewSource, /watch\(currentPageId[\s\S]*?refreshPreviewData\(\[\{\s*kind:\s*["']page["']/);
assert.match(portalSource, /watch\(currentPageId[\s\S]*?handleFilterChange\(\[\{\s*kind:\s*["']page["']/);
assert.match(portalSource, /dashboardFilterRefreshDebounceMs\(currentComponents\.value/, 'portal 必须使用共享筛选防抖策略');
assert.doesNotMatch(portalSource, /CLICK_LINKAGE_BATCH_MS\s*=\s*50/, 'portal 点击联动不能再固定等待 50ms');
assert.match(portalSource, /scheduleFilterChange[\s\S]*handleFilterChange/, 'portal 筛选变更必须通过防抖调度后再刷新');
assert.match(portalSource, /scheduleInteractionRefresh[\s\S]*queueMicrotask[\s\S]*handleFilterChange/, 'portal 点击联动和钻取必须在 microtask 内合并并刷新');
assert.match(portalSource, /beginComponentRequest\(componentIds\)/, 'portal 组件数据请求必须创建组件级请求代际');
assert.match(portalSource, /isCurrentForComponents\([^)]*componentIds/, 'portal 数据响应必须按组件代际判断，不得只依赖全局版本');
assert.match(portalSource, /currentComponentsFromResponse\([^)]*componentIds/, 'portal 初始全量响应被局部刷新打断时必须过滤出仍然有效的组件数据');
assert.doesNotMatch(portalSource, /async function fetchComponentData[\s\S]*?const version = requestCoordinator\.nextVersion\(\);/, 'portal 局部组件刷新不能递增全局请求版本');
assert.match(adminPreviewSource, /dashboardFilterRefreshDebounceMs\([\s\S]*currentComponents\.value/, '管理端预览必须使用共享筛选防抖策略');
assert.doesNotMatch(adminPreviewSource, /CLICK_LINKAGE_BATCH_MS\s*=\s*50/, '管理端预览点击联动不能再固定等待 50ms');
assert.match(adminPreviewSource, /scheduleInteractionRefresh[\s\S]*queueMicrotask[\s\S]*refreshPreviewData/, '管理端预览点击联动必须在 microtask 内合并并刷新');
const {
  affectedRuntimeComponentIds,
  buildDashboardRuntimePayload,
  buildDashboardRuntimePayloadForAllPages,
  chartSelectionChangeComponentIds,
  createDashboardComponentIndex,
  dashboardRuntimeFingerprint,
  dashboardFilterRefreshDebounceMs,
  resolveDashboardComponentId,
  runtimeFiltersForComponent,
  toggleActiveChartSelection,
  DashboardRequestCoordinator,
  planDashboardRefresh,
} = runtimeModule;

assert.equal(
  dashboardFilterRefreshDebounceMs([
    { id: 'text_filter', innerType: 'filter', filterConfig: { filterType: 'input' } },
  ], ['text_filter']),
  250,
  '文本筛选必须等待 250ms，避免每次键入都发请求',
);
assert.equal(
  dashboardFilterRefreshDebounceMs([
    { id: 'select_filter', innerType: 'filter', filterConfig: { filterType: 'select' } },
    { id: 'range_filter', innerType: 'filter', filterConfig: { filterType: 'dateRange' } },
  ], ['select_filter', 'range_filter']),
  120,
  '下拉和范围筛选必须等待 120ms',
);
assert.equal(
  dashboardFilterRefreshDebounceMs([
    { id: 'text_filter', innerType: 'filter', filterConfig: { filterType: 'input' } },
    { id: 'select_filter', innerType: 'filter', filterConfig: { filterType: 'select' } },
  ], ['select_filter', 'text_filter']),
  250,
  '同一批筛选包含文本输入时必须采用较长防抖窗口',
);

const components = [
  {
    id: 'filter_category',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'select',
      field: 'category',
      linkageTargets: ['other_chart'],
      targetMappings: [{ componentId: 'other_chart', field: 'category', status: 'ok' }],
    },
  },
  {
    id: 'filter_region',
    componentCode: 'filter_region_code',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'select',
      field: 'region',
      linkageTargets: ['sales_chart_code'],
      targetMappings: [
        { componentId: 'sales_chart_code', field: 'sales_region', status: 'ok' },
      ],
    },
  },
  {
    id: 'source_chart',
    componentCode: 'source_chart_code',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      datasetId: 'dataset_sales',
      sourceTableName: 'sales',
      xField: ['department'],
      yFields: [{ field: 'amount' }],
      clickLinkage: {
        enabled: true,
        sourceField: 'department',
        targets: [{ componentId: 'sales_chart_code', targetField: 'owner_department' }],
      },
      drilldown: {
        enabled: true,
        levels: [
          { field: 'department', label: '部门' },
          { field: 'owner', label: '负责人' },
        ],
      },
    },
  },
  {
    id: 'sales_chart',
    componentCode: 'sales_chart_code',
    componentId: 'legacy_sales_chart',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      datasetId: 'dataset_target',
      sourceTableName: 'target',
      xField: ['owner'],
      yFields: [{ field: 'sales' }],
      availableFilterFields: ['sales_region', 'owner_department'],
    },
  },
  {
    id: 'other_chart',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      datasetId: 'dataset_other',
      xField: ['category'],
      yFields: [{ field: 'count' }],
    },
  },
  {
    id: 'page_two_chart',
    innerType: 'chart',
    pageId: 'page_2',
    viewConfig: {
      datasetId: 'dataset_sales',
      xField: ['department'],
      yFields: [{ field: 'amount' }],
    },
  },
];

const index = createDashboardComponentIndex(components);
assert.equal(resolveDashboardComponentId(index, 'sales_chart'), 'sales_chart');
assert.equal(resolveDashboardComponentId(index, 'sales_chart_code'), 'sales_chart');
assert.equal(resolveDashboardComponentId(index, 'legacy_sales_chart'), 'sales_chart');
assert.equal(resolveDashboardComponentId(index, 'missing'), '');

const runtimeInput = {
  components,
  currentPageId: 'page_1',
  filterValues: { filter_region_code: '华东', filter_category: '家具' },
  chartSelections: {
    source_chart_code: { field: 'department', value: '电商部' },
  },
  drillStates: {
    source_chart: {
      levelIndex: 1,
      path: [{ field: 'department', label: '部门', value: '电商部', granularity: 'none' }],
    },
  },
};

const previousSelections = {
  source_chart: { field: 'department', value: '电商部' },
};
assert.deepEqual(
  toggleActiveChartSelection(undefined, 'source_chart', 'department', '电商部'),
  { source_chart: { field: 'department', value: '电商部' } },
  '未选中时点击 A 应立即选中 A',
);
assert.deepEqual(
  toggleActiveChartSelection(previousSelections, 'source_chart', 'department', '客服部'),
  { source_chart: { field: 'department', value: '客服部' } },
  '已选 A 后点击同来源 B 应一步替换为 B',
);
const nextSelections = toggleActiveChartSelection(
  previousSelections,
  'other_source_chart',
  'category',
  '美妆',
);
assert.deepEqual(
  nextSelections,
  { other_source_chart: { field: 'category', value: '美妆' } },
  '点击新的图表来源时，只能保留新的活动选中态，避免用户端旧高亮残留',
);
assert.deepEqual(
  chartSelectionChangeComponentIds(previousSelections, nextSelections),
  ['source_chart', 'other_source_chart'],
  '切换选中来源时必须同时刷新旧来源和新来源影响的图表',
);
assert.deepEqual(
  toggleActiveChartSelection(nextSelections, 'other_source_chart', 'category', '美妆'),
  {},
  '再次点击同一数据点应清空选中态，等价于清除筛选',
);
assert.deepEqual(
  toggleActiveChartSelection({ alias_source_chart: { field: 'department', value: 123 } }, 'alias_source_chart', 'department', '123'),
  {},
  '数字和字符串形式的同一维度值应按运行时筛选语义视为同一选中点',
);
assert.deepEqual(
  toggleActiveChartSelection(undefined, 'source_chart', 'department', null),
  { source_chart: { field: 'department', value: null } },
  '空值也是有效点击值，状态机不能把它误判为无选择',
);

const payload = buildDashboardRuntimePayload(runtimeInput);
assert.deepEqual(payload.filters, {
  sales_chart: [{ field: 'sales_region', operator: 'eq', value: '华东' }],
  other_chart: [{ field: 'category', operator: 'eq', value: '家具' }],
});
assert.deepEqual(payload.interactionFilters, {
  sales_chart: [{
    field: 'owner_department',
    operator: 'eq',
    value: '电商部',
    sourceComponentId: 'source_chart',
  }],
});
assert.deepEqual(payload.drillStates, {
  source_chart: {
    levelIndex: 1,
    path: [{ field: 'department', label: '部门', value: '电商部', granularity: 'none' }],
  },
});

assert.deepEqual(runtimeFiltersForComponent(payload, 'sales_chart_code', index), [
  { field: 'sales_region', operator: 'eq', value: '华东' },
  {
    field: 'owner_department',
    operator: 'eq',
    value: '电商部',
    sourceComponentId: 'source_chart',
  },
]);
assert.deepEqual(runtimeFiltersForComponent(payload, 'legacy_sales_chart', index), runtimeFiltersForComponent(payload, 'sales_chart', index));
assert.deepEqual(runtimeFiltersForComponent(payload, 'other_chart', index), [
  { field: 'category', operator: 'eq', value: '家具' },
]);

assert.deepEqual(
  affectedRuntimeComponentIds({ ...runtimeInput, change: { kind: 'filter', componentId: 'filter_region_code' } }),
  ['sales_chart'],
);
assert.deepEqual(
  affectedRuntimeComponentIds({ ...runtimeInput, change: { kind: 'selection', componentId: 'source_chart_code' } }),
  ['sales_chart'],
);
assert.deepEqual(
  affectedRuntimeComponentIds({
    ...runtimeInput,
    filterValues: { ...runtimeInput.filterValues, filter_region_code: undefined },
    change: { kind: 'filter', componentId: 'filter_region_code' },
  }),
  ['sales_chart'],
  '清空筛选值时仍必须刷新此前受影响的目标图表',
);
assert.deepEqual(
  affectedRuntimeComponentIds({
    ...runtimeInput,
    chartSelections: { ...runtimeInput.chartSelections, source_chart_code: undefined },
    change: { kind: 'selection', componentId: 'source_chart_code' },
  }),
  ['sales_chart'],
  '取消图表选中时仍必须刷新此前受影响的目标图表',
);
assert.deepEqual(
  affectedRuntimeComponentIds({ ...runtimeInput, change: { kind: 'drill', componentId: 'source_chart_code' } }),
  ['source_chart'],
);
assert.deepEqual(
  affectedRuntimeComponentIds({ ...runtimeInput, change: { kind: 'page', componentId: 'page_1' } }),
  ['source_chart', 'sales_chart', 'other_chart'],
);
assert.deepEqual(
  planDashboardRefresh({
    components,
    currentPageId: 'page_1',
    filterValues: runtimeInput.filterValues,
    chartSelections: runtimeInput.chartSelections,
    changedFilterIds: [],
    sourceComponentId: 'source_chart_code',
    reason: 'clickLinkage',
  }),
  {
    componentIds: ['sales_chart'],
    reason: 'clickLinkage',
    keepPreviousData: true,
    priority: { sales_chart: 'high' },
  },
  '点击联动应只刷新目标组件，并保留旧数据直到新数据回来',
);
assert.deepEqual(
  planDashboardRefresh({
    components,
    currentPageId: 'page_1',
    filterValues: runtimeInput.filterValues,
    chartSelections: runtimeInput.chartSelections,
    changedFilterIds: ['filter_region_code'],
    reason: 'filterChange',
  }),
  {
    componentIds: ['sales_chart'],
    reason: 'filterChange',
    keepPreviousData: true,
    priority: { sales_chart: 'normal' },
  },
  '筛选变化应只刷新映射目标组件，不应整板重载',
);

const sharedContextComponents = [
  {
    id: 'shared_date_page_one',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: { filterType: 'dateRange', field: 'stat_date', contextKey: 'date' },
  },
  {
    id: 'shared_date_page_two',
    innerType: 'filter',
    pageId: 'page_2',
    filterConfig: { filterType: 'dateRange', field: 'stat_date', contextKey: 'date' },
  },
  {
    id: 'category_page_four',
    innerType: 'filter',
    pageId: 'page_4',
    filterConfig: { filterType: 'select', field: 'category', contextKey: 'category' },
  },
  { id: 'shared_target_page_one', innerType: 'chart', pageId: 'page_1', viewConfig: { xField: ['stat_date'] } },
  { id: 'shared_target_page_two', innerType: 'chart', pageId: 'page_2', viewConfig: { xField: ['stat_date'] } },
  { id: 'shared_target_page_three', innerType: 'chart', pageId: 'page_3', viewConfig: { xField: ['stat_date'] } },
  { id: 'shared_target_page_four', innerType: 'chart', pageId: 'page_4', viewConfig: { xField: ['category'] } },
];
const sharedFilterValues = {
  date: ['2026-07-01', '2026-07-12'],
  category: '家居',
};

assert.deepEqual(
  buildDashboardRuntimePayload({
    components: sharedContextComponents,
    currentPageId: 'page_1',
    filterValues: sharedFilterValues,
  }).filters,
  {
    shared_target_page_one: [{ field: 'stat_date', operator: 'between', value: ['2026-07-01', '2026-07-12'] }],
  },
);
assert.deepEqual(
  buildDashboardRuntimePayload({
    components: sharedContextComponents,
    currentPageId: 'page_2',
    filterValues: sharedFilterValues,
  }).filters,
  {
    shared_target_page_two: [{ field: 'stat_date', operator: 'between', value: ['2026-07-01', '2026-07-12'] }],
  },
);
assert.deepEqual(
  buildDashboardRuntimePayloadForAllPages({
    components: sharedContextComponents,
    currentPageId: 'page_1',
    filterValues: sharedFilterValues,
  }).filters,
  {
    shared_target_page_one: [{ field: 'stat_date', operator: 'between', value: ['2026-07-01', '2026-07-12'] }],
    shared_target_page_two: [{ field: 'stat_date', operator: 'between', value: ['2026-07-01', '2026-07-12'] }],
    shared_target_page_four: [{ field: 'category', operator: 'eq', value: '家居' }],
  },
  '看板级数据刷新必须逐页计算筛选，第一页筛选不能污染其他页面的目标',
);
assert.deepEqual(
  buildDashboardRuntimePayloadForAllPages({
    components: [
      {
        id: 'page_one_source',
        innerType: 'chart',
        pageId: 'page_1',
        viewConfig: {
          datasetId: 'shared_dataset',
          xField: ['department'],
          clickLinkage: {
            enabled: true,
            sourceField: 'department',
            targets: [
              { componentId: 'page_one_target', targetField: 'department' },
              { componentId: 'page_two_target', targetField: 'department' },
            ],
          },
        },
      },
      {
        id: 'page_one_target',
        innerType: 'chart',
        pageId: 'page_1',
        viewConfig: { datasetId: 'shared_dataset', xField: ['department'] },
      },
      {
        id: 'page_two_target',
        innerType: 'chart',
        pageId: 'page_2',
        viewConfig: { datasetId: 'shared_dataset', xField: ['department'] },
      },
    ],
    currentPageId: 'page_1',
    chartSelections: {
      page_one_source: { field: 'department', value: '电商部' },
    },
  }).interactionFilters,
  {
    page_one_target: [{
      field: 'department',
      operator: 'eq',
      value: '电商部',
      sourceComponentId: 'page_one_source',
    }],
  },
  '看板级数据刷新必须保留点击联动的页边界，第一页选中态不能作用到第二页',
);
assert.deepEqual(
  affectedRuntimeComponentIds({
    components: sharedContextComponents,
    currentPageId: 'page_2',
    filterValues: sharedFilterValues,
    change: { kind: 'filter', componentId: 'shared_date_page_two' },
  }),
  ['shared_target_page_two'],
  '共享值不能把刷新范围扩大到其他页面',
);
assert.deepEqual(
  affectedRuntimeComponentIds({
    components: sharedContextComponents,
    currentPageId: 'page_4',
    filterValues: sharedFilterValues,
    change: { kind: 'filter', componentId: 'category_page_four' },
  }),
  ['shared_target_page_four'],
  '品类筛选只刷新商品页目标组件',
);

const reorderedPayload = {
  ...payload,
  filters: {
    other_chart: [...payload.filters.other_chart],
    sales_chart: [...payload.filters.sales_chart],
  },
  interactionFilters: { sales_chart: [...payload.interactionFilters.sales_chart] },
};
assert.equal(dashboardRuntimeFingerprint(payload), dashboardRuntimeFingerprint(reorderedPayload));

const coordinator = new DashboardRequestCoordinator();
let requestCalls = 0;
let resolveSharedRequest;
const sharedTask = () => {
  requestCalls += 1;
  return new Promise((resolve) => {
    resolveSharedRequest = resolve;
  });
};
const firstShared = coordinator.run('same-query', sharedTask);
const secondShared = coordinator.run('same-query', sharedTask);
assert.equal(requestCalls, 1, '相同指纹的在途请求只能执行一次');
assert.deepEqual(coordinator.stats(), {
  pending: 1,
  version: 0,
  reused: 1,
  staleDiscarded: 0,
});
resolveSharedRequest({ rows: [1] });
assert.deepEqual(await firstShared, { rows: [1] });
assert.deepEqual(await secondShared, { rows: [1] });
assert.equal(coordinator.stats().pending, 0);

const oldVersion = coordinator.nextVersion();
const newVersion = coordinator.nextVersion();
assert.equal(coordinator.isCurrent(oldVersion), false, '旧请求版本应在新状态产生后立即过期');
assert.equal(coordinator.isCurrent(newVersion), true);
assert.equal(coordinator.discardStale(oldVersion), true);
assert.equal(coordinator.discardStale(newVersion), false);
assert.equal(coordinator.stats().staleDiscarded, 1);
assert.equal(coordinator.stats().version, newVersion);

let resolveOld;
let resolveNew;
const oldRequest = coordinator.run('old-query', () => new Promise((resolve) => { resolveOld = resolve; }));
const newRequest = coordinator.run('new-query', () => new Promise((resolve) => { resolveNew = resolve; }));
resolveNew('new');
assert.equal(await newRequest, 'new');
assert.equal(coordinator.isCurrent(newVersion), true);
resolveOld('old');
assert.equal(await oldRequest, 'old');
assert.equal(coordinator.isCurrent(oldVersion), false, '后完成的旧响应不得恢复为当前版本');

let oldAbortObserved = false;
let resolveAbortableOld;
let resolveAbortableNew;
const abortableOld = coordinator.runAbortable('old-component-query', ['sales_chart'], (signal) => {
  signal.addEventListener('abort', () => {
    oldAbortObserved = true;
    resolveAbortableOld('aborted');
  });
  return new Promise((resolve) => { resolveAbortableOld = resolve; });
});
const abortableNew = coordinator.runAbortable('new-component-query', ['sales_chart'], (signal) =>
  new Promise((resolve) => {
    assert.equal(signal.aborted, false, '新请求自身不应被立即取消');
    resolveAbortableNew = resolve;
  }),
);
assert.equal(oldAbortObserved, true, '同一组件的新请求必须取消旧请求');
resolveAbortableNew('fresh');
assert.equal(await abortableOld, 'aborted');
assert.equal(await abortableNew, 'fresh');

const scopedCoordinator = new DashboardRequestCoordinator();
const chartAToken = scopedCoordinator.beginComponentRequest(['chart_a']);
let chartAAborted = false;
let resolveChartA;
const chartARequest = scopedCoordinator.runAbortable('chart-a-query', ['chart_a'], (signal) => {
  signal.addEventListener('abort', () => {
    chartAAborted = true;
  });
  return new Promise((resolve) => {
    resolveChartA = resolve;
  });
});
const chartBToken = scopedCoordinator.beginComponentRequest(['chart_b']);
let resolveChartB;
const chartBRequest = scopedCoordinator.runAbortable('chart-b-query', ['chart_b'], (signal) => {
  assert.equal(signal.aborted, false, '非重叠组件的新请求不应取消其他组件请求');
  return new Promise((resolve) => {
    resolveChartB = resolve;
  });
});
assert.equal(chartAAborted, false, '非重叠组件请求必须并发存在，不能互相 abort');
assert.equal(scopedCoordinator.isCurrentForComponents(chartAToken, ['chart_a']), true, 'B 的请求不能让 A 的组件代际过期');
assert.equal(scopedCoordinator.isCurrentForComponents(chartBToken, ['chart_b']), true);
resolveChartA('chart_a_done');
resolveChartB('chart_b_done');
assert.equal(await chartARequest, 'chart_a_done');
assert.equal(await chartBRequest, 'chart_b_done');

const initialToken = scopedCoordinator.beginComponentRequest(['chart_a', 'chart_b']);
const localBToken = scopedCoordinator.beginComponentRequest(['chart_b']);
assert.deepEqual(
  scopedCoordinator.currentComponentIdsForRequest(initialToken, ['chart_a', 'chart_b']),
  ['chart_a'],
  '旧多组件请求清理刷新态时只能清理仍属于该请求的组件',
);
assert.deepEqual(
  scopedCoordinator.currentComponentIdsForRequest(localBToken, ['chart_a', 'chart_b']),
  ['chart_b'],
  '新局部请求只能清理自身当前组件的刷新态',
);
assert.deepEqual(
  scopedCoordinator.currentComponentsFromResponse(initialToken, ['chart_a', 'chart_b']),
  ['chart_a'],
  '初始全量响应被 B 的局部请求打断时，A 仍然可以落地',
);
assert.equal(scopedCoordinator.isCurrentForComponents(initialToken, ['chart_b']), false, 'B 的旧代际必须失效');
assert.equal(scopedCoordinator.isCurrentForComponents(localBToken, ['chart_b']), true);
assert.equal(scopedCoordinator.discardStaleForComponents(initialToken, ['chart_b']), true);

const globalInvalidatedToken = scopedCoordinator.beginComponentRequest(['chart_a']);
scopedCoordinator.nextVersion();
assert.deepEqual(
  scopedCoordinator.currentComponentsFromResponse(globalInvalidatedToken, ['chart_a']),
  [],
  '路由或配置级全局失效后，任何旧组件响应都不能落地',
);

const reloadCoordinator = new DashboardRequestCoordinator();
let reloadFirstSignal;
let resolveReloadFirst;
let resolveReloadSecond;
let reloadFirstCalls = 0;
let reloadSecondCalls = 0;
const reloadFirst = reloadCoordinator.runAbortable('dashboard-initial-same-key', ['chart_a'], (signal) => {
  reloadFirstCalls += 1;
  reloadFirstSignal = signal;
  signal.addEventListener('abort', () => {
    resolveReloadFirst('aborted');
  });
  return new Promise((resolve) => {
    resolveReloadFirst = resolve;
  });
});
reloadCoordinator.nextVersion();
const reloadToken = reloadCoordinator.beginComponentRequest(['chart_a']);
const reloadSecond = reloadCoordinator.runAbortable('dashboard-initial-same-key', ['chart_a'], (signal) => {
  reloadSecondCalls += 1;
  assert.equal(signal.aborted, false, '全局失效后的新请求不能继承旧 AbortSignal');
  return new Promise((resolve) => {
    resolveReloadSecond = resolve;
  });
});
assert.equal(reloadFirstSignal.aborted, true, 'nextVersion 应立即取消旧组件请求');
assert.equal(reloadFirstCalls, 1);
assert.equal(reloadSecondCalls, 1, 'nextVersion 后同 key 重发必须执行新 task，不能复用旧 pending Promise');
assert.notEqual(reloadFirst, reloadSecond, 'nextVersion 后同 key 重发必须返回新的 Promise');
assert.equal(reloadCoordinator.isCurrentForComponents(reloadToken, ['chart_a']), true);
resolveReloadSecond('fresh-after-reload');
assert.equal(await reloadSecond, 'fresh-after-reload');
assert.equal(await reloadFirst, 'aborted');

console.log('dashboardRuntime tests passed');
