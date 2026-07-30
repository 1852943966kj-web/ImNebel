import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-filter-linkage-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardFilterLinkage.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardFilterLinkage.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const linkageModule = await import(pathToFileURL(fileURLToPath(outfile)).href);
const {
  buildDashboardFilterPayload,
  buildDashboardLinkageGraph,
  dashboardFilterValueKey,
  normalizeFilterConfig,
  normalizeFilterOptionSource,
  resolveFilterTargets,
} = linkageModule;

assert.equal(typeof dashboardFilterValueKey, 'function');
assert.equal(typeof normalizeFilterOptionSource, 'function');

assert.deepEqual(
  normalizeFilterOptionSource({
    field: ' store_name ',
    datasetId: ' dataset-sales ',
    sourceTableName: ' sales ',
    options: [{ label: '不应覆盖字段来源', value: 'ignored' }],
  }),
  {
    mode: 'field',
    sourceType: 'dataset',
    sourceId: 'dataset-sales',
    sourceTableName: 'sales',
    field: 'store_name',
  },
  '旧字段配置必须迁移为显式字段来源，不能因为存在静态 options 就改变来源模式',
);
const sameSourceLegacyMappings = [
  { componentId: 'chart-a', field: 'region', sourceType: 'analysis', sourceId: 'analysis-current' },
  { componentId: 'chart-b', field: 'shop', sourceType: 'analysis', sourceId: 'analysis-current' },
];
const expectedConsensusSource = {
  mode: 'field',
  sourceType: 'analysis',
  sourceId: 'analysis-current',
  field: 'store_name',
};
for (const mappings of [sameSourceLegacyMappings, [...sameSourceLegacyMappings].reverse()]) {
  assert.deepEqual(
    normalizeFilterOptionSource({
      field: 'store_name',
      datasetId: 'stale-dataset-id',
      targetMappings: mappings,
    }),
    expectedConsensusSource,
    '完整同源目标共识必须优先于陈旧顶层 datasetId，且不受目标顺序影响',
  );
}
assert.equal(
  normalizeFilterOptionSource({
    field: 'store_name',
    datasetId: 'stale-dataset-id',
    targetMappings: [
      { componentId: 'chart-a', field: 'region', sourceType: 'analysis', sourceId: 'analysis-a' },
      { componentId: 'chart-b', field: 'shop', sourceType: 'analysis', sourceId: 'analysis-b' },
    ],
  }).sourceId,
  '',
  '跨来源目标不能回退陈旧顶层来源，必须保持待选择状态',
);
assert.deepEqual(
  normalizeFilterOptionSource({
    optionSource: {
      mode: 'field',
      sourceType: 'analysis',
      sourceId: ' analysis-a ',
      sourceTableName: ' orders ',
      analysisStepId: ' chart-store ',
      inputNodeId: ' source-out ',
      field: ' store_name ',
    },
  }),
  {
    mode: 'field',
    sourceType: 'analysis',
    sourceId: 'analysis-a',
    analysisStepId: 'chart-store',
    inputNodeId: 'source-out',
    field: 'store_name',
  },
  '分析节点字段来源的实际口径由 analysisStepId/inputNodeId 决定，不能保留旧的原始 sourceTableName',
);
assert.deepEqual(
  normalizeFilterOptionSource({
    options: [
      { label: ' 华东 ', value: 'east' },
      { value: 0 },
      { value: false },
      { label: '空值', value: null },
      { label: '空白', value: '   ' },
      null,
    ],
  }),
  {
    mode: 'static',
    options: [
      { label: '华东', value: 'east' },
      { label: '0', value: 0 },
      { label: 'false', value: false },
      { label: '空值', value: null },
    ],
  },
  '静态选项必须保留可执行的 0/false/null，并删除没有可读标签的空白值',
);

assert.deepEqual(
  normalizeFilterOptionSource({
    field: 'store_name',
    targetMappings: [
      { componentId: 'chart-a', field: 'store_name', sourceType: 'analysis', sourceId: 'analysis-a', sourceTableName: 'sales' },
      { componentId: 'chart-b', field: 'shop', sourceType: 'analysis', sourceId: 'analysis-a', sourceTableName: 'sales' },
    ],
  }),
  {
    mode: 'field',
    sourceType: 'analysis',
    sourceId: 'analysis-a',
    sourceTableName: 'sales',
    field: 'store_name',
  },
  '旧目标映射只有一个来源共识时可迁移来源，但不能依赖目标顺序',
);
assert.deepEqual(
  normalizeFilterOptionSource({
    field: 'store_name',
    targetMappings: [
      { componentId: 'chart-a', field: 'store_name', sourceType: 'analysis', sourceId: 'analysis-a' },
      { componentId: 'chart-b', field: 'shop', sourceType: 'analysis', sourceId: 'analysis-b' },
    ],
  }),
  {
    mode: 'field',
    sourceType: 'analysis',
    sourceId: '',
    field: 'store_name',
  },
  '旧目标映射存在多个来源时必须保持来源不完整并由发布拒绝，不能猜第一个目标',
);

