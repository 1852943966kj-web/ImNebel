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
            orderBy: [{ field: 'sales', direction: 'desc' }],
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
