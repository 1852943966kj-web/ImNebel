const assert = require('node:assert/strict');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { Client } = require('pg');

process.env.TS_NODE_PROJECT = process.env.TS_NODE_PROJECT || 'apps/backend/tsconfig.json';
process.env.TS_NODE_TRANSPILE_ONLY = process.env.TS_NODE_TRANSPILE_ONLY || '1';
require('ts-node/register');
require('tsconfig-paths/register');

const { AnalysisService } = require('../apps/backend/src/modules/analysis/analysis.service');
const { DashboardService } = require('../apps/backend/src/modules/dashboard/dashboard.service');

const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'three-surface-ordering-qa.json');
const datasetId = '999001';
const tableName = 'tmall_ordering';
const pgTableName = `ds_${datasetId}__${tableName}`;
const analysisTableId = 'qa_tmall_ordering';
const chartId = 'qa_tmall_ordering_chart';

async function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envText = await readFile(resolve('.env'), 'utf8').catch(() => '');
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*DATABASE_URL\s*=\s*(.+?)\s*$/);
    if (match) return match[1].replace(/^['"]|['"]$/g, '');
  }
  return 'postgresql://postgres:postgres@localhost:5432/sanqingqi_bi';
}

function createRepository(entity) {
  return {
    findOne: async () => entity,
  };
}

function repo() {
  return {
    findOne: async () => null,
    find: async () => [],
    findAndCount: async () => [[], 0],
    create: (value) => value,
    save: async (value) => value,
  };
}

function createAnalysisService(entity) {
  return new AnalysisService(
    createRepository(entity),
    {},
    { find: async () => [] },
    undefined,
    undefined,
    undefined,
    undefined,
    {},
  );
}

function createDashboardService(analysisService) {
  return new DashboardService(
    repo(),
    repo(),
    analysisService,
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
    repo(),
  );
}

async function prepareTable(client) {
  await client.query(`DROP TABLE IF EXISTS "${pgTableName}"`);
  await client.query(`
    CREATE TABLE "${pgTableName}" (
      "类目" text,
      "日期" date,
      "销售额" numeric
    )
  `);
  await client.query(
    `INSERT INTO "${pgTableName}" ("类目", "日期", "销售额") VALUES
      ($1, $2, $3),
      ($4, $5, $6),
      ($7, $8, $9),
      ($10, $11, $12)`,
    [
      'C家居', '2026-02-01', 120,
      'B男装', '2026-01-01', 200,
      null, '2026-02-01', 90,
      'A女装', '2026-01-01', 200,
    ],
  );
}

function monthKey(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 7);
  return String(value ?? '').slice(0, 7);
}

function rowKey(row) {
  return [
    row['类目'] === null || row['类目'] === undefined ? '<NULL>' : String(row['类目']),
    monthKey(row['月份']),
    String(row['销售额']),
  ].join('|');
}

function rowKeys(result) {
  return (result.rows || []).map(rowKey);
}

function assertRowsEqual(label, actual, expected) {
  assert.deepEqual(actual, expected, `${label} rows/categories must match the direct query order`);
}

function compactSql(sql) {
  return String(sql || '').replace(/\s+/g, ' ').trim();
}