const charts = [
  {
    id: 'chart_stat_date',
    componentCode: 'code_stat_date',
    innerType: 'chart',
    pageId: 'page_1',
    label: 'Sales trend',
    viewConfig: {
      analysisTableId: 'analysis_a',
      xField: ['stat_date'],
      yFields: [{ field: 'amount' }],
      tableFields: ['stat_date', 'amount', 'shop_name', 'owner_name', 'mapped_by_code'],
    },
  },
  {
    id: 'card_sales_month',
    innerType: 'metricCard',
    pageId: 'page_1',
    label: 'Monthly card',
    viewConfig: {
      analysisTableId: 'analysis_b',
      xField: [],
      yFields: [{ field: 'target' }],
      tableFields: ['sales_month', 'target'],
    },
  },
  {
    id: 'chart_other_page',
    innerType: 'chart',
    pageId: 'page_2',
    viewConfig: { datasetId: 'dataset_c', xField: ['date'], yFields: [{ field: 'cost' }] },
  },
  {
    id: 'text_box',
    innerType: 'text',
    pageId: 'page_1',
    label: 'Text box',
  },
];

const sourceTargetSeparated = normalizeFilterConfig({
  filterType: 'select',
  optionSource: {
    mode: 'field',
    sourceType: 'analysis',
    sourceId: 'analysis_a',
    sourceTableName: 'sales',
    field: 'store_name',
  },
  targetMappings: [
    { componentId: 'chart_stat_date', field: 'shop_name' },
    { componentId: 'card_sales_month', field: 'sales_month' },
  ],
}, charts, 'page_1');

assert.deepEqual(sourceTargetSeparated.optionSource, {
  mode: 'field',
  sourceType: 'analysis',
  sourceId: 'analysis_a',
  sourceTableName: 'sales',
  field: 'store_name',
});
assert.deepEqual(
  normalizeFilterConfig({
    ...sourceTargetSeparated,
    targetMappings: [...sourceTargetSeparated.targetMappings].reverse(),
  }, charts, 'page_1').optionSource,
  sourceTargetSeparated.optionSource,
  'target ordering must not rewrite the field that supplies filter options',
);
assert.deepEqual(
  normalizeFilterConfig({
    ...sourceTargetSeparated,
    targetMappings: sourceTargetSeparated.targetMappings.slice(0, 1),
  }, charts, 'page_1').optionSource,
  sourceTargetSeparated.optionSource,
  'removing a target must not rewrite the field that supplies filter options',
);

const operatorFixtures = [
  { id: 'filter_select', filterType: 'select', value: '旗舰店', operator: 'eq' },
  { id: 'filter_checkbox', filterType: 'checkbox', value: ['旗舰店', '直营网店'], operator: 'in' },
  { id: 'filter_input', filterType: 'input', value: '旗舰', operator: 'contains' },
  { id: 'filter_date', filterType: 'dateRange', value: ['2026-07-01', '2026-07-29'], operator: 'between' },
];
for (const fixture of operatorFixtures) {
  const payload = buildDashboardFilterPayload([{
    id: fixture.id,
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: fixture.filterType,
      optionSource: sourceTargetSeparated.optionSource,
      targetMappings: [{ componentId: 'chart_stat_date', field: 'shop_name' }],
    },
  }], charts, { [fixture.id]: fixture.value }, 'page_1');
  assert.deepEqual(payload.chart_stat_date, [{
    field: 'shop_name',
    operator: fixture.operator,
    value: fixture.value,
  }], `${fixture.filterType} must use ${fixture.operator}`);
}

assert.deepEqual(
  buildDashboardFilterPayload([{
    id: 'filter_checkbox_scalar',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'checkbox',
      optionSource: sourceTargetSeparated.optionSource,
      targetMappings: [{ componentId: 'chart_stat_date', field: 'shop_name' }],
    },
  }], charts, { filter_checkbox_scalar: '旗舰店' }, 'page_1'),
  { chart_stat_date: [{ field: 'shop_name', operator: 'in', value: ['旗舰店'] }] },
  '复选框历史标量值必须规范化为数组',
);
assert.deepEqual(
  buildDashboardFilterPayload([{
    id: 'filter_checkbox_empty',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'checkbox',
      optionSource: sourceTargetSeparated.optionSource,
      targetMappings: [{ componentId: 'chart_stat_date', field: 'shop_name' }],
    },
  }], charts, { filter_checkbox_empty: [] }, 'page_1'),
  {},
  '复选框空数组不得生成筛选条件',
);
assert.deepEqual(
  buildDashboardFilterPayload([{
    id: 'filter_select_null',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'select',
      optionSource: { mode: 'static', options: [{ label: '空值', value: null }] },
      targetMappings: [{ componentId: 'chart_stat_date', field: 'shop_name' }],
    },
  }], charts, { filter_select_null: null }, 'page_1'),
  { chart_stat_date: [{ field: 'shop_name', operator: 'eq', value: null }] },
  '显式选择 NULL 必须生成等值空值条件，不能被当作清空控件',
);
assert.deepEqual(
  buildDashboardFilterPayload([{
    id: 'filter_checkbox_null',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'checkbox',
      optionSource: { mode: 'static', options: [{ label: '空值', value: null }, { label: '旗舰店', value: '旗舰店' }] },
      targetMappings: [{ componentId: 'chart_stat_date', field: 'shop_name' }],
    },
  }], charts, { filter_checkbox_null: [null, '旗舰店'] }, 'page_1'),
  { chart_stat_date: [{ field: 'shop_name', operator: 'in', value: [null, '旗舰店'] }] },
  '复选框必须保留 NULL 与普通值的组合选择',
);
assert.deepEqual(
  buildDashboardFilterPayload([{
    id: 'filter_blank_input',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'input',
      optionSource: sourceTargetSeparated.optionSource,
      targetMappings: [{ componentId: 'chart_stat_date', field: 'shop_name' }],
    },
  }], charts, { filter_blank_input: '   ' }, 'page_1'),
  {},
  '输入值规范化为空后不得生成筛选条件',
);

