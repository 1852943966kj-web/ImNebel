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
            outputFields: isSecondChart ? ['shop_name', 'stock'] : ['month', 'sales', 'region', 'store_name'],
            frozenFlowSnapshot,
          },
        };
      }),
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
  });

  it('rejects invalid component definitions before a publish revision is allocated', async () => {
    const { service } = createService({ invalidDefinition: true });

    await expect(service.buildCandidate('dash1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