async function main() {
  const databaseUrl = await loadDatabaseUrl();
  process.env.DATABASE_URL = databaseUrl;
  await mkdir(artifactDir, { recursive: true });

  const setupClient = new Client({ connectionString: databaseUrl });
  await setupClient.connect();

  const entity = {
    id: analysisTableId,
    datasetId,
    selectedTable: tableName,
    tableName: '天猫排序QA',
    flowConfig: [],
  };
  const analysisService = createAnalysisService(entity);
  const dashboardService = createDashboardService(analysisService);
  const sortedPayload = {
    selectedTable: tableName,
    dimensions: [
      { field: '类目', alias: '类目' },
      { field: '日期', alias: '月份', granularity: 'month' },
    ],
    measures: [{ field: '销售额', alias: '销售额', aggregation: 'SUM' }],
    orderBy: [
      { field: '销售额', direction: 'desc' },
      { field: '类目', direction: 'asc' },
      { field: '月份', direction: 'asc' },
    ],
    inputNodeId: 'source_tmall',
    limit: 5000,
  };
  const metricPayload = {
    selectedTable: tableName,
    dimensions: [],
    measures: [{ field: '销售额', alias: '销售额', aggregation: 'SUM' }],
    inputNodeId: 'source_tmall',
  };
  const snapshot = {
    analysisTableId,
    datasetId,
    selectedTable: tableName,
    inputNodeId: 'source_tmall',
    sourceRevision: 'qa-source-ordering',
    dataRevision: 'qa-data-ordering',
    permissionRevision: 'qa-permission-ordering',
    flowSnapshot: [],
  };

  try {
    await prepareTable(setupClient);

    const direct = await analysisService.queryAnalysisData(analysisTableId, sortedPayload);
    const batchMiss = await analysisService.queryAnalysisDataBatch(analysisTableId, [
      { key: 'sorted', payload: sortedPayload },
    ]);
    const batchCold = await analysisService.queryAnalysisDataBatch(analysisTableId, [
      { key: 'sorted', payload: sortedPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const batchWarm = await analysisService.queryAnalysisDataBatch(analysisTableId, [
      { key: 'sorted', payload: sortedPayload },
    ]);
    const publishedDirect = await analysisService.queryPublishedAnalysisData(snapshot, sortedPayload);
    const publishedCold = await analysisService.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'sorted', payload: sortedPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const publishedWarm = await analysisService.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'sorted', payload: sortedPayload },
    ]);

    const expectedRows = rowKeys(direct);
    assert.deepEqual(expectedRows, [
      'A女装|2026-01|200',
      'B男装|2026-01|200',
      'C家居|2026-02|120',
      '<NULL>|2026-02|90',
    ]);

    const paths = {
      direct,
      batchMiss: batchMiss.sorted,
      batchCold: batchCold.sorted,
      batchWarm: batchWarm.sorted,
      publishedDirect,
      publishedCold: publishedCold.sorted,
      publishedWarm: publishedWarm.sorted,
    };
    for (const [label, result] of Object.entries(paths)) {
      assertRowsEqual(label, rowKeys(result), expectedRows);
      assert.match(compactSql(result.sql), /ORDER BY "销售额" DESC, "类目" ASC, "月份" ASC/);
    }
    for (const [label, result] of Object.entries({
      batchCold: batchCold.sorted,
      batchWarm: batchWarm.sorted,
      publishedCold: publishedCold.sorted,
      publishedWarm: publishedWarm.sorted,
    })) {
      assert.match(
        compactSql(result.sql),
        /jsonb_agg\(to_jsonb\(batch_row\) ORDER BY "batch_row"\."销售额" DESC, "batch_row"\."类目" ASC, "batch_row"\."月份" ASC\)/,
        `${label} must order inside jsonb_agg`,
      );
    }

    const dashboardConfig = {
      components: [{
        id: chartId,
        componentCode: chartId,
        componentType: 'chart',
        title: '天猫排序QA',
        viewConfig: {
          analysisTableId,
          datasetId,
          sourceTableName: tableName,
          inputNodeId: 'source_tmall',
          chartType: 'bar',
          xField: ['类目'],
          yFields: [{ field: '销售额', aggregation: 'SUM' }],
          chartSpecSnapshot: {
            id: chartId,
            version: 2,
            chartType: 'bar',
            title: '天猫排序QA',
            dataSource: { kind: 'analysis', analysisTableId },
            dimensions: [
              { id: 'category', field: '类目', displayName: '类目' },
              { id: 'month', field: '日期', displayName: '月份' },
            ],
            measures: [{ id: '销售额', kind: 'value', field: '销售额', aggregation: 'SUM', displayName: '销售额' }],
            encodings: { x: ['category'], y: ['销售额'] },
            visual: {},
            interaction: {},
          },
          queryPlanSnapshot: {
            chartId,
            inputNodeId: 'source_tmall',
            dimensions: [
              { id: 'category', field: '类目', alias: '类目' },
              { id: 'month', field: '日期', alias: '月份', granularity: 'month' },
            ],
            measures: [{ id: '销售额', kind: 'value', field: '销售额', aggregation: 'SUM' }],
            filters: [],
            orderBy: sortedPayload.orderBy,
            sort: sortedPayload.orderBy[0],
            requiredFields: ['类目', '日期', '销售额'],
            cacheFields: ['类目', '日期', '销售额'],
            fingerprint: 'qa-ordering-contract',
          },
        },
      }],
      filters: [],
    };
    const dashboardLive = await dashboardService.previewDashboardFromConfig(
      { id: 'qa_dashboard_ordering' },
      dashboardConfig,
      { componentIds: [chartId], refreshReason: 'qaOrdering' },
    );
    const dashboardPublished = await dashboardService.previewDashboardFromConfig(
      { id: 'qa_dashboard_ordering' },
      dashboardConfig,
      { componentIds: [chartId], refreshReason: 'qaOrdering' },
      {
        [chartId]: {
          componentId: chartId,
          analysisTableId,
          inputNodeId: 'source_tmall',
          flowSnapshot: [],
          requiredFields: ['类目', '日期', '销售额'],
          analysisFilters: [],
          orderBy: sortedPayload.orderBy,
          sort: sortedPayload.orderBy[0],
        },
      },
    );

    const dashboardLiveRows = rowKeys(dashboardLive.components[0]);
    const dashboardPublishedRows = rowKeys(dashboardPublished.components[0]);
    if (dashboardPublishedRows.length === 0) {
      console.log(JSON.stringify({
        dashboardPublishedComponent: dashboardPublished.components[0],
      }, null, 2));
    }
    assertRowsEqual('dashboardLive', dashboardLiveRows, expectedRows);
    assertRowsEqual('dashboardPublished', dashboardPublishedRows, expectedRows);

    const evidence = {
      ok: true,
      generatedAt: new Date().toISOString(),
      fixture: {
        datasetId,
        tableName,
        pgTableName,
        insertedRows: 4,
      },
      expectedRows,
      queryPaths: Object.fromEntries(Object.entries(paths).map(([label, result]) => [
        label,
        {
          rows: rowKeys(result),
          sqlContainsOrderBy: compactSql(result.sql).includes('ORDER BY "销售额" DESC, "类目" ASC, "月份" ASC'),
          aggregateOrderBy: compactSql(result.sql).includes('jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."销售额" DESC, "batch_row"."类目" ASC, "batch_row"."月份" ASC)'),
        },
      ])),
      surfaces: {
        analysisEditor: rowKeys(direct),
        dashboardPreview: dashboardLiveRows,
        portalPublished: dashboardPublishedRows,
      },
      dashboardDiagnostics: {
        live: dashboardLive.components[0].diagnostics || [],
        published: dashboardPublished.components[0].diagnostics || [],
      },
    };
    await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
    console.log(JSON.stringify({
      ok: true,
      evidencePath,
      expectedRows,
      paths: Object.keys(paths),
      surfaces: Object.keys(evidence.surfaces),
    }, null, 2));
  } finally {
    await analysisService.onModuleDestroy?.();
    if (process.env.QA_KEEP_ORDERING_TABLE !== '1') {
      await setupClient.query(`DROP TABLE IF EXISTS "${pgTableName}"`).catch(() => undefined);
    }
    await setupClient.end();
  }
}

main().catch(async (error) => {
  await mkdir(artifactDir, { recursive: true });
  await writeFile(evidencePath, `${JSON.stringify({
    ok: false,
    generatedAt: new Date().toISOString(),
    error: String(error?.stack || error?.message || error),
  }, null, 2)}\n`, 'utf8').catch(() => undefined);
  console.error(error);
  process.exitCode = 1;
});