const explicitlyUnboundFilter = {
  id: 'filter_explicitly_unbound',
  innerType: 'filter',
  pageId: 'page_1',
  filterConfig: {
    filterType: 'select',
    field: 'legacy_region',
    linkageTargets: ['chart_stat_date'],
    fieldMapping: { chart_stat_date: 'legacy_region' },
    targetMappings: [],
  },
};
assert.deepEqual(
  buildDashboardFilterPayload(
    [explicitlyUnboundFilter],
    charts,
    { filter_explicitly_unbound: '华东' },
    'page_1',
  ),
  {},
  'canonical 空 targetMappings 必须表示未绑定目标，不能回退到旧目标或全页图表',
);
assert.deepEqual(
  normalizeFilterConfig(explicitlyUnboundFilter.filterConfig, charts, 'page_1').targetMappings,
  [],
  '删除最后一个 canonical 目标后必须保持空数组',
);
assert.deepEqual(
  buildDashboardFilterPayload([{
    id: 'filter_legacy_without_target_mappings',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: {
      filterType: 'select',
      field: 'legacy_region',
      linkageTargets: ['chart_stat_date'],
      fieldMapping: { chart_stat_date: 'legacy_region' },
    },
  }], charts, { filter_legacy_without_target_mappings: '华东' }, 'page_1'),
  { chart_stat_date: [{ field: 'legacy_region', operator: 'eq', value: '华东' }] },
  '只有缺少 targetMappings 属性的 legacy 配置才允许回退迁移',
);

const filterComponent = {
  id: 'filter_date',
  innerType: 'filter',
  pageId: 'page_1',
  filterConfig: {
    filterType: 'dateRange',
    field: 'date_intent',
    linkageTargets: ['chart_stat_date', 'card_sales_month'],
    fieldMapping: {
      chart_stat_date: 'legacy_stat_date',
      card_sales_month: 'legacy_sales_month',
    },
    targetMappings: [
      { componentId: 'chart_stat_date', field: 'stat_date', sourceType: 'analysis', sourceId: 'analysis_a' },
      { componentId: 'card_sales_month', field: 'sales_month', sourceType: 'analysis', sourceId: 'analysis_b' },
    ],
  },
};

assert.deepEqual(
  buildDashboardFilterPayload([filterComponent], charts, {
    filter_date: ['2026-06-01T08:00:00.000Z', { format: () => '2026-06-30' }],
  }, 'page_1'),
  {
    chart_stat_date: [{ field: 'stat_date', operator: 'between', value: ['2026-06-01', '2026-06-30'] }],
    card_sales_month: [{ field: 'sales_month', operator: 'between', value: ['2026-06-01', '2026-06-30'] }],
  },
);
for (const invalidRange of [
  ['2026-07-01', null],
  ['2026-07-01', ''],
  ['', '2026-07-31'],
  ['not-a-date', '2026-07-31'],
]) {
  assert.deepEqual(
    buildDashboardFilterPayload([filterComponent], charts, { filter_date: invalidRange }, 'page_1'),
    {},
    `不完整或非法日期范围不得生成 between：${JSON.stringify(invalidRange)}`,
  );
}

const crossPageCharts = [
  { id: 'page_one_chart', innerType: 'chart', pageId: 'page_1', viewConfig: { xField: ['stat_date', 'category'] } },
  { id: 'page_two_chart', innerType: 'chart', pageId: 'page_2', viewConfig: { xField: ['stat_date', 'category'] } },
  { id: 'page_three_chart', innerType: 'chart', pageId: 'page_3', viewConfig: { xField: ['stat_date', 'category'] } },
  { id: 'page_four_chart', innerType: 'chart', pageId: 'page_4', viewConfig: { xField: ['stat_date', 'category'] } },
];
const crossPageFilters = [
  {
    id: 'date_filter_page_one',
    innerType: 'filter',
    pageId: 'page_1',
    filterConfig: { filterType: 'dateRange', field: 'stat_date', contextKey: 'date' },
  },
  {
    id: 'date_filter_page_two',
    innerType: 'filter',
    pageId: 'page_2',
    filterConfig: { filterType: 'dateRange', field: 'stat_date', contextKey: 'date' },
  },
  {
    id: 'category_filter_page_four',
    innerType: 'filter',
    pageId: 'page_4',
    filterConfig: { filterType: 'select', field: 'category', contextKey: 'category' },
  },
];
const sharedContextValues = {
  date: ['2026-07-01', '2026-07-12'],
  category: '家居',
};

