import {
  DashboardChangeJournalEntity,
  DashboardComponentDependencyEntity,
  DashboardEntity,
  DashboardRevisionStateEntity,
  DashboardVersionEntity,
} from '../../database';
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';
import { DashboardService } from './dashboard.service';

function createRepository(items: any[] = []) {
  const repository: any = {
    items,
    findOne: jest.fn(async () => repository.items[0] ?? null),
    find: jest.fn(async () => [...repository.items]),
    findAndCount: jest.fn(async () => [[...repository.items], repository.items.length]),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => {
      const index = repository.items.findIndex((item: any) =>
        item === payload || (payload.id !== undefined && item.id === payload.id),
      );
      if (index >= 0) repository.items[index] = payload;
      else repository.items.push(payload);
      return payload;
    }),
    delete: jest.fn(async (where: any) => {
      const previousLength = repository.items.length;
      repository.items = repository.items.filter((item: any) =>
        !Object.entries(where).every(([key, value]) => item[key] === value),
      );
      return { affected: previousLength - repository.items.length };
    }),
    remove: jest.fn(async (payload: any) => {
      repository.items = repository.items.filter((item: any) => item !== payload && item.id !== payload.id);
      return payload;
    }),
  };
  return repository;
}

function createService(analysisService: Record<string, any> = {}) {
  const repo = () => createRepository();
  return new DashboardService(
    repo() as any,
    repo() as any,
    analysisService as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
    repo() as any,
  );
}

function createPersistenceHarness(options: { versionSaveError?: Error } = {}) {
  const dashboard = {
    id: 'dash1',
    dashboardName: '旧名称',
    currentVersionNo: 1,
  };
  const version = {
    id: 'version1',
    dashboardId: 'dash1',
    versionNo: 1,
    versionNote: '初始版本',
    configJson: {},
    isCurrent: true,
  };
  const revisionState = {
    dashboardId: 'dash1',
    configRevision: '1',
    journalRevision: '0',
    journalFloorRevision: '0',
    analysisSetFingerprint: '',
    dataRevision: '0',
  };
  const dashboardRepository = createRepository([dashboard]);
  const versionRepository = createRepository([version]);
  if (options.versionSaveError) {
    versionRepository.save.mockRejectedValue(options.versionSaveError);
  }
  const revisionStateRepository = createRepository([revisionState]);
  const dependencyRepository = createRepository();
  const journalRepository = createRepository();
  const repositories = new Map<any, ReturnType<typeof createRepository>>([
    [DashboardEntity, dashboardRepository],
    [DashboardVersionEntity, versionRepository],
    [DashboardRevisionStateEntity, revisionStateRepository],
    [DashboardComponentDependencyEntity, dependencyRepository],
    [DashboardChangeJournalEntity, journalRepository],
  ]);
  const manager = {
    query: jest.fn(async () => undefined),
    getRepository: jest.fn((entity: any) => {
      const repository = repositories.get(entity);
      if (!repository) throw new Error(`Missing fake repository for ${entity?.name}`);
      return repository;
    }),
  };
  const state = {
    transactionResolved: false,
    transactionRejected: false,
  };
  const dataSource = {
    transaction: jest.fn(async (work: (activeManager: any) => Promise<any>) => {
      const snapshots = [...new Set(repositories.values())].map((repository) => ({
        repository,
        items: repository.items.map((item: any) => ({
          reference: item,
          value: JSON.parse(JSON.stringify(item)),
        })),
      }));
      try {
        const result = await work(manager);
        state.transactionResolved = true;
        return result;
      } catch (error) {
        for (const snapshot of snapshots) {
          for (const item of snapshot.items) {
            for (const key of Object.keys(item.reference)) delete item.reference[key];
            Object.assign(item.reference, item.value);
          }
          snapshot.repository.items = snapshot.items.map((item) => item.reference);
        }
        state.transactionRejected = true;
        throw error;
      }
    }),
  };

  return {
    dashboard,
    version,
    revisionState,
    dashboardRepository,
    versionRepository,
    revisionStateRepository,
    dependencyRepository,
    journalRepository,
    manager,
    dataSource,
    state,
  };
}

