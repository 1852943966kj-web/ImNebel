import { AnalysisService } from './analysis.service';
import { AnalysisCacheMetricsService } from './analysis-cache-metrics.service';
import { CommonStatus } from '../../database';
import { Client } from 'pg';

jest.mock('pg', () => ({
  Client: jest.fn(),
}));

describe('AnalysisService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function createService(
    entity: any,
    permissionResolver?: any,
    datasetFieldRepository: any = {},
    permissionService?: any,
    dashboardRevisionService?: any,
    cacheMetrics?: AnalysisCacheMetricsService,
    dashboardVersionRepository: any = {},
  ) {
    const analysisTableRepository = {
      findOne: jest.fn().mockResolvedValue(entity),
    };
    return new AnalysisService(
      analysisTableRepository as any,
      {} as any,
      datasetFieldRepository as any,
      permissionResolver,
      permissionService,
      dashboardRevisionService,
      cacheMetrics,
      dashboardVersionRepository as any,
    );
  }

  function quotedIdent(value: string) {
    return '"' + String(value).replace(/"/g, '""') + '"';
  }

  function mergedDefaultSql(joinAlias: string, matchField: string, valueField: string, fallback: string) {
    return [
      'CASE WHEN',
      quotedIdent(joinAlias) + '.' + quotedIdent(matchField),
      'IS NULL THEN',
      fallback,
      'ELSE',
      quotedIdent(joinAlias) + '.' + quotedIdent(valueField),
      'END',
    ].join(' ');
  }

  it('translates null equality filters into SQL null predicates for chart linkage', () => {
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] }) as any;

    const eq = service.buildFilterSQL([{ field: 'department', operator: 'eq', value: null }], 0);
    const ne = service.buildFilterSQL([{ field: 'department', operator: 'ne', value: null }], 0);

    expect(eq).toEqual({ sql: '"t0"."department" IS NULL', values: [] });
    expect(ne).toEqual({ sql: '"t0"."department" IS NOT NULL', values: [] });
  });

  it('keeps null rows when a checkbox IN filter combines null and ordinary values', () => {
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] }) as any;

    const mixed = service.buildFilterSQL([
      { field: 'department', operator: 'in', value: [null, '华东'] },
    ], 0);
    const onlyNull = service.buildFilterSQL([
      { field: 'department', operator: 'in', value: [null] },
    ], 0);

    expect(mixed).toEqual({
      sql: '("t0"."department" IN ($1) OR "t0"."department" IS NULL)',
      values: ['华东'],
    });
    expect(onlyNull).toEqual({ sql: '"t0"."department" IS NULL', values: [] });
  });

  it('materializes a shared upstream flow once for batched dashboard queries', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) {
        return { rows: [{ exists: true }] };
      }
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      expect(sql).toContain('__dashboard_batch_rows');
      return {
        rows: [{
          __dashboard_batch_rows: {
            chart1: [{ region: '华东', amount: '100' }],
            metric1: [{ amount: '100' }],
          },
        }],
      };
    });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const service = createService({
      id: 'analysis1',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.queryAnalysisDataBatch('analysis1', [
      {
        key: 'chart1',
        payload: {
          dimensions: ['region'],
          measures: [{ field: 'amount', aggregation: 'SUM' }],
          filters: [{ field: 'year', operator: 'eq', value: '2026' }],
          limit: 5000,
        },
      },
      {
        key: 'metric1',
        payload: {
          dimensions: [],
          measures: [{ field: 'amount', aggregation: 'SUM' }],
          filters: [{ field: 'year', operator: 'eq', value: '2026' }],
          limit: 5000,
        },
      },
    ]);

    expect(result.chart1.rows).toEqual([{ region: '华东', amount: '100' }]);
    expect(result.metric1.rows).toEqual([{ amount: '100' }]);
    expect(query.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.startsWith('CREATE TEMP TABLE'))).toHaveLength(1);
    expect(end).not.toHaveBeenCalled();
  });

  it('warms with two components then serves one component without a second materialization', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      return {
        rows: [{
          __dashboard_batch_rows: {
            chart: [{ region: '华东', amount: '100' }],
            metric: [{ amount: '100' }],
            linked: [{ region: '华东', amount: '100' }],
          },
        }],
      };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] });
    const chart = { key: 'chart', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } };
    const metric = { key: 'metric', payload: { dimensions: [], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } };
    const linked = { key: 'linked', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], filters: [{ field: 'region', operator: 'eq', value: '华东' }], inputNodeId: 'shared' } };

    await service.queryAnalysisDataBatch('analysis1', [chart, metric]);
    await service.queryAnalysisDataBatch('analysis1', [linked]);

    const sqlCalls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqlCalls.filter((sql) => sql.startsWith('CREATE TEMP TABLE'))).toHaveLength(1);
    expect(sqlCalls.filter((sql) => sql.includes('__dashboard_batch_rows'))).toHaveLength(2);
    expect(Client).toHaveBeenCalledTimes(1);
  });

  it('does not serve a warm batch cache after data or permission revision changes', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      if (sql.includes('__dashboard_batch_rows')) {
        return {
          rows: [{
            __dashboard_batch_rows: {
              chart: [{ region: '华东', amount: '100' }],
              metric: [{ amount: '100' }],
              linked: [{ region: '华东', amount: '100' }],
            },
          }],
        };
      }
      return { rows: [{ region: '华东', amount: '200' }] };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({
      id: 'analysis1',
      datasetId: '1',
      selectedTable: 'sales',
      flowConfig: [],
      updatedAt: new Date('2026-07-01T00:00:00.000Z'),
    });
    const chart = {
      key: 'chart',
      payload: {
        dimensions: ['region'],
        measures: [{ field: 'amount', aggregation: 'SUM' }],
        inputNodeId: 'shared',
        dataRevision: 'data-1',
        permissionRevision: 'permission-1',
        userScopeFingerprint: 'role-admin',
      },
    };
    const metric = {
      key: 'metric',
      payload: {
        dimensions: [],
        measures: [{ field: 'amount', aggregation: 'SUM' }],
        inputNodeId: 'shared',
        dataRevision: 'data-1',
        permissionRevision: 'permission-1',
        userScopeFingerprint: 'role-admin',
      },
    };
    const linkedAfterRevision = {
      key: 'linked',
      payload: {
        dimensions: ['region'],
        measures: [{ field: 'amount', aggregation: 'SUM' }],
        filters: [{ field: 'region', operator: 'eq', value: '华东' }],
        inputNodeId: 'shared',
        dataRevision: 'data-2',
        permissionRevision: 'permission-2',
        userScopeFingerprint: 'role-admin',
      },
    };

    await service.queryAnalysisDataBatch('analysis1', [chart, metric]);
    const linkedResult = await service.queryAnalysisDataBatch('analysis1', [linkedAfterRevision]);

    const sqlCalls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqlCalls.filter((sql) => sql.includes('__dashboard_batch_rows'))).toHaveLength(1);
    expect(sqlCalls.at(-1)).toContain('FROM "ds_1__sales"');
    expect(linkedResult.linked.rows).toEqual([{ region: '华东', amount: '200' }]);
    expect(Client).toHaveBeenCalledTimes(2);
  });

  it('reports batch cache build and warm single hits to cache metrics', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      return {
        rows: [{
          __dashboard_batch_rows: {
            chart: [{ region: '华东', amount: '100' }],
            metric: [{ amount: '100' }],
            linked: [{ region: '华东', amount: '100' }],
          },
        }],
      };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const metrics = new AnalysisCacheMetricsService();
    const service = createService(
      { id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] },
      undefined,
      {},
      undefined,
      undefined,
      metrics,
    );
    const chart = { key: 'chart', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } };
    const metric = { key: 'metric', payload: { dimensions: [], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } };
    const linked = { key: 'linked', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], filters: [{ field: 'region', operator: 'eq', value: '华东' }], inputNodeId: 'shared' } };

    await service.queryAnalysisDataBatch('analysis1', [chart, metric]);
    await service.queryAnalysisDataBatch('analysis1', [linked]);

    expect(metrics.snapshot()).toMatchObject({
      admittedBuild: 1,
      warmHit: 1,
      singleColdMiss: 0,
      entries: 1,
    });
  });

  it('keeps a shared warm batch cache across changing downstream filters', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      return {
        rows: [{
          __dashboard_batch_rows: {
            chart: [{ region: '华东', amount: '100' }],
            metric: [{ amount: '100' }],
          },
        }],
      };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const metrics = new AnalysisCacheMetricsService();
    const service = createService(
      { id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] },
      undefined,
      {},
      undefined,
      undefined,
      metrics,
    );
    const chart = (value: string) => ({
      key: 'chart',
      payload: {
        dimensions: ['region'],
        measures: [{ field: 'amount', aggregation: 'SUM' }],
        filters: [{ field: 'store', operator: 'eq', value }],
        inputNodeId: 'shared',
        cacheFields: ['store'],
      },
    });
    const metric = {
      key: 'metric',
      payload: {
        dimensions: [],
        measures: [{ field: 'amount', aggregation: 'SUM' }],
        inputNodeId: 'shared',
        cacheFields: ['store'],
      },
    };

    await service.queryAnalysisDataBatch('analysis1', [chart('sample-0'), metric]);
    await service.queryAnalysisDataBatch('analysis1', [chart('sample-1'), metric]);

    const sqlCalls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqlCalls.filter((sql) => sql.startsWith('CREATE TEMP TABLE'))).toHaveLength(1);
    expect(metrics.snapshot()).toMatchObject({
      admittedBuild: 1,
      warmHit: 1,
      singleColdMiss: 0,
      entries: 1,
    });
  });

  it('applies monthly dashboard date filters when serving batched cached target charts', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      return {
        rows: [{
          __dashboard_batch_rows: {
            targetChart: [{ stat_date: '2026-06-01', target_sales: '7000000' }],
            targetMetric: [{ target_sales: '7000000' }],
          },
        }],
      };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({
      id: 'analysis1',
      datasetId: '1',
      selectedTable: 'monthly_target',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });
    const flowConfig = {
      flowVersion: 2,
      chartNodeId: 'chart_target',
      nodes: [
        {
          nodeId: 'source_target',
          nodeType: 'source',
          config: { datasetId: '1', tableName: 'monthly_target', label: 'monthly_target' },
        },
        {
          nodeId: 'group_month',
          nodeType: 'groupBy',
          inputNodeId: 'source_target',
          outputNodeId: 'target_by_month',
          config: {
            groupFields: [{ field: 'stat_date', granularity: 'month' }],
            aggregations: [{ field: 'target_sales', method: 'SUM', alias: 'target_sales' }],
          },
        },
        {
          nodeId: 'chart_target',
          nodeType: 'chart',
          inputNodeId: 'target_by_month',
          config: { chartType: 'gauge' },
        },
      ],
    };

    await service.queryAnalysisDataBatch('analysis1', [
      {
        key: 'targetChart',
        payload: {
          selectedTable: 'monthly_target',
          flowConfig,
          dimensions: ['stat_date'],
          measures: [{ field: 'target_sales', aggregation: 'SUM' }],
          filters: [{ field: 'stat_date', operator: 'between', value: ['2026-06-02', '2026-06-30'] }],
          inputNodeId: 'target_by_month',
        },
      },
      {
        key: 'targetMetric',
        payload: {
          selectedTable: 'monthly_target',
          flowConfig,
          dimensions: [],
          measures: [{ field: 'target_sales', aggregation: 'SUM' }],
          inputNodeId: 'target_by_month',
        },
      },
    ]);

    const batchSql = query.mock.calls.map(([sql]) => String(sql)).find((sql) => sql.includes('__dashboard_batch_rows')) || '';
    expect(batchSql).toContain(
      '"stat_date" BETWEEN date_trunc(\'month\', $1::date)::date AND date_trunc(\'month\', $2::date)::date',
    );
    expect(query.mock.calls.find(([sql]) => String(sql).includes('__dashboard_batch_rows'))?.[1]).toEqual([
      '2026-06-02',
      '2026-06-30',
    ]);
  });

  it('does not materialize a cold single target', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ region: '华东', amount: '100' }] });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] });

    await service.queryAnalysisDataBatch('analysis1', [
      { key: 'linked', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } },
    ]);

    const sqlCalls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqlCalls.filter((sql) => sql.startsWith('CREATE TEMP TABLE'))).toHaveLength(0);
    expect(sqlCalls.some((sql) => sql.includes('__dashboard_batch_rows'))).toBe(false);
    expect(sqlCalls.at(-1)).toContain('FROM "ds_1__sales"');
  });

  it('does not hit when warm coverage lacks the linkage field', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      if (sql.includes('__dashboard_batch_rows')) {
        return { rows: [{ __dashboard_batch_rows: { chart: [{ region: '华东', amount: '100' }], metric: [{ amount: '100' }] } }] };
      }
      return { rows: [{ city: '上海', amount: '100' }] };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] });

    await service.queryAnalysisDataBatch('analysis1', [
      { key: 'chart', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } },
      { key: 'metric', payload: { dimensions: [], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } },
    ]);
    await service.queryAnalysisDataBatch('analysis1', [
      { key: 'linked', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], filters: [{ field: 'city', operator: 'eq', value: '上海' }], inputNodeId: 'shared' } },
    ]);

    const sqlCalls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqlCalls.filter((sql) => sql.startsWith('CREATE TEMP TABLE'))).toHaveLength(1);
    expect(sqlCalls.at(-1)).toContain('"t0"."city"');
  });

  it('keeps cached and ordinary orderBy semantics equivalent', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      return { rows: [{ __dashboard_batch_rows: { sorted: [{ region: '华东', amount: '200' }], metric: [{ amount: '200' }] } }] };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] });
    const sorted = { key: 'sorted', payload: { dimensions: ['region'], measures: [{ field: 'amount', aggregation: 'SUM' }], orderBy: [{ field: 'amount', direction: 'desc' }], inputNodeId: 'shared' } };
    const metric = { key: 'metric', payload: { dimensions: [], measures: [{ field: 'amount', aggregation: 'SUM' }], inputNodeId: 'shared' } };

    await service.queryAnalysisDataBatch('analysis1', [sorted, metric]);
    await service.queryAnalysisDataBatch('analysis1', [sorted]);

    const cachedSql = query.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.includes('__dashboard_batch_rows')).at(-1)!;
    expect(cachedSql).toContain('ORDER BY "amount" DESC');
  });

  it('keeps direct, batch cache miss, batch cache hit, and published orderBy arrays in the same sequence', async () => {
    const orderedRows = [
      { '类目': '女装', '月份': '2026-01-01T00:00:00.000Z', '销售额': '200' },
      { '类目': '男装', '月份': '2026-01-01T00:00:00.000Z', '销售额': '200' },
      { '类目': null, '月份': '2026-02-01T00:00:00.000Z', '销售额': '120' },
    ];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') && sql.includes('旧销售额')) {
        throw new Error('stale sort field must not be materialized into batch cache');
      }
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      if (sql.includes('__dashboard_batch_rows')) {
        return {
          rows: [{
            __dashboard_batch_rows: {
              sorted: orderedRows,
              metric: [{ '销售额': '520' }],
            },
          }],
        };
      }
      return { rows: orderedRows };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] });
    const sortedPayload = {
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
      inputNodeId: 'shared',
    };
    const metricPayload = {
      dimensions: [],
      measures: [{ field: '销售额', alias: '销售额', aggregation: 'SUM' }],
      inputNodeId: 'shared',
    };
    const snapshot = {
      analysisTableId: 'analysis1',
      datasetId: '1',
      selectedTable: 'sales',
      inputNodeId: 'shared',
      sourceRevision: 'published-source-1',
      dataRevision: 'published-data-1',
      permissionRevision: 'published-permission-1',
      flowSnapshot: [],
    };
    const expectedOrderBy = 'ORDER BY "销售额" DESC, "类目" ASC, "月份" ASC';

    const direct = await service.queryAnalysisData('analysis1', sortedPayload);
    const directViaBatchMiss = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'sorted', payload: sortedPayload },
    ]);
    const coldBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'sorted', payload: sortedPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const warmBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'sorted', payload: sortedPayload },
    ]);
    const publishedDirect = await service.queryPublishedAnalysisData(snapshot, sortedPayload);
    const publishedColdBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'sorted', payload: sortedPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const publishedWarmBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'sorted', payload: sortedPayload },
    ]);

    const sqlByPath = {
      direct: direct.sql,
      directViaBatchMiss: directViaBatchMiss.sorted.sql,
      coldBatch: coldBatch.sorted.sql,
      warmBatch: warmBatch.sorted.sql,
      publishedDirect: publishedDirect.sql,
      publishedColdBatch: publishedColdBatch.sorted.sql,
      publishedWarmBatch: publishedWarmBatch.sorted.sql,
    };

    for (const [path, sql] of Object.entries(sqlByPath)) {
      expect(sql).toContain(expectedOrderBy);
      expect(sql).not.toContain('ORDER BY "销售额" DESC LIMIT');
      expect(sql).not.toContain('ORDER BY "销售额" DESC, "月份" ASC');
      expect(path).toBeTruthy();
    }
    const expectedAggregateOrderBy =
      'jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."销售额" DESC, "batch_row"."类目" ASC, "batch_row"."月份" ASC)';
    for (const sql of [coldBatch.sorted.sql, warmBatch.sorted.sql, publishedColdBatch.sorted.sql, publishedWarmBatch.sorted.sql]) {
      expect(sql).toContain(expectedAggregateOrderBy);
    }
    const rowOrder = (rows: any[]) => rows.map((row) => [row['类目'], row['销售额']]);
    const expectedRowOrder = [['女装', '200'], ['男装', '200'], [null, '120']];
    expect(rowOrder(direct.rows)).toEqual(expectedRowOrder);
    expect(rowOrder(directViaBatchMiss.sorted.rows)).toEqual(expectedRowOrder);
    expect(rowOrder(coldBatch.sorted.rows)).toEqual(expectedRowOrder);
    expect(rowOrder(warmBatch.sorted.rows)).toEqual(expectedRowOrder);
    expect(rowOrder(publishedDirect.rows)).toEqual(expectedRowOrder);
    expect(rowOrder(publishedColdBatch.sorted.rows)).toEqual(expectedRowOrder);
    expect(rowOrder(publishedWarmBatch.sorted.rows)).toEqual(expectedRowOrder);

    const staleSortPayload = {
      ...sortedPayload,
      orderBy: [{ field: '旧销售额', direction: 'desc' }],
      cacheFields: ['类目', '月份', '销售额', '旧销售额'],
    };
    const staleBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'stale', payload: staleSortPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const publishedStaleBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'stale', payload: staleSortPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    for (const result of [staleBatch.stale, publishedStaleBatch.stale]) {
      expect(result.sql).toContain('ORDER BY "类目" ASC');
      expect(result.sql).toContain('jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."类目" ASC)');
      expect(result.sql).not.toContain('旧销售额');
      expect((result as any).diagnostics).toEqual([
        expect.objectContaining({
          code: 'SORT_FIELD_UNAVAILABLE',
          field: '旧销售额',
        }),
      ]);
    }

    const mixedSortPayload = {
      ...sortedPayload,
      orderBy: [
        { field: '销售额', direction: 'desc' },
        { field: '旧销售额', direction: 'desc' },
      ],
    };
    const mixedBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'mixed', payload: mixedSortPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    expect(mixedBatch.mixed.sql).toContain('ORDER BY "销售额" DESC, "类目" ASC');
    expect(mixedBatch.mixed.sql).toContain(
      'jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."销售额" DESC, "batch_row"."类目" ASC)',
    );
    expect(mixedBatch.mixed.sql).not.toContain('旧销售额');
    expect((mixedBatch.mixed as any).diagnostics).toEqual([
      expect.objectContaining({
        code: 'SORT_FIELD_UNAVAILABLE',
        field: '旧销售额',
      }),
    ]);
  });

  it('keeps same raw field dimension orderBy semantics equivalent across direct, batch, and published paths', async () => {
    const rows = [
      { sales: '100', sum_sales: '300' },
      { sales: '90', sum_sales: '900' },
    ];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      if (sql.includes('__dashboard_batch_rows')) {
        return {
          rows: [{
            __dashboard_batch_rows: {
              conflict: rows,
              metric: [{ sum_sales: '1200' }],
            },
          }],
        };
      }
      return { rows };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales_table', flowConfig: [] });
    const conflictPayload = {
      dimensions: [{ field: 'sales', alias: 'sales' }],
      measures: [{ field: 'sales', alias: 'sum_sales', aggregation: 'SUM' }],
      orderBy: [{ field: 'sales', direction: 'desc' }],
      inputNodeId: 'shared',
    };
    const metricPayload = {
      dimensions: [],
      measures: [{ field: 'sales', alias: 'sum_sales', aggregation: 'SUM' }],
      inputNodeId: 'shared',
    };
    const snapshot = {
      analysisTableId: 'analysis1',
      datasetId: '1',
      selectedTable: 'sales_table',
      inputNodeId: 'shared',
      sourceRevision: 'published-source-conflict',
      dataRevision: 'published-data-conflict',
      permissionRevision: 'published-permission-conflict',
      flowSnapshot: [],
    };

    const direct = await service.queryAnalysisData('analysis1', conflictPayload);
    const coldBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'conflict', payload: conflictPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const warmBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'conflict', payload: conflictPayload },
    ]);
    const publishedDirect = await service.queryPublishedAnalysisData(snapshot, conflictPayload);
    const publishedColdBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'conflict', payload: conflictPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const publishedWarmBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'conflict', payload: conflictPayload },
    ]);

    for (const sql of [
      direct.sql,
      coldBatch.conflict.sql,
      warmBatch.conflict.sql,
      publishedDirect.sql,
      publishedColdBatch.conflict.sql,
      publishedWarmBatch.conflict.sql,
    ]) {
      expect(sql).toContain('ORDER BY "sales" DESC');
      expect(sql).not.toContain('ORDER BY "sum_sales" DESC');
    }
    for (const sql of [
      coldBatch.conflict.sql,
      warmBatch.conflict.sql,
      publishedColdBatch.conflict.sql,
      publishedWarmBatch.conflict.sql,
    ]) {
      expect(sql).toContain('jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."sales" DESC)');
      expect(sql).not.toContain('jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."sum_sales" DESC)');
    }
  });

  it('does not materialize metric alias order fields into batch cache source projection', async () => {
    const rows = [
      { category: 'A', metric_sales: '300' },
      { category: 'B', metric_sales: '120' },
    ];
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') && sql.includes('"metric_sales"')) {
        throw new Error('metric alias must not be materialized as a source cache field');
      }
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      if (sql.includes('__dashboard_batch_rows')) {
        return {
          rows: [{
            __dashboard_batch_rows: {
              aliasSort: rows,
              metric: [{ metric_sales: '420' }],
            },
          }],
        };
      }
      return { rows };
    });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales_table', flowConfig: [] });
    const aliasSortPayload = {
      queryPlan: {
        chartId: 'alias-sort',
        inputNodeId: 'shared',
        dimensions: [{ id: 'category', field: 'category' }],
        measures: [{ id: 'metric_sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
        filters: [],
        orderBy: [
          { field: 'metric_sales', direction: 'desc' },
          { field: 'category', direction: 'asc' },
        ],
        sort: { field: 'metric_sales', direction: 'desc' },
        requiredFields: ['category', 'sales', 'metric_sales'],
        cacheFields: ['category', 'sales', 'metric_sales'],
        fingerprint: 'alias-sort-plan',
      },
    };
    const metricPayload = {
      queryPlan: {
        chartId: 'metric',
        inputNodeId: 'shared',
        dimensions: [],
        measures: [{ id: 'metric_sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
        filters: [],
        orderBy: [],
        requiredFields: ['sales'],
        cacheFields: ['sales'],
        fingerprint: 'metric-plan',
      },
    };
    const snapshot = {
      analysisTableId: 'analysis1',
      datasetId: '1',
      selectedTable: 'sales_table',
      inputNodeId: 'shared',
      sourceRevision: 'published-source-alias',
      dataRevision: 'published-data-alias',
      permissionRevision: 'published-permission-alias',
      flowSnapshot: [],
    };

    const coldBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'aliasSort', payload: aliasSortPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const warmBatch = await service.queryAnalysisDataBatch('analysis1', [
      { key: 'aliasSort', payload: aliasSortPayload },
    ]);
    const publishedColdBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'aliasSort', payload: aliasSortPayload },
      { key: 'metric', payload: metricPayload },
    ]);
    const publishedWarmBatch = await service.queryPublishedAnalysisDataBatch(snapshot, [
      { key: 'aliasSort', payload: aliasSortPayload },
    ]);

    for (const sql of [
      coldBatch.aliasSort.sql,
      warmBatch.aliasSort.sql,
      publishedColdBatch.aliasSort.sql,
      publishedWarmBatch.aliasSort.sql,
    ]) {
      expect(sql).toContain('ORDER BY "metric_sales" DESC, "category" ASC');
      expect(sql).toContain('jsonb_agg(to_jsonb(batch_row) ORDER BY "batch_row"."metric_sales" DESC, "batch_row"."category" ASC)');
    }
    const createSql = query.mock.calls
      .map(([sql]) => String(sql))
      .filter((sql) => sql.startsWith('CREATE TEMP TABLE'));
    expect(createSql.length).toBeGreaterThan(0);
    for (const sql of createSql) {
      expect(sql).toContain('"sales"');
      expect(sql).toContain('"category"');
      expect(sql).not.toContain('"metric_sales"');
    }
  });

  it('normalizes legacy queryPlan.sort with the first dimension tie-breaker', () => {
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] }) as any;

    const normalized = service.normalizeChartRuntimeQueryPayload({
      queryPlan: {
        chartId: 'chart1',
        inputNodeId: 'shared',
        dimensions: [
          { id: 'region', field: 'region' },
          { id: 'store', field: 'store' },
        ],
        measures: [{ id: 'amount', field: 'amount', aggregation: 'SUM' }],
        filters: [],
        sort: { field: 'amount', direction: 'desc' },
        requiredFields: ['region', 'store', 'amount'],
        cacheFields: ['region', 'store', 'amount'],
        fingerprint: 'legacy-sort-plan',
      },
    });

    expect(normalized.orderBy).toEqual([
      { field: 'amount', direction: 'desc' },
      { field: 'region', direction: 'asc' },
    ]);
  });

  it('preserves table queryPlan.orderBy without dimensions when chartType is table', () => {
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] }) as any;

    const normalized = service.normalizeChartRuntimeQueryPayload({
      chartType: 'table',
      queryPlan: {
        chartId: 'table1',
        inputNodeId: 'shared',
        dimensions: [],
        measures: [],
        filters: [],
        orderBy: [{ field: '列A', direction: 'asc' }],
        requiredFields: ['列A'],
        cacheFields: ['列A'],
        fingerprint: 'table-sort-plan',
      },
    });

    expect(normalized.orderBy).toEqual([{ field: '列A', direction: 'asc' }]);
  });

  it('records analysis save fingerprints for downstream dashboard revision propagation', async () => {
    const previousFlow = {
      flowVersion: 2,
      nodes: [
        { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
        { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
      ],
    };
    const nextFlow = {
      flowVersion: 2,
      nodes: [
        { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales', 'profit'] } },
        { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'profit' }] } },
      ],
    };
    const analysisTableRepository = {
      findOne: jest.fn().mockResolvedValue({
        id: 'analysis1',
        datasetId: 'dataset1',
        tableCode: 'sales',
        tableName: '销售分析',
        flowConfig: previousFlow,
      }),
      save: jest.fn(async (entity: any) => ({ ...entity, updatedAt: new Date('2026-07-11T08:00:00.000Z') })),
    };
    const revisionService = { recordAnalysisSave: jest.fn() };
    const service = new AnalysisService(
      analysisTableRepository as any,
      {} as any,
      {} as any,
      undefined,
      undefined,
      revisionService as any,
    );

    await service.updateAnalysisTable('analysis1', { flowConfig: nextFlow } as any);

    expect(revisionService.recordAnalysisSave).toHaveBeenCalledWith(expect.objectContaining({
      analysisTableId: 'analysis1',
      analysisRevision: expect.any(String),
      previousNodeFingerprints: expect.objectContaining({ source1: expect.any(String), chart1: expect.any(String) }),
      nextNodeFingerprints: expect.objectContaining({ source1: expect.any(String), chart1: expect.any(String) }),
    }));
  });

  it('exposes versioned chart assets with source refs, chart specs and query plans', async () => {
    const updatedAt = new Date('2026-07-18T08:00:00.000Z');
    const service = createService({
      id: 'analysis_tmall_sales',
      datasetId: 'dataset_tmall',
      tableCode: 'tmall_sales',
      tableName: '天猫销售分析',
      selectedTable: 'sales',
      updatedAt,
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            outputNodeId: 'sales_out',
            config: { datasetId: 'dataset_tmall', fields: ['date', 'sales_amount', 'category'] },
          },
          {
            nodeId: 'chart_sales_trend',
            nodeType: 'chart',
            inputNodeId: 'sales_out',
            config: {
              chartType: 'bar',
              title: '销售额趋势',
              xField: ['date'],
              yFields: [{ field: 'sales_amount', aggregation: 'SUM', unit: '万', decimalPlaces: 2 }],
              showLabel: true,
              filters: [{ field: 'category', operator: 'eq', value: '女装' }],
            },
          },
        ],
      },
    });

    const assets = await service.getAnalysisChartAssets('analysis_tmall_sales');

    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({
      id: 'chart_sales_trend',
      title: '销售额趋势',
      chartType: 'bar',
      outputFields: expect.arrayContaining(['date', 'sales_amount', 'category']),
      fieldsLockedInDashboard: true,
      previewModes: ['analysis', 'dashboard-panel', 'dashboard-hero', 'compact-card'],
      sourceRef: {
        kind: 'analysisChart',
        analysisTableId: 'analysis_tmall_sales',
        analysisStepId: 'chart_sales_trend',
        chartAssetId: 'chart_sales_trend',
        sourceRevision: String(updatedAt.getTime()),
        sourceFingerprint: expect.stringMatching(/^sha256:/),
      },
      chartSpec: {
        version: 2,
        id: 'chart_sales_trend',
        chartType: 'bar',
        dataSource: {
          kind: 'analysis',
          analysisTableId: 'analysis_tmall_sales',
          inputNodeId: 'sales_out',
          datasetId: 'dataset_tmall',
        },
      },
      queryPlan: {
        chartId: 'chart_sales_trend',
        inputNodeId: 'sales_out',
        requiredFields: expect.arrayContaining(['date', 'sales_amount', 'category']),
      },
      referenceCount: 0,
    });
  });

  it('preserves explicit bubble size encoding in analysis chart assets and query plans', async () => {
    const service = createService({
      id: 'analysis_bubble',
      datasetId: 'dataset_bubble',
      selectedTable: 'bubble_source',
      updatedAt: new Date('2026-07-25T00:00:00.000Z'),
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_bubble',
            nodeType: 'source',
            outputNodeId: 'bubble_out',
            config: { datasetId: 'dataset_bubble', fields: ['投入', '销售额', '利润率', '订单量'] },
          },
          {
            nodeId: 'chart_bubble',
            nodeType: 'chart',
            inputNodeId: 'bubble_out',
            config: {
              chartType: 'bubble',
              xField: ['投入'],
              yFields: [
                { field: '销售额', aggregation: 'SUM' },
                { field: '利润率', aggregation: 'AVG' },
                { field: '订单量', aggregation: 'SUM' },
              ],
              bubbleSizeField: '订单量',
            },
          },
        ],
      },
    });

    const [asset] = await service.getAnalysisChartAssets('analysis_bubble');

    expect(asset.chartSpec.encodings.size).toBe('订单量');
    expect(asset.chartSpec.encodings.y).toEqual(['销售额', '利润率', '订单量']);
    expect(asset.queryPlan.requiredFields).toEqual(expect.arrayContaining(['投入', '销售额', '利润率', '订单量']));
    expect(asset.diagnostics).toEqual([]);
  });

  it('counts dashboard components that reference analysis chart assets', async () => {
    const updatedAt = new Date('2026-07-18T08:00:00.000Z');
    const dashboardVersionRepository = {
      find: jest.fn().mockResolvedValue([
        {
          configJson: {
            components: [
              {
                id: 'chart_a',
                viewConfig: {
                  sourceRef: {
                    kind: 'analysisChart',
                    analysisTableId: 'analysis_tmall_sales',
                    analysisStepId: 'chart_sales_trend',
                    chartAssetId: 'chart_sales_trend',
                  },
                },
              },
              {
                id: 'chart_b',
                viewConfig: {
                  analysisTableId: 'analysis_tmall_sales',
                  analysisStepId: 'chart_sales_trend',
                },
              },
              {
                id: 'chart_other',
                viewConfig: {
                  sourceRef: {
                    kind: 'analysisChart',
                    analysisTableId: 'analysis_tmall_sales',
                    analysisStepId: 'chart_other',
                    chartAssetId: 'chart_other',
                  },
                },
              },
            ],
          },
        },
      ]),
    };
    const service = createService({
      id: 'analysis_tmall_sales',
      datasetId: 'dataset_tmall',
      tableCode: 'tmall_sales',
      tableName: '天猫销售分析',
      selectedTable: 'sales',
      updatedAt,
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            outputNodeId: 'sales_out',
            config: { datasetId: 'dataset_tmall', fields: ['date', 'sales_amount', 'category'] },
          },
          {
            nodeId: 'chart_sales_trend',
            nodeType: 'chart',
            inputNodeId: 'sales_out',
            config: {
              chartType: 'bar',
              title: '销售额趋势',
              xField: ['date'],
              yFields: [{ field: 'sales_amount', aggregation: 'SUM' }],
            },
          },
        ],
      },
    }, undefined, {}, undefined, undefined, undefined, dashboardVersionRepository);

    const assets = await service.getAnalysisChartAssets('analysis_tmall_sales');

    expect(assets[0].referenceCount).toBe(2);
    expect(dashboardVersionRepository.find).toHaveBeenCalledWith({
      where: { isCurrent: true },
      select: ['configJson'],
    });
  });

  it('keeps deduplicated scalar measures to one row in materialized batches', () => {
    const service = createService({ id: 'analysis1', datasetId: '1', selectedTable: 'sales', flowConfig: [] });
    const group = [
      {
        key: 'metric1',
        payload: { dimensions: [], measures: [{ field: 'amount', aggregation: 'SUM' }], limit: 5000 },
        flowContext: {
          fieldExpr: (field: string) => `"flow"."${field}"`,
          fieldMeta: (field: string) => field === 'amount'
            ? { aggregateKeyExprs: ['"flow"."order_id"'] }
            : {},
        },
        fromParts: ['"sales" AS "flow"'],
        whereParts: [],
        params: [],
      },
      {
        key: 'metric2',
        payload: { dimensions: [], measures: [{ field: 'amount', aggregation: 'SUM' }], limit: 5000 },
        flowContext: {
          fieldExpr: (field: string) => `"flow"."${field}"`,
          fieldMeta: (field: string) => field === 'amount'
            ? { aggregateKeyExprs: ['"flow"."order_id"'] }
            : {},
        },
        fromParts: ['"sales" AS "flow"'],
        whereParts: [],
        params: [],
      },
    ];

    const batch = (service as any).buildMaterializedBatchSql(group);

    expect(batch.sql).toContain('AS (SELECT (SELECT SUM');
    expect(batch.sql).not.toMatch(/AS "amount" FROM "__dashboard_batch_base" LIMIT/);
  });

  it('reuses a permission-scoped temporary upstream table across different linkage values', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.startsWith('CREATE TEMP TABLE') || sql.startsWith('ANALYZE')) return { rows: [] };
      return {
        rows: [{
          __dashboard_batch_rows: {
            chart1: [{ region: '华东', amount: '100' }],
            metric1: [{ amount: '100' }],
          },
        }],
      };
    });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const service = createService({
      id: 'analysis1',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });
    const requests = (store: string) => [
      {
        key: 'chart1',
        payload: {
          dimensions: ['region'],
          measures: [{ field: 'amount', aggregation: 'SUM' }],
          filters: [{ field: 'store', operator: 'eq', value: store }],
          inputNodeId: 'shared_out',
        },
      },
      {
        key: 'metric1',
        payload: {
          dimensions: [],
          measures: [{ field: 'amount', aggregation: 'SUM' }],
          filters: [{ field: 'store', operator: 'eq', value: store }],
          inputNodeId: 'shared_out',
        },
      },
    ];

    await service.queryAnalysisDataBatch('analysis1', requests('旗舰店'));
    await service.queryAnalysisDataBatch('analysis1', requests('专卖店'));

    const sqlCalls = query.mock.calls.map(([sql]) => String(sql));
    expect(sqlCalls.filter((sql) => sql.startsWith('CREATE TEMP TABLE'))).toHaveLength(1);
    expect(sqlCalls.filter((sql) => sql.includes('__dashboard_batch_rows'))).toHaveLength(2);
    expect(Client).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  });

  it('skips row permission resolver when publish config does not inherit data rules', async () => {
    const permissionResolver = {
      resolveRowPermission: jest.fn(),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, permissionResolver);

    const result = await (service as any).applyRowPermissionWhere(
      { id: '8', datasetId: '1' },
      { userId: 'u1', dashboardId: 'dash1', accessContext: 'portal', dataRuleMode: 'skip' },
      [],
      [],
    );

    expect(result).toEqual({ denied: false, matchedRules: [] });
    expect(permissionResolver.resolveRowPermission).not.toHaveBeenCalled();
  });

  it('does not allow dataRuleMode skip to bypass AI HTML row permissions', async () => {
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '1 = 0',
        params: [],
        matchedRules: [],
        denied: true,
      }),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, permissionResolver);
    jest.spyOn(service as any, 'getAvailableFieldIndexForTable').mockResolvedValue({
      availableFields: ['region'],
      fieldMap: { region: 'region' },
    });
    const whereParts: string[] = [];

    const result = await (service as any).applyRowPermissionWhere(
      { id: '8', datasetId: '1' },
      { userId: 'u1', dashboardId: 'dash1', accessContext: 'aiHtml', dataRuleMode: 'skip' },
      whereParts,
      [],
    );

    expect(result).toEqual({ denied: true, matchedRules: [] });
    expect(whereParts).toEqual(['1 = 0']);
    expect(permissionResolver.resolveRowPermission).toHaveBeenCalledWith(
      expect.objectContaining({ accessContext: 'aiHtml', userId: 'u1' }),
    );
  });

  it('fails closed for AI HTML when the current user is missing', async () => {
    const permissionResolver = { resolveRowPermission: jest.fn() };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, permissionResolver);
    const whereParts: string[] = [];

    const result = await (service as any).applyRowPermissionWhere(
      { id: '8', datasetId: '1' },
      { dashboardId: 'dash1', accessContext: 'aiHtml', dataRuleMode: 'skip' },
      whereParts,
      [],
    );

    expect(result).toEqual({ denied: true, matchedRules: [] });
    expect(whereParts).toEqual(['1 = 0']);
    expect(permissionResolver.resolveRowPermission).not.toHaveBeenCalled();
  });

  it('physically removes deleted analysis tables so their code can be reused', async () => {
    const staleEntity = {
      id: 'old',
      tableCode: 'reuse_code',
      tableName: 'Old Analysis',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    };
    const analysisTableRepository = {
      findOne: jest
        .fn()
        .mockResolvedValueOnce(staleEntity)
        .mockResolvedValueOnce(null),
      remove: jest.fn().mockResolvedValue(staleEntity),
      create: jest.fn((payload) => payload),
      save: jest.fn(async (payload) => ({ ...payload, id: 'new' })),
    };
    const datasetRepository = {
      findOne: jest.fn().mockResolvedValue({ id: '1' }),
    };
    const service = new AnalysisService(
      analysisTableRepository as any,
      datasetRepository as any,
      {} as any,
    );

    await service.deleteAnalysisTable('old');
    const created = await service.createAnalysisTable({
      tableCode: 'reuse_code',
      tableName: 'New Analysis',
      datasetId: '1',
    } as any);

    expect(analysisTableRepository.remove).toHaveBeenCalledWith(staleEntity);
    expect(created).toEqual({ analysisTableId: 'new' });
  });

  it('getAnalysisFields includes computed and merged fields from flow config', async () => {
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: '日期',
          businessFieldCode: '日期',
          businessFieldName: '日期',
          fieldType: 'DATE',
          sourceTableName: 'sales',
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [
        {
          stepType: 'computedField',
          config: { fieldName: '销售月份', expression: 'month_start(`日期`)' },
        },
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'target',
                selectedFields: [
                  { field: '预算目标', alias: '预算目标', type: 'number' },
                  { field: '负责人', alias: '目标负责人', type: 'string' },
                ],
              },
            ],
          },
        },
      ],
    }, undefined, datasetFieldRepository);

    const result = await service.getAnalysisFields('8');

    expect(result.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: '日期', origin: 'dataset' }),
      expect.objectContaining({ code: '销售月份', type: 'number', origin: 'computed' }),
      expect.objectContaining({ code: '预算目标', type: 'number', origin: 'merged', sourceTable: 'target' }),
      expect.objectContaining({ code: '目标负责人', type: 'string', origin: 'merged', sourceTable: 'target' }),
    ]));
  });

  it('getAnalysisFields includes computed and merged fields from flowVersion 2 nodes', async () => {
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'order_date',
          businessFieldCode: 'order_date',
          businessFieldName: '日期',
          fieldType: 'DATE',
          sourceTableName: 'd_table',
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'a_table',
      status: CommonStatus.ACTIVE,
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_d',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'd_table', label: 'D表' },
          },
          {
            nodeId: 'calc_month',
            nodeType: 'computedField',
            inputNodeId: 'source_d',
            outputNodeId: 'r1',
            config: { fieldName: 'sales_month', expression: 'month_start(`order_date`)' },
          },
          {
            nodeId: 'merge_target',
            nodeType: 'dataMerge',
            inputNodeId: 'r1',
            outputNodeId: 'r2',
            config: {
              leftInputNodeId: 'r1',
              rightTableName: 'target_table',
              selectedFields: [{ field: 'budget', alias: 'budget', type: 'number' }],
            },
          },
        ],
      },
    }, undefined, datasetFieldRepository);

    const result = await service.getAnalysisFields('8');

    expect(result.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'order_date', origin: 'dataset' }),
      expect.objectContaining({ code: 'sales_month', type: 'number', origin: 'computed' }),
      expect.objectContaining({ code: 'budget', type: 'number', origin: 'merged', sourceTable: 'target_table' }),
    ]));
  });

  it('previewAnalysisTable returns a warning instead of throwing when stale flow fields break SQL', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockRejectedValueOnce(new Error('column "old_field" does not exist'))
      .mockResolvedValueOnce({ rows: [] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'old_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: 'calc_amount',
            expression: '`old_field` - `another_old_field`',
          },
        },
      ],
    });

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'new_table',
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: 'calc_amount',
            expression: '`old_field` - `another_old_field`',
          },
        },
      ],
    });

    expect(result.rows).toEqual([]);
    expect(result.columns).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.warning).toContain('当前处理步骤引用的字段在所选数据表中不可用');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable filters latest date preview and paginates rows', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ latest_date: '2026-06-30' }] })
      .mockResolvedValueOnce({ rows: [{ total: 125 }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-30', amount: '500' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'order_date',
          businessFieldCode: 'order_date',
          businessFieldName: 'order_date',
          fieldType: 'DATE',
          sourceTableName: 'sales',
          sortNo: 1,
        },
        {
          physicalFieldName: 'amount',
          businessFieldCode: 'amount',
          businessFieldName: 'amount',
          fieldType: 'DECIMAL',
          sourceTableName: 'sales',
          sortNo: 2,
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      previewMode: 'latestDate',
      pageNo: 2,
      pageSize: 50,
    });

    expect(query.mock.calls[1][0]).toContain('MAX("t0"."order_date"::date) AS latest_date');
    expect(query.mock.calls[2][0]).toContain('COUNT(*)::int AS total');
    expect(query.mock.calls[3][0]).toContain('WHERE "t0"."order_date"::date = $1::date');
    expect(query.mock.calls[3][0]).toContain('LIMIT 50 OFFSET 50');
    expect(result.rows).toEqual([{ order_date: '2026-06-30', amount: '500' }]);
    expect(result.total).toBe(125);
    expect(result.pageNo).toBe(2);
    expect(result.pageSize).toBe(50);
    expect(result.previewDate).toEqual({ field: 'order_date', value: '2026-06-30' });
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable keeps grouped previews on the full aggregate window', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ owner: 'A', amount_sum: '100' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'order_date',
          businessFieldCode: 'order_date',
          businessFieldName: 'order_date',
          fieldType: 'DATE',
          sourceTableName: 'sales',
          sortNo: 1,
        },
        {
          physicalFieldName: 'owner',
          businessFieldCode: 'owner',
          businessFieldName: 'owner',
          fieldType: 'STRING',
          sourceTableName: 'sales',
          sortNo: 2,
        },
        {
          physicalFieldName: 'amount',
          businessFieldCode: 'amount',
          businessFieldName: 'amount',
          fieldType: 'DECIMAL',
          sourceTableName: 'sales',
          sortNo: 3,
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      previewMode: 'latestDate',
      pageNo: 1,
      pageSize: 20,
      flowConfig: [
        {
          stepType: 'groupBy',
          config: {
            groupFields: ['owner'],
            aggregations: [{ field: 'amount', method: 'SUM', alias: 'amount_sum' }],
          },
        },
      ],
    });

    expect(query.mock.calls).toHaveLength(2);
    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('GROUP BY "t0"."owner"');
    expect(sql).toContain('LIMIT 21 OFFSET 0');
    expect(sql).not.toContain('SELECT COUNT(*)');
    expect(sql).not.toContain('WHERE "t0"."order_date"::date = $1::date');
    expect(sql).not.toContain('ORDER BY "t0"."order_date"::date');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable falls back to dataset fields when table-scoped date metadata is missing', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ latest_date: '2026-06-30' }] })
      .mockResolvedValueOnce({ rows: [{ total: 3 }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-30', amount: '500' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            physicalFieldName: 'order_date',
            businessFieldCode: 'order_date',
            businessFieldName: 'order_date',
            fieldType: 'DATE',
            sourceTableName: null,
            sortNo: 1,
          },
          {
            physicalFieldName: 'amount',
            businessFieldCode: 'amount',
            businessFieldName: 'amount',
            fieldType: 'DECIMAL',
            sourceTableName: null,
            sortNo: 2,
          },
        ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      previewMode: 'latestDate',
      pageNo: 1,
      pageSize: 20,
    });

    expect(datasetFieldRepository.find).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain('MAX("t0"."order_date"::date) AS latest_date');
    expect(query.mock.calls[3][0]).toContain('WHERE "t0"."order_date"::date = $1::date');
    expect(result.previewDate).toEqual({ field: 'order_date', value: '2026-06-30' });
    expect(result.total).toBe(3);
  });

  it('previewAnalysisTable normalizes database Date objects for latest date filtering', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ latest_date: new Date(2026, 5, 30) }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-30', amount: '500' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'order_date',
          businessFieldCode: 'order_date',
          businessFieldName: 'order_date',
          fieldType: 'DATE',
          sourceTableName: 'sales',
          sortNo: 1,
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      previewMode: 'latestDate',
      pageNo: 1,
      pageSize: 20,
    });

    expect(query.mock.calls[3][1]).toEqual(['2026-06-30']);
    expect(result.previewDate).toEqual({ field: 'order_date', value: '2026-06-30' });
  });

  it('previewAnalysisTable does not use a date field from another source table for latest-date flow preview', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, subject_id: 'S1' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            physicalFieldName: '统计日期',
            businessFieldCode: '统计日期',
            businessFieldName: '统计日期',
            fieldType: 'DATE',
            sourceTableName: 'shangpinxiaoshou_table',
            sortNo: 1,
          },
          {
            physicalFieldName: '主体ID',
            businessFieldCode: '主体ID',
            businessFieldName: '主体ID',
            fieldType: 'STRING',
            sourceTableName: 'duanshipin_tuiguang_table',
            sortNo: 2,
          },
        ]),
    };
    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'shangpinxiaoshou_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    await service.previewAnalysisTable('8', {
      selectedTable: 'shangpinxiaoshou_table',
      previewMode: 'latestDate',
      serverPaging: true,
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_primary',
            nodeType: 'source',
            config: { datasetId: '26', tableName: 'shangpinxiaoshou_table' },
          },
          {
            nodeId: 'source_video',
            nodeType: 'source',
            config: { datasetId: '26', tableName: 'duanshipin_tuiguang_table' },
          },
          {
            nodeId: 'merge_video',
            nodeType: 'dataMerge',
            inputNodeId: 'source_video',
            outputNodeId: 'merge_video_out',
            config: {
              leftInputNodeId: 'source_video',
              relations: [],
            },
          },
        ],
      },
    });

    const executedSql = query.mock.calls.map((call) => String(call[0])).join('\n');
    expect(executedSql).not.toContain('MAX("t0"."统计日期"::date)');
    expect(executedSql).not.toContain('"t0"."统计日期"::date');
    expect(query).toHaveBeenCalledTimes(3);
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable applies latest-date filter only to the matching source node in v2 flow preview', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ latest_date: '2026-06-30' }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 'S1', name_alias: 'A' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'order_date',
          businessFieldCode: 'order_date',
          businessFieldName: 'order_date',
          fieldType: 'DATE',
          sourceTableName: 'sales',
          sortNo: 1,
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      previewMode: 'latestDate',
      serverPaging: true,
      pageNo: 1,
      pageSize: 20,
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales' },
          },
          {
            nodeId: 'source_lookup',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'lookup' },
          },
          {
            nodeId: 'merge_lookup',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'merge_lookup_out',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  rightInputNodeId: 'source_lookup',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'id', rightField: 'id', operator: '=' }],
                  selectedFields: [{ field: 'name', alias: 'name_alias', type: 'string' }],
                },
              ],
            },
          },
        ],
      },
    });

    const executedSql = query.mock.calls.map((call) => String(call[0])).join('\n');
    expect(executedSql).toContain('"t0"."order_date"::date');
    expect(executedSql).not.toContain('"s1"."order_date"::date');
  });

  it('previewAnalysisTable keeps row permission filters when flow SQL falls back to base preview', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockRejectedValueOnce(new Error('column "old_field" does not exist'))
      .mockResolvedValueOnce({ rows: [{ region: '华东', amount: 10 }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '"t0"."region" = $1',
        params: ['华东'],
        matchedRules: [{ ruleId: 'r1', ruleName: '华东规则', reason: 'dept:d1' }],
        denied: false,
      }),
    };
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'region', businessFieldCode: 'region', businessFieldName: '区域' },
        { physicalFieldName: 'amount', businessFieldCode: 'amount', businessFieldName: '金额' },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    const result = await service.previewAnalysisTable('8', {
      userId: 'u1',
      selectedTable: 'sales_table',
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: 'calc_amount',
            expression: '`old_field` - `another_old_field`',
          },
        },
      ],
    });

    const fallbackSql = query.mock.calls[2][0];
    const fallbackParams = query.mock.calls[2][1];
    expect(fallbackSql).toContain('SELECT "t0".* FROM "ds_1__sales_table" AS "t0"');
    expect(fallbackSql).toContain('WHERE "t0"."region" = $1');
    expect(fallbackParams).toEqual(['华东']);
    expect(result.rowPermission).toEqual({
      denied: false,
      matchedRules: [{ ruleId: 'r1', ruleName: '华东规则', reason: 'dept:d1' }],
    });
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable rebuilds fallback preview filters without stale flow join aliases', async () => {
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('information_schema.tables')) return { rows: [{ exists: true }] };
      if (sql.includes('SELECT MAX(')) {
        if (sql.includes('"s')) {
          throw new Error('missing FROM-clause entry for table "s1"');
        }
        return { rows: [{ latest_date: '2026-06-30' }] };
      }
      if (sql.includes('SELECT COUNT(*)::int AS total')) {
        if (sql.includes('LEFT JOIN')) {
          throw new Error('invalid input syntax for type numeric: ":678817848841705"');
        }
        expect(sql).not.toContain('"s1"');
        return { rows: [{ total: 1 }] };
      }
      expect(sql).not.toContain('"s1"');
      expect(params).toEqual(['2026-06-30']);
      return { rows: [{ order_date: '2026-06-30', amount: 10 }] };
    });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'order_date',
          businessFieldCode: 'order_date',
          businessFieldName: 'order_date',
          fieldType: 'DATE',
          sourceTableName: 'sales',
          sortNo: 1,
        },
      ]),
    };
    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, datasetFieldRepository);

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      previewMode: 'latestDate',
      serverPaging: true,
      pageNo: 1,
      pageSize: 20,
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales' },
          },
          {
            nodeId: 'source_lookup',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'lookup' },
          },
          {
            nodeId: 'merge_lookup',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'merge_lookup_out',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  rightInputNodeId: 'source_lookup',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'video_id', rightField: 'video_id', operator: '=' }],
                  selectedFields: [{ field: 'owner', alias: 'owner', type: 'string' }],
                },
              ],
            },
          },
        ],
      },
    });

    expect(result.rows).toEqual([{ order_date: '2026-06-30', amount: 10 }]);
    expect(result.warning).toContain('当前处理步骤执行失败');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData uses current payload flowConfig so unsaved computed fields can be queried', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ calc_amount: 120 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      tableName: 'sales_table',
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: 'calc_amount',
            expression: '`real_amount` - `refund_amount`',
          },
        },
      ],
      dimensions: [],
      measures: [{ field: 'calc_amount', aggregation: 'SUM' }],
      limit: 5000,
    });

    expect(query.mock.calls[1][0]).toContain('"t0"."real_amount" - "t0"."refund_amount"');
    expect(query.mock.calls[1][0]).not.toContain('"t0"."calc_amount"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData builds SQL for Chinese dimension and computed measure fields', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 店铺名称: '三青漆旗舰店', 有效销售: '120.00' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'shangpinxiaoshou_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      tableName: 'shangpinxiaoshou_table',
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: '有效销售',
            expression: '`支付金额`-`成功退款金额`',
          },
        },
      ],
      dimensions: ['店铺名称'],
      measures: [{ field: '有效销售', aggregation: 'SUM' }],
      orderBy: [{ field: '有效销售', direction: 'desc' }],
      limit: 5000,
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('"t0"."店铺名称"');
    expect(sql).toContain('SUM(("t0"."支付金额"-"t0"."成功退款金额")) AS "有效销售"');
    expect(sql).toContain('GROUP BY "t0"."店铺名称"');
    expect(sql).toContain('ORDER BY "有效销售" DESC');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable ignores malformed flow steps instead of throwing during table switch', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, amount: 10 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'old_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'new_table',
      flowConfig: [
        { stepType: 'computedField' },
        { stepType: 'filter', config: null },
      ],
    });

    expect(result.rows).toEqual([{ id: 1, amount: 10 }]);
    expect(query.mock.calls[1][0]).toContain('SELECT');
    expect(end).toHaveBeenCalled();
  });

  it('validateExpression accepts selectedTable as the current source table', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ result: 42 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'old_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.validateExpression('8', {
      expression: '`amount` * 2',
      selectedTable: 'new_table',
    } as any);

    expect(result).toEqual({ valid: true, sampleValue: 42, error: null });
    expect(query.mock.calls[0][1]).toEqual(['ds_1__new_table']);
    expect(query.mock.calls[1][0]).toContain('"ds_1__new_table"');
    expect(end).toHaveBeenCalled();
  });

  it('validateExpression uses inputNodeId when a computed field targets another source table', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ result: 84 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'main_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.validateExpression('8', {
      expression: '`other_amount` * 2',
      selectedTable: 'main_table',
      inputNodeId: 'source_other',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_main',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'main_table', label: 'main_table' },
          },
          {
            nodeId: 'source_other',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'other_table', label: 'other_table' },
          },
          {
            nodeId: 'main_calc',
            nodeType: 'computedField',
            inputNodeId: 'source_main',
            outputNodeId: 'main_calc_out',
            config: { fieldName: 'main_calc_amount', expression: '`main_amount` * 2' },
          },
        ],
      },
    } as any);

    const sql = query.mock.calls[1][0] as string;
    expect(result).toEqual({ valid: true, sampleValue: 84, error: null });
    expect(query.mock.calls[0][1]).toEqual(['ds_2__other_table']);
    expect(sql).toContain('"ds_2__other_table" AS "s1"');
    expect(sql).toContain('"s1"."other_amount" * 2');
    expect(end).toHaveBeenCalled();
  });

  it('validateExpression can validate formulas that reference merged field aliases', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ result: 88 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.validateExpression('8', {
      expression: '`刷单本金` - `amount`',
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'refund_summary',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'order_id', rightField: 'order_id', operator: '=' }],
                selectedFields: [{ field: '刷单本金', alias: '刷单本金' }],
              },
            ],
          },
        },
      ],
    } as any);

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('LEFT JOIN "ds_1__refund_summary" AS "t1"');
    expect(sql).toContain('("t1"."刷单本金" - "t0"."amount") AS result');
    expect(sql).not.toContain('"t0"."刷单本金"');
    expect(result).toEqual({ valid: true, sampleValue: 88, error: null });
    expect(end).toHaveBeenCalled();
  });

  it('validateExpression can validate formulas that reference aliases from the second dataMerge step', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ result: 80 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'shangpinxiaoshou_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.validateExpression('8', {
      expression: '`支付金额`-`成功退款金额`-`刷单本金`',
      selectedTable: 'shangpinxiaoshou_table',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: '商品标签库',
                rightDatasetId: '29',
                joinType: 'LEFT',
                conditions: [
                  { leftField: '统计日期', rightField: '日期', operator: '=', leftTransform: 'month_start', rightTransform: 'none' },
                  { leftField: '主商品ID', rightField: '商品ID', operator: '=', leftTransform: 'none', rightTransform: 'none' },
                ],
                selectedFields: [{ field: '负责人', alias: '负责人' }],
              },
            ],
          },
        },
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: '刷单汇总表',
                rightDatasetId: '29',
                joinType: 'LEFT',
                conditions: [
                  { leftField: '统计日期', rightField: '日期', operator: '=', leftTransform: 'none', rightTransform: 'none' },
                  { leftField: '主商品ID', rightField: '商品ID', operator: '=', leftTransform: 'none', rightTransform: 'none' },
                ],
                selectedFields: [{ field: '刷单本金', alias: '刷单本金' }],
              },
            ],
          },
        },
      ],
    } as any);

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('LEFT JOIN "ds_29__商品标签库" AS "t1"');
    expect(sql).toContain('LEFT JOIN "ds_29__刷单汇总表" AS "t2"');
    expect(sql).toContain('("t0"."支付金额"-"t0"."成功退款金额"-"t2"."刷单本金") AS result');
    expect(sql).not.toContain('"t0"."刷单本金"');
    expect(result).toEqual({ valid: true, sampleValue: 80, error: null });
    expect(end).toHaveBeenCalled();
  });

  it('validateExpression falls back to saved preceding flow when request omits flowConfig', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ result: 80 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const savedFlowConfig = [
      {
        stepType: 'dataMerge',
        config: {
          relations: [
            {
              rightTableName: '商品标签库',
              rightDatasetId: '29',
              joinType: 'LEFT',
              conditions: [
                { leftField: '统计日期', rightField: '日期', operator: '=', leftTransform: 'month_start', rightTransform: 'none' },
                { leftField: '主商品ID', rightField: '商品ID', operator: '=', leftTransform: 'none', rightTransform: 'none' },
              ],
              selectedFields: [{ field: '负责人', alias: '负责人' }],
            },
          ],
        },
      },
      {
        stepType: 'dataMerge',
        config: {
          relations: [
            {
              rightTableName: '刷单汇总表',
              rightDatasetId: '29',
              joinType: 'LEFT',
              conditions: [
                { leftField: '统计日期', rightField: '日期', operator: '=', leftTransform: 'none', rightTransform: 'none' },
                { leftField: '主商品ID', rightField: '商品ID', operator: '=', leftTransform: 'none', rightTransform: 'none' },
              ],
              selectedFields: [{ field: '刷单本金', alias: '刷单本金' }],
            },
          ],
        },
      },
      {
        stepType: 'computedField',
        config: {
          fieldName: '有效销售额',
          expression: '`支付金额`-`成功退款金额`-`刷单本金`',
        },
      },
    ];

    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'shangpinxiaoshou_table',
      status: CommonStatus.ACTIVE,
      flowConfig: savedFlowConfig,
    });

    const result = await service.validateExpression('8', {
      expression: '`支付金额`-`成功退款金额`-`刷单本金`',
      selectedTable: 'shangpinxiaoshou_table',
    } as any);

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('LEFT JOIN "ds_29__商品标签库" AS "t1"');
    expect(sql).toContain('LEFT JOIN "ds_29__刷单汇总表" AS "t2"');
    expect(sql).toContain('("t0"."支付金额"-"t0"."成功退款金额"-"t2"."刷单本金") AS result');
    expect(sql).not.toContain('"t0"."刷单本金"');
    expect(result).toEqual({ valid: true, sampleValue: 80, error: null });
    expect(end).toHaveBeenCalled();
  });

  it('validateExpression applies row permission before returning a sample value', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ result: 42 }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '"t0"."region" = $1',
        params: ['华东'],
        matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'owner:region' }],
        denied: false,
      }),
    };
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'region', businessFieldCode: 'region', businessFieldName: '区域' },
        { physicalFieldName: 'amount', businessFieldCode: 'amount', businessFieldName: '金额' },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    const result = await service.validateExpression('8', {
      expression: '`amount` * 2',
      selectedTable: 'sales_table',
      userId: 'u1',
    } as any);

    expect(query.mock.calls[1][0]).toContain('FROM "ds_1__sales_table" AS "t0" WHERE "t0"."region" = $1 LIMIT 1');
    expect(query.mock.calls[1][1]).toEqual(['华东']);
    expect(result.rowPermission).toEqual({
      denied: false,
      matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'owner:region' }],
    });
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable applies multiple filter conditions including date ranges', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, order_date: '2026-06-01', shop: 'A' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales_table',
      flowConfig: [
        {
          stepType: 'filter',
          config: {
            conditions: [
              { field: 'order_date', operator: 'between', value: ['2026-06-01', '2026-06-30'] },
              { field: 'shop', operator: 'contains', value: '旗舰' },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    const params = query.mock.calls[1][1];
    expect(sql).toContain('"t0"."order_date" BETWEEN $1 AND $2');
    expect(sql).toContain('"t0"."shop"::text ILIKE $3');
    expect(params).toEqual(['2026-06-01', '2026-06-30', '%旗舰%']);
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable builds grouped aggregate SQL from groupBy step', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ category: '办公用品', amount: '682' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales_table',
      flowConfig: [
        {
          stepType: 'groupBy',
          config: {
            groupFields: ['产品类别'],
            aggregations: [{ field: '销售数量', method: 'SUM', alias: '销售数量求和' }],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('"t0"."产品类别"');
    expect(sql).toContain('SUM("t0"."销售数量") AS "销售数量求和"');
    expect(sql).toContain('GROUP BY "t0"."产品类别"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable groups date fields by month when groupBy granularity is month', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-01', amount_sum: '682' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales_table',
      flowConfig: [
        {
          stepType: 'groupBy',
          config: {
            groupFields: [{ field: 'order_date', granularity: 'month' }],
            aggregations: [{ field: 'amount', method: 'SUM', alias: 'amount_sum' }],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    const monthExpr = 'date_trunc(\'month\', "t0"."order_date"::date)::date';
    expect(sql).toContain(monthExpr + ' AS "order_date"');
    expect(sql).toContain('GROUP BY ' + monthExpr);
    expect(sql).toContain('SUM("t0"."amount") AS "amount_sum"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can deduplicate exact source rows before a groupBy aggregate', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-01', sku: 'A', fee_sum: '130.56' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'brush_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'brush_table',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_brush',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'brush_table', label: 'brush_table' },
          },
          {
            nodeId: 'group_brush',
            nodeType: 'groupBy',
            inputNodeId: 'source_brush',
            outputNodeId: 'brush_grouped',
            config: {
              deduplicateRows: true,
              groupFields: ['order_date', 'sku'],
              aggregations: [{ field: 'brush_fee', method: 'SUM', alias: 'fee_sum' }],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('SELECT DISTINCT');
    expect(sql).toContain('"t0"."order_date" AS "order_date"');
    expect(sql).toContain('"t0"."sku" AS "sku"');
    expect(sql).toContain('"t0"."brush_fee" AS "brush_fee"');
    expect(sql).toContain('SUM("');
    expect(sql).toContain('"brush_fee"');
    expect(sql).toContain('AS "fee_sum"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable builds join SQL with right fields and aliases for dataMerge', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ order_id: 1, shop_name: 'A' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'shops',
                rightDatasetId: '1',
                joinType: 'LEFT',
                cardinality: 'many_to_one',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: '=' }],
                selectedFields: [{ field: 'shop_name', alias: '店铺名称' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('LEFT JOIN "ds_1__shops" AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text');
    expect(sql).toContain('"t1"."shop_name" AS "店铺名称"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable casts equality join keys to text so text and numeric IDs can be joined', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ product_id: '1001', mapped_owner: 'Alice' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'product_mapping',
                rightDatasetId: '2',
                joinType: 'LEFT',
                conditions: [{ leftField: 'product_id', rightField: 'product_id', operator: '=' }],
                selectedFields: [{ field: 'owner', alias: 'mapped_owner' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain(
      'LEFT JOIN "ds_2__product_mapping" AS "t1" ON "t0"."product_id"::text = "t1"."product_id"::text',
    );
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable supports month_start computed fields for monthly joins', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 销售月份: '2026-01-01' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: '销售月份',
            expression: 'month_start(`日期`)',
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('(date_trunc(\'month\', "t0"."日期"::date)::date) AS "销售月份"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable applies join key transforms in dataMerge ON conditions', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 商品ID: 'A001', 目标表类目: '乳胶漆' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'product_mapping',
                rightDatasetId: '2',
                joinType: 'LEFT',
                cardinality: 'many_to_one',
                conditions: [
                  {
                    leftField: '日期',
                    rightField: '日期',
                    operator: '=',
                    leftTransform: 'month_start',
                    rightTransform: 'date',
                  },
                  { leftField: '商品ID', rightField: '商品ID', operator: '=' },
                ],
                selectedFields: [{ field: '目标表类目', alias: '目标表类目' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain(
      'date_trunc(\'month\', "t0"."日期"::date)::date = "t1"."日期"::date',
    );
    expect(sql).toContain('"t0"."商品ID"::text = "t1"."商品ID"::text');
    expect(sql).toContain('LEFT JOIN "ds_2__product_mapping" AS "t1"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can use a computed field as dataMerge left join key', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 销售月份: '2026-01-01', 预算目标: '1000' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: [
        {
          stepType: 'computedField',
          config: {
            fieldName: '销售月份',
            expression: 'month_start(`日期`)',
          },
        },
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'target',
                rightDatasetId: '2',
                joinType: 'LEFT',
                conditions: [
                  {
                    leftField: '销售月份',
                    rightField: '日期',
                    operator: '=',
                    rightTransform: 'date',
                  },
                ],
                selectedFields: [{ field: '预算目标', alias: '预算目标' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).not.toContain('"t0"."销售月份"');
    expect(sql).toContain('(date_trunc(\'month\', "t0"."日期"::date)::date) = "t1"."日期"::date');
    expect(sql).toContain('"t1"."预算目标" AS "预算目标"');
  });

  it('queryAnalysisData can group by a merged field alias from dataMerge', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 店铺名称: 'A', amount: '100' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      tableName: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'shops',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: '=' }],
                selectedFields: [{ field: 'shop_name', alias: '店铺名称' }],
              },
            ],
          },
        },
      ],
      dimensions: ['店铺名称'],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('"t1"."shop_name" AS "店铺名称"');
    expect(sql).toContain('GROUP BY "t1"."shop_name"');
    expect(sql).toContain('SUM("t0"."amount") AS "amount"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData aggregates computed measures with dataMerge default values', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 店铺名称: '三青漆旗舰店', 有效销售额: '126704402.09' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'shangpinxiaoshou_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      tableName: 'shangpinxiaoshou_table',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightDatasetId: '29',
                rightTableName: '刷单汇总表',
                joinType: 'LEFT',
                conditions: [
                  { leftField: '统计日期', rightField: '日期', operator: '=' },
                  { leftField: '主商品ID', rightField: '商品ID', operator: '=' },
                ],
                selectedFields: [{ field: '刷单本金', alias: '刷单本金', type: 'number' }],
              },
            ],
          },
        },
        {
          stepType: 'computedField',
          config: {
            fieldName: '有效销售额',
            expression: '`支付金额`-`成功退款金额`-`刷单本金`',
          },
        },
      ],
      dimensions: ['店铺名称'],
      measures: [{ field: '有效销售额', aggregation: 'SUM' }],
      limit: 5000,
    });

    const sql = query.mock.calls[1][0] as string;
    const brushPrincipalExpr = mergedDefaultSql('t1', '日期', '刷单本金', '0');
    expect(sql).toContain('SUM(("t0"."支付金额"-"t0"."成功退款金额"-' + brushPrincipalExpr + ')) AS "有效销售额"');
    expect(sql).not.toContain('-"t1"."刷单本金"');
    expect(sql).toContain('GROUP BY "t0"."店铺名称"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can group by merged aliases and aggregate computed fields after multiple dataMerge steps', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 目标表负责人: '张三', 有效销售额求和: '41123.45' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'shangpinxiaoshou_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'shangpinxiaoshou_table',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightDatasetId: '29',
                rightTableName: '商品标签库',
                joinType: 'LEFT',
                conditions: [
                  { leftField: '统计日期', rightField: '日期', operator: '=', leftTransform: 'month_start' },
                  { leftField: '主商品ID', rightField: '商品ID', operator: '=' },
                ],
                selectedFields: [{ field: '目标表负责人', alias: '目标表负责人', type: 'string' }],
              },
            ],
          },
        },
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightDatasetId: '29',
                rightTableName: '刷单汇总表',
                joinType: 'LEFT',
                conditions: [
                  { leftField: '统计日期', rightField: '日期', operator: '=' },
                  { leftField: '主商品ID', rightField: '商品ID', operator: '=' },
                ],
                selectedFields: [{ field: '刷单本金', alias: '刷单本金', type: 'number' }],
              },
            ],
          },
        },
        {
          stepType: 'computedField',
          config: {
            fieldName: '有效销售额',
            expression: '`支付金额`-`成功退款金额`-`刷单本金`',
          },
        },
        {
          stepType: 'groupBy',
          config: {
            groupFields: ['目标表负责人'],
            aggregations: [{ field: '有效销售额', method: 'SUM', alias: '有效销售额求和' }],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('LEFT JOIN "ds_29__商品标签库" AS "t1"');
    expect(sql).toContain('LEFT JOIN "ds_29__刷单汇总表" AS "t2"');
    const ownerExpr = mergedDefaultSql('t1', '日期', '目标表负责人', "'-'");
    const brushPrincipalExpr = mergedDefaultSql('t2', '日期', '刷单本金', '0');
    expect(sql).toContain(ownerExpr + ' AS "目标表负责人"');
    expect(sql).toContain('SUM(("t0"."支付金额"-"t0"."成功退款金额"-' + brushPrincipalExpr + ')) AS "有效销售额求和"');
    expect(sql).toContain('GROUP BY ' + ownerExpr);
    expect(sql).not.toContain('"t0"."目标表负责人"');
    expect(sql).not.toContain('"t0"."刷单本金"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can compute from a merged field alias after dataMerge', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ amount: '120', budget: '200', gap: '80' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'targets',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'shop_id', rightField: 'shop_id', operator: '=' }],
                selectedFields: [{ field: 'budget', alias: 'budget' }],
              },
            ],
          },
        },
        {
          stepType: 'computedField',
          config: {
            fieldName: 'gap',
            expression: '`budget` - `amount`',
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('"t1"."budget" AS "budget"');
    expect(sql).toContain('("t1"."budget" - "t0"."amount") AS "gap"');
    expect(sql).not.toContain('"t0"."budget"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable protects computed field division from zero denominators', async () => {
    const query = jest.fn((sql: string) => {
      if (sql.includes('information_schema.tables')) {
        return Promise.resolve({ rows: [{ exists: true }] });
      }
      if (/\/\s*"t0"\."sales"/.test(sql)) {
        return Promise.reject(Object.assign(new Error('division by zero'), { code: '22012' }));
      }
      return Promise.resolve({ rows: [{ ratio: '0' }] });
    });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    }, undefined, { find: jest.fn().mockResolvedValue([]) });

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'ratio_step',
            nodeType: 'computedField',
            inputNodeId: 'source_sales',
            outputNodeId: 'ratio_step_out',
            config: { fieldName: 'ratio', expression: '`cost` / `sales`' },
          },
        ],
      },
    });

    const sql = query.mock.calls.find(([text]) => String(text).includes('AS "ratio"'))?.[0] as string;
    expect(result.warning).toBeUndefined();
    expect(sql).toContain('NULLIF("t0"."sales", 0)');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable applies dataMerge default values by field type without rewriting base fields', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ amount: '120', refund: '20', 刷单本金: '0', 负责人: '-', 实际销售额: '100' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'brush_orders',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'product_id', rightField: 'product_id', operator: '=' }],
                selectedFields: [
                  { field: 'principal', alias: '刷单本金', type: 'number' },
                  { field: 'owner', alias: '负责人', type: 'string' },
                ],
              },
            ],
          },
        },
        {
          stepType: 'computedField',
          config: {
            fieldName: '实际销售额',
            expression: '`amount` - `refund` - `刷单本金`',
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0] as string;
    const principalExpr = mergedDefaultSql('t1', 'product_id', 'principal', '0');
    const ownerExpr = mergedDefaultSql('t1', 'product_id', 'owner', "'-'");
    expect(sql).toContain(principalExpr + ' AS "刷单本金"');
    expect(sql).toContain(ownerExpr + ' AS "负责人"');
    expect(sql).toContain('("t0"."amount" - "t0"."refund" - ' + principalExpr + ') AS "实际销售额"');
    expect(sql).not.toContain('COALESCE("t1"."principal", 0)');
    expect(sql).not.toContain('COALESCE("t1"."owner", \'-\')');
    expect(sql).not.toContain('COALESCE("t0"."amount", 0)');
    expect(sql).not.toContain('COALESCE("t0"."refund", 0)');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can use a previous dataMerge alias as the next dataMerge left join key', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, region_name: 'East', region_manager: 'Alice' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'shops',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: '=' }],
                selectedFields: [{ field: 'region_code', alias: 'region_code' }],
              },
            ],
          },
        },
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'regions',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'region_code', rightField: 'code', operator: '=' }],
                selectedFields: [{ field: 'manager', alias: 'region_manager' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('LEFT JOIN "ds_1__shops" AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text');
    expect(sql).toContain('LEFT JOIN "ds_1__regions" AS "t2" ON "t1"."region_code"::text = "t2"."code"::text');
    expect(sql).toContain('"t2"."manager" AS "region_manager"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable groups flowVersion 2 date fields by month', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ order_date: '2026-06-01', amount_sum: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales_table',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales_table', label: 'sales_table' },
          },
          {
            nodeId: 'group_month',
            nodeType: 'groupBy',
            inputNodeId: 'source_sales',
            outputNodeId: 'group_month_out',
            config: {
              groupFields: [{ field: 'order_date', granularity: 'month' }],
              aggregations: [{ field: 'amount', method: 'SUM', alias: 'amount_sum' }],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    const monthExpr = 'date_trunc(\'month\', "t0"."order_date"::date)::date';
    expect(sql).toContain(monthExpr + ' AS "order_date"');
    expect(sql).toContain('GROUP BY ' + monthExpr);
    expect(sql).toContain('SUM("t0"."amount") AS "amount_sum"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable builds flowVersion 2 from explicit source and can merge after groupBy', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ category: 'paint', total_amount: '1200', target_amount: '1500' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'a_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'a_table',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_1',
        nodes: [
          {
            nodeId: 'source_d',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'd_table', label: 'D表' },
          },
          {
            nodeId: 'merge_g',
            nodeType: 'dataMerge',
            inputNodeId: 'source_d',
            outputNodeId: 'r1',
            config: {
              leftInputNodeId: 'source_d',
              rightDatasetId: '9',
              rightTableName: 'g_table',
              joinType: 'LEFT',
              conditions: [{ leftField: 'g_key', rightField: 'id', operator: '=' }],
              selectedFields: [
                { field: 'd_key', alias: 'd_key', type: 'string' },
                { field: 'amount', alias: 'amount_g', type: 'number' },
              ],
            },
          },
          {
            nodeId: 'merge_f',
            nodeType: 'dataMerge',
            inputNodeId: 'r1',
            outputNodeId: 'r2',
            config: {
              leftInputNodeId: 'r1',
              rightDatasetId: '1',
              rightTableName: 'f_table',
              joinType: 'LEFT',
              conditions: [{ leftField: 'd_key', rightField: 'd_key', operator: '=' }],
              selectedFields: [{ field: 'category', alias: 'category', type: 'string' }],
            },
          },
          {
            nodeId: 'group_r2',
            nodeType: 'groupBy',
            inputNodeId: 'r2',
            outputNodeId: 'r3',
            config: {
              groupFields: ['category'],
              aggregations: [{ field: 'amount_g', method: 'SUM', alias: 'total_amount' }],
            },
          },
          {
            nodeId: 'merge_a',
            nodeType: 'dataMerge',
            inputNodeId: 'r3',
            outputNodeId: 'r4',
            config: {
              leftInputNodeId: 'r3',
              rightDatasetId: '1',
              rightTableName: 'a_table',
              joinType: 'LEFT',
              conditions: [{ leftField: 'category', rightField: 'category', operator: '=' }],
              selectedFields: [{ field: 'target_amount', alias: 'target_amount', type: 'number' }],
            },
          },
          {
            nodeId: 'chart_1',
            nodeType: 'chart',
            inputNodeId: 'r4',
            config: { chartType: 'bar' },
          },
        ],
      },
    });

    expect(query.mock.calls[0][1]).toEqual(['ds_1__d_table']);
    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__d_table" AS "t0"');
    expect(sql).toContain('LEFT JOIN "ds_9__g_table" AS "t1" ON "t0"."g_key"::text = "t1"."id"::text');
    expect(sql).toContain('LEFT JOIN "ds_1__f_table" AS "t2" ON "t1"."d_key"::text = "t2"."d_key"::text');
    const amountExpr = mergedDefaultSql('t1', 'id', 'amount', '0');
    const categoryExpr = mergedDefaultSql('t2', 'd_key', 'category', "'-'");
    const targetAmountExpr = mergedDefaultSql('t3', 'category', 'target_amount', '0');
    expect(sql).toContain('SUM(' + amountExpr + ') AS "total_amount"');
    expect(sql).toContain('GROUP BY ' + categoryExpr);
    expect(sql).toContain('LEFT JOIN "ds_1__a_table" AS "t3" ON "r3"."category"::text = "t3"."category"::text');
    expect(sql).toContain(targetAmountExpr + ' AS "target_amount"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable supports flowVersion 2 upDown dataMerge with same-name alignment and typed defaults', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop: 'A', amount: '120', owner: '-' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_orders',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'orders', label: 'orders' },
          },
          {
            nodeId: 'append_more_orders',
            nodeType: 'dataMerge',
            inputNodeId: 'source_orders',
            outputNodeId: 'union_orders',
            config: {
              leftInputNodeId: 'source_orders',
              relations: [
                {
                  mergeMode: 'upDown',
                  rightDatasetId: '2',
                  rightTableName: 'more_orders',
                  selectedFields: [
                    { field: 'shop', alias: 'shop', type: 'string', leftField: 'shop', rightField: 'shop' },
                    { field: 'amount', alias: 'amount', type: 'number', leftField: 'amount', rightField: '' },
                    { field: 'owner', alias: 'owner', type: 'string', leftField: '', rightField: 'owner' },
                  ],
                },
              ],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('UNION ALL');
    expect(sql).toContain('FROM "ds_1__orders" AS "t0"');
    expect(sql).toContain('("t0"."shop")::text AS "shop"');
    expect(sql).toContain('("t0"."amount")::numeric AS "amount"');
    expect(sql).toContain('\'-\'::text AS "owner"');
    expect(sql).toContain('FROM "ds_2__more_orders" AS "t1"');
    expect(sql).toContain('("t1"."shop")::text AS "shop"');
    expect(sql).toContain('(0)::numeric AS "amount"');
    expect(sql).toContain('("t1"."owner")::text AS "owner"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can use an upstream flow node as the right side of dataMerge', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ sku: 'A1', amount: '100', budget: '120' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: '销售表' },
          },
          {
            nodeId: 'source_target',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'target', label: '目标表' },
          },
          {
            nodeId: 'target_group',
            nodeType: 'groupBy',
            inputNodeId: 'source_target',
            outputNodeId: 'target_by_sku',
            config: {
              groupFields: ['sku'],
              aggregations: [{ field: 'budget', method: 'SUM', alias: 'budget_sum' }],
            },
          },
          {
            nodeId: 'merge_target',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_target',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightInputNodeId: 'target_by_sku',
                  rightTableName: 'target_by_sku',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'sku', rightField: 'sku', operator: '=' }],
                  selectedFields: [{ field: 'budget_sum', alias: 'budget_sum', type: 'number' }],
                },
              ],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__sales" AS "t0"');
    expect(sql).toContain('FROM "ds_2__target" AS "s1"');
    expect(sql).toContain('SUM("s1"."budget") AS "budget_sum"');
    expect(sql).toContain('LEFT JOIN (SELECT "target_by_sku"."sku" AS "sku", "target_by_sku"."budget_sum" AS "budget_sum"');
    expect(sql).toContain('AS "t2" ON "t0"."sku"::text = "t2"."sku"::text');
    expect(sql).toContain(mergedDefaultSql('t2', 'sku', 'budget_sum', '0') + ' AS "budget_sum"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can use a previous flowVersion 2 dataMerge result as the next right side', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ subject_id: 'S1', shop_name: '旗舰店', owner: 'Alice' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: '销售表' },
          },
          {
            nodeId: 'source_video',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'video_map', label: '视频ID对照表' },
          },
          {
            nodeId: 'merge_video_owner',
            nodeType: 'dataMerge',
            inputNodeId: 'source_video',
            outputNodeId: 'video_map_after_merge',
            config: {
              leftInputNodeId: 'source_video',
              resultName: '视频ID对照表-合并后',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightDatasetId: '3',
                  rightTableName: 'owner_map',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'owner_id', rightField: 'owner_id', operator: '=' }],
                  selectedFields: [
                    { field: 'owner', alias: '视频归属人', type: 'string' },
                    { field: 'shop_name', alias: '店铺名称', type: 'string' },
                  ],
                },
              ],
            },
          },
          {
            nodeId: 'merge_sales_video',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_video',
            config: {
              leftInputNodeId: 'source_sales',
              resultName: '短视频推广数据',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightInputNodeId: 'video_map_after_merge',
                  rightSourceType: 'node',
                  rightTableName: '视频ID对照表-合并后',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'subject_id', rightField: 'video_id', operator: '=' }],
                  selectedFields: [
                    { field: '店铺名称', alias: '店铺名称', type: 'string' },
                    { field: 'video_id', alias: '视频ID', type: 'string' },
                    { field: '视频归属人', alias: '视频归属人', type: 'string' },
                  ],
                },
              ],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__sales" AS "t0"');
    expect(sql).toContain('FROM "ds_2__video_map" AS "s1"');
    expect(sql).toContain('LEFT JOIN "ds_3__owner_map" AS "t2" ON "s1"."owner_id"::text = "t2"."owner_id"::text');
    expect(sql).toContain('LEFT JOIN (SELECT');
    expect(sql).toContain('"s1"."video_id" AS "video_id"');
    expect(sql).toContain(mergedDefaultSql('t2', 'owner_id', 'shop_name', "'-'") + ' AS "店铺名称"');
    expect(sql).toContain(mergedDefaultSql('t2', 'owner_id', 'owner', "'-'") + ' AS "视频归属人"');
    expect(sql).toContain('AS "t3" ON "t0"."subject_id"::text = "t3"."video_id"::text');
    expect(sql).toContain(mergedDefaultSql('t3', 'video_id', '店铺名称', "'-'") + ' AS "店铺名称"');
    expect(sql).toContain(mergedDefaultSql('t3', 'video_id', '视频归属人', "'-'") + ' AS "视频归属人"');
    expect(sql).not.toContain('ds_1__视频ID对照表-合并后');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable skips a dataMerge relation when rightInputNodeId is missing from the flow', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ subject_id: 'S1' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: '销售表' },
          },
          {
            nodeId: 'merge_sales_video',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_video',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightInputNodeId: 'missing_upstream_node',
                  rightSourceType: 'node',
                  rightTableName: '视频ID对照表-合并后',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'subject_id', rightField: 'video_id', operator: '=' }],
                  selectedFields: [{ field: '店铺名称', alias: '店铺名称', type: 'string' }],
                },
              ],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__sales" AS "t0"');
    expect(sql).not.toContain('视频ID对照表-合并后');
    expect(sql).not.toContain('LEFT JOIN');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable uses the first source when flowVersion 2 has only source nodes', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ sku: 'A1' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: '销售表' },
          },
          {
            nodeId: 'source_target',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'target', label: '目标表' },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__sales" AS "t0"');
    expect(sql).not.toContain('FROM "ds_2__target" AS "s1"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable casts flowVersion 2 upDown union columns to the declared output type', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ video_id: '545762306215', amount: '120' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'video_base',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'video_base',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_video_base',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'video_base', label: 'video_base' },
          },
          {
            nodeId: 'append_video_dept',
            nodeType: 'dataMerge',
            inputNodeId: 'source_video_base',
            outputNodeId: 'union_video',
            config: {
              leftInputNodeId: 'source_video_base',
              relations: [
                {
                  mergeMode: 'upDown',
                  rightDatasetId: '2',
                  rightTableName: 'video_dept',
                  selectedFields: [
                    { field: 'video_id', alias: 'video_id', type: 'string', leftField: 'video_id', rightField: 'video_id' },
                    { field: 'amount', alias: 'amount', type: 'number', leftField: 'amount', rightField: 'amount' },
                    { field: 'dept', alias: 'dept', type: 'string', leftField: '', rightField: 'dept' },
                  ],
                },
              ],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('("t0"."video_id")::text AS "video_id"');
    expect(sql).toContain('("t1"."video_id")::text AS "video_id"');
    expect(sql).toContain('("t0"."amount")::numeric AS "amount"');
    expect(sql).toContain('("t1"."amount")::numeric AS "amount"');
    expect(sql).toContain('\'-\'::text AS "dept"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData reads dimensions and measures from a flowVersion 2 chart input node', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ category: 'paint', total_amount: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'a_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'a_table',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_1',
        nodes: [
          {
            nodeId: 'source_d',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'd_table', label: 'D表' },
          },
          {
            nodeId: 'merge_g',
            nodeType: 'dataMerge',
            inputNodeId: 'source_d',
            outputNodeId: 'r1',
            config: {
              leftInputNodeId: 'source_d',
              rightDatasetId: '9',
              rightTableName: 'g_table',
              joinType: 'LEFT',
              conditions: [{ leftField: 'g_key', rightField: 'id', operator: '=' }],
              selectedFields: [
                { field: 'category', alias: 'category', type: 'string' },
                { field: 'amount', alias: 'amount_g', type: 'number' },
              ],
            },
          },
          {
            nodeId: 'chart_1',
            nodeType: 'chart',
            inputNodeId: 'r1',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: ['category'],
      measures: [{ field: 'amount_g', aggregation: 'SUM', alias: 'total_amount' }],
    });

    expect(query.mock.calls[0][1]).toEqual(['ds_1__d_table']);
    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__d_table" AS "t0"');
    expect(sql).toContain('LEFT JOIN "ds_9__g_table" AS "t1"');
    const categoryExpr = mergedDefaultSql('t1', 'id', 'category', "'-'");
    const amountExpr = mergedDefaultSql('t1', 'id', 'amount', '0');
    expect(sql).toContain(categoryExpr + ' AS "category"');
    expect(sql).toContain('SUM(' + amountExpr + ') AS "total_amount"');
    expect(sql).toContain('GROUP BY ' + categoryExpr);
    expect(sql).not.toContain('FROM "ds_1__a_table" AS "t0"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData skips stale orderBy fields that are not in the chart input projection', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ target_category: 'paint', actual_sales: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    const result = await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_1',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'chart_1',
            nodeType: 'chart',
            inputNodeId: 'source_sales',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: ['target_category'],
      measures: [{ field: 'actual_sales', aggregation: 'SUM', alias: 'actual_sales' }],
      orderBy: [{ field: 'actual_sales_sum', direction: 'desc' }],
      inputNodeId: 'source_sales',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).not.toContain('"t0"."actual_sales_sum"');
    expect(sql).not.toContain('actual_sales_sum');
    expect(sql).toContain('SUM("t0"."actual_sales") AS "actual_sales"');
    expect(sql).toContain('ORDER BY "target_category" ASC');
    expect((result as any).diagnostics).toEqual([
      expect.objectContaining({
        code: 'SORT_FIELD_UNAVAILABLE',
        field: 'actual_sales_sum',
      }),
    ]);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData treats unprojected legacy computed sort fields as unavailable', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ target_category: 'paint', actual_sales: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [
        {
          stepType: 'computedField',
          config: { fieldName: 'hidden_sales', expression: '`actual_sales`' },
        },
      ],
    });

    const result = await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      dimensions: ['target_category'],
      measures: [{ field: 'actual_sales', aggregation: 'SUM', alias: 'actual_sales' }],
      orderBy: [{ field: 'hidden_sales', direction: 'desc' }],
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).not.toContain('ORDER BY "hidden_sales" DESC');
    expect(sql).toContain('ORDER BY "target_category" ASC');
    expect((result as any).diagnostics).toEqual([
      expect.objectContaining({
        code: 'SORT_FIELD_UNAVAILABLE',
        field: 'hidden_sales',
      }),
    ]);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData supports aliased dimension objects without treating them as physical columns', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ category_label: 'paint', actual_sales: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_1',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'chart_1',
            nodeType: 'chart',
            inputNodeId: 'source_sales',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: [{ field: 'target_category', alias: 'category_label' }],
      measures: [{ field: 'actual_sales', aggregation: 'SUM', alias: 'actual_sales' }],
      inputNodeId: 'source_sales',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('"t0"."target_category" AS "category_label"');
    expect(sql).toContain('GROUP BY "t0"."target_category"');
    expect(sql).not.toContain('[object Object]');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData uses payload inputNodeId when resolving the source table for v2 chart queries', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ category: 'paint', amount: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'a_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'a_table',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_a',
        nodes: [
          {
            nodeId: 'source_a',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'a_table', label: 'A' },
          },
          {
            nodeId: 'source_b',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'b_table', label: 'B' },
          },
          {
            nodeId: 'chart_a',
            nodeType: 'chart',
            inputNodeId: 'source_a',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: ['category'],
      measures: [{ field: 'amount', aggregation: 'SUM', alias: 'amount' }],
      inputNodeId: 'source_b',
    });

    expect(query.mock.calls[0][1]).toEqual(['ds_2__b_table']);
    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_2__b_table" AS "s1"');
    expect(sql).not.toContain('FROM "ds_1__a_table" AS "t0"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData aggregates a merged metric field without falling back to the base table', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ 刷单本金求和: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '26',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_1',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '26', tableName: 'sales', label: '销售表' },
          },
          {
            nodeId: 'merge_brush',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_brush',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  rightDatasetId: '29',
                  rightTableName: 'brush_summary',
                  joinType: 'LEFT',
                  cardinality: 'many_to_one',
                  conditions: [
                    { leftField: '统计日期', rightField: '日期', operator: '=' },
                    { leftField: '商品ID', rightField: '商品ID', operator: '=' },
                  ],
                  selectedFields: [{ field: '刷单本金', alias: '刷单本金', type: 'number' }],
                },
              ],
            },
          },
          {
            nodeId: 'group_brush',
            nodeType: 'groupBy',
            inputNodeId: 'sales_with_brush',
            outputNodeId: 'brush_by_month',
            config: {
              groupFields: [{ field: '统计日期', alias: '统计月份', granularity: 'month' }],
              aggregations: [{ field: '刷单本金', method: 'SUM', alias: '刷单本金求和' }],
            },
          },
          {
            nodeId: 'chart_1',
            nodeType: 'chart',
            inputNodeId: 'brush_by_month',
            config: { chartType: 'metricCard' },
          },
        ],
      },
      dimensions: [],
      measures: [{ field: '刷单本金求和', aggregation: 'SUM', alias: '刷单本金求和' }],
      filters: [{ field: '统计月份', operator: 'between', value: ['2026-06-01', '2026-06-30'] }],
      limit: 5000,
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('SUM("brush_by_month"."刷单本金求和") AS "刷单本金求和"');
    expect(sql).toContain('WHERE "t0"."统计日期" BETWEEN $1 AND $2');
    expect(sql).toContain(
      'WHERE "brush_by_month"."统计月份" BETWEEN date_trunc(\'month\', $3::date)::date AND date_trunc(\'month\', $4::date)::date',
    );
    expect(query.mock.calls[1][1]).toEqual([
      '2026-06-01',
      '2026-06-30',
      '2026-06-01',
      '2026-06-30',
    ]);
    expect(sql).not.toContain('"t0"."刷单本金求和"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable builds flowVersion 2 timeCompare fields with prior period and year-over-year values', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ month: '2026-06-01', amount_sum: '1200', amount_sum_环比: '0.2' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: '销售表' },
          },
          {
            nodeId: 'group_month',
            nodeType: 'groupBy',
            inputNodeId: 'source_sales',
            outputNodeId: 'month_sales',
            config: {
              groupFields: [
                { field: 'order_date', alias: 'month', granularity: 'month' },
                { field: 'region', granularity: 'none' },
              ],
              aggregations: [{ field: 'amount', method: 'SUM', alias: 'amount_sum' }],
            },
          },
          {
            nodeId: 'compare_month',
            nodeType: 'timeCompare',
            inputNodeId: 'month_sales',
            outputNodeId: 'month_sales_compare',
            config: {
              dateField: 'month',
              granularity: 'month',
              measureFields: [{ field: 'amount_sum' }],
              partitionFields: ['region'],
              compareTypes: ['mom', 'yoy'],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).not.toContain('LAG(');
    expect(sql).toContain('AS "month_sales_compare_previous" ON');
    expect(sql).toContain('"month_sales_compare_previous"."region" IS NOT DISTINCT FROM "month_sales_compare_base"."region"');
    expect(sql).toContain('"month_sales_compare_previous"."month"::date = "month_sales_compare_base"."month"::date - INTERVAL \'1 month\'');
    expect(sql).toContain('"month_sales_compare_previous_year"."month"::date = "month_sales_compare_base"."month"::date - INTERVAL \'1 year\'');
    expect(sql).toContain('CASE WHEN "month_sales_compare_previous"."amount_sum" IS NULL OR "month_sales_compare_previous"."amount_sum" = 0 THEN NULL');
    expect(sql).toContain('AS "amount_sum_环比"');
    expect(sql).toContain('AS "amount_sum_同比"');
    expect(end).toHaveBeenCalled();
  });

  it.each([
    ['day', "INTERVAL '1 day'"],
    ['quarter', "INTERVAL '3 months'"],
    ['year', "INTERVAL '1 year'"],
  ])('previewAnalysisTable uses calendar shift for %s comparisons', async (granularity, interval) => {
    const query = jest.fn().mockResolvedValueOnce({ rows: [{ exists: true }] }).mockResolvedValueOnce({ rows: [] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({ connect: jest.fn().mockResolvedValue(undefined), query, end }));
    const service = createService({ id: '8', datasetId: '1', selectedTable: 'sales', status: CommonStatus.ACTIVE, flowConfig: [] });
    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: { flowVersion: 2, nodes: [
        { nodeId: 'source', nodeType: 'source', config: { datasetId: '1', tableName: 'sales' } },
        { nodeId: 'compare', nodeType: 'timeCompare', inputNodeId: 'source', outputNodeId: 'calendar_compare', config: { dateField: 'order_date', granularity, measureFields: [{ field: 'amount' }], compareTypes: ['mom', 'yoy'] } },
      ] },
    });
    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain(`"calendar_compare_previous"."order_date"::date = "calendar_compare_base"."order_date"::date - ${interval}`);
    expect(sql).toContain('"calendar_compare_previous_year"."order_date"::date = "calendar_compare_base"."order_date"::date - INTERVAL \'1 year\'');
    expect(sql).not.toContain('LAG(');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable pushes latest-month source window for flowVersion 2 groupBy previews after dataMerge', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ latest_date: '2026-06-30' }] })
      .mockResolvedValueOnce({ rows: [{ order_month: '2026-06-01', owner: 'Alice', net_amount_sum: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'order_date', fieldType: 'DATE', sourceTableName: 'd_table', sortNo: 1 },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'a_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      undefined,
      datasetFieldRepository,
    );

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'a_table',
      serverPaging: true,
      previewMode: 'latestDate',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_d',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'd_table', label: 'D表' },
          },
          {
            nodeId: 'merge_owner',
            nodeType: 'dataMerge',
            inputNodeId: 'source_d',
            outputNodeId: 'd_with_owner',
            config: {
              leftInputNodeId: 'source_d',
              relations: [
                {
                  rightDatasetId: '2',
                  rightTableName: 'owner_map',
                  joinType: 'LEFT',
                  conditions: [{ leftField: 'sku', rightField: 'sku', operator: '=' }],
                  selectedFields: [{ field: 'owner', alias: 'owner', type: 'string' }],
                },
              ],
            },
          },
          {
            nodeId: 'calc_net_amount',
            nodeType: 'computedField',
            inputNodeId: 'd_with_owner',
            outputNodeId: 'd_with_owner_net',
            config: {
              fieldName: 'net_amount',
              expression: '`amount` - `refund_amount`',
            },
          },
          {
            nodeId: 'group_d',
            nodeType: 'groupBy',
            inputNodeId: 'd_with_owner_net',
            outputNodeId: 'r1',
            config: {
              groupFields: [
                { field: 'order_date', alias: 'order_month', granularity: 'month' },
                { field: 'owner', granularity: 'none' },
              ],
              aggregations: [{ field: 'net_amount', method: 'SUM', alias: 'net_amount_sum' }],
            },
          },
        ],
      },
    });

    expect(query.mock.calls[0][1]).toEqual(['ds_1__d_table']);
    expect(query.mock.calls).toHaveLength(3);
    const latestSql = query.mock.calls[1][0] as string;
    expect(latestSql).toContain('MAX("t0"."order_date"::date) AS latest_date');
    const pageSql = query.mock.calls[2][0] as string;
    const monthExpr = 'date_trunc(\'month\', "t0"."order_date"::date)::date';
    const monthFilter = 'date_trunc(\'month\', "t0"."order_date"::date)::date = date_trunc(\'month\', $1::date)::date';
    expect(pageSql).toContain('LEFT JOIN "ds_2__owner_map" AS "t1" ON "t0"."sku"::text = "t1"."sku"::text');
    expect(pageSql).toContain('GROUP BY ' + monthExpr);
    expect(pageSql).toContain('LIMIT 51 OFFSET 0');
    expect(pageSql).not.toContain('SELECT COUNT(*)');
    expect(pageSql).toContain('WHERE ' + monthFilter);
    expect(pageSql).not.toContain('ORDER BY "t0"."order_date"::date');
    expect(query.mock.calls[2][1]).toEqual(['2026-06-30']);
    expect(result.previewDate).toEqual({ field: 'order_date', value: '2026-06-30' });
    expect(result.total).toBe(1);
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable serializes monthly groupBy date values as local date strings', async () => {
    const groupedMonth = new Date(2026, 5, 1);
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ latest_date: '2026-06-30' }] })
      .mockResolvedValueOnce({ rows: [{ order_date: groupedMonth, total_amount: '1200' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'order_date', fieldType: 'DATE', sourceTableName: 'sales', sortNo: 1 },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      undefined,
      datasetFieldRepository,
    );

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      serverPaging: true,
      previewMode: 'latestDate',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'group_sales',
            nodeType: 'groupBy',
            inputNodeId: 'source_sales',
            outputNodeId: 'group_sales_out',
            config: {
              groupFields: [{ field: 'order_date', granularity: 'month' }],
              aggregations: [{ field: 'amount', method: 'SUM', alias: 'total_amount' }],
            },
          },
        ],
      },
    });

    expect(result.rows).toEqual([{ order_date: '2026-06-01', total_amount: '1200' }]);
    expect(String(query.mock.calls[2][0])).toContain(
      'WHERE date_trunc(\'month\', "t0"."order_date"::date)::date = date_trunc(\'month\', $1::date)::date',
    );
    expect(String(query.mock.calls[2][0])).toContain('LIMIT 51 OFFSET 0');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable can chain relations inside the same dataMerge step', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, region_name: 'East', region_manager: 'Alice' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'shops',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: '=' }],
                selectedFields: [{ field: 'region_code', alias: 'region_code' }],
              },
              {
                rightTableName: 'regions',
                rightDatasetId: '1',
                joinType: 'LEFT',
                conditions: [{ leftField: 'region_code', rightField: 'code', operator: '=' }],
                selectedFields: [{ field: 'manager', alias: 'region_manager' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('LEFT JOIN "ds_1__shops" AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text');
    expect(sql).toContain('LEFT JOIN "ds_1__regions" AS "t2" ON "t1"."region_code"::text = "t2"."code"::text');
    expect(sql).toContain('"t2"."manager" AS "region_manager"');
    expect(end).toHaveBeenCalled();
  });

  it('sanitizes dataMerge join type and operator before building SQL', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'orders',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightTableName: 'shops',
                rightDatasetId: '1',
                joinType: 'DROP TABLE',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: ';DELETE' }],
              },
            ],
          },
        },
      ],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain('LEFT JOIN "ds_1__shops" AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text');
    expect(sql).not.toContain('DROP TABLE');
    expect(sql).not.toContain(';DELETE');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData appends row permission SQL when user context is provided', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ region: '华东', amount: '100' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '"t0"."region" = $1',
        params: ['华东'],
        matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'dept:d1' }],
        denied: false,
      }),
    };
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'region', businessFieldCode: 'region', businessFieldName: '区域' },
        { physicalFieldName: 'amount', businessFieldCode: 'amount', businessFieldName: '金额' },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    const result = await service.queryAnalysisData('8', {
      userId: 'u1',
      dimensions: ['region'],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
      limit: 5000,
    });

    const sql = query.mock.calls[1][0];
    const params = query.mock.calls[1][1];
    expect(sql).toContain('WHERE "t0"."region" = $1');
    expect(params).toEqual(['华东']);
    expect(result.rowPermission).toEqual({
      denied: false,
      matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'dept:d1' }],
    });
    expect(permissionResolver.resolveRowPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        datasetId: '1',
        analysisTableId: '8',
        dashboardId: undefined,
        chartId: undefined,
        tableAlias: 't0',
        availableFields: expect.arrayContaining(['region', 'amount']),
        fieldMap: expect.objectContaining({ region: 'region', amount: 'amount' }),
        startParamIndex: 1,
      }),
    );
    expect(end).toHaveBeenCalled();
  });

  it('pushes published row permission into a source nested by the selected flow output', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ region: '华东' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '"t0"."region" = $1',
        params: ['华东'],
        matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'user:u1' }],
        denied: false,
      }),
    };
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          physicalFieldName: 'region',
          businessFieldCode: 'region',
          businessFieldName: '区域',
          sourceTableName: 'sales',
        },
        {
          physicalFieldName: 'amount',
          businessFieldCode: 'amount',
          businessFieldName: '金额',
          sourceTableName: 'sales',
        },
      ]),
    };
    const flowSnapshot = {
      flowVersion: 2,
      nodes: [
        {
          nodeId: 'source_sales',
          nodeType: 'source',
          config: { datasetId: '1', tableName: 'sales', label: 'sales' },
        },
        {
          nodeId: 'group_region',
          nodeType: 'groupBy',
          inputNodeId: 'source_sales',
          outputNodeId: 'group_region_out',
          config: {
            groupFields: [{ field: 'region' }],
            aggregations: [{ field: 'amount', method: 'SUM', alias: 'amount_sum' }],
          },
        },
      ],
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales',
        status: CommonStatus.ACTIVE,
        flowConfig: flowSnapshot,
      },
      permissionResolver,
      datasetFieldRepository,
    );

    await service.queryPublishedAnalysisData({
      analysisTableId: '8',
      datasetId: '1',
      selectedTable: 'sales',
      inputNodeId: 'group_region_out',
      sourceRevision: 'published-source-1',
      flowSnapshot,
    }, {
      userId: 'u1',
      dashboardId: 'dash-permission-fixture',
      chartId: 'filter-region',
      tableName: 'sales',
      inputNodeId: 'group_region_out',
      dimensions: ['region'],
      measures: [],
    });

    const sql = String(query.mock.calls[1][0]);
    expect(sql).toContain(
      '(SELECT * FROM "ds_1__sales" AS "t0_perm" WHERE "t0_perm"."region" = $1) AS "t0"',
    );
    expect(sql).not.toMatch(/AS "group_region_out" WHERE "t0"\./);
    expect(query.mock.calls[1][1]).toEqual(['华东']);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData applies row permission to dataMerge right table aliases', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop_name: 'A', amount: '100' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn()
        .mockResolvedValueOnce({
          whereSql: '"t0"."region" = $1',
          params: ['华东'],
          matchedRules: [{ ruleId: 'r_base', ruleName: '主表区域规则', reason: 'dept:d1' }],
          denied: false,
        })
        .mockResolvedValueOnce({
          whereSql: '"t1"."shop_status" = $2',
          params: ['active'],
          matchedRules: [{ ruleId: 'r_right', ruleName: '门店状态规则', reason: 'role:role1' }],
          denied: false,
        }),
    };
    const datasetFieldRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([
          {
            physicalFieldName: 'region',
            businessFieldCode: 'region',
            businessFieldName: '区域',
            sourceTableName: 'orders',
          },
          {
            physicalFieldName: 'amount',
            businessFieldCode: 'amount',
            businessFieldName: '金额',
            sourceTableName: 'orders',
          },
        ])
        .mockResolvedValueOnce([
          {
            physicalFieldName: 'shop_status',
            businessFieldCode: 'shopStatus',
            businessFieldName: '门店状态',
            sourceTableName: 'shops',
          },
          {
            physicalFieldName: 'shop_name',
            businessFieldCode: 'shopName',
            businessFieldName: '门店名称',
            sourceTableName: 'shops',
          },
        ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'orders',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    await service.queryAnalysisData('8', {
      userId: 'u1',
      tableName: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightDatasetId: '2',
                rightTableName: 'shops',
                joinType: 'LEFT',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: '=' }],
                selectedFields: [{ field: 'shop_name', alias: '门店名称' }],
              },
            ],
          },
        },
      ],
      dimensions: ['门店名称'],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
    });

    const sql = query.mock.calls[1][0];
    const params = query.mock.calls[1][1];
    expect(sql).toContain(
      'LEFT JOIN (SELECT * FROM "ds_2__shops" AS "t1_perm" WHERE "t1_perm"."shop_status" = $2) AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text',
    );
    expect(sql).not.toContain('LEFT JOIN "ds_2__shops" AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text AND "t1"."shop_status" = $2');
    expect(sql).toContain('WHERE "t0"."region" = $1');
    expect(params).toEqual(['华东', 'active']);
    expect(permissionResolver.resolveRowPermission).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        datasetId: '2',
        tableAlias: 't1',
        availableFields: expect.arrayContaining(['shop_status', 'shopStatus', '门店状态']),
        fieldMap: expect.objectContaining({ shopStatus: 'shop_status', 门店状态: 'shop_status' }),
        startParamIndex: 2,
      }),
    );
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData wraps right joined tables with row permission subqueries for RIGHT/FULL joins', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop_name: 'A', amount: '100' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn()
        .mockResolvedValueOnce({
          whereSql: '',
          params: [],
          matchedRules: [],
          denied: false,
        })
        .mockResolvedValueOnce({
          whereSql: '"t1"."shop_status" = $1',
          params: ['active'],
          matchedRules: [{ ruleId: 'r_right', ruleName: '门店状态规则', reason: 'role:role1' }],
          denied: false,
        }),
    };
    const datasetFieldRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([
          { physicalFieldName: 'amount', businessFieldCode: 'amount', businessFieldName: '金额' },
        ])
        .mockResolvedValueOnce([
          { physicalFieldName: 'shop_status', businessFieldCode: 'shopStatus', businessFieldName: '门店状态' },
          { physicalFieldName: 'shop_name', businessFieldCode: 'shopName', businessFieldName: '门店名称' },
        ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'orders',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    await service.queryAnalysisData('8', {
      userId: 'u1',
      tableName: 'orders',
      flowConfig: [
        {
          stepType: 'dataMerge',
          config: {
            relations: [
              {
                rightDatasetId: '2',
                rightTableName: 'shops',
                joinType: 'RIGHT',
                conditions: [{ leftField: 'shop_id', rightField: 'id', operator: '=' }],
                selectedFields: [{ field: 'shop_name', alias: '门店名称' }],
              },
            ],
          },
        },
      ],
      dimensions: ['门店名称'],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
    });

    const sql = query.mock.calls[1][0];
    expect(sql).toContain(
      'RIGHT JOIN (SELECT * FROM "ds_2__shops" AS "t1_perm" WHERE "t1_perm"."shop_status" = $1) AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text',
    );
    expect(sql).not.toContain('RIGHT JOIN "ds_2__shops" AS "t1" ON "t0"."shop_id"::text = "t1"."id"::text AND "t1"."shop_status" = $1');
    expect(query.mock.calls[1][1]).toEqual(['active']);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData fails closed instead of returning unrestricted rows when row permission resolver is missing', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales_table',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await expect(service.queryAnalysisData('8', {
      userId: 'u1',
      dimensions: ['region'],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
    })).rejects.toThrow('行权限解析服务未初始化');

    expect(query).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData maps row permission business field codes to physical columns', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ amount: '120' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '"t0"."amount" >= $1',
        params: [100],
        matchedRules: [{ ruleId: 'r1', ruleName: '销售额规则', reason: 'role:role1' }],
        denied: false,
      }),
    };
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'amount', businessFieldCode: 'salesAmount', businessFieldName: '销售额' },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    await service.queryAnalysisData('8', {
      userId: 'u1',
      dimensions: [],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
    });

    expect(permissionResolver.resolveRowPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        fieldMap: expect.objectContaining({
          salesAmount: 'amount',
          '销售额': 'amount',
          amount: 'amount',
        }),
      }),
    );
    expect(query.mock.calls[1][0]).toContain('WHERE "t0"."amount" >= $1');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable returns no rows when row permission resolver denies the user', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '1 = 0',
        params: [],
        matchedRules: [],
        denied: true,
      }),
    };
    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        { physicalFieldName: 'region', businessFieldCode: 'region', businessFieldName: '区域' },
      ]),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      datasetFieldRepository,
    );

    const result = await service.previewAnalysisTable('8', {
      userId: 'u1',
      selectedTable: 'sales_table',
    });

    expect(query.mock.calls[1][0]).toContain('WHERE 1 = 0 LIMIT 200');
    expect(result.rowPermission).toEqual({ denied: true, matchedRules: [] });
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData applies field permissions to returned rows', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop: 'A', cost: 120, mobile: '13812345678' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    const permissionService = {
      resolveFieldPermissions: jest.fn().mockResolvedValue({
        hiddenFields: ['cost'],
        maskRules: [{ fieldCode: 'mobile', maskPattern: 'keep3_4' }],
        matchedRules: [],
      }),
    };
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '',
        params: [],
        matchedRules: [],
        denied: false,
      }),
    };

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService(
      {
        id: '8',
        datasetId: '1',
        selectedTable: 'sales_table',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      permissionResolver,
      {
        find: jest.fn().mockResolvedValue([
          { physicalFieldName: 'shop', businessFieldCode: 'shop', businessFieldName: '店铺' },
          { physicalFieldName: 'cost', businessFieldCode: 'cost', businessFieldName: '成本' },
          { physicalFieldName: 'mobile', businessFieldCode: 'mobile', businessFieldName: '手机号' },
        ]),
      },
      permissionService,
    );

    const result = await service.queryAnalysisData('8', {
      userId: 'u1',
      fields: ['shop', 'mobile'],
    });

    expect(result.rows).toEqual([{ shop: 'A', mobile: '138****5678' }]);
    expect((result as any).fieldPermission).toEqual({
      hiddenFields: ['cost'],
      maskRules: [{ fieldCode: 'mobile', maskPattern: 'keep3_4' }],
    });
  });

  it('previewAnalysisTable repairs legacy mojibake field names before building flow SQL', async () => {
    const mojibake = (value: string) =>
      new TextDecoder('gbk').decode(Buffer.from(value, 'utf8'));
    const badStatDate = mojibake('统计日期');
    const badMainProductId = mojibake('主商品ID');
    const badDate = mojibake('日期');
    const badSubjectId = mojibake('主体ID');
    const badCost = mojibake('花费');
    const query = jest.fn((sql: string) => {
      if (
        sql.includes(badStatDate) ||
        sql.includes(badMainProductId) ||
        sql.includes(badDate) ||
        sql.includes(badSubjectId) ||
        sql.includes(badCost)
      ) {
        return Promise.reject(new Error('column "' + badStatDate + '" does not exist'));
      }
      return Promise.resolve({ rows: [{ exists: true, 商品推广花费: '12.30' }] });
    });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const datasetFieldRepository = {
      find: jest.fn().mockResolvedValue([
        {
          datasetId: '26',
          physicalFieldName: '统计日期',
          businessFieldCode: '统计日期',
          businessFieldName: '统计日期',
          fieldType: 'DATE',
          sourceTableName: 'sales',
        },
        {
          datasetId: '26',
          physicalFieldName: '主商品ID',
          businessFieldCode: '主商品ID',
          businessFieldName: '主商品ID',
          fieldType: 'STRING',
          sourceTableName: 'sales',
        },
        {
          datasetId: '26',
          physicalFieldName: '日期',
          businessFieldCode: '日期',
          businessFieldName: '日期',
          fieldType: 'DATE',
          sourceTableName: 'promo',
        },
        {
          datasetId: '26',
          physicalFieldName: '主体ID',
          businessFieldCode: '主体ID',
          businessFieldName: '主体ID',
          fieldType: 'STRING',
          sourceTableName: 'promo',
        },
        {
          datasetId: '26',
          physicalFieldName: '花费',
          businessFieldCode: '花费',
          businessFieldName: '花费',
          fieldType: 'NUMBER',
          sourceTableName: 'promo',
        },
      ]),
    };

    const service = createService(
      {
        id: '8',
        datasetId: '26',
        selectedTable: 'sales',
        status: CommonStatus.ACTIVE,
        flowConfig: [],
      },
      undefined,
      datasetFieldRepository,
    );

    const result = await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '26', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'merge_promo',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_promo',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightDatasetId: '26',
                  rightTableName: 'promo',
                  joinType: 'LEFT',
                  conditions: [
                    { leftField: badStatDate, rightField: badDate, operator: '=' },
                    { leftField: badMainProductId, rightField: badSubjectId, operator: '=' },
                  ],
                  selectedFields: [{ field: badCost, alias: '商品推广花费', type: 'number' }],
                },
              ],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(result.warning).toBeUndefined();
    expect(sql).toContain('"t0"."统计日期"::text = "t1"."日期"::text');
    expect(sql).toContain('"t0"."主商品ID"::text = "t1"."主体ID"::text');
    expect(sql).toContain(mergedDefaultSql('t1', '日期', '花费', '0') + ' AS "商品推广花费"');
    expect(sql).not.toContain(badStatDate);
    expect(sql).not.toContain(badCost);
    expect(end).toHaveBeenCalled();
  });
  it('queryAnalysisData lets downstream groupBy use computed fields added to the same input node', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop: 'A', profit_sum: '90' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'calc_profit',
            nodeType: 'computedField',
            inputNodeId: 'source_sales',
            outputNodeId: 'calc_profit_out',
            config: {
              fieldName: 'profit',
              expression: '`amount`-`cost`',
            },
          },
          {
            nodeId: 'group_profit',
            nodeType: 'groupBy',
            inputNodeId: 'source_sales',
            outputNodeId: 'group_profit_out',
            config: {
              groupFields: ['shop'],
              aggregations: [{ field: 'profit', method: 'SUM', alias: 'profit_sum' }],
            },
          },
        ],
      },
      dimensions: ['shop'],
      measures: [{ field: 'profit_sum', aggregation: 'SUM' }],
      inputNodeId: 'group_profit_out',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('SUM(("t0"."amount"-"t0"."cost")) AS "profit_sum"');
    expect(sql).not.toContain('SUM("t0"."profit")');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData applies filters before aggregating a computed chart measure on the same input node', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop: 'A', profit: '90' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_profit',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'calc_profit',
            nodeType: 'computedField',
            inputNodeId: 'source_sales',
            outputNodeId: 'calc_profit_out',
            config: {
              fieldName: 'profit',
              expression: '`amount`-`cost`',
            },
          },
          {
            nodeId: 'chart_profit',
            nodeType: 'chart',
            inputNodeId: 'source_sales',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: ['shop'],
      measures: [{ field: 'profit', aggregation: 'SUM' }],
      filters: [{ field: 'stat_date', operator: 'between', value: ['2026-06-01', '2026-06-30'] }],
      inputNodeId: 'source_sales',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('SUM(("t0"."amount"-"t0"."cost")) AS "profit"');
    expect(sql).toContain('"t0"."stat_date" BETWEEN $1 AND $2');
    expect(sql).toContain('GROUP BY "t0"."shop"');
    expect(query.mock.calls[1][1]).toEqual(['2026-06-01', '2026-06-30']);
    expect(sql).not.toContain('SUM("t0"."profit")');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData keeps monthly target rows when a dashboard date range starts after month day one', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ stat_date: '2026-06-01', target_sales: '7000000' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'monthly_target',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'monthly_target',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_target',
        nodes: [
          {
            nodeId: 'source_target',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'monthly_target', label: 'monthly_target' },
          },
          {
            nodeId: 'group_month',
            nodeType: 'groupBy',
            inputNodeId: 'source_target',
            outputNodeId: 'target_by_month',
            config: {
              groupFields: [{ field: 'stat_date', granularity: 'month' }],
              aggregations: [{ field: 'target_sales', method: 'SUM', alias: 'target_sales' }],
            },
          },
          {
            nodeId: 'chart_target',
            nodeType: 'chart',
            inputNodeId: 'target_by_month',
            config: { chartType: 'gauge' },
          },
        ],
      },
      dimensions: ['stat_date'],
      measures: [{ field: 'target_sales', aggregation: 'SUM' }],
      filters: [{ field: 'stat_date', operator: 'between', value: ['2026-06-02', '2026-06-30'] }],
      inputNodeId: 'target_by_month',
    });

    const sql = query.mock.calls[1][0] as string;
    const monthExpr = 'date_trunc(\'month\', "t0"."stat_date"::date)::date';
    expect(sql).toContain(monthExpr + ' AS "stat_date"');
    expect(sql).toContain(
      '"target_by_month"."stat_date" BETWEEN date_trunc(\'month\', $1::date)::date AND date_trunc(\'month\', $2::date)::date',
    );
    expect(query.mock.calls[1][1]).toEqual(['2026-06-02', '2026-06-30']);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData pushes custom date ranges before monthly aggregation while keeping monthly target buckets', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ stat_month: '2026-06-01', actual_sales: '6800000', target_sales: '7000000' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_sales_target',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'merge_target',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_target',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightDatasetId: '1',
                  rightTableName: 'monthly_target',
                  joinType: 'LEFT',
                  cardinality: 'many_to_one',
                  conditions: [
                    {
                      leftField: 'stat_date',
                      rightField: 'stat_date',
                      operator: '=',
                      leftTransform: 'month_start',
                      rightTransform: 'date',
                    },
                  ],
                  selectedFields: [{ field: 'target_sales', alias: 'target_sales', type: 'number' }],
                },
              ],
            },
          },
          {
            nodeId: 'group_month',
            nodeType: 'groupBy',
            inputNodeId: 'sales_with_target',
            outputNodeId: 'sales_target_by_month',
            config: {
              groupFields: [{ field: 'stat_date', alias: 'stat_month', granularity: 'month' }],
              aggregations: [
                { field: 'sales_amount', method: 'SUM', alias: 'actual_sales' },
                { field: 'target_sales', method: 'SUM', alias: 'target_sales' },
              ],
            },
          },
          {
            nodeId: 'chart_sales_target',
            nodeType: 'chart',
            inputNodeId: 'sales_target_by_month',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: ['stat_month'],
      measures: [
        { field: 'actual_sales', aggregation: 'SUM' },
        { field: 'target_sales', aggregation: 'SUM' },
      ],
      filters: [{ field: 'stat_month', operator: 'between', value: ['2026-06-02', '2026-06-30'] }],
      inputNodeId: 'sales_target_by_month',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('"t0"."stat_date" BETWEEN $1 AND $2');
    expect(sql).toContain(
      '"sales_target_by_month"."stat_month" BETWEEN date_trunc(\'month\', $3::date)::date AND date_trunc(\'month\', $4::date)::date',
    );
    expect(query.mock.calls[1][1]).toEqual([
      '2026-06-02',
      '2026-06-30',
      '2026-06-02',
      '2026-06-30',
    ]);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData collapses many-to-one dataMerge right rows before chart aggregation', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop: 'A', actual_sales: '700' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_actual_sales',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'merge_promo',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_promo',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightDatasetId: '1',
                  rightTableName: 'promo',
                  joinType: 'LEFT',
                  cardinality: 'many_to_one',
                  conditions: [
                    { leftField: 'stat_date', rightField: 'date', operator: '=' },
                    { leftField: 'sku', rightField: 'sku', operator: '=' },
                  ],
                  selectedFields: [
                    { field: 'cost', alias: 'promo_cost', type: 'number' },
                    { field: 'owner', alias: 'promo_owner', type: 'string' },
                  ],
                },
              ],
            },
          },
          {
            nodeId: 'calc_actual_sales',
            nodeType: 'computedField',
            inputNodeId: 'sales_with_promo',
            outputNodeId: 'sales_with_actual',
            config: {
              fieldName: 'actual_sales',
              expression: '`pay`-`refund`',
            },
          },
          {
            nodeId: 'chart_actual_sales',
            nodeType: 'chart',
            inputNodeId: 'sales_with_promo',
            config: { chartType: 'bar' },
          },
        ],
      },
      dimensions: ['shop'],
      measures: [{ field: 'actual_sales', aggregation: 'SUM' }],
      filters: [{ field: 'stat_date', operator: 'between', value: ['2026-06-01', '2026-06-30'] }],
      inputNodeId: 'sales_with_promo',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('FROM "ds_1__promo" AS "t1_src"');
    expect(sql).toContain('"t1_src"."date" AS "__join_key_0"');
    expect(sql).toContain('"t1_src"."sku" AS "__join_key_1"');
    expect(sql).toContain('SUM("t1_src"."cost") AS "__selected_0"');
    expect(sql).toContain('MAX("t1_src"."owner") AS "__selected_1"');
    expect(sql).toContain('GROUP BY "t1_src"."date", "t1_src"."sku"');
    expect(sql).toContain('LEFT JOIN (SELECT');
    expect(sql).toContain('"t0"."stat_date"::text = "t1"."__join_key_0"::text');
    expect(sql).toContain('"t0"."sku"::text = "t1"."__join_key_1"::text');
    expect(sql).toContain('SUM(("t0"."pay"-"t0"."refund")) AS "actual_sales"');
    expect(sql).not.toContain('LEFT JOIN "ds_1__promo" AS "t1"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData infers numeric type from upstream groupBy fields when dataMerge has stale string type', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ actual_sales: '900' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_actual_sales',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'source_brush',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'brush', label: 'brush' },
          },
          {
            nodeId: 'group_brush',
            nodeType: 'groupBy',
            inputNodeId: 'source_brush',
            outputNodeId: 'brush_grouped',
            config: {
              groupFields: ['date', 'sku'],
              aggregations: [{ field: 'brush_cost', method: 'SUM', alias: 'brush_cost_sum' }],
            },
          },
          {
            nodeId: 'merge_brush',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_brush',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightSourceType: 'node',
                  rightInputNodeId: 'brush_grouped',
                  rightTableName: 'grouped brush',
                  joinType: 'LEFT',
                  cardinality: 'many_to_one',
                  conditions: [
                    { leftField: 'stat_date', rightField: 'date', operator: '=' },
                    { leftField: 'sku', rightField: 'sku', operator: '=' },
                  ],
                  selectedFields: [
                    { field: 'brush_cost_sum', alias: 'brush_amount', type: 'string' },
                  ],
                },
              ],
            },
          },
          {
            nodeId: 'calc_actual_sales',
            nodeType: 'computedField',
            inputNodeId: 'sales_with_brush',
            outputNodeId: 'sales_with_actual',
            config: {
              fieldName: 'actual_sales',
              expression: '`pay`-`refund`-`brush_amount`',
            },
          },
          {
            nodeId: 'chart_actual_sales',
            nodeType: 'chart',
            inputNodeId: 'sales_with_actual',
            config: { chartType: 'metricCard' },
          },
        ],
      },
      dimensions: [],
      measures: [{ field: 'actual_sales', aggregation: 'SUM' }],
      inputNodeId: 'sales_with_actual',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toMatch(/SUM\("t\d+_src"\."brush_cost_sum"\) AS "__selected_0"/);
    expect(sql).toMatch(/CASE WHEN "t\d+"\."__join_key_0" IS NULL THEN 0 ELSE "t\d+"\."__selected_0" END/);
    expect(sql).not.toContain("COALESCE(\"t2\".\"__selected_0\", '-')");
    expect(sql).toMatch(/SUM\(\("t0"\."pay"-"t0"\."refund"-CASE WHEN "t\d+"\."__join_key_0" IS NULL THEN 0 ELSE "t\d+"\."__selected_0" END\)\) AS "actual_sales"/);
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData sums merged many-to-one measures once per join key for metric cards', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ brush_total_fee: '31428.72' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_brush_fee',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'source_brush',
            nodeType: 'source',
            config: { datasetId: '2', tableName: 'brush', label: 'brush' },
          },
          {
            nodeId: 'group_brush',
            nodeType: 'groupBy',
            inputNodeId: 'source_brush',
            outputNodeId: 'brush_grouped',
            config: {
              groupFields: ['date', 'sku'],
              aggregations: [{ field: 'brush_fee', method: 'SUM', alias: 'brush_fee_sum' }],
            },
          },
          {
            nodeId: 'merge_brush',
            nodeType: 'dataMerge',
            inputNodeId: 'source_sales',
            outputNodeId: 'sales_with_brush',
            config: {
              leftInputNodeId: 'source_sales',
              relations: [
                {
                  mergeMode: 'leftRight',
                  rightSourceType: 'node',
                  rightInputNodeId: 'brush_grouped',
                  rightTableName: 'grouped brush',
                  joinType: 'LEFT',
                  cardinality: 'many_to_one',
                  conditions: [
                    { leftField: 'stat_date', rightField: 'date', operator: '=' },
                    { leftField: 'sku', rightField: 'sku', operator: '=' },
                  ],
                  selectedFields: [
                    { field: 'brush_fee_sum', alias: 'brush_total_fee', type: 'number' },
                  ],
                },
              ],
            },
          },
          {
            nodeId: 'chart_brush_fee',
            nodeType: 'chart',
            inputNodeId: 'sales_with_brush',
            config: { chartType: 'metricCard' },
          },
        ],
      },
      dimensions: [],
      measures: [{ field: 'brush_total_fee', aggregation: 'SUM' }],
      filters: [{ field: 'stat_date', operator: 'between', value: ['2026-06-01', '2026-06-30'] }],
      inputNodeId: 'sales_with_brush',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain('SUM("__dedupe_value")');
    expect(sql).toContain('MAX("t2"."__selected_0") AS "__dedupe_value"');
    expect(sql).toContain('GROUP BY "t0"."stat_date", "t0"."sku"');
    expect(sql).not.toContain('SUM(COALESCE("t2"."__selected_0", 0)) AS "brush_total_fee"');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData builds ratio measures as aggregate numerator divided by aggregate denominator', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ owner: 'Alice', completion_rate: '53.84' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_completion',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'chart_completion',
            nodeType: 'chart',
            inputNodeId: 'source_sales',
            config: { chartType: 'combo' },
          },
        ],
      },
      queryPlan: {
        chartId: 'chart_completion',
        inputNodeId: 'source_sales',
        dimensions: [{ id: 'owner', field: 'owner' }],
        measures: [
          {
            id: 'completion_rate',
            kind: 'ratio',
            numerator: { field: 'actual_sales', aggregation: 'SUM' },
            denominator: { field: 'budget_target', aggregation: 'SUM' },
            multiplier: 100,
          },
        ],
        filters: [],
        requiredFields: ['owner', 'actual_sales', 'budget_target'],
        cacheFields: ['owner', 'actual_sales', 'budget_target'],
        fingerprint: 'ratio-query-plan',
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).toContain(
      '(SUM("t0"."actual_sales")) / NULLIF((SUM("t0"."budget_target")), 0) * 100 AS "completion_rate"',
    );
    expect(sql).not.toContain('COALESCE((SUM("t0"."actual_sales")) / NULLIF((SUM("t0"."budget_target")), 0), 0)');
    expect(sql).not.toContain('SUM("t0"."completion_rate")');
    expect(sql).not.toContain('RATIO("t0"."completion_rate")');
    expect(end).toHaveBeenCalled();
  });

  it('queryAnalysisData never emits database RATIO functions for incomplete ratio measures', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ owner: 'Alice', actual_sales: '700', completion_rate: '0' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.queryAnalysisData('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        chartNodeId: 'chart_completion',
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'chart_completion',
            nodeType: 'chart',
            inputNodeId: 'source_sales',
            config: { chartType: 'combo' },
          },
        ],
      },
      dimensions: ['owner'],
      measures: [
        { field: 'actual_sales', aggregation: 'SUM', alias: 'actual_sales' },
        { field: 'completion_rate', aggregation: 'RATIO', metricKind: 'ratio', alias: 'completion_rate' },
      ],
      inputNodeId: 'source_sales',
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).not.toMatch(/\bRATIO\s*\(/i);
    expect(sql).toContain('NULL AS "completion_rate"');
    expect(end).toHaveBeenCalled();
  });

  it('previewAnalysisTable normalizes invalid groupBy aggregation methods before SQL generation', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ owner: 'Alice', completion_rate: '0' }] });
    const end = jest.fn().mockResolvedValue(undefined);

    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));

    const service = createService({
      id: '8',
      datasetId: '1',
      selectedTable: 'sales',
      status: CommonStatus.ACTIVE,
      flowConfig: [],
    });

    await service.previewAnalysisTable('8', {
      selectedTable: 'sales',
      flowConfig: {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source_sales',
            nodeType: 'source',
            config: { datasetId: '1', tableName: 'sales', label: 'sales' },
          },
          {
            nodeId: 'group_completion',
            nodeType: 'groupBy',
            inputNodeId: 'source_sales',
            outputNodeId: 'group_completion_out',
            config: {
              groupFields: ['owner'],
              aggregations: [{ field: 'completion_rate', method: 'RATIO', alias: 'completion_rate' }],
            },
          },
        ],
      },
    });

    const sql = query.mock.calls[1][0] as string;
    expect(sql).not.toMatch(/\bRATIO\s*\(/i);
    expect(sql).toContain('SUM("t0"."completion_rate") AS "completion_rate"');
    expect(end).toHaveBeenCalled();
  });
});