assert.equal(dashboardFilterValueKey(crossPageFilters[0]), 'date');
assert.equal(dashboardFilterValueKey({ id: 'legacy_filter', innerType: 'filter' }), 'legacy_filter');
assert.deepEqual(
  buildDashboardFilterPayload(crossPageFilters, crossPageCharts, sharedContextValues, 'page_1'),
  {
    page_one_chart: [{ field: 'stat_date', operator: 'between', value: ['2026-07-01', '2026-07-12'] }],
  },
  '第一页只能由第一页可见的共享日期筛选器生成条件',
);
assert.deepEqual(
  buildDashboardFilterPayload(crossPageFilters, crossPageCharts, sharedContextValues, 'page_2'),
  {
    page_two_chart: [{ field: 'stat_date', operator: 'between', value: ['2026-07-01', '2026-07-12'] }],
  },
  '切换到第二页后必须复用同一个 date 上下文值',
);
assert.deepEqual(
  buildDashboardFilterPayload(crossPageFilters, crossPageCharts, sharedContextValues, 'page_3'),
  {},
  '第三页没有可见共享筛选器时不得被其他页筛选器隐式影响',
);
assert.deepEqual(
  buildDashboardFilterPayload(crossPageFilters, crossPageCharts, sharedContextValues, 'page_4'),
  {
    page_four_chart: [{ field: 'category', operator: 'eq', value: '家居' }],
  },
  '品类上下文只能作用于配置它的第四页',
);

const migrated = normalizeFilterConfig({
  filterType: 'select',
  field: 'store',
  linkageTargets: ['chart_stat_date', 'missing_chart'],
  fieldMapping: { chart_stat_date: 'shop_name', missing_chart: 'old_shop' },
}, charts);

assert.deepEqual(migrated.targetMappings, [
  { componentId: 'chart_stat_date', field: 'shop_name', sourceType: 'analysis', sourceId: 'analysis_a', status: 'ok' },
  { componentId: 'missing_chart', field: 'old_shop', status: 'missing' },
]);

assert.equal(resolveFilterTargets({ filterConfig: migrated }, charts, 'page_1').length, 1);

assert.deepEqual(
  buildDashboardFilterPayload([
    {
      id: 'filter_store',
      innerType: 'filter',
      pageId: 'page_1',
      filterConfig: migrated,
    },
  ], charts, { filter_store: 'store A' }, 'page_1'),
  {
    chart_stat_date: [{ field: 'shop_name', operator: 'eq', value: 'store A' }],
  },
);

assert.deepEqual(
  buildDashboardFilterPayload([
    {
      id: 'filter_missing_map',
      innerType: 'filter',
      pageId: 'page_1',
      filterConfig: {
        filterType: 'input',
        field: 'owner',
        linkageTargets: ['chart_stat_date'],
        targetMappings: [{ componentId: 'chart_stat_date', field: '', status: 'ok' }],
      },
    },
  ], charts, { filter_missing_map: 'Alice' }, 'page_1'),
  {},
);

assert.deepEqual(
  buildDashboardFilterPayload([
    {
      id: 'filter_legacy_mapping',
      innerType: 'filter',
      pageId: 'page_1',
      filterConfig: {
        filterType: 'input',
        field: 'owner',
        linkageTargets: ['chart_stat_date'],
        fieldMapping: { chart_stat_date: 'owner_name' },
        targetMappings: [{ componentId: 'chart_stat_date', field: '', status: 'ok' }],
      },
    },
  ], charts, { filter_legacy_mapping: 'Alice' }, 'page_1'),
  {},
  'canonical targetMappings 存在时不得回退 legacy fieldMapping',
);

assert.deepEqual(
  normalizeFilterConfig({
    filterType: 'input',
    field: 'owner',
    linkageTargets: ['chart_stat_date'],
    fieldMapping: { chart_stat_date: 'owner_name' },
    targetMappings: [{ componentId: 'chart_stat_date', field: '', status: 'ok' }],
  }, charts, 'page_1').targetMappings,
  [{
    componentId: 'chart_stat_date',
    field: '',
    sourceType: 'analysis',
    sourceId: 'analysis_a',
    status: 'ok',
  }],
  'canonical 空字段在规范化时必须保持为空，不能被 legacy fieldMapping 恢复',
);

assert.deepEqual(
  buildDashboardFilterPayload([
    {
      id: 'filter_old',
      innerType: 'filter',
      pageId: 'page_1',
      filterConfig: {
        filterType: 'select',
        field: 'fallback_field',
        linkageTargets: ['code_stat_date'],
        fieldMapping: { code_stat_date: 'mapped_by_code' },
      },
    },
  ], charts, { filter_old: 'A' }, 'page_1'),
  {
    chart_stat_date: [{ field: 'mapped_by_code', operator: 'eq', value: 'A' }],
  },
);

