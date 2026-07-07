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

const {
  buildDashboardFilterPayload,
  normalizeFilterConfig,
  resolveFilterTargets,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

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
    },
  },
  {
    id: 'chart_other_page',
    innerType: 'chart',
    pageId: 'page_2',
    viewConfig: { datasetId: 'dataset_c', xField: ['date'], yFields: [{ field: 'cost' }] },
  },
];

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
  {
    chart_stat_date: [{ field: 'owner_name', operator: 'contains', value: 'Alice' }],
  },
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

console.log('dashboardFilterLinkage tests passed');
