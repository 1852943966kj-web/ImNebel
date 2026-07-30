import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  DASHBOARD_PRESENTATION_POLICY,
  DASHBOARD_PRESENTATION_POLICY_VERSION,
  dashboardThemeRuntimeFingerprint,
  stableFingerprint,
} from '@sanqingqi/schemas';
import { DashboardResolutionService } from '../dashboard-resolution/dashboard-resolution.service';

function createRepository(items: any[] = []) {
  const matchesWhere = (item: any, where: any) =>
    Object.entries(where).every(([key, value]) => item[key] === value);

  return {
    items,
    find: jest.fn(async (options?: any) => {
      if (!options?.where) return [...items];
      return items.filter((item) => matchesWhere(item, options.where));
    }),
    findOne: jest.fn(async (options?: any) => {
      if (!options?.where) return items[0] ?? null;
      return items.find((item) => matchesWhere(item, options.where)) ?? null;
    }),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => {
      const list = Array.isArray(payload) ? payload : [payload];
      for (const item of list) {
        if (!item.id) item.id = String(items.length + 1);
        const index = items.findIndex((row) => row.id === item.id);
        if (index >= 0) items[index] = item;
        else items.push(item);
      }
      return payload;
    }),
    delete: jest.fn(async () => ({ affected: 1 })),
  };
}