const linkageGraph = buildDashboardLinkageGraph([
  ...charts,
  filterComponent,
  {
    id: 'filter_broken',
    innerType: 'filter',
    pageId: 'page_1',
    label: 'Broken filter',
    filterConfig: {
      filterType: 'select',
      field: 'region',
      linkageTargets: ['missing_chart', 'chart_other_page', 'text_box', 'chart_stat_date'],
      targetMappings: [
        { componentId: 'missing_chart', field: 'region', status: 'missing' },
        { componentId: 'chart_other_page', field: 'date' },
        { componentId: 'text_box', field: 'region' },
        { componentId: 'chart_stat_date', field: 'not_a_field' },
      ],
    },
  },
]);

const relationById = new Map(linkageGraph.relations.map((relation) => [relation.id, relation]));
assert.equal(relationById.get('filter:filter_date:chart_stat_date')?.status, 'ok');
assert.equal(relationById.get('filter:filter_date:chart_stat_date')?.targetField, 'stat_date');
assert.equal(relationById.get('filter:filter_broken:missing_chart')?.reason, '目标组件不存在');
assert.equal(relationById.get('filter:filter_broken:chart_other_page')?.reason, '目标组件不在当前页');
assert.equal(relationById.get('filter:filter_broken:text_box')?.reason, '目标类型不支持');
assert.equal(relationById.get('filter:filter_broken:chart_stat_date')?.reason, '目标字段不存在');
assert.equal(linkageGraph.summary.missing, 4);

const mixedAnalysisFields = [
  { code: 'sale_date', name: '销售日期', type: 'date', origin: 'dataset', sourceTable: 'sales' },
  { code: 'amount', name: '销售额', type: 'number', origin: 'dataset', sourceTable: 'sales' },
  { code: 'store_name', name: '店铺名称', type: 'string', origin: 'dataset', sourceTable: 'sales' },
  { code: 'promo_date', name: '活动日期', type: 'date', origin: 'dataset', sourceTable: 'promo' },
  { code: 'discount', name: '优惠金额', type: 'number', origin: 'dataset', sourceTable: 'promo' },
  { code: 'roi', name: 'ROI', type: 'number', origin: 'formula', sourceTable: null },
];

const salesAnalysisChart = {
  id: 'chart_sales_source',
  innerType: 'chart',
  viewConfig: {
    analysisTableId: 'analysis_mix',
    datasetId: 'dataset_mix',
    xField: ['sale_date'],
    yFields: [{ field: 'amount' }],
  },
};
const promoAnalysisChart = {
  id: 'chart_promo_source',
  innerType: 'chart',
  viewConfig: {
    analysisTableId: 'analysis_mix',
    datasetId: 'dataset_mix',
    xField: ['promo_date'],
    yFields: [{ field: 'discount' }],
  },
};
const mixedSourceAnalysisChart = {
  id: 'chart_mixed_source',
  innerType: 'chart',
  viewConfig: {
    analysisTableId: 'analysis_mix',
    datasetId: 'dataset_mix',
    xField: ['sale_date'],
    yFields: [{ field: 'discount' }],
  },
};
const formulaOnlyAnalysisChart = {
  id: 'chart_formula_source',
  innerType: 'metricCard',
  viewConfig: {
    analysisTableId: 'analysis_mix',
    datasetId: 'dataset_mix',
    yFields: [{ field: 'roi' }],
  },
};

const duplicatedFieldAnalysisFields = [
  { code: 'store_name', name: '店铺名称', type: 'string', origin: 'dataset', sourceTable: 'wrong_video_table' },
  { code: 'video_cost', name: '短视频花费', type: 'number', origin: 'dataset', sourceTable: 'wrong_video_table' },
  { code: 'store_name', name: '店铺名称', type: 'string', origin: 'dataset', sourceTable: 'product_sales_table' },
  { code: 'actual_sales', name: '实际销售额', type: 'number', origin: 'computed', sourceTable: null },
  { code: 'main_product', name: '主产品', type: 'string', origin: 'dataset', sourceTable: 'product_sales_table' },
];
const duplicatedFieldFlowConfig = {
  nodes: [
    {
      nodeId: 'source_product_sales',
      nodeType: 'source',
      config: { datasetId: 'dataset_mix', tableName: 'product_sales_table' },
    },
    {
      nodeId: 'computed_sales',
      outputNodeId: 'computed_sales_out',
      nodeType: 'computedField',
      inputNodeId: 'source_product_sales',
      config: { fieldName: 'actual_sales', expression: '`sales_amount`' },
    },
    {
      nodeId: 'chart_store_sales',
      nodeType: 'chart',
      inputNodeId: 'computed_sales_out',
      config: { title: '店铺销售', roles: { dimension: 'store_name' } },
    },
  ],
};
const duplicatedFieldChart = {
  id: 'chart_store_sales',
  innerType: 'chart',
  viewConfig: {
    analysisTableId: 'analysis_mix',
    datasetId: 'dataset_mix',
    inputNodeId: 'computed_sales_out',
    chartInputNodeId: 'computed_sales_out',
    xField: ['store_name'],
    yFields: [{ field: 'actual_sales' }],
  },
};

assert.equal(typeof linkageModule.resolveChartSourceScope, 'function');
assert.equal(typeof linkageModule.filterFieldsForChartSource, 'function');
assert.equal(typeof linkageModule.chartSourceKey, 'function');