function createAtomicServiceHarness(options: { versionSaveError?: Error } = {}) {
  const persistence = createPersistenceHarness(options);
  const outerDashboardRepository = createRepository([{ ...persistence.dashboard }]);
  const outerVersionRepository = createRepository([{ ...persistence.version }]);
  const revisionService = new DashboardRevisionService(persistence.dataSource as any);
  const previewCacheService = { clearDashboard: jest.fn() };
  const service = new (DashboardService as any)(
    outerDashboardRepository,
    outerVersionRepository,
    {},
    ...Array.from({ length: 13 }, () => createRepository()),
    undefined,
    undefined,
    undefined,
    revisionService,
    previewCacheService,
    persistence.dataSource,
  ) as DashboardService;

  return {
    service,
    persistence,
    outerDashboardRepository,
    outerVersionRepository,
    previewCacheService,
  };
}

describe('DashboardService config normalization', () => {
  it('writes filter components with canonical option source and target mappings', () => {
    const service = createService() as any;

    const normalized = service.normalizeConfig({
      components: [{
        id: 'filter1',
        componentCode: 'filter_1',
        innerType: 'filter',
        filterConfig: {
          filterType: 'checkbox',
          analysisTableId: 'analysis1',
          field: 'store_name',
          options: [{ label: 'legacy', value: 'legacy' }],
          linkageTargets: ['chart1'],
          fieldMapping: { chart1: 'shop' },
          targetMappings: [{
            componentId: 'chart1',
            field: 'shop',
            sourceType: 'analysis',
            sourceId: 'analysis1',
          }],
        },
      }],
      filters: [],
      layout: [],
      interactions: [],
      drilldowns: [],
    });

    expect(normalized.components[0].filterConfig).toEqual({
      filterType: 'checkbox',
      optionSource: {
        mode: 'field',
        sourceType: 'analysis',
        sourceId: 'analysis1',
        field: 'store_name',
      },
      targetMappings: [{
        componentId: 'chart1',
        field: 'shop',
        sourceType: 'analysis',
        sourceId: 'analysis1',
        status: 'ok',
      }],
    });
  });

  it('preserves an explicitly empty canonical target set instead of restoring legacy targets', () => {
    const service = createService() as any;
    const normalized = service.normalizeConfig({
      components: [
        {
          id: 'chart1',
          innerType: 'chart',
          viewConfig: { analysisTableId: 'analysis1' },
        },
        {
          id: 'filter1',
          innerType: 'filter',
          filterConfig: {
            filterType: 'select',
            field: 'legacy_region',
            linkageTargets: ['chart1'],
            fieldMapping: { chart1: 'legacy_region' },
            targetMappings: [],
          },
        },
      ],
      filters: [],
      layout: [],
      interactions: [],
      drilldowns: [],
    });

    expect(normalized.components[1].filterConfig.targetMappings).toEqual([]);
  });

  it('derives a legacy option source from the complete target consensus before stale top-level ids', () => {
    const service = createService() as any;
    const chartA = { id: 'chart-a', innerType: 'chart', viewConfig: { analysisTableId: 'analysis-current' } };
    const chartB = { id: 'chart-b', innerType: 'chart', viewConfig: { analysisTableId: 'analysis-current' } };
    const filter = {
      id: 'filter-source',
      innerType: 'filter',
      filterConfig: {
        filterType: 'select',
        field: 'store_name',
        datasetId: 'stale-dataset-id',
        targetMappings: [
          { componentId: 'chart-a', field: 'region' },
          { componentId: 'chart-b', field: 'shop' },
        ],
      },
    };

    const first = service.normalizeConfig({
      components: [chartA, chartB, filter],
      filters: [], layout: [], interactions: [], drilldowns: [],
    });
    const second = service.normalizeConfig({
      components: [chartA, chartB, {
        ...filter,
        filterConfig: {
          ...filter.filterConfig,
          targetMappings: [...filter.filterConfig.targetMappings].reverse(),
        },
      }],
      filters: [], layout: [], interactions: [], drilldowns: [],
    });

    const firstSource = first.components[2].filterConfig.optionSource;
    const secondSource = second.components[2].filterConfig.optionSource;
    expect(firstSource).toEqual({
      mode: 'field', sourceType: 'analysis', sourceId: 'analysis-current', field: 'store_name',
    });
    expect(secondSource).toEqual(firstSource);
  });

  it('keeps a cross-source legacy option source pending instead of guessing from stale ids', () => {
    const service = createService() as any;
    const normalized = service.normalizeConfig({
      components: [
        { id: 'chart-a', innerType: 'chart', viewConfig: { analysisTableId: 'analysis-a' } },
        { id: 'chart-b', innerType: 'chart', viewConfig: { analysisTableId: 'analysis-b' } },
        {
          id: 'filter-source',
          innerType: 'filter',
          filterConfig: {
            filterType: 'select',
            field: 'store_name',
            datasetId: 'stale-dataset-id',
            targetMappings: [
              { componentId: 'chart-a', field: 'region' },
              { componentId: 'chart-b', field: 'shop' },
            ],
          },
        },
      ],
      filters: [], layout: [], interactions: [], drilldowns: [],
    });

    expect(normalized.components[2].filterConfig.optionSource).toMatchObject({
      mode: 'field', sourceId: '', field: 'store_name',
    });
  });

  it('removes retired stored chart presentation fields while preserving supported overrides', () => {
    const service = createService() as any;

    const normalized = service.normalizeConfig({
      components: [{
        id: 'chart1',
        componentCode: 'chart_1',
        viewConfig: {
          dashboardOverrides: {
            themeRole: 'panel',
            layoutVariant: 'business',
            layoutSlot: 'staff',
            visual: {
              label: { density: 'auto', visible: true },
              showLabel: true,
              themeRole: 'panel',
              labelDensity: 'auto',
            },
          },
        },
      }],
      filters: [],
      layout: [{ componentCode: 'chart_1' }],
      interactions: [],
      drilldowns: [],
    });

    expect(normalized.components[0].viewConfig.dashboardOverrides).toEqual({
      themeRole: 'panel',
      layoutVariant: 'business',
      layoutSlot: 'staff',
      visual: {
        label: { visible: true },
        showLabel: true,
        themeRole: 'panel',
      },
    });
  });

  it('returns normalized resolved overrides instead of restoring a retired persisted copy', () => {
    const service = createService() as any;

    const resolved = service.resolvedViewConfig(
      {
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
        chartType: 'bar',
        xField: ['month'],
        yFields: [{ field: 'sales', aggregation: 'SUM' }],
        analysisFilters: [],
        dashboardOverrides: {
          themeRole: 'panel',
          visual: { label: { visible: true }, showLabel: true },
        },
      },
      {
        dashboardOverrides: {
          themeRole: 'panel',
          visual: {
            label: { density: 'auto', visible: true },
            showLabel: true,
            labelDensity: 'auto',
          },
        },
      },
      { status: 'ready', projection: { outputFields: ['month', 'sales'] } },
    );

    expect(resolved.dashboardOverrides).toEqual({
      themeRole: 'panel',
      visual: { label: { visible: true }, showLabel: true },
    });
  });

  it('ignores dashboard-owned sort overrides when refreshing analysis definitions', () => {
    const service = createService() as any;

    const resolved = service.resolvedViewConfig(
      {
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
        chartType: 'bar',
        xField: ['month'],
        yFields: [{ field: 'sales', aggregation: 'SUM' }],
        sortField: 'sales',
        sortDirection: 'desc',
        analysisFilters: [],
      },
      {
        sortField: 'gross_profit',
        sortDirection: 'asc',
        clickLinkage: { enabled: true, sourceField: 'month', targets: [] },
        dashboardOverrides: {
          layoutVariant: 'business',
          layoutSlot: 'primary-chart',
          layoutGeometryCustomized: true,
        },
      },
      { projection: { outputFields: ['month', 'sales', 'gross_profit'] } },
    );

    expect(resolved.sortField).toBe('sales');
    expect(resolved.sortDirection).toBe('desc');
    expect(resolved.clickLinkage).toEqual({ enabled: true, sourceField: 'month', targets: [] });
    expect(resolved.dashboardOverrides).toEqual({
      layoutVariant: 'business',
      layoutSlot: 'primary-chart',
      layoutGeometryCustomized: true,
    });
  });

  it('uses runtime queryPlan.orderBy unchanged for live dashboard preview analysis queries', async () => {
    const expectedOrderBy = [
      { field: 'sales', direction: 'desc' },
      { field: 'region', direction: 'asc' },
    ];
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: {
          rows: [{ region: '华东', sales: 100 }],
          total: 1,
          diagnostics: [{ code: 'SORT_FIELD_UNAVAILABLE', field: 'gross_profit', message: '排序字段不可用' }],
        },
      }),
      queryPublishedAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    const result = await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            sortField: 'gross_profit',
            sortDirection: 'asc',
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: { kind: 'analysis', analysisTableId: 'analysis1' },
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              encodings: { x: ['region'], y: ['sales'] },
              visual: {},
              interaction: {},
            },
            queryPlanSnapshot: {
              chartId: 'chart1',
              inputNodeId: 'source_out',
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
              filters: [],
              orderBy: expectedOrderBy,
              sort: expectedOrderBy[0],
              requiredFields: ['region', 'sales'],
              cacheFields: ['region', 'sales'],
              fingerprint: 'runtime-order-contract',
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'manualRefresh' },
    );

    expect(analysisService.queryPublishedAnalysisDataBatch).not.toHaveBeenCalled();
    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: expectedOrderBy,
            queryPlan: expect.objectContaining({
              orderBy: expectedOrderBy,
              sort: expectedOrderBy[0],
            }),
          }),
        }),
      ]),
    );
    expect(result.components[0].diagnostics).toEqual([
      expect.objectContaining({
        code: 'SORT_FIELD_UNAVAILABLE',
        field: 'gross_profit',
      }),
    ]);
  });

  it('normalizes legacy dashboard sortField without direction to ascending order with dimension tie-breaker', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            sortField: 'sales',
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'manualRefresh' },
    );

    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: [
              { field: 'sales', direction: 'asc' },
              { field: 'region', direction: 'asc' },
            ],
          }),
        }),
      ]),
    );
  });

  it('projects metric alias order fields to source cache fields for live dashboard preview analysis queries', async () => {
    const expectedOrderBy = [
      { field: 'metric_sales', direction: 'desc' },
      { field: 'category', direction: 'asc' },
    ];
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: {
          rows: [{ category: 'A', metric_sales: 300 }],
          total: 1,
        },
      }),
      queryPublishedAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '分类销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['category'],
            yFields: [{ id: 'metric_sales', field: 'sales', aggregation: 'SUM', alias: 'metric_sales' }],
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: { kind: 'analysis', analysisTableId: 'analysis1' },
              dimensions: [{ id: 'category', field: 'category' }],
              measures: [{ id: 'metric_sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              encodings: { x: ['category'], y: ['metric_sales'] },
              visual: {},
              interaction: {},
            },
            queryPlanSnapshot: {
              chartId: 'chart1',
              inputNodeId: 'source_out',
              dimensions: [{ id: 'category', field: 'category' }],
              measures: [{ id: 'metric_sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              filters: [],
              orderBy: expectedOrderBy,
              sort: expectedOrderBy[0],
              requiredFields: ['category', 'sales', 'metric_sales'],
              cacheFields: ['category', 'sales', 'metric_sales'],
              fingerprint: 'legacy-alias-cache-plan',
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'manualRefresh' },
    );

    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: expectedOrderBy,
            cacheFields: ['category', 'sales'],
            queryPlan: expect.objectContaining({
              orderBy: expectedOrderBy,
              requiredFields: ['category', 'sales'],
              cacheFields: ['category', 'sales'],
            }),
          }),
        }),
      ]),
    );
  });

  it('projects canonical ratio order fields to numerator and denominator cache fields for legacy dashboard snapshots', async () => {
    const expectedOrderBy = [
      { field: 'completion_rate', direction: 'desc' },
      { field: 'owner', direction: 'asc' },
    ];
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: {
          rows: [{ owner: '张三', completion_rate: 92.5 }],
          total: 1,
        },
      }),
      queryPublishedAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '负责人完成率',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['owner'],
            yFields: [{
              field: 'completion_rate',
              aggregation: 'RATIO',
              metricKind: 'ratio',
              numeratorField: 'actual_sales',
              denominatorField: 'budget_target',
              alias: 'completion_rate',
            }],
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: { kind: 'analysis', analysisTableId: 'analysis1' },
              dimensions: [{ id: 'owner', field: 'owner' }],
              measures: [{
                id: 'completion_rate',
                kind: 'ratio',
                numerator: { field: 'actual_sales', aggregation: 'SUM' },
                denominator: { field: 'budget_target', aggregation: 'SUM' },
                multiplier: 100,
              }],
              encodings: { x: ['owner'], y: ['completion_rate'] },
              visual: {},
              interaction: {},
            },
            queryPlanSnapshot: {
              chartId: 'chart1',
              inputNodeId: 'source_out',
              dimensions: [{ id: 'owner', field: 'owner' }],
              measures: [{
                id: 'completion_rate',
                kind: 'ratio',
                numerator: { field: 'actual_sales', aggregation: 'SUM' },
                denominator: { field: 'budget_target', aggregation: 'SUM' },
                multiplier: 100,
              }],
              filters: [],
              orderBy: expectedOrderBy,
              sort: expectedOrderBy[0],
              requiredFields: ['owner', 'completion_rate', 'actual_sales', 'budget_target'],
              cacheFields: ['owner', 'completion_rate', 'actual_sales', 'budget_target'],
              fingerprint: 'legacy-ratio-cache-plan',
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'manualRefresh' },
    );

    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: expectedOrderBy,
            cacheFields: ['owner', 'actual_sales', 'budget_target'],
            queryPlan: expect.objectContaining({
              orderBy: expectedOrderBy,
              requiredFields: ['owner', 'actual_sales', 'budget_target'],
              cacheFields: ['owner', 'actual_sales', 'budget_target'],
            }),
          }),
        }),
      ]),
    );
  });

  it('uses frozen publish query plan sort when portal bundle components carry stale live sort fields', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    const result = await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            sortField: 'gross_profit',
            sortDirection: 'asc',
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'clickLinkage' },
      {
        chart1: {
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
          requiredFields: ['region', 'sales'],
          analysisFilters: [],
          orderBy: [
            { field: 'sales', direction: 'desc' },
            { field: 'region', direction: 'asc' },
          ],
          sort: { field: 'sales', direction: 'desc' },
        },
      },
    );

    expect(result.components[0]).toMatchObject({
      componentCode: 'chart_1',
      status: 'fresh',
      elapsedMs: expect.any(Number),
    });
    expect(result.cache).toEqual({ hitCount: 0, missCount: 1 });
    expect(analysisService.queryAnalysisDataBatch).not.toHaveBeenCalled();
    expect(analysisService.queryAnalysisData).not.toHaveBeenCalled();
    expect(analysisService.queryPublishedAnalysisDataBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisTableId: 'analysis1',
        inputNodeId: 'source_out',
        flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
      }),
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: [
              { field: 'sales', direction: 'desc' },
              { field: 'region', direction: 'asc' },
            ],
          }),
        }),
      ]),
    );
  });

  it('uses the frozen analysis chart dataset when the legacy top-level datasetId is absent', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: {
                kind: 'analysis',
                analysisTableId: 'analysis1',
                datasetId: 'dataset1',
                inputNodeId: 'source_out',
              },
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              encodings: { x: ['region'], y: ['sales'] },
              visual: {},
              interaction: {},
            },
            queryPlanSnapshot: {
              chartId: 'chart1',
              inputNodeId: 'source_out',
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
              filters: [],
              requiredFields: ['region', 'sales'],
              cacheFields: ['region', 'sales'],
              fingerprint: 'published-dataset-contract',
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'initialLoad' },
      {
        chart1: {
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
          requiredFields: ['region', 'sales'],
          analysisFilters: [],
        },
      },
    );

    expect(analysisService.queryPublishedAnalysisDataBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisTableId: 'analysis1',
        datasetId: 'dataset1',
      }),
      expect.any(Array),
    );
  });

  it('does not let legacy frozen sort without orderBy override runtime queryPlan ordering', async () => {
    const runtimeOrderBy = [{ field: 'region', direction: 'asc' }];
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: { kind: 'analysis', analysisTableId: 'analysis1' },
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              encodings: { x: ['region'], y: ['sales'] },
              visual: {},
              interaction: {},
            },
            queryPlanSnapshot: {
              chartId: 'chart1',
              inputNodeId: 'source_out',
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
              filters: [],
              orderBy: runtimeOrderBy,
              sort: runtimeOrderBy[0],
              requiredFields: ['region', 'sales'],
              cacheFields: ['region', 'sales'],
              fingerprint: 'runtime-order-contract',
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'clickLinkage' },
      {
        chart1: {
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
          requiredFields: ['region', 'sales'],
          analysisFilters: [],
          sort: { field: 'sales', direction: 'desc' },
        },
      },
    );

    expect(analysisService.queryPublishedAnalysisDataBatch).toHaveBeenCalledWith(
      expect.objectContaining({ analysisTableId: 'analysis1' }),
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: runtimeOrderBy,
            queryPlan: expect.objectContaining({
              orderBy: runtimeOrderBy,
              sort: runtimeOrderBy[0],
            }),
          }),
        }),
      ]),
    );
  });

  it('normalizes legacy runtime queryPlan.sort without direction through the shared ascending fallback', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            sortField: 'sales',
            sortDirection: '',
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: { kind: 'analysis', analysisTableId: 'analysis1' },
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              encodings: { x: ['region'], y: ['sales'] },
              visual: {},
              interaction: {},
            },
            queryPlanSnapshot: {
              chartId: 'chart1',
              inputNodeId: 'source_out',
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
              filters: [],
              sort: { field: 'sales' },
              requiredFields: ['region', 'sales'],
              cacheFields: ['region', 'sales'],
              fingerprint: 'legacy-sort-without-direction',
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'clickLinkage' },
      {
        chart1: {
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
          requiredFields: ['region', 'sales'],
          analysisFilters: [],
        },
      },
    );

    expect(analysisService.queryPublishedAnalysisDataBatch).toHaveBeenCalledWith(
      expect.objectContaining({ analysisTableId: 'analysis1' }),
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: [
              { field: 'sales', direction: 'asc' },
              { field: 'region', direction: 'asc' },
            ],
            queryPlan: expect.objectContaining({
              orderBy: [
                { field: 'sales', direction: 'asc' },
                { field: 'region', direction: 'asc' },
              ],
              sort: { field: 'sales', direction: 'asc' },
            }),
          }),
        }),
      ]),
    );
  });

  it('uses shared normalization for legacy sortOrder in published preview payloads', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
            sortField: 'sales',
            sortDirection: '',
            sortOrder: 'desc',
            chartSpecSnapshot: {
              version: 2,
              id: 'chart1',
              chartType: 'bar',
              dataSource: { kind: 'analysis', analysisTableId: 'analysis1' },
              dimensions: [{ id: 'region', field: 'region' }],
              measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
              encodings: { x: ['region'], y: ['sales'] },
              visual: {},
              interaction: {},
            },
          },
        }],
        filters: [],
      },
      { componentIds: ['chart1'], refreshReason: 'clickLinkage' },
      {
        chart1: {
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
          requiredFields: ['region', 'sales'],
          analysisFilters: [],
        },
      },
    );

    expect(analysisService.queryPublishedAnalysisDataBatch).toHaveBeenCalledWith(
      expect.objectContaining({ analysisTableId: 'analysis1' }),
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            orderBy: [
              { field: 'sales', direction: 'desc' },
              { field: 'region', direction: 'asc' },
            ],
          }),
        }),
      ]),
    );
  });

  it('uses server revision context instead of client supplied revision fields for published preview queries', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn(),
      queryPublishedAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', sales: 100 }], total: 1 },
      }),
      queryPublishedAnalysisData: jest.fn(),
    };
    const service = createService(analysisService) as any;

    await service.previewDashboardFromConfig(
      { id: 'dash1' },
      {
        components: [{
          id: 'chart1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          viewConfig: {
            analysisTableId: 'analysis1',
            datasetId: 'dataset1',
            sourceRevision: 'published-source-1',
            sourceFingerprint: 'fingerprint-1',
            inputNodeId: 'source_out',
            chartType: 'bar',
            xField: ['region'],
            yFields: [{ field: 'sales', aggregation: 'SUM' }],
          },
        }],
        filters: [],
      },
      {
        componentIds: ['chart1'],
        refreshReason: 'filterChange',
        sourceRevision: 'client-old-source',
        dataRevision: 'client-old-data',
        permissionRevision: 'client-old-permission',
        userScopeFingerprint: 'client-old-scope',
      },
      {
        chart1: {
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_chart' }] },
          requiredFields: ['region', 'sales'],
          analysisFilters: [],
        },
      },
      {
        dashboardId: 'dash1',
        dashboardConfigRevision: 'config-live',
        journalRevision: 'journal-live',
        analysisSetFingerprint: 'analysis-live',
        dataRevision: 'live-data-2',
        permissionRevision: 'live-permission-3',
        components: [{
          componentId: 'chart1',
          definitionRevision: 'live-source-4',
          dataDependencyRevision: 'live-data-component-5',
        }],
      },
    );

    expect(analysisService.queryPublishedAnalysisDataBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceRevision: 'published-source-1',
        dataRevision: 'live-data-2',
        permissionRevision: 'live-permission-3',
        userScopeFingerprint: expect.not.stringContaining('client-old-scope'),
      }),
      expect.arrayContaining([
        expect.objectContaining({
          payload: expect.objectContaining({
            sourceRevision: 'published-source-1',
            dataRevision: 'live-data-2',
            permissionRevision: 'live-permission-3',
            userScopeFingerprint: expect.not.stringContaining('client-old-scope'),
          }),
        }),
      ]),
    );
  });
});