describe('DashboardPublishBundleService', () => {
  function createService(options: {
    invalidDefinition?: boolean;
    incompleteProjection?: boolean;
    revisionContexts?: Array<Record<string, any>>;
    realResolution?: boolean;
  } = {}) {
    const dashboardRepository = createRepository([{ id: 'dash1' }]);
    const dashboardVersionRepository = createRepository([
      {
        id: 'version1',
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          canvasStyle: {
            themeId: 'modern-business',
            layoutMode: 'business',
            themeSnapshot: { id: 'client-forged-theme', chart: { palette: ['#FF00FF'] } },
          },
          components: [
            {
              id: 'chart1',
              componentCode: 'chart1',
              viewConfig: {
                analysisTableId: 'analysis1',
                analysisStepId: 'chart1',
                inputNodeId: 'source_out',
                titleOverride: 'Dashboard title',
                dashboardVisualOverrides: {
                  barRadius: 6,
                  component: { borderWidth: 4 },
                  layoutVariant: 'business',
                  layoutSlot: 'legacy-store',
                },
                dashboardOverrides: {
                  themeRole: 'hero',
                  layoutVariant: 'business',
                  layoutSlot: 'store',
                  layoutGeometryCustomized: true,
                  layoutGeometries: {
                    business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
                  },
                  visual: { label: { visible: true } },
                },
                metricCardLayout: 'equal-pair',
                metricCardSchemaVersion: 2,
                sortField: 'gross_profit',
                sortDirection: 'asc',
                clickLinkage: {
                  enabled: true,
                  sourceField: 'store_name',
                  targets: [{
                    componentId: 'chart2',
                    targetComponentId: 'chart2',
                    targetField: 'shop_name',
                    sourceComponentId: 'chart1',
                    sourceAnalysisTableId: 'analysis1',
                    targetAnalysisTableId: 'analysis2',
                    sourceInputNodeId: 'source_out',
                    targetInputNodeId: 'target_out',
                    compatibilityStatus: 'compatible',
                    explicit: true,
                  }],
                },
              },
            },
            {
              id: 'chart2',
              componentCode: 'chart2',
              viewConfig: {
                analysisTableId: 'analysis2',
                analysisStepId: 'chart2',
                inputNodeId: 'target_out',
                chartType: 'bar',
                xField: ['shop_name'],
                yFields: [{ field: 'stock', aggregation: 'SUM' }],
              },
            },
            {
              id: 'filter_region',
              componentCode: 'filter_region',
              innerType: 'filter',
              filterConfig: {
                field: 'region',
                targetMappings: [{
                  componentId: 'chart1',
                  field: 'region',
                  sourceType: 'analysis',
                  sourceId: 'analysis1',
                  sourceTableName: 'orders',
                  status: 'ok',
                }],
              },
            },
          ],
          layout: [],
          filters: [],
          interactions: [],
          drilldowns: [],
        },
      },
    ]);
    const resolutionRepository = createRepository([]);
    const frozenFlowSnapshot = {
      flowVersion: 2,
      nodes: [
        { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out' },
        { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out' },
      ],
    };
    const mockedDashboardResolutionService = {
      resolveComponent: jest.fn(async (_context: any, _dashboardOwnedState: any) => {
        if (options.invalidDefinition) {
          return {
            definition: null,
            status: 'invalidDefinition',
            issue: { componentId: 'chart1', code: 'FIELD_MISSING', message: 'FIELD_MISSING', missingFields: ['sales'] },
          };
        }
        const isSecondChart = _context?.componentId === 'chart2';
        return {
          status: 'ready',
          definition: {
            analysisTableId: isSecondChart ? 'analysis2' : 'analysis1',
            analysisStepId: isSecondChart ? 'chart2' : 'chart1',
            datasetId: isSecondChart ? 'dataset2' : 'dataset1',
            inputNodeId: isSecondChart ? 'target_out' : 'source_out',
            chartType: 'bar',
            title: isSecondChart ? '库存' : 'Dashboard title',
            xField: isSecondChart ? ['shop_name'] : ['month'],
            yFields: isSecondChart ? [{ field: 'stock', aggregation: 'SUM' }] : [{ field: 'sales', aggregation: 'SUM' }],
            barMeasures: [],
            lineMeasures: [],
            tableFields: [],
            metricItems: [],
            metricCardLayout: 'hero-support-1',
            sourceRef: {
              kind: 'analysisChart',
              analysisTableId: isSecondChart ? 'analysis2' : 'analysis1',
              analysisStepId: isSecondChart ? 'chart2' : 'chart1',
              chartAssetId: isSecondChart ? 'chart2' : 'chart1',
              sourceRevision: '1700000000000',
              sourceFingerprint: isSecondChart ? 'analysis-fingerprint-2' : 'analysis-fingerprint',
            },
            sortField: 'sales',
            sortDirection: 'desc',
            analysisFilters: [{ field: 'region', operator: 'in', value: ['east'] }],
            analysisVisualDefaults: { chart: { palette: ['#111111', '#222222'] } },
            sourceRevision: '1700000000000',
            sourceFingerprint: 'analysis-fingerprint',
          },
          projection: {
            inputNodeId: isSecondChart ? 'target_out' : 'source_out',
            outputFields: isSecondChart
              ? ['shop_name', 'stock']
              : options.incompleteProjection
                ? ['month', 'sales']
                : ['month', 'sales', 'region', 'store_name'],
            outputFieldsComplete: !options.incompleteProjection,
            frozenFlowSnapshot,
          },
        };
      }),
      resolveFilterOptionSource: jest.fn(async (source: any) => ({
        analysisStepId: source.analysisStepId || 'chart1',
        datasetId: 'dataset1',
        inputNodeId: source.inputNodeId || 'source_out',
        availableFields: ['month', 'sales', 'region', 'store_name'],
        flowSnapshot: frozenFlowSnapshot,
        sourceRevision: '1700000000000',
      })),
    };
    const dashboardResolutionService = options.realResolution
      ? new DashboardResolutionService(
          createRepository([
            {
              id: 'analysis1',
              datasetId: 'dataset1',
              updatedAt: new Date('2026-07-24T00:00:00.000Z'),
              flowConfig: {
                flowVersion: 2,
                nodes: [
                  { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['month', 'sales', 'region', 'store_name'] } },
                  { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['month'], yFields: [{ field: 'sales', aggregation: 'SUM' }] } },
                ],
              },
            },
            {
              id: 'analysis2',
              datasetId: 'dataset2',
              updatedAt: new Date('2026-07-24T00:00:00.000Z'),
              flowConfig: {
                flowVersion: 2,
                nodes: [
                  { nodeId: 'source2', nodeType: 'source', outputNodeId: 'target_out', config: { fields: ['shop_name', 'stock'] } },
                  { nodeId: 'chart2', nodeType: 'chart', inputNodeId: 'target_out', config: { chartType: 'bar', xField: ['shop_name'], yFields: [{ field: 'stock', aggregation: 'SUM' }] } },
                ],
              },
            },
          ]) as never,
          resolutionRepository as never,
          createRepository([]) as never,
        )
      : mockedDashboardResolutionService;
    const revisionContext = {
      dashboardId: 'dash1',
      dashboardConfigRevision: '6',
      journalRevision: '9',
      analysisSetFingerprint: 'analysis-set-1',
      dataRevision: '3',
      permissionRevision: '8',
      components: [
        { componentId: 'chart1', definitionRevision: '12', dataDependencyRevision: '2' },
        { componentId: 'chart2', definitionRevision: '15', dataDependencyRevision: '5' },
      ],
    };
    const revisionContexts = options.revisionContexts ?? [revisionContext, revisionContext];
    let revisionContextIndex = 0;
    const dashboardRevisionService = {
      getRevisionContext: jest.fn(async () => {
        const context = revisionContexts[Math.min(revisionContextIndex, revisionContexts.length - 1)];
        revisionContextIndex += 1;
        return context;
      }),
    };
    const { DashboardPublishBundleService } = require('./dashboard-publish-bundle.service');
    const service = new DashboardPublishBundleService(
      dashboardRepository,
      dashboardVersionRepository,
      resolutionRepository,
      dashboardResolutionService,
      dashboardRevisionService,
    );
    return {
      service,
      dashboardResolutionService,
      dashboardRevisionService,
      dashboardVersionRepository,
      revisionContext,
      frozenFlowSnapshot,
    };
  }

  it('builds a candidate that freezes flow, query plan and backend-normalized theme', async () => {
    const { service, dashboardResolutionService, revisionContext, frozenFlowSnapshot } = createService();

    const candidate = await service.buildCandidate('dash1');

    expect(dashboardResolutionService.resolveComponent).toHaveBeenCalledWith(
      expect.objectContaining({
        dashboardId: 'dash1',
        componentId: 'chart1',
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
      }),
      expect.objectContaining({
        titleOverride: 'Dashboard title',
        dashboardVisualOverrides: expect.objectContaining({
          barRadius: 6,
          component: { borderWidth: 4 },
        }),
        metricCardLayout: 'equal-pair',
        metricCardSchemaVersion: 2,
      }),
      expect.any(Object),
    );
    const dashboardOwnedState = dashboardResolutionService.resolveComponent.mock.calls[0][1];
    expect(dashboardOwnedState).toEqual(expect.not.objectContaining({
      sortField: expect.anything(),
      sortDirection: expect.anything(),
    }));
    expect(candidate).toMatchObject({
      dashboardId: 'dash1',
      dashboardConfigRevision: '6',
      dataRevision: '3',
      permissionRevision: '8',
      analysisRevisions: { analysis1: '1700000000000', analysis2: '1700000000000' },
      resolvedDefinitions: {
        chart1: expect.objectContaining({ sourceFingerprint: 'analysis-fingerprint' }),
      },
      queryPlans: {
        chart1: expect.objectContaining({
          componentId: 'chart1',
          analysisTableId: 'analysis1',
          inputNodeId: 'source_out',
          flowSnapshot: frozenFlowSnapshot,
          requiredFields: expect.arrayContaining(['month', 'sales', 'region']),
          analysisFilters: [{ field: 'region', operator: 'in', value: ['east'] }],
          sort: { field: 'sales', direction: 'desc' },
        }),
      },
    });
    expect(candidate.themeSnapshot).not.toMatchObject({ id: 'client-forged-theme' });
    expect(candidate.themeSnapshot).toMatchObject({
      id: expect.any(String),
      layoutMode: 'business',
      canvas: expect.any(Object),
      tokens: expect.any(Object),
      component: expect.any(Object),
      fingerprint: expect.any(String),
    });
    expect(candidate.themeFingerprint).toBe(dashboardThemeRuntimeFingerprint(candidate.themeSnapshot as any));
    expect((candidate.themeSnapshot as any).fingerprint).toBe(candidate.themeFingerprint);
    expect((candidate.themeSnapshot as any).component.borderWidth).toBe(1);
    expect(candidate.presentationPolicyVersion).toBe(DASHBOARD_PRESENTATION_POLICY_VERSION);
    expect(candidate.presentationPolicySnapshot).toEqual(DASHBOARD_PRESENTATION_POLICY);
    expect(candidate.presentationPolicySnapshot).not.toBe(DASHBOARD_PRESENTATION_POLICY);
    expect(candidate.presentationPolicyFingerprint).toBe(stableFingerprint(DASHBOARD_PRESENTATION_POLICY));
    expect(candidate.presentationPolicyFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(candidate.contextFingerprint).toBe(service.contextFingerprint(revisionContext));
    expect(candidate.layoutMode).toBe('business');
    expect(candidate.filterOptionPlans).toEqual({
      filter_region: {
        filterId: 'filter_region',
        sourceType: 'analysis',
        sourceId: 'analysis1',
        datasetId: 'dataset1',
        sourceTableName: 'orders',
        analysisStepId: 'chart1',
        inputNodeId: 'source_out',
        field: 'region',
        flowSnapshot: frozenFlowSnapshot,
        sourceRevision: '1700000000000',
      },
    });
    const publishedFilter = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');
    expect(publishedFilter.filterConfig).toEqual({
      filterType: 'select',
      optionSource: {
        mode: 'field',
        sourceType: 'analysis',
        sourceId: 'analysis1',
        sourceTableName: 'orders',
        field: 'region',
      },
      targetMappings: [{
        componentId: 'chart1',
        field: 'region',
        sourceType: 'analysis',
        sourceId: 'analysis1',
        sourceTableName: 'orders',
        status: 'ok',
      }],
    });
    expect(candidate.components.chart1).toMatchObject({
      componentId: 'chart1',
      sourceRef: {
        kind: 'analysisChart',
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
        chartAssetId: 'chart1',
        sourceRevision: '1700000000000',
        sourceFingerprint: 'analysis-fingerprint',
      },
      chartSpecSnapshot: { version: 2 },
      queryPlanSnapshot: { fingerprint: expect.any(String) },
      dashboardOverrides: {
        themeRole: 'hero',
        layoutVariant: 'business',
        layoutSlot: 'store',
        layoutGeometryCustomized: true,
        layoutGeometries: {
          business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
        },
        visual: { label: { visible: true } },
      },
      dataRevision: '3',
      permissionRevision: '8',
    });
    expect(candidate.runtimeMappings).toMatchObject({
      filters: [],
      interactions: [],
      drilldowns: [],
      fieldMappings: expect.arrayContaining([
        expect.objectContaining({
          kind: 'click',
          sourceComponentId: 'chart1',
          targetComponentId: 'chart2',
          sourceAnalysisTableId: 'analysis1',
          targetAnalysisTableId: 'analysis2',
          sourceInputNodeId: 'source_out',
          targetInputNodeId: 'target_out',
          sourceField: 'store_name',
          targetField: 'shop_name',
          compatibilityStatus: 'compatible',
          explicit: true,
        }),
        expect.objectContaining({
          kind: 'filter',
          sourceComponentId: 'filter_region',
          targetComponentId: 'chart1',
          sourceAnalysisTableId: 'analysis1',
          targetAnalysisTableId: 'analysis1',
          sourceField: 'region',
          targetField: 'region',
          compatibilityStatus: 'compatible',
          explicit: true,
        }),
      ]),
    });
    expect((candidate.dashboardSnapshot.components?.[0] as any).viewConfig).toMatchObject({
      sourceRef: { sourceFingerprint: 'analysis-fingerprint' },
      chartSpecSnapshot: { version: 2 },
      queryPlanSnapshot: { fingerprint: expect.any(String) },
      dashboardOverrides: {
        themeRole: 'hero',
        visual: { label: { visible: true } },
      },
    });
    expect((candidate.dashboardSnapshot.components?.[0] as any).viewConfig.sortField).toBeUndefined();
    expect((candidate.dashboardSnapshot.components?.[0] as any).viewConfig.sortDirection).toBeUndefined();
    const resolvedComponent = candidate.resolvedDefinitions.chart1 as any;
    expect(resolvedComponent.sortField).toBe('sales');
    expect(resolvedComponent.sortDirection).toBe('desc');
    expect(resolvedComponent.queryPlan.sort).toEqual({ field: 'sales', direction: 'desc' });
    expect(resolvedComponent.chartSpec.version).toBe(2);
    expect(resolvedComponent.queryPlan.fingerprint).toBeTruthy();
  });

  it('freezes the saved page, visibility and geometry without rematerializing slots', async () => {
    const { service, dashboardVersionRepository } = createService();
    const currentVersion = dashboardVersionRepository.items[0];
    currentVersion.configJson = {
      canvasStyle: { width: 1920, height: 1080, grid: 10, layoutMode: 'business' },
      pages: [{ id: 'page_2', name: '页面2', order: 2 }],
      currentPageId: 'page_2',
      layout: [],
      filters: [],
      interactions: [],
      drilldowns: [],
      components: [{
        id: 'chart_dense',
        componentCode: 'chart_dense',
        componentType: 'chart',
        innerType: 'chart',
        pageId: 'page_2',
        x: 48,
        y: 27,
        sizeX: 29,
        sizeY: 23,
        attr: { isShow: false },
        viewConfig: {},
      }],
    };

    const candidate = await service.buildCandidate('dash1', '6');

    expect(candidate.dashboardSnapshot).toMatchObject({
      currentPageId: 'page_2',
      components: [expect.objectContaining({
        id: 'chart_dense',
        pageId: 'page_2',
        x: 48,
        y: 27,
        sizeX: 29,
        sizeY: 23,
        attr: { isShow: false },
      })],
    });
  });

  it('freezes legacy queryPlan.sort as complete orderBy with first dimension tie-breaker', () => {
    const { service, frozenFlowSnapshot } = createService();

    const frozenPlan = (service as any).buildQueryPlan(
      'chart_legacy_sort',
      {
        analysisTableId: 'analysis1',
        inputNodeId: 'source_out',
        xField: ['month'],
        yFields: [{ field: 'sales', aggregation: 'SUM' }],
        barMeasures: [],
        lineMeasures: [],
        tableFields: [],
        metricItems: [],
        analysisFilters: [],
        queryPlan: {
          fingerprint: 'legacy-plan',
          inputNodeId: 'source_out',
          dimensions: [{ id: 'month', field: 'month' }],
          measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
          filters: [],
          sort: { field: 'sales', direction: 'desc' },
          requiredFields: ['month', 'sales'],
          cacheFields: ['month', 'sales'],
        },
      },
      { inputNodeId: 'source_out', frozenFlowSnapshot },
    );

    expect(frozenPlan.orderBy).toEqual([
      { field: 'sales', direction: 'desc' },
      { field: 'month', direction: 'asc' },
    ]);
    expect(frozenPlan.sort).toEqual({ field: 'sales', direction: 'desc' });
  });

  it('freezes legacy sortField without direction through the shared ascending fallback', () => {
    const { service, frozenFlowSnapshot } = createService();

    const frozenPlan = (service as any).buildQueryPlan(
      'chart_directionless_legacy_sort',
      {
        analysisTableId: 'analysis1',
        inputNodeId: 'source_out',
        xField: ['month'],
        yFields: [{ field: 'sales', aggregation: 'SUM' }],
        sortField: 'sales',
        barMeasures: [],
        lineMeasures: [],
        tableFields: [],
        metricItems: [],
        analysisFilters: [],
        queryPlan: {
          fingerprint: 'legacy-directionless-sort',
          inputNodeId: 'source_out',
          dimensions: [{ id: 'month', field: 'month' }],
          measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
          filters: [],
          requiredFields: ['month', 'sales'],
          cacheFields: ['month', 'sales'],
        },
      },
      { inputNodeId: 'source_out', frozenFlowSnapshot },
    );

    expect(frozenPlan.orderBy).toEqual([
      { field: 'sales', direction: 'asc' },
      { field: 'month', direction: 'asc' },
    ]);
    expect(frozenPlan.sort).toEqual({ field: 'sales', direction: 'asc' });
  });

  it('freezes legacy sortOrder through the shared sort normalizer without making it a new primary field', () => {
    const { service, frozenFlowSnapshot } = createService();

    const frozenPlan = (service as any).buildQueryPlan(
      'chart_legacy_sort_order',
      {
        analysisTableId: 'analysis1',
        inputNodeId: 'source_out',
        xField: ['month'],
        yFields: [{ field: 'sales', aggregation: 'SUM' }],
        sortField: 'sales',
        sortDirection: '',
        sortOrder: 'desc',
        barMeasures: [],
        lineMeasures: [],
        tableFields: [],
        metricItems: [],
        analysisFilters: [],
        queryPlan: {
          fingerprint: 'legacy-sort-order',
          inputNodeId: 'source_out',
          dimensions: [{ id: 'month', field: 'month' }],
          measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
          filters: [],
          requiredFields: ['month', 'sales'],
          cacheFields: ['month', 'sales'],
        },
      },
      { inputNodeId: 'source_out', frozenFlowSnapshot },
    );

    expect(frozenPlan.orderBy).toEqual([
      { field: 'sales', direction: 'desc' },
      { field: 'month', direction: 'asc' },
    ]);
    expect(frozenPlan.sort).toEqual({ field: 'sales', direction: 'desc' });
  });

  it('publishes a real resolved chart without leaking legacy layout metadata into visual overrides', async () => {
    const { service } = createService({ realResolution: true });

    const candidate = await service.buildCandidate('dash1');

    expect(candidate.components.chart1.dashboardOverrides).toEqual({
      titleOverride: 'Dashboard title',
      themeRole: 'hero',
      layoutVariant: 'business',
      layoutSlot: 'store',
      layoutGeometryCustomized: true,
      layoutGeometries: {
        business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
      },
      visual: {
        label: { visible: true },
        bar: { radius: 6 },
      },
    });
  });

  it('freezes an executable flow for a locked chart definition', async () => {
    const { service, dashboardVersionRepository } = createService({ realResolution: true });
    const chart = dashboardVersionRepository.items[0].configJson.components[0];
    chart.viewConfig.sourceRef = {
      kind: 'analysisChart',
      analysisTableId: 'analysis1',
      analysisStepId: 'chart1',
      chartAssetId: 'chart1',
      sourceRevision: String(new Date('2026-07-24T00:00:00.000Z').getTime()),
      sourceFingerprint: 'locked-chart-fingerprint',
    };
    chart.viewConfig.dashboardOverrides = {
      ...chart.viewConfig.dashboardOverrides,
      lockSourceRevision: true,
    };
    chart.viewConfig.chartType = 'bar';
    chart.viewConfig.xField = ['month'];
    chart.viewConfig.yFields = [{ field: 'sales', aggregation: 'SUM' }];
    chart.viewConfig.chartSpecSnapshot = {
      version: 2,
      id: 'chart1',
      chartType: 'bar',
      dataSource: {
        kind: 'analysis',
        analysisTableId: 'analysis1',
        datasetId: 'dataset1',
        inputNodeId: 'source_out',
      },
      dimensions: [{ id: 'month', field: 'month' }],
      measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
      encodings: { x: ['month'], y: ['sales'] },
      visual: {},
      interaction: {},
    };
    chart.viewConfig.queryPlanSnapshot = {
      chartId: 'chart1',
      inputNodeId: 'source_out',
      dimensions: [{ id: 'month', field: 'month' }],
      measures: [{ id: 'sales', field: 'sales', aggregation: 'SUM' }],
      filters: [],
      requiredFields: ['month', 'sales'],
      cacheFields: ['month', 'sales'],
      fingerprint: 'locked-query-plan',
    };

    const candidate = await service.buildCandidate('dash1');

    expect(candidate.queryPlans.chart1).toMatchObject({
      analysisTableId: 'analysis1',
      inputNodeId: 'source_out',
      flowSnapshot: {
        flowVersion: 2,
        nodes: expect.arrayContaining([
          expect.objectContaining({ nodeId: 'source1', nodeType: 'source' }),
          expect.objectContaining({ nodeId: 'chart1', nodeType: 'chart' }),
        ]),
      },
    });
    const publishedChart = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'chart1');
    expect(publishedChart.viewConfig).toMatchObject({
      datasetId: 'dataset1',
      inputNodeId: 'source_out',
      chartType: 'bar',
      xField: ['month'],
      yFields: [{ field: 'sales', aggregation: 'SUM' }],
      chartSpecSnapshot: chart.viewConfig.chartSpecSnapshot,
      queryPlanSnapshot: chart.viewConfig.queryPlanSnapshot,
    });
  });

  it('rejects an unexpected config revision before reading or resolving the dashboard config', async () => {
    const { service, dashboardResolutionService, dashboardRevisionService, dashboardVersionRepository } = createService();

    await expect((service as any).buildCandidate('dash1', '5')).rejects.toBeInstanceOf(ConflictException);

    expect(dashboardRevisionService.getRevisionContext).toHaveBeenCalledTimes(1);
    expect(dashboardVersionRepository.findOne).not.toHaveBeenCalled();
    expect(dashboardResolutionService.resolveComponent).not.toHaveBeenCalled();
  });

  it('reads the revision context before config and keeps it stable through candidate construction', async () => {
    const { service, dashboardResolutionService, dashboardRevisionService, dashboardVersionRepository } = createService();

    const candidate = await (service as any).buildCandidate('dash1', '6');

    expect(candidate.dashboardConfigRevision).toBe('6');
    expect(dashboardRevisionService.getRevisionContext).toHaveBeenCalledTimes(2);
    expect(dashboardRevisionService.getRevisionContext.mock.invocationCallOrder[0])
      .toBeLessThan(dashboardVersionRepository.findOne.mock.invocationCallOrder[0]);
    expect(dashboardVersionRepository.findOne.mock.invocationCallOrder[0])
      .toBeLessThan(dashboardResolutionService.resolveComponent.mock.invocationCallOrder[0]);
  });

  it('rejects a candidate when the revision context changes while definitions are resolved', async () => {
    const initialContext = {
      dashboardId: 'dash1',
      dashboardConfigRevision: '6',
      journalRevision: '9',
      analysisSetFingerprint: 'analysis-set-1',
      dataRevision: '3',
      permissionRevision: '8',
      components: [{ componentId: 'chart1', definitionRevision: '12', dataDependencyRevision: '2' }],
    };
    const changedContext = { ...initialContext, dataRevision: '4' };
    const { service, dashboardResolutionService, dashboardRevisionService } = createService({
      revisionContexts: [initialContext, changedContext],
    });

    await expect((service as any).buildCandidate('dash1', '6')).rejects.toBeInstanceOf(ConflictException);

    expect(dashboardResolutionService.resolveComponent).toHaveBeenCalledTimes(2);
    expect(dashboardRevisionService.getRevisionContext).toHaveBeenCalledTimes(2);
  });

  it('clones presentation policy into the persisted bundle', async () => {
    const { service } = createService();
    const candidate = await service.buildCandidate('dash1');

    const bundle = service.createBundleJson(candidate, '7', new Date('2026-07-14T00:00:00.000Z'));

    expect(bundle.presentationPolicyVersion).toBe(DASHBOARD_PRESENTATION_POLICY_VERSION);
    expect(bundle.presentationPolicyFingerprint).toBe(stableFingerprint(DASHBOARD_PRESENTATION_POLICY));
    expect(bundle.presentationPolicySnapshot).toEqual(DASHBOARD_PRESENTATION_POLICY);
    expect(bundle.presentationPolicySnapshot).not.toBe(candidate.presentationPolicySnapshot);
    expect(bundle.layoutMode).toBe('business');
    expect(bundle.components.chart1).toMatchObject({
      chartSpecSnapshot: { version: 2 },
      queryPlanSnapshot: { fingerprint: expect.any(String) },
      sourceRef: { sourceFingerprint: 'analysis-fingerprint' },
    });
    expect(bundle.filterOptionPlans).toEqual(candidate.filterOptionPlans);
    expect(bundle.filterOptionPlans).not.toBe(candidate.filterOptionPlans);
  });

  it('keeps option source independent from target order and freezes its source snapshot', async () => {
    const first = createService();
    const second = createService();
    const mappings = [
      { componentId: 'chart1', field: 'region', status: 'ok' },
      { componentId: 'chart2', field: 'shop_name', status: 'ok' },
    ];
    for (const [fixture, targetMappings] of [[first, mappings], [second, [...mappings].reverse()]] as const) {
      const filter = (fixture.dashboardVersionRepository.items[0].configJson.components as any[])
        .find((component) => component.id === 'filter_region');
      filter.filterConfig = {
        filterType: 'select',
        optionSource: {
          mode: 'field',
          sourceType: 'analysis',
          sourceId: 'analysis1',
          sourceTableName: 'orders',
          analysisStepId: 'chart1',
          inputNodeId: 'source_out',
          field: 'store_name',
        },
        targetMappings,
      };
    }

    const firstCandidate = await first.service.buildCandidate('dash1');
    const secondCandidate = await second.service.buildCandidate('dash1');
    expect(firstCandidate.filterOptionPlans).toEqual(secondCandidate.filterOptionPlans);
    const firstFilter = (firstCandidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');
    const secondFilter = (secondCandidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');
    expect(firstFilter.filterConfig.optionSource).toEqual(secondFilter.filterConfig.optionSource);
    expect(JSON.stringify(firstFilter.filterConfig)).toBe(JSON.stringify(secondFilter.filterConfig));

    first.frozenFlowSnapshot.nodes.push({ nodeId: 'later-edit', nodeType: 'filter' });
    expect(firstCandidate.filterOptionPlans.filter_region.flowSnapshot).not.toEqual(first.frozenFlowSnapshot);
    expect(firstCandidate.filterOptionPlans.filter_region.sourceRevision).toBe('1700000000000');
  });

  it('freezes an analysis option source that has no matching dashboard chart', async () => {
    const { service, dashboardResolutionService, dashboardVersionRepository } = createService();
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = {
      filterType: 'select',
      optionSource: {
        mode: 'field',
        sourceType: 'analysis',
        sourceId: 'analysis-filter-only',
        analysisStepId: 'filter-source-step',
        inputNodeId: 'filter_source_out',
        field: 'store_name',
      },
      targetMappings: [{ componentId: 'chart1', field: 'region' }],
    };
    dashboardResolutionService.resolveFilterOptionSource.mockResolvedValueOnce({
      analysisStepId: 'filter-source-step',
      datasetId: 'filter-source-dataset',
      inputNodeId: 'filter_source_out',
      availableFields: ['store_name'],
      flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'filter-source' }] },
      sourceRevision: 'filter-source-revision-7',
    });

    const candidate = await service.buildCandidate('dash1');

    expect(dashboardResolutionService.resolveFilterOptionSource).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 'analysis-filter-only', field: 'store_name' }),
    );
    expect(candidate.filterOptionPlans.filter_region).toMatchObject({
      sourceId: 'analysis-filter-only',
      analysisStepId: 'filter-source-step',
      inputNodeId: 'filter_source_out',
      field: 'store_name',
      sourceRevision: 'filter-source-revision-7',
    });
  });

  it('publishes static options without creating a data query plan', async () => {
    const { service, dashboardVersionRepository } = createService();
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = {
      filterType: 'checkbox',
      optionSource: {
        mode: 'static',
        options: [{ label: ' 华东 ', value: 'east' }, { label: '华南', value: 'south' }],
      },
      targetMappings: [{ componentId: 'chart1', field: 'region' }],
    };

    const candidate = await service.buildCandidate('dash1');
    const publishedFilter = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');
    expect(candidate.filterOptionPlans).toEqual({});
    expect(publishedFilter.filterConfig.optionSource).toEqual({
      mode: 'static',
      options: [{ label: '华东', value: 'east' }, { label: '华南', value: 'south' }],
    });
  });

  it('preserves an explicitly empty canonical target list instead of relinking every chart', async () => {
    const { service, dashboardVersionRepository } = createService();
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = {
      filterType: 'select',
      optionSource: { mode: 'static', options: [{ label: '华东', value: 'east' }] },
      targetMappings: [],
      linkageTargets: ['chart1'],
      fieldMapping: { chart1: 'region' },
    };

    const candidate = await service.buildCandidate('dash1');
    const publishedFilter = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');

    expect(publishedFilter.filterConfig.targetMappings).toEqual([]);
  });

  it('materializes legacy targets only when targetMappings is absent', async () => {
    const { service, dashboardVersionRepository } = createService();
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = {
      filterType: 'select',
      optionSource: { mode: 'static', options: [{ label: '旗舰店', value: 'flagship' }] },
      linkageTargets: ['chart2'],
      fieldMapping: { chart2: 'shop_name' },
    };

    const candidate = await service.buildCandidate('dash1');
    const publishedFilter = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');

    expect(publishedFilter.filterConfig.targetMappings).toEqual([
      expect.objectContaining({ componentId: 'chart2', field: 'shop_name', status: 'ok' }),
    ]);
  });

  it.each(['input', 'dateRange'] as const)(
    'publishes %s filters without option validation or frozen option plans',
    async (filterType) => {
      const { service, dashboardResolutionService, dashboardVersionRepository } = createService();
      const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
        .find((component) => component.id === 'filter_region');
      filter.filterConfig = {
        filterType,
        optionSource: { mode: 'static', options: [] },
        targetMappings: [{ componentId: 'chart1', field: 'region' }],
      };

      const candidate = await service.buildCandidate('dash1');
      const publishedFilter = (candidate.dashboardSnapshot.components as any[])
        .find((component) => component.id === 'filter_region');

      expect(candidate.filterOptionPlans).toEqual({});
      expect(publishedFilter.filterConfig).toMatchObject({
        filterType,
        targetMappings: [expect.objectContaining({ componentId: 'chart1', field: 'region' })],
      });
      expect(dashboardResolutionService.resolveFilterOptionSource).not.toHaveBeenCalled();
    },
  );

  it('revalidates a stale missing mapping against the current target and field facts', async () => {
    const { service, dashboardVersionRepository } = createService();
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = {
      filterType: 'select',
      optionSource: { mode: 'static', options: [{ label: '华东', value: 'east' }] },
      targetMappings: [{ componentId: 'chart1', field: 'region', status: 'missing' }],
    };

    const candidate = await service.buildCandidate('dash1');
    const publishedFilter = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');
    const runtimeMapping = candidate.runtimeMappings.fieldMappings
      .find((mapping) => mapping.kind === 'filter' && mapping.targetComponentId === 'chart1');

    expect(publishedFilter.filterConfig.targetMappings).toEqual([
      expect.objectContaining({ componentId: 'chart1', field: 'region', status: 'ok' }),
    ]);
    expect(runtimeMapping).toMatchObject({
      targetField: 'region',
      compatibilityStatus: 'compatible',
    });
  });

  it('does not treat an incomplete projected field list as proof that a target field is absent', async () => {
    const { service, dashboardVersionRepository } = createService({ incompleteProjection: true });
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = {
      filterType: 'dateRange',
      optionSource: { mode: 'static', options: [] },
      targetMappings: [{ componentId: 'chart1', field: '统计日期', status: 'ok' }],
    };

    const candidate = await service.buildCandidate('dash1');
    const publishedFilter = (candidate.dashboardSnapshot.components as any[])
      .find((component) => component.id === 'filter_region');

    expect(publishedFilter.filterConfig.targetMappings).toEqual([
      expect.objectContaining({ componentId: 'chart1', field: '统计日期', status: 'ok' }),
    ]);
  });

  it.each([
    ['missing target', {
      filterType: 'select',
      optionSource: { mode: 'static', options: [{ label: '华东', value: 'east' }] },
      targetMappings: [{ componentId: 'missing-chart', field: 'region' }],
    }, '目标组件不存在'],
    ['missing target field', {
      filterType: 'select',
      optionSource: { mode: 'static', options: [{ label: '华东', value: 'east' }] },
      targetMappings: [{ componentId: 'chart1', field: 'not_available' }],
    }, '目标字段不存在'],
    ['empty static options', {
      filterType: 'select',
      optionSource: { mode: 'static', options: [] },
      targetMappings: [{ componentId: 'chart1', field: 'region' }],
    }, '固定选项不能为空'],
    ['incomplete field source', {
      filterType: 'select',
      optionSource: { mode: 'field', sourceType: 'analysis', sourceId: '', field: 'region' },
      targetMappings: [{ componentId: 'chart1', field: 'region' }],
    }, '字段选项来源不完整'],
  ])('rejects invalid canonical filter config: %s', async (_name, filterConfig, message) => {
    const { service, dashboardVersionRepository } = createService();
    const filter = (dashboardVersionRepository.items[0].configJson.components as any[])
      .find((component) => component.id === 'filter_region');
    filter.filterConfig = filterConfig;

    await expect(service.buildCandidate('dash1')).rejects.toThrow(message);
  });

  it('rejects invalid component definitions before a publish revision is allocated', async () => {
    const { service } = createService({ invalidDefinition: true });

    await expect(service.buildCandidate('dash1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