assert.deepEqual(linkageModule.resolveChartSourceScope(salesAnalysisChart, mixedAnalysisFields), {
  kind: 'single',
  sourceType: 'analysis',
  sourceId: 'analysis_mix',
  sourceTableName: 'sales',
  sourceTableNames: ['sales'],
  key: 'analysis:analysis_mix:table:sales',
});
assert.deepEqual(linkageModule.filterFieldsForChartSource(salesAnalysisChart, mixedAnalysisFields).map((field) => field.code), [
  'sale_date',
  'amount',
  'store_name',
]);
assert.deepEqual(linkageModule.filterFieldsForChartSource(promoAnalysisChart, mixedAnalysisFields).map((field) => field.code), [
  'promo_date',
  'discount',
]);
assert.notEqual(
  linkageModule.chartSourceKey(salesAnalysisChart, mixedAnalysisFields),
  linkageModule.chartSourceKey(promoAnalysisChart, mixedAnalysisFields),
);
assert.equal(linkageModule.resolveChartSourceScope(mixedSourceAnalysisChart, mixedAnalysisFields).kind, 'multiple');
assert.equal(linkageModule.chartSourceKey(mixedSourceAnalysisChart, mixedAnalysisFields), '');
assert.deepEqual(linkageModule.filterFieldsForChartSource(formulaOnlyAnalysisChart, mixedAnalysisFields), []);
assert.deepEqual(
  linkageModule.resolveChartSourceScope(duplicatedFieldChart, duplicatedFieldAnalysisFields, { flowConfig: duplicatedFieldFlowConfig }),
  {
    kind: 'single',
    sourceType: 'analysis',
    sourceId: 'analysis_mix',
    sourceTableName: 'product_sales_table',
    sourceTableNames: ['product_sales_table'],
    key: 'analysis:analysis_mix:table:product_sales_table',
  },
);
assert.deepEqual(
  linkageModule.filterFieldsForChartSource(duplicatedFieldChart, duplicatedFieldAnalysisFields, { flowConfig: duplicatedFieldFlowConfig }).map((field) => field.code),
  ['store_name', 'main_product'],
);

const mergedAnalysisFields = [
  { code: 'person_name', name: '人员', type: 'string', origin: 'dataset', sourceTable: 'person_sales_table' },
  { code: 'sales_amount', name: '销售额', type: 'number', origin: 'dataset', sourceTable: 'person_sales_table' },
  { code: 'target_amount', name: '目标额', type: 'number', origin: 'dataset', sourceTable: 'sales_target_table' },
  { code: 'completion_rate', name: '完成率', type: 'number', origin: 'computed', sourceTable: null },
];
const mergedAnalysisFlowConfig = {
  flowVersion: 2,
  nodes: [
    {
      nodeId: 'source_person_sales',
      nodeType: 'source',
      outputNodeId: 'person_sales_out',
      config: { tableName: 'person_sales_table', fields: ['person_name', 'sales_amount'] },
    },
    {
      nodeId: 'source_sales_target',
      nodeType: 'source',
      outputNodeId: 'sales_target_out',
      config: { tableName: 'sales_target_table', fields: ['person_name', 'target_amount'] },
    },
    {
      nodeId: 'merge_people_sales',
      nodeType: 'dataMerge',
      inputNodeId: 'person_sales_out',
      outputNodeId: 'merge_out',
      config: {
        relations: [{
          rightInputNodeId: 'sales_target_out',
          selectedFields: [{ field: 'target_amount', alias: 'target_amount', type: 'number' }],
        }],
      },
    },
    {
      nodeId: 'calc_completion_rate',
      nodeType: 'computedField',
      inputNodeId: 'merge_out',
      outputNodeId: 'people_sales_chart_in',
      config: { fieldName: 'completion_rate', expression: 'sales_amount / target_amount' },
    },
    { nodeId: 'chart_people_sales', nodeType: 'chart', inputNodeId: 'people_sales_chart_in', config: { title: '人员销售' } },
  ],
};
const mergedAnalysisChart = {
  id: 'chart_people_sales',
  innerType: 'chart',
  viewConfig: {
    analysisTableId: 'analysis_people_sales',
    analysisStepId: 'chart_people_sales',
    inputNodeId: 'people_sales_chart_in',
    xField: ['person_name'],
    yFields: [{ field: 'sales_amount' }, { field: 'target_amount' }],
    tableFields: ['person_name', 'sales_amount', 'target_amount', 'completion_rate'],
  },
};
assert.deepEqual(
  linkageModule.resolveChartSourceScope(mergedAnalysisChart, mergedAnalysisFields, { flowConfig: mergedAnalysisFlowConfig }),
  {
    kind: 'analysisInput',
    sourceType: 'analysis',
    sourceId: 'analysis_people_sales',
    inputNodeId: 'people_sales_chart_in',
    sourceTableNames: [],
    outputFields: ['person_name', 'sales_amount', 'target_amount', 'completion_rate'],
    key: 'analysis:analysis_people_sales:input:people_sales_chart_in',
  },
  '合并/计算后的分析图表必须以分析输出节点为来源作用域，不能追溯成任一原始物理表',
);
assert.deepEqual(
  linkageModule.filterFieldsForChartSource(mergedAnalysisChart, mergedAnalysisFields, { flowConfig: mergedAnalysisFlowConfig }).map((field) => field.code),
  ['person_name', 'sales_amount', 'target_amount', 'completion_rate'],
  '合并/计算后的筛选字段候选必须来自图表实际分析输出，不能只保留左侧原始表字段',
);