describe('Dashboard draft persistence transactions', () => {
  const payload = {
    dashboardName: '  新名称  ',
    components: [{
      id: 'component1',
      componentCode: 'component_1',
      viewConfig: {
        analysisTableId: 'analysis1',
        inputNodeId: 'input1',
        datasetId: 'dataset1',
      },
    }],
    filters: [],
    layout: [{ componentCode: 'component_1' }],
    interactions: [],
    drilldowns: [],
  };

  it('fails explicitly instead of partially saving when revision persistence is unavailable', async () => {
    const service = createService() as any;
    service.dashboardRepository.items.push({ id: 'dash1', dashboardName: '旧名称' });

    await expect(service.saveDashboardConfig(
      'dash1',
      payload,
      '"config:dash1:1"',
    )).rejects.toThrow('Dashboard revision service is not configured');

    expect(service.dashboardRepository.findOne).not.toHaveBeenCalled();
    expect(service.dashboardRepository.save).not.toHaveBeenCalled();
    expect(service.dashboardVersionRepository.findOne).not.toHaveBeenCalled();
    expect(service.dashboardVersionRepository.save).not.toHaveBeenCalled();
  });

  it('uses the supplied manager and locks the dashboard before reading revision state', async () => {
    const persistence = createPersistenceHarness();
    const revisionService = new DashboardRevisionService(persistence.dataSource as any);

    await (revisionService.compareAndCommitConfig as any)({
      dashboardId: 'dash1',
      expectedConfigRevision: '1',
      config: {},
      components: payload.components.map((component) => ({
        componentId: component.id,
        analysisTableId: component.viewConfig.analysisTableId,
        inputNodeId: component.viewConfig.inputNodeId,
        datasetId: component.viewConfig.datasetId,
      })),
    }, persistence.manager);

    expect(persistence.dataSource.transaction).not.toHaveBeenCalled();
    expect(persistence.manager.query).toHaveBeenCalledTimes(1);
    expect(persistence.manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['dashboard-config:dash1'],
    );
    expect(persistence.manager.query.mock.invocationCallOrder[0])
      .toBeLessThan(persistence.revisionStateRepository.findOne.mock.invocationCallOrder[0]);
    expect(persistence.revisionStateRepository.save).toHaveBeenCalled();
    expect(persistence.dependencyRepository.delete).toHaveBeenCalledWith({ dashboardId: 'dash1' });
    expect(persistence.dependencyRepository.save).toHaveBeenCalled();
    expect(persistence.journalRepository.save).toHaveBeenCalled();
  });

  it('saves dashboard, version, revisions, dependencies, and journal with one manager', async () => {
    const harness = createAtomicServiceHarness();
    harness.previewCacheService.clearDashboard.mockImplementation(() => {
      expect(harness.persistence.state.transactionResolved).toBe(true);
    });
    (harness.service as any).previewResultCache.set('dash1:preview', { expiresAt: Infinity, value: {} });
    (harness.service as any).previewPending.set('dash1:pending', Promise.resolve({}));

    const result = await harness.service.saveDashboardConfig(
      'dash1',
      payload as any,
      '"config:dash1:1"',
    );

    expect(result).toEqual({ configRevision: '2', journalRevision: '1' });
    expect(harness.persistence.dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(harness.outerDashboardRepository.findOne).not.toHaveBeenCalled();
    expect(harness.outerDashboardRepository.save).not.toHaveBeenCalled();
    expect(harness.outerVersionRepository.findOne).not.toHaveBeenCalled();
    expect(harness.outerVersionRepository.save).not.toHaveBeenCalled();
    for (const entity of [
      DashboardEntity,
      DashboardVersionEntity,
      DashboardRevisionStateEntity,
      DashboardComponentDependencyEntity,
      DashboardChangeJournalEntity,
    ]) {
      expect(harness.persistence.manager.getRepository).toHaveBeenCalledWith(entity);
    }
    expect(harness.persistence.dashboardRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'dash1', dashboardName: '新名称' }),
    );
    expect(harness.persistence.versionRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        dashboardId: 'dash1',
        configJson: expect.not.objectContaining({ dashboardName: expect.anything() }),
      }),
    );
    expect(harness.persistence.revisionState).toMatchObject({
      configRevision: '2',
      journalRevision: '1',
    });
    expect(harness.persistence.dependencyRepository.items).toEqual([
      expect.objectContaining({ dashboardId: 'dash1', componentId: 'component1' }),
    ]);
    expect(harness.persistence.journalRepository.items).toEqual([
      expect.objectContaining({ dashboardId: 'dash1', journalRevision: '1', kind: 'config' }),
    ]);
    expect(harness.previewCacheService.clearDashboard).toHaveBeenCalledWith('dash1');
    expect((harness.service as any).previewResultCache.has('dash1:preview')).toBe(false);
    expect((harness.service as any).previewPending.has('dash1:pending')).toBe(false);
  });

  it('rejects the whole transaction and preserves caches when version persistence fails', async () => {
    const versionSaveError = new Error('version save failed');
    const harness = createAtomicServiceHarness({ versionSaveError });
    const stateBeforeTransaction = JSON.parse(JSON.stringify({
      dashboard: harness.persistence.dashboard,
      version: harness.persistence.version,
      revisionState: harness.persistence.revisionState,
      dependencies: harness.persistence.dependencyRepository.items,
      journal: harness.persistence.journalRepository.items,
    }));
    (harness.service as any).previewResultCache.set('dash1:preview', { expiresAt: Infinity, value: {} });
    (harness.service as any).previewPending.set('dash1:pending', Promise.resolve({}));

    await expect(harness.service.saveDashboardConfig(
      'dash1',
      payload as any,
      '"config:dash1:1"',
    )).rejects.toBe(versionSaveError);

    expect(harness.persistence.state.transactionRejected).toBe(true);
    expect(harness.outerVersionRepository.save).not.toHaveBeenCalled();
    expect(harness.persistence.dashboardRepository.save).not.toHaveBeenCalled();
    expect(harness.previewCacheService.clearDashboard).not.toHaveBeenCalled();
    expect((harness.service as any).previewResultCache.has('dash1:preview')).toBe(true);
    expect((harness.service as any).previewPending.has('dash1:pending')).toBe(true);
    expect({
      dashboard: harness.persistence.dashboard,
      version: harness.persistence.version,
      revisionState: harness.persistence.revisionState,
      dependencies: harness.persistence.dependencyRepository.items,
      journal: harness.persistence.journalRepository.items,
    }).toEqual(stateBeforeTransaction);
  });
});