const autoLinkageFlowConfig = {
  nodes: [
    {
      nodeId: 'source_sales',
      outputNodeId: 'sales_out',
      nodeType: 'source',
      config: { datasetId: 'dataset_mix', tableName: 'product_sales_table' },
    },
    {
      nodeId: 'source_target',
      outputNodeId: 'target_out',
      nodeType: 'source',
      config: { datasetId: 'dataset_mix', tableName: 'sales_target_table' },
    },
    {
      nodeId: 'other_sales_flow',
      outputNodeId: 'sales_other_out',
      nodeType: 'filter',
      inputNodeId: 'sales_out',
      config: {},
    },
    { nodeId: 'chart_sales_store', nodeType: 'chart', inputNodeId: 'sales_out', config: { title: '店铺销售' } },
    { nodeId: 'chart_sales_owner', nodeType: 'chart', inputNodeId: 'sales_out', config: { title: '人员销售' } },
    { nodeId: 'chart_sales_target', nodeType: 'chart', inputNodeId: 'target_out', config: { title: '销售目标' } },
  ],
};
const autoLinkageFields = [
  { value: 'store_name', label: '店铺名称', tableName: 'wrong_video_table' },
  { value: 'owner', label: '负责人', tableName: 'product_sales_table' },
  { value: 'department', label: '部门', tableName: 'sales_target_table' },
];
const autoLinkageComponents = [
  {
    id: 'auto_source',
    label: '店铺销售',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', inputNodeId: 'sales_out', xField: ['store_name'] },
  },
  {
    id: 'auto_same_source',
    label: '人员销售',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', inputNodeId: 'sales_out', xField: ['owner'] },
  },
  {
    id: 'auto_other_flow',
    label: '主产品销售',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', inputNodeId: 'sales_other_out', xField: ['owner'] },
  },
  {
    id: 'auto_other_source',
    label: '销售目标',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', inputNodeId: 'target_out', xField: ['department'] },
  },
];

assert.equal(typeof linkageModule.buildAutomaticClickLinkagePlan, 'function');
const automaticPlan = linkageModule.buildAutomaticClickLinkagePlan(
  autoLinkageComponents[0],
  autoLinkageComponents,
  'store_name',
  autoLinkageFields,
  { flowConfig: autoLinkageFlowConfig },
);
assert.equal(automaticPlan.sourceKey, 'analysis:analysis_mix:table:product_sales_table:input:sales_out');
assert.deepEqual(automaticPlan.targets, [{ componentId: 'auto_same_source', targetField: 'store_name' }]);
assert.deepEqual(
  automaticPlan.candidates.map(({ componentId, targetField, status, reason }) => ({ componentId, targetField, status, reason })),
  [
    { componentId: 'auto_same_source', targetField: 'store_name', status: 'ready', reason: undefined },
    { componentId: 'auto_other_flow', targetField: '', status: 'skipped', reason: '不同数据源' },
    { componentId: 'auto_other_source', targetField: '', status: 'skipped', reason: '不同数据源' },
  ],
  '同一分析表内自动联动必须按真实 flow 输入源区分，并允许目标图使用隐藏同名字段',
);

const automaticGraph = buildDashboardLinkageGraph([
  {
    ...autoLinkageComponents[0],
    viewConfig: {
      ...autoLinkageComponents[0].viewConfig,
      clickLinkage: {
        enabled: true,
        sourceField: automaticPlan.sourceField,
        targets: automaticPlan.targets,
        autoGenerated: true,
        autoDiscovery: automaticPlan,
      },
    },
  },
  ...autoLinkageComponents.slice(1),
], 'page_1');
assert.equal(automaticGraph.relations.find((relation) => relation.targetComponentId === 'auto_same_source')?.origin, 'automatic');
assert.equal(automaticGraph.relations.find((relation) => relation.targetComponentId === 'auto_other_source')?.status, 'skipped');
assert.equal(automaticGraph.summary.skipped, 2);

const legacyStepComponents = [
  {
    id: 'legacy_step_source',
    label: '旧版店铺销售',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', analysisStepId: 'chart_sales_store', xField: ['store_name'] },
  },
  {
    id: 'legacy_step_same',
    label: '旧版人员销售',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', analysisStepId: 'chart_sales_owner', xField: ['owner'] },
  },
  {
    id: 'legacy_step_other',
    label: '旧版销售目标',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: { analysisTableId: 'analysis_mix', analysisStepId: 'chart_sales_target', xField: ['department'] },
  },
];
const legacyStepPlan = linkageModule.buildAutomaticClickLinkagePlan(
  legacyStepComponents[0],
  legacyStepComponents,
  'store_name',
  autoLinkageFields,
  { flowConfig: autoLinkageFlowConfig },
);
assert.equal(legacyStepPlan.sourceKey, 'analysis:analysis_mix:table:product_sales_table:input:sales_out');
assert.deepEqual(legacyStepPlan.targets, [{ componentId: 'legacy_step_same', targetField: 'store_name' }]);
assert.equal(legacyStepPlan.candidates.find((candidate) => candidate.componentId === 'legacy_step_other')?.reason, '不同数据源');
assert.equal(
  linkageModule.resolveChartSourceScope(
    { id: 'legacy_unknown', innerType: 'chart', viewConfig: { analysisTableId: 'analysis_mix', analysisStepId: 'missing_step', xField: ['unknown_field'] } },
    autoLinkageFields,
    { flowConfig: autoLinkageFlowConfig },
  ).kind,
  'unknown',
  '无法匹配 analysisStepId 时不得回退到 flow 中最后一个 chart',
);

const crossAnalysisSameParentComponents = [
  {
    id: 'cross_analysis_source',
    label: '来源分析图',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_source',
      datasetId: 'dataset_shared',
      sourceTableName: 'sales_detail',
      xField: ['store_code'],
    },
  },
  {
    id: 'cross_analysis_target',
    label: '目标分析图',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_target',
      datasetId: 'dataset_shared',
      sourceTableName: 'sales_detail',
      xField: ['owner_name'],
      availableFilterFields: ['store_code'],
    },
  },
  {
    id: 'cross_analysis_other_parent',
    label: '其他父表',
    innerType: 'chart',
    pageId: 'page_1',
    viewConfig: {
      analysisTableId: 'analysis_other',
      datasetId: 'dataset_shared',
      sourceTableName: 'sales_target',
      xField: ['store_code'],
    },
  },
];
const crossAnalysisFields = [
  { value: 'store_code', label: '店铺编码', type: 'string', tableName: 'sales_detail' },
  { value: 'owner_name', label: '负责人', type: 'string', tableName: 'sales_detail' },
  { value: 'store_code', label: '店铺编码', type: 'string', tableName: 'sales_target' },
];
const crossAnalysisPlan = linkageModule.buildAutomaticClickLinkagePlan(
  crossAnalysisSameParentComponents[0],
  crossAnalysisSameParentComponents,
  'store_code',
  crossAnalysisFields,
);
assert.deepEqual(
  crossAnalysisPlan.targets,
  [],
  '跨分析表联动不能再只凭同 dataset 父表自动建立，必须由显式字段映射确认',
);
assert.equal(
  crossAnalysisPlan.candidates.find((candidate) => candidate.componentId === 'cross_analysis_target')?.reason,
  '跨分析表需要显式映射',
);
assert.equal(
  crossAnalysisPlan.candidates.find((candidate) => candidate.componentId === 'cross_analysis_other_parent')?.reason,
  '跨分析表需要显式映射',
);

assert.equal(typeof linkageModule.validateDashboardFieldMapping, 'function');
const fullFieldMapping = linkageModule.validateDashboardFieldMapping({
  sourceComponentId: 'cross_analysis_source',
  targetComponentId: 'cross_analysis_target',
  sourceAnalysisTableId: 'analysis_source',
  targetAnalysisTableId: 'analysis_target',
  sourceInputNodeId: 'sales_out',
  targetInputNodeId: 'target_out',
  sourceField: { field: 'store_code', type: 'string' },
  targetField: { field: 'store_id', type: 'varchar' },
  explicit: true,
});
assert.equal(fullFieldMapping.valid, true);
assert.equal(fullFieldMapping.status, 'compatible');
assert.deepEqual(fullFieldMapping.mapping, {
  sourceComponentId: 'cross_analysis_source',
  targetComponentId: 'cross_analysis_target',
  sourceAnalysisTableId: 'analysis_source',
  targetAnalysisTableId: 'analysis_target',
  sourceInputNodeId: 'sales_out',
  targetInputNodeId: 'target_out',
  sourceField: 'store_code',
  targetField: 'store_id',
  explicit: true,
});
assert.deepEqual(
  linkageModule.validateDashboardFieldMapping({
    sourceComponentId: 'cross_analysis_source',
    targetComponentId: 'cross_analysis_target',
    sourceAnalysisTableId: 'analysis_source',
    targetAnalysisTableId: 'analysis_target',
    sourceInputNodeId: 'sales_out',
    targetInputNodeId: 'target_out',
    sourceField: { field: 'store_code', type: 'string' },
    targetField: { field: 'store_code', type: 'string' },
    explicit: false,
  }),
  { valid: false, status: 'invalid', reason: '跨分析表联动必须显式配置字段映射' },
);
assert.deepEqual(
  linkageModule.validateDashboardFieldMapping(
    { field: 'store_code', type: 'string' },
    { field: 'store_id', type: 'varchar' },
  ),
  { valid: true },
);
assert.deepEqual(
  linkageModule.validateDashboardFieldMapping(
    { field: 'store_code', type: 'string' },
    { field: 'store_id', type: 'number' },
  ),
  { valid: false, reason: '字段类型不兼容：string → number' },
);
assert.deepEqual(
  linkageModule.validateDashboardFieldMapping(
    { field: '', type: 'string' },
    { field: 'store_id', type: 'string' },
  ),
  { valid: false, reason: '来源字段未配置' },
);

console.log('dashboardFilterLinkage tests passed');
