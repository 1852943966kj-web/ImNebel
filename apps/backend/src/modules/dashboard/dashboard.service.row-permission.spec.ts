import { DashboardService } from './dashboard.service';
import { DashboardPreviewCacheService } from './dashboard-preview-cache.service';

function createRepository(methods: Record<string, any> = {}) {
  return {
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => payload),
    delete: jest.fn(),
    remove: jest.fn(),
    count: jest.fn(),
    ...methods,
  };
}

describe('DashboardService row permission forwarding', () => {
  it('synchronizes the complete analysis chart definition while preserving dashboard state', async () => {
    const dashboardRepository = createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'dataset1' }) });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          canvasStyle: { width: 1920, height: 1080, scale: 1, backgroundColor: '#111', backgroundImage: null, grid: 10, themeId: 'modern-business', themeVersion: 1 },
          components: [{
            id: 'metric_1', x: 3, y: 4, sizeX: 8, sizeY: 5, pageId: 'page_2',
            viewConfig: {
              analysisTableId: 'analysis1', analysisStepId: 'step_metric', chartType: 'metricCard', title: '旧标题',
              yFields: [{ field: 'old', aggregation: 'SUM' }],
              filters: [{ field: 'year', operator: 'eq', value: 2025 }],
              customStyle: { showGridLines: true },
              titleOverride: '经营总览',
              dashboardFilterBindings: [{ filterId: 'filter_1', targetField: 'store' }],
              dashboardVisualOverrides: { palette: ['#123456'] },
              metricCardLayout: 'equal-pair',
              metricCardSchemaVersion: 2,
              clickLinkage: { enabled: true, sourceField: 'region', mode: 'single', targets: [{ componentId: 'chart_2', targetField: 'region' }] },
              drilldown: { enabled: true, levels: [{ field: 'region', label: '地区' }] },
            },
          }],
          filters: [{ id: 'filter_1' }], interactions: [{ source: 'metric_1' }], drilldowns: [], layout: [],
        },
      }),
    });
    const analysisService = {
      getAnalysisTable: jest.fn(),
    };
    const dashboardResolutionService = {
      resolveComponent: jest.fn().mockResolvedValue({
        status: 'ready',
        definition: {
          analysisTableId: 'analysis1',
          analysisStepId: 'step_metric',
          datasetId: 'dataset1',
          inputNodeId: 'node_sales',
          chartType: 'metricCard',
          title: '经营总览',
          xField: [],
          yFields: [{ field: 'sales', aggregation: 'SUM', color: '#2878f0' }, { field: 'profit', aggregation: 'SUM', color: '#2cb67d' }],
          metricItems: [{ field: 'sales', aggregation: 'SUM', color: '#2878f0' }, { field: 'profit', aggregation: 'SUM', color: '#2cb67d' }],
          metricCardLayout: 'equal-grid',
          analysisFilters: [{ field: 'year', operator: 'eq', value: 2026 }],
          analysisVisualDefaults: { showGridLines: false },
          sourceRevision: '7',
          sourceFingerprint: 'fp7',
        },
        projection: { outputFields: ['region', 'sales', 'profit'] },
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any, dashboardVersionRepository as any, analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      dashboardResolutionService as any,
    );

    const config = await service.getDashboardConfig('dash1');
    const component: any = config.components[0];
    expect(component).toMatchObject({ id: 'metric_1', x: 3, y: 4, sizeX: 8, sizeY: 5, pageId: 'page_2' });
    expect(component.viewConfig).toMatchObject({
      chartType: 'metricCard', title: '经营总览', metricCardLayout: 'equal-pair', metricCardSchemaVersion: 2, showGridLines: false,
      metricItems: [{ field: 'sales', color: '#2878f0' }, { field: 'profit', color: '#2cb67d' }],
      yFields: [{ field: 'sales', color: '#2878f0' }, { field: 'profit', color: '#2cb67d' }],
      filters: [{ field: 'year', operator: 'eq', value: 2026 }],
      customStyle: { showGridLines: false },
      clickLinkage: { enabled: true },
      drilldown: { enabled: true },
      titleOverride: '经营总览',
      dashboardFilterBindings: [{ filterId: 'filter_1', targetField: 'store' }],
      dashboardVisualOverrides: { palette: ['#123456'] },
      inputNodeId: 'node_sales',
    });
    expect(component.viewConfig.filters).not.toContainEqual({ field: 'year', operator: 'eq', value: 2025 });
    expect(component.viewConfig.analysisDefinitionFingerprint).toEqual(expect.any(String));
    expect(dashboardResolutionService.resolveComponent).toHaveBeenCalledWith(
      expect.objectContaining({ dashboardId: 'dash1', componentId: 'metric_1', analysisTableId: 'analysis1', analysisStepId: 'step_metric' }),
      expect.objectContaining({ metricCardLayout: 'equal-pair', metricCardSchemaVersion: 2 }),
      expect.any(Object),
    );
    expect(analysisService.getAnalysisTable).not.toHaveBeenCalled();
    expect((config.canvasStyle as any).themeId).toBe('modern-business');
    expect(config.filters).toEqual([{ id: 'filter_1' }]);
    expect(config.interactions).toEqual([{ source: 'metric_1' }]);
  });

  it('passes frozen chart and query snapshots to the resolver for a locked source revision', async () => {
    const chartSpecSnapshot = {
      id: 'locked-scatter',
      version: 2,
      chartType: 'scatter',
      dimensions: [{ id: 'category', field: 'category' }],
      measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
      encodings: { x: ['category'], y: ['sales'] },
    };
    const queryPlanSnapshot = {
      chartId: 'locked-scatter',
      inputNodeId: 'node_sales',
      dimensions: [{ id: 'category', field: 'category' }],
      measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM' }],
      filters: [],
      requiredFields: ['category', 'sales'],
    };
    const sourceRef = {
      kind: 'analysisChart',
      analysisTableId: 'analysis1',
      analysisStepId: 'step_chart',
      chartAssetId: 'step_chart',
      sourceRevision: '7',
      sourceFingerprint: 'fp7',
    };
    const storedViewConfig = {
      analysisTableId: 'analysis1',
      analysisStepId: 'step_chart',
      chartType: 'scatter',
      sourceRef,
      chartSpec: chartSpecSnapshot,
      chartSpecSnapshot,
      queryPlan: queryPlanSnapshot,
      queryPlanSnapshot,
      dashboardOverrides: { lockSourceRevision: true },
    };
    const dashboardResolutionService = {
      resolveComponent: jest.fn().mockResolvedValue({
        status: 'ready',
        definition: storedViewConfig,
        projection: null,
      }),
    };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository({
        findOne: jest.fn().mockResolvedValue({
          dashboardId: 'dash1',
          isCurrent: true,
          configJson: {
            canvasStyle: {},
            components: [{ id: 'chart_1', viewConfig: storedViewConfig }],
            filters: [], layout: [], interactions: [], drilldowns: [],
          },
        }),
      }) as any,
      { getAnalysisTable: jest.fn() } as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      dashboardResolutionService as any,
    );

    const config = await service.getDashboardConfig('dash1');

    expect(dashboardResolutionService.resolveComponent).toHaveBeenCalledWith(
      expect.objectContaining({
        dashboardId: 'dash1',
        componentId: 'chart_1',
        sourceRef,
        chartSpecSnapshot,
        queryPlanSnapshot,
      }),
      expect.objectContaining({ dashboardOverrides: { lockSourceRevision: true } }),
      expect.any(Object),
    );
    expect((config.components[0] as any).viewConfig.chartSpecSnapshot.chartType).toBe('scatter');
  });

  it('keeps the last valid chart definition and reports an invalid analysis reference', async () => {
    const storedViewConfig = { analysisTableId: 'analysis1', analysisStepId: 'missing_step', chartType: 'bar', title: '最后可用配置', xField: ['region'], yFields: [{ field: 'sales' }] };
    const dashboardResolutionService = {
      resolveComponent: jest.fn().mockResolvedValue({
        status: 'invalidDefinition',
        definition: storedViewConfig,
        issue: { componentId: 'chart_1', code: 'STEP_MISSING', message: 'STEP_MISSING', missingFields: [], retryable: false },
      }),
    };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository({ findOne: jest.fn().mockResolvedValue({ dashboardId: 'dash1', isCurrent: true, configJson: { components: [{ id: 'chart_1', viewConfig: storedViewConfig }], filters: [], layout: [], interactions: [], drilldowns: [] } }) }) as any,
      { getAnalysisTable: jest.fn() } as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      dashboardResolutionService as any,
    );

    const config = await service.getDashboardConfig('dash1');
    expect((config.components[0] as any).viewConfig).toMatchObject(storedViewConfig);
    expect((config.components[0] as any).viewConfig.analysisSyncError).toEqual({
      componentId: 'chart_1', code: 'STEP_MISSING', message: 'STEP_MISSING', missingFields: [], retryable: false,
    });
  });

  it('keeps dashboard config readable when one analysis component resolver throws', async () => {
    const storedViewConfig = {
      analysisTableId: 'analysis1',
      analysisStepId: 'step_broken',
      chartType: 'combo',
      title: '旧组合图',
      xField: ['store'],
      yFields: [{ field: 'sales', aggregation: 'SUM' }],
    };
    const dashboardResolutionService = {
      resolveComponent: jest.fn().mockRejectedValue(new Error('analysis definition resolver failed')),
    };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository({
        findOne: jest.fn().mockResolvedValue({
          dashboardId: 'dash1',
          isCurrent: true,
          configJson: {
            canvasStyle: { themeId: 'fresh-multicolor' },
            components: [{ id: 'chart_1', viewConfig: storedViewConfig }],
            filters: [],
            layout: [],
            interactions: [],
            drilldowns: [],
          },
        }),
      }) as any,
      { getAnalysisTable: jest.fn() } as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      dashboardResolutionService as any,
    );

    const config = await service.getDashboardConfig('dash1');

    expect((config.components[0] as any).viewConfig).toMatchObject(storedViewConfig);
    expect((config.components[0] as any).viewConfig.analysisSyncError).toEqual({
      componentId: 'chart_1',
      code: 'RESOLUTION_FAILED',
      message: 'analysis definition resolver failed',
      missingFields: [],
      retryable: true,
    });
  });

  it('refreshes metric card value format from the referenced analysis chart step', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'dataset1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [{
            id: 'metric_1',
            componentCode: 'metric_1',
            componentType: 'metricCard',
            viewConfig: {
              analysisTableId: 'analysis1',
              analysisStepId: 'step_metric',
              chartType: 'metricCard',
              yFields: [{ field: 'amount', unit: '', decimalPlaces: 0 }],
              valueUnit: 'none',
              decimalPlaces: 0,
            },
          }],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      getAnalysisTable: jest.fn(),
    };
    const dashboardResolutionService = {
      resolveComponent: jest.fn().mockResolvedValue({
        status: 'ready',
        definition: {
          analysisTableId: 'analysis1',
          analysisStepId: 'step_metric',
          datasetId: 'dataset1',
          inputNodeId: 'source_out',
          chartType: 'metricCard',
          title: '指标卡',
          xField: [],
          yFields: [{ field: 'amount', aggregation: 'SUM', unit: '万', decimalPlaces: 2 }],
          metricItems: [{ field: 'amount', aggregation: 'SUM', unit: '万', decimalPlaces: 2 }],
          analysisFilters: [],
          analysisVisualDefaults: {},
          sourceRevision: '2',
          sourceFingerprint: 'fp2',
        },
        projection: { outputFields: ['amount'] },
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      undefined as any,
      undefined as any,
      dashboardResolutionService as any,
    );

    const config = await service.getDashboardConfig('dash1');

    expect(analysisService.getAnalysisTable).not.toHaveBeenCalled();
    expect((config.components[0] as any).viewConfig).toMatchObject({
      valueUnit: '万',
      decimalPlaces: 2,
      yFields: [{ field: 'amount', unit: '万', decimalPlaces: 2 }],
    });
  });

  it('queries regular dataset components during dashboard preview', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'dataset1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'dataset_chart',
              componentCode: 'dataset_chart_code',
              componentType: 'chart',
              title: '数据集图表',
              viewConfig: {
                datasetId: 'dataset1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['region'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = { queryAnalysisData: jest.fn() };
    const dataService = {
      queryDataset: jest.fn().mockResolvedValue({
        rows: [{ region: '华东', amount: 120 }],
        total: 1,
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      dataService as any,
    );

    const preview = await service.previewDashboard('dash1', {
      filters: { dataset_chart_code: [{ field: 'region', operator: 'eq', value: '华东' }] },
      userId: 'u1',
      accessContext: 'adminDesign',
    } as any);

    expect(dataService.queryDataset).toHaveBeenCalledWith('dataset1', expect.objectContaining({
      tableName: 'sales',
      dimensions: ['region'],
      filters: [{ field: 'region', operator: 'eq', value: '华东' }],
      userId: 'u1',
      dashboardId: 'dash1',
      chartId: 'dataset_chart',
    }));
    expect(preview.components[0]).toMatchObject({
      componentCode: 'dataset_chart_code',
      rows: [{ region: '华东', amount: 120 }],
      categories: ['华东'],
    });
  });

  it('queries and returns only components selected by componentIds', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'dataset1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart_a',
              componentCode: 'chart_a_code',
              componentType: 'chart',
              viewConfig: { analysisTableId: 'analysis1', chartType: 'bar', xField: ['region'], yFields: [{ field: 'amount' }] },
            },
            {
              id: 'chart_b',
              componentCode: 'chart_b_code',
              componentType: 'chart',
              viewConfig: { analysisTableId: 'analysis1', chartType: 'bar', xField: ['owner'], yFields: [{ field: 'amount' }] },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({ rows: [{ owner: 'Alice', amount: 100 }] }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const preview = await service.previewDashboard('dash1', { componentIds: ['chart_b_code'] } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledTimes(1);
    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith('analysis1', expect.objectContaining({ chartId: 'chart_b' }));
    expect(preview.components.map((component) => component.componentCode)).toEqual(['chart_b_code']);
  });

  it('reuses identical preview results briefly and isolates different payloads', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'dataset1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [{
            id: 'chart_1',
            componentCode: 'chart_1',
            componentType: 'chart',
            viewConfig: {
              analysisTableId: 'analysis1',
              chartType: 'bar',
              xField: ['region'],
              yFields: [{ field: 'amount', aggregation: 'SUM' }],
            },
          }],
          filters: [], layout: [], interactions: [], drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({ rows: [{ region: '华东', amount: 100 }] }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const first = await service.previewDashboard('dash1', {} as any);
    const second = await service.previewDashboard('dash1', {} as any);
    await service.previewDashboard('dash1', {
      filters: { chart_1: [{ field: 'region', operator: 'eq', value: '华东' }] },
    } as any);

    expect(first).toEqual(second);
    expect(analysisService.queryAnalysisData).toHaveBeenCalledTimes(2);
  });

  it('passes current user and chart scope to analysis table query', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'comp1',
              componentCode: 'chart_1',
              componentType: 'chart',
              title: '区域销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['region'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({
        rows: [{ region: '华东', amount: 100 }],
      }),
    };

    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const preview = await service.previewDashboard('dash1', { userId: 'u1', accessContext: 'adminDesign' } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        userId: 'u1',
        accessContext: 'adminDesign',
        dashboardId: 'dash1',
        chartId: 'comp1',
      }),
    );
    expect(preview.components[0]).toMatchObject({
      componentCode: 'chart_1',
      rows: [{ region: '华东', amount: 100 }],
      total: 1,
    });
  });

  it('returns component error when chart data query fails instead of silently succeeding as an empty chart', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart1',
              componentCode: 'chart_1',
              componentType: 'chart',
              title: '区域销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                chartType: 'bar',
                xField: ['region'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockRejectedValue(new Error('字段 amount 不存在')),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const preview = await service.previewDashboard('dash1', { userId: 'u1' } as any);

    expect(preview.components[0]).toMatchObject({
      componentCode: 'chart_1',
      error: '字段 amount 不存在',
    });
  });

  it('builds filter options from permission-filtered analysis data for linked charts', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'filter1',
              componentCode: 'filter1',
              componentType: 'filter',
              filterConfig: {
                field: 'region',
                fieldMapping: { chart1: 'region' },
                linkageTargets: ['chart1'],
              },
            },
            {
              id: 'chart1',
              componentCode: 'chart_1',
              componentType: 'chart',
              title: '区域销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['region'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({
        rows: [{ region: '华东' }, { region: null }, { region: '华南' }, { region: '华东' }],
      }),
    };

    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const result = await service.getDashboardFilterOptions('dash1', 'filter1', { userId: 'u1' } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        tableName: 'sales',
        dimensions: ['region'],
        measures: [],
        limit: 501,
        userId: 'u1',
        dashboardId: 'dash1',
        chartId: 'filter1',
      }),
    );
    expect(result).toMatchObject({
      field: 'region',
      sourceRevision: expect.any(String),
      sourceFingerprint: expect.stringMatching(/^sha256:/),
      options: [
        { label: '空值', value: null },
        { label: '华东', value: '华东' },
        { label: '华南', value: '华南' },
      ],
      truncated: false,
      totalKnown: 3,
    });
  });

  it('loads options for an unsaved draft filter from its explicit source instead of its first target', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'dataset1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: { components: [], filters: [], layout: [], interactions: [], drilldowns: [] },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({
        rows: [{ store_name: '旗舰店' }, { store_name: '直营网店' }],
      }),
    };
    const dashboardResolutionService = {
      resolveFilterOptionSource: jest.fn().mockResolvedValue({
        analysisStepId: 'source_step',
        inputNodeId: 'source_out',
        availableFields: ['store_name'],
        flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'source1' }] },
        sourceRevision: 'draft-source-7',
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      dashboardResolutionService as any,
    );

    const result = await service.getDashboardDraftFilterOptions('dash1', 'filter_draft', {
      userId: 'u1',
      accessContext: 'adminDesign',
      filterComponent: {
        id: 'filter_draft',
        innerType: 'filter',
        filterConfig: {
          filterType: 'select',
          optionSource: {
            mode: 'field',
            sourceType: 'analysis',
            sourceId: 'analysis-source',
            analysisStepId: 'source_step',
            inputNodeId: 'source_out',
            field: 'store_name',
          },
          targetMappings: [
            { componentId: 'chart-a', field: 'region' },
            { componentId: 'chart-b', field: 'shop' },
          ],
        },
      },
      targetComponents: [
        { id: 'chart-a', innerType: 'chart', viewConfig: { analysisTableId: 'analysis-a', xField: ['region'] } },
        { id: 'chart-b', innerType: 'chart', viewConfig: { analysisTableId: 'analysis-b', xField: ['shop'] } },
      ],
    } as any);

    expect(dashboardResolutionService.resolveFilterOptionSource).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 'analysis-source', field: 'store_name' }),
    );
    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis-source',
      expect.objectContaining({
        dimensions: ['store_name'],
        measures: [],
        limit: 501,
        userId: 'u1',
        dashboardId: 'dash1',
        chartId: 'filter_draft',
        inputNodeId: 'source_out',
      }),
    );
    expect(result).toMatchObject({
      field: 'store_name',
      options: [
        { label: '旗舰店', value: '旗舰店' },
        { label: '直营网店', value: '直营网店' },
      ],
      truncated: false,
      totalKnown: 2,
    });
  });

  it('returns static draft options without invoking a data source', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryPublishedAnalysisData: jest.fn(),
    };
    const dataService = { queryDataset: jest.fn() };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository({
        findOne: jest.fn().mockResolvedValue({
          dashboardId: 'dash1',
          isCurrent: true,
          configJson: { components: [], filters: [], layout: [], interactions: [], drilldowns: [] },
        }),
      }) as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      dataService as any,
    );

    const result = await service.getDashboardDraftFilterOptions('dash1', 'filter_static', {
      filterComponent: {
        id: 'filter_static',
        innerType: 'filter',
        filterConfig: {
          filterType: 'select',
          optionSource: {
            mode: 'static',
            options: [{ label: ' 华东 ', value: 'east' }, { label: '华南', value: 'south' }],
          },
          targetMappings: [],
        },
      },
    } as any);

    expect(result).toMatchObject({
      field: '',
      options: [{ label: '华东', value: 'east' }, { label: '华南', value: 'south' }],
      truncated: false,
      totalKnown: 2,
    });
    expect(analysisService.queryAnalysisData).not.toHaveBeenCalled();
    expect(analysisService.queryPublishedAnalysisData).not.toHaveBeenCalled();
    expect(dataService.queryDataset).not.toHaveBeenCalled();
  });

  it('treats incomplete field option source as a draft configuration state', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryPublishedAnalysisData: jest.fn(),
    };
    const dataService = { queryDataset: jest.fn() };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository({
        findOne: jest.fn().mockResolvedValue({
          dashboardId: 'dash1',
          isCurrent: true,
          configJson: { components: [], filters: [], layout: [], interactions: [], drilldowns: [] },
        }),
      }) as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      dataService as any,
    );

    const result = await service.getDashboardDraftFilterOptions('dash1', 'filter_incomplete', {
      filterComponent: {
        id: 'filter_incomplete',
        innerType: 'filter',
        filterConfig: {
          filterType: 'select',
          optionSource: {
            mode: 'field',
            sourceType: 'dataset',
            sourceId: '',
            field: '',
          },
          targetMappings: [],
        },
      },
    } as any);

    expect(result).toMatchObject({
      field: '',
      options: [],
      truncated: false,
      totalKnown: 0,
    });
    expect(analysisService.queryAnalysisData).not.toHaveBeenCalled();
    expect(analysisService.queryPublishedAnalysisData).not.toHaveBeenCalled();
    expect(dataService.queryDataset).not.toHaveBeenCalled();
  });

  it('queries a dataset-backed option source with the same user and dashboard permission context', async () => {
    const analysisService = { queryAnalysisData: jest.fn() };
    const dataService = {
      queryDataset: jest.fn().mockResolvedValue({ rows: [{ region: '华南' }, { region: '华东' }] }),
    };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository({
        findOne: jest.fn().mockResolvedValue({
          dashboardId: 'dash1',
          isCurrent: true,
          configJson: { components: [], filters: [], layout: [], interactions: [], drilldowns: [] },
        }),
      }) as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      dataService as any,
    );

    const result = await service.getDashboardDraftFilterOptions('dash1', 'filter_dataset', {
      userId: 'u1',
      accessContext: 'adminDesign',
      filterComponent: {
        id: 'filter_dataset',
        innerType: 'filter',
        filterConfig: {
          filterType: 'checkbox',
          optionSource: {
            mode: 'field',
            sourceType: 'dataset',
            sourceId: 'dataset1',
            sourceTableName: 'sales',
            field: 'region',
          },
          targetMappings: [],
        },
      },
    } as any);

    expect(analysisService.queryAnalysisData).not.toHaveBeenCalled();
    expect(dataService.queryDataset).toHaveBeenCalledWith('dataset1', expect.objectContaining({
      tableName: 'sales',
      dimensions: ['region'],
      measures: [],
      limit: 501,
      userId: 'u1',
      accessContext: 'adminDesign',
      dashboardId: 'dash1',
      chartId: 'filter_dataset',
    }));
    expect(result).toMatchObject({
      field: 'region',
      options: [{ label: '华东', value: '华东' }, { label: '华南', value: '华南' }],
      truncated: false,
      totalKnown: 2,
    });
  });

  it('uses the frozen published option plan and caps a stable distinct domain at 500 values', async () => {
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryPublishedAnalysisData: jest.fn().mockResolvedValue({
        rows: Array.from({ length: 501 }, (_, index) => ({ store_name: 500 - index })),
      }),
    };
    const service = new DashboardService(
      createRepository({ findOne: jest.fn().mockResolvedValue({ id: 'dash1' }) }) as any,
      createRepository() as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
    );
    const flowSnapshot = { flowVersion: 2, nodes: [{ nodeId: 'published_source' }] };
    const bundle = {
      dashboardId: 'dash1',
      publishRevision: '12',
      dashboardSnapshot: {
        components: [{
          id: 'filter_public',
          innerType: 'filter',
          filterConfig: {
            filterType: 'select',
            optionSource: {
              mode: 'field',
              sourceType: 'analysis',
              sourceId: 'analysis-source',
              sourceTableName: 'sales',
              field: 'store_name',
            },
            targetMappings: [{ componentId: 'chart-a', field: 'region' }],
          },
        }],
        filters: [],
        layout: [],
        interactions: [],
        drilldowns: [],
      },
      components: {},
      resolvedDefinitions: {},
      queryPlans: {},
      filterOptionPlans: {
        filter_public: {
          filterId: 'filter_public',
          sourceType: 'analysis',
          sourceId: 'analysis-source',
          datasetId: 'dataset-source',
          sourceTableName: 'sales',
          inputNodeId: 'source_out',
          field: 'store_name',
          flowSnapshot,
          sourceRevision: 'source-revision-12',
        },
      },
    } as any;

    const result = await service.getDashboardFilterOptionsBundle(
      'dash1',
      'filter_public',
      bundle,
      { userId: 'u1', accessContext: 'portal' } as any,
    );

    expect(analysisService.queryAnalysisData).not.toHaveBeenCalled();
    expect(analysisService.queryPublishedAnalysisData).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisTableId: 'analysis-source',
        datasetId: 'dataset-source',
        inputNodeId: 'source_out',
        flowSnapshot,
        sourceRevision: 'source-revision-12',
      }),
      expect.objectContaining({ dimensions: ['store_name'], limit: 501, userId: 'u1' }),
    );
    expect(result.options).toHaveLength(500);
    expect(result.options[0]).toEqual({ label: '0', value: 0 });
    expect(result.options[499]).toEqual({ label: '499', value: 499 });
    expect(result).toMatchObject({
      truncated: true,
      totalKnown: null,
      sourceRevision: 'source-revision-12',
      sourceFingerprint: expect.stringMatching(/^sha256:/),
    });
  });

  it('queries metricItems-only metric cards during dashboard preview', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'metric1',
              componentCode: 'metric_1',
              componentType: 'metricCard',
              title: '完成率指标卡',
              viewConfig: {
                analysisTableId: 'analysis1',
                chartType: 'metricCard',
                xField: [],
                yFields: [],
                metricItems: [
                  { field: 'actual_sales', aggregation: 'SUM', displayName: '实际销售额' },
                  {
                    field: 'completion_rate',
                    aggregation: 'RATIO',
                    metricKind: 'ratio',
                    numeratorField: 'actual_sales',
                    denominatorField: 'target_sales',
                    numeratorAggregation: 'SUM',
                    denominatorAggregation: 'SUM',
                    ratioMultiplier: 100,
                    unit: '%',
                    displayName: '目标完成率',
                  },
                ],
                chartSpec: {
                  id: 'metric1',
                  version: 2,
                  chartType: 'metricCard',
                  dataSource: { kind: 'analysis', analysisTableId: 'analysis1', inputNodeId: 'node_a' },
                  dimensions: [],
                  measures: [
                    { id: 'actual_sales', kind: 'value', field: 'actual_sales', aggregation: 'SUM', displayName: '实际销售额' },
                    {
                      id: 'completion_rate',
                      kind: 'ratio',
                      displayName: '目标完成率',
                      numerator: { field: 'actual_sales', aggregation: 'SUM' },
                      denominator: { field: 'target_sales', aggregation: 'SUM' },
                      multiplier: 100,
                      format: { unit: '%', decimalPlaces: 2 },
                    },
                  ],
                  encodings: { y: ['actual_sales', 'completion_rate'], metrics: ['actual_sales', 'completion_rate'] },
                  visual: {},
                  interaction: {},
                },
                queryPlan: {
                  chartId: 'metric1',
                  inputNodeId: 'node_a',
                  dimensions: [],
                  measures: [
                    { id: 'actual_sales', kind: 'value', field: 'actual_sales', aggregation: 'SUM' },
                    {
                      id: 'completion_rate',
                      kind: 'ratio',
                      numerator: { field: 'actual_sales', aggregation: 'SUM' },
                      denominator: { field: 'target_sales', aggregation: 'SUM' },
                      multiplier: 100,
                    },
                  ],
                  filters: [],
                  requiredFields: ['actual_sales', 'target_sales'],
                  cacheFields: ['actual_sales', 'target_sales'],
                  fingerprint: 'ratio-plan-fixture',
                },
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({
        rows: [{ actual_sales: 1000, completion_rate: 87.5 }],
        total: 1,
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const preview = await service.previewDashboard('dash1', { componentIds: ['metric1'] } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        queryPlan: expect.objectContaining({
          dimensions: [],
          measures: expect.arrayContaining([
            expect.objectContaining({ id: 'actual_sales', kind: 'value', field: 'actual_sales', aggregation: 'SUM' }),
            expect.objectContaining({
              id: 'completion_rate',
              kind: 'ratio',
              numerator: { field: 'actual_sales', aggregation: 'SUM' },
              denominator: { field: 'target_sales', aggregation: 'SUM' },
              multiplier: 100,
            }),
          ]),
        }),
        chartId: 'metric1',
      }),
    );
    expect(preview.components[0]).toMatchObject({
      componentCode: 'metric_1',
      state: 'ready',
      rows: [{ actual_sales: 1000, completion_rate: 87.5 }],
      series: [
        { name: 'actual_sales', data: [1000] },
        { name: 'completion_rate', data: [87.5] },
      ],
      diagnostics: [],
      sourceFingerprint: expect.any(String),
    });
    const runtimeQueryPayload = analysisService.queryAnalysisData.mock.calls[0][1];
    expect(preview.components[0].sourceFingerprint).toBe(runtimeQueryPayload.queryPlan.fingerprint);
  });

  it('resolves filter options through id, componentCode, and componentId aliases', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'filter_runtime',
              componentCode: 'filter_code',
              componentId: 'filter_legacy',
              componentType: 'filter',
              filterConfig: {
                field: 'region',
                fieldMapping: { chart_legacy: 'region' },
                linkageTargets: ['chart_legacy'],
                targetMappings: [{ componentId: 'chart_legacy', field: 'region', status: 'ok' }],
              },
            },
            {
              id: 'chart_runtime',
              componentCode: 'chart_code',
              componentId: 'chart_legacy',
              componentType: 'chart',
              title: '区域销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['region'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({
        rows: [{ region: '华东' }],
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const result = await service.getDashboardFilterOptions('dash1', 'filter_legacy', { userId: 'u1' } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        dimensions: ['region'],
        limit: 501,
        chartId: 'filter_runtime',
      }),
    );
    expect(result).toMatchObject({
      field: 'region',
      options: [{ label: '华东', value: '华东' }],
      truncated: false,
      totalKnown: 1,
    });
  });

  it('formats date dimensions for dashboard preview categories', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart_date',
              componentCode: 'chart_date',
              componentType: 'chart',
              title: '支付金额趋势',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'line',
                xField: ['stat_date'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({
        rows: [
          { stat_date: new Date('2024-10-01T00:00:00+08:00'), amount: 100 },
          { stat_date: '2024-10-02T16:00:00.000Z', amount: 200 },
        ],
      }),
    };

    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const preview = await service.previewDashboard('dash1', {} as any);

    expect(preview.components[0].categories).toEqual(['2024-10-01', '2024-10-03']);
    expect(preview.components[0].categories.join(' ')).not.toContain('GMT');
    expect(preview.components[0].categories.join(' ')).not.toContain('T');
  });

  it('merges dashboard filters with chart click linkage filters per target chart', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart1',
              componentCode: 'chart_1',
              componentType: 'chart',
              title: '部门销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['department'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
                filters: [{ field: 'year', operator: 'eq', value: '2026' }],
              },
            },
            {
              id: 'chart2',
              componentCode: 'chart_2',
              componentType: 'chart',
              title: '负责人销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['owner'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({ rows: [{ owner: 'Alice', amount: 100 }] }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    await service.previewDashboard('dash1', {
      filters: {
        chart2: [{ field: 'store', operator: 'eq', value: '旗舰店' }],
      },
      interactionFilters: {
        chart2: [{ field: 'department', operator: 'eq', value: '天猫部', sourceComponentId: 'chart1' }],
      },
    } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        filters: [
          { field: 'store', operator: 'eq', value: '旗舰店' },
          { field: 'department', operator: 'eq', value: '天猫部', sourceComponentId: 'chart1' },
        ],
      }),
    );
  });

  it('uses drilldown level as chart dimensions and keeps drill path as filters', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart1',
              componentCode: 'chart_1',
              componentType: 'chart',
              title: '销售钻取',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['department'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
                drilldown: {
                  enabled: true,
                  levels: [
                    { field: 'department', label: '部门' },
                    { field: 'owner', label: '负责人' },
                    { field: 'product', label: '商品' },
                  ],
                },
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({ rows: [{ owner: 'Alice', amount: 100 }] }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    await service.previewDashboard('dash1', {
      drillStates: {
        chart1: {
          levelIndex: 1,
          path: [{ field: 'department', value: '天猫部' }],
        },
      },
    } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        dimensions: ['owner'],
        filters: [{ field: 'department', operator: 'eq', value: '天猫部' }],
      }),
    );
  });

  it('merges drill path filters with chart click linkage filters', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart2',
              componentCode: 'chart_2',
              componentType: 'chart',
              title: '负责人销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                sourceTableName: 'sales',
                chartType: 'bar',
                xField: ['department'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
                drilldown: {
                  enabled: true,
                  levels: [
                    { field: 'department', label: '部门' },
                    { field: 'owner', label: '负责人' },
                  ],
                },
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn().mockResolvedValue({ rows: [{ owner: 'Alice', amount: 100 }] }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    await service.previewDashboard('dash1', {
      interactionFilters: {
        chart2: [{ field: 'store', operator: 'eq', value: '旗舰店', sourceComponentId: 'chart1' }],
      },
      drillStates: {
        chart2: {
          levelIndex: 1,
          path: [{ field: 'department', value: '天猫部' }],
        },
      },
    } as any);

    expect(analysisService.queryAnalysisData).toHaveBeenCalledWith(
      'analysis1',
      expect.objectContaining({
        dimensions: ['owner'],
        filters: [
          { field: 'store', operator: 'eq', value: '旗舰店', sourceComponentId: 'chart1' },
          { field: 'department', operator: 'eq', value: '天猫部' },
        ],
      }),
    );
  });

  it('batches analysis components so one linkage request can share upstream flow work', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [
            {
              id: 'chart1',
              componentCode: 'chart_1',
              componentType: 'chart',
              title: '部门销售',
              viewConfig: {
                analysisTableId: 'analysis1',
                inputNodeId: 'shared_out',
                chartType: 'bar',
                xField: ['department'],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
            {
              id: 'metric1',
              componentCode: 'metric_1',
              componentType: 'metricCard',
              title: '销售额',
              viewConfig: {
                analysisTableId: 'analysis1',
                inputNodeId: 'shared_out',
                chartType: 'metricCard',
                xField: [],
                yFields: [{ field: 'amount', aggregation: 'SUM' }],
              },
            },
          ],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ department: '华东', amount: 100 }], total: 1 },
        metric1: { rows: [{ amount: 100 }], total: 1 },
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const preview = await service.previewDashboard('dash1', {
      componentIds: ['chart1', 'metric1'],
      interactionFilters: {
        chart1: [{ field: 'store', operator: 'eq', value: '旗舰店' }],
        metric1: [{ field: 'store', operator: 'eq', value: '旗舰店' }],
      },
    } as any);

    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({ key: 'chart1', payload: expect.objectContaining({ inputNodeId: 'shared_out' }) }),
        expect.objectContaining({ key: 'metric1', payload: expect.objectContaining({ inputNodeId: 'shared_out' }) }),
      ]),
    );
    expect(analysisService.queryAnalysisData).not.toHaveBeenCalled();
    expect(preview.components).toHaveLength(2);
  });

  it('misses dashboard preview cache when revision context changes', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [{
            id: 'chart1',
            componentCode: 'chart_1',
            componentType: 'chart',
            viewConfig: {
              analysisTableId: 'analysis1',
              inputNodeId: 'shared_out',
              sourceFingerprint: 'source-fingerprint-1',
              chartType: 'bar',
              xField: ['region'],
              yFields: [{ field: 'amount', aggregation: 'SUM' }],
            },
          }],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', amount: 100 }], total: 1 },
      }),
    };
    const revisionA = {
      dashboardId: 'dash1',
      dashboardConfigRevision: '1',
      journalRevision: '1',
      analysisSetFingerprint: 'analysis:1',
      dataRevision: '1',
      permissionRevision: '1',
      components: [{ componentId: 'chart1', definitionRevision: '1', dataDependencyRevision: '1' }],
    };
    const dashboardRevisionService = {
      getRevisionContext: jest.fn()
        .mockResolvedValueOnce(revisionA)
        .mockResolvedValueOnce({ ...revisionA, dataRevision: '2' }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      undefined as any,
      dashboardRevisionService as any,
      new DashboardPreviewCacheService(),
    );

    const nullFilterPayload = {
      filters: { chart1: [{ field: 'region', operator: 'eq', value: null }] },
    };
    const firstPreview = await service.previewDashboard('dash1', nullFilterPayload as any);
    await service.previewDashboard('dash1', nullFilterPayload as any);

    expect(firstPreview).toMatchObject({
      dashboardId: 'dash1',
      dashboardConfigRevision: '1',
      dataRevision: '1',
      permissionRevision: '1',
      components: [expect.objectContaining({
        componentId: 'chart1',
        sourceRevision: '1',
        definitionFingerprint: 'source-fingerprint-1',
        dataRevision: '1',
        permissionRevision: '1',
      })],
    });
    expect(dashboardRevisionService.getRevisionContext).toHaveBeenCalledTimes(2);
    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledTimes(2);
    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            filters: [{ field: 'region', operator: 'eq', value: null }],
          }),
        }),
      ]),
    );
  });

  it('prewarms mapped, analysis-filter, drill, sort and measure fields for dashboard previews', async () => {
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({ id: 'dash1', datasetId: 'ds1' }),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        isCurrent: true,
        configJson: {
          components: [{
            id: 'chart1',
            componentCode: 'chart_1',
            componentType: 'chart',
            viewConfig: {
              analysisTableId: 'analysis1',
              inputNodeId: 'shared_out',
              chartType: 'bar',
              xField: ['region'],
              yFields: [{ field: 'amount', aggregation: 'SUM' }],
              filters: [{ field: 'analysis_year', operator: 'eq', value: '2026' }],
              sortField: 'amount',
              sortDirection: 'desc',
              dashboardFilterBindings: [{ filterId: 'filter1', targetField: 'mapped_region' }],
              drilldown: {
                enabled: true,
                levels: [
                  { field: 'region', label: '区域' },
                  { field: 'drill_city', label: '城市' },
                ],
              },
            },
          }],
          filters: [],
          layout: [],
          interactions: [],
          drilldowns: [],
        },
      }),
    });
    const analysisService = {
      queryAnalysisData: jest.fn(),
      queryAnalysisDataBatch: jest.fn().mockResolvedValue({
        chart1: { rows: [{ region: '华东', amount: 100 }], total: 1 },
      }),
    };
    const dashboardRevisionService = {
      getRevisionContext: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        dashboardConfigRevision: '1',
        journalRevision: '1',
        analysisSetFingerprint: 'analysis:1',
        dataRevision: '1',
        permissionRevision: '1',
        components: [{ componentId: 'chart1', definitionRevision: '1', dataDependencyRevision: '1' }],
      }),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      analysisService as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      undefined as any,
      dashboardRevisionService as any,
      new DashboardPreviewCacheService(),
    );

    await service.previewDashboard('dash1', {} as any);

    expect(analysisService.queryAnalysisDataBatch).toHaveBeenCalledWith(
      'analysis1',
      expect.arrayContaining([
        expect.objectContaining({
          key: 'chart1',
          payload: expect.objectContaining({
            cacheFields: expect.arrayContaining(['mapped_region', 'analysis_year', 'drill_city', 'amount']),
          }),
        }),
      ]),
    );
  });

  it('returns a stable checkpoint while preserving the previous version config', async () => {
    const previousConfig = {
      canvasStyle: { width: 1920, height: 1080 },
      components: [{ id: 'chart_old', componentCode: 'chart_old' }],
      filters: [],
      layout: [],
      interactions: [],
      drilldowns: [],
    };
    const dashboard = { id: 'dash-version', currentVersionNo: 4 };
    const currentVersion = {
      id: 'version-stable',
      dashboardId: 'dash-version',
      versionNo: 4,
      versionNote: null,
      configJson: previousConfig,
      isCurrent: true,
    };
    const dashboardRepository = createRepository({
      findOne: jest.fn().mockResolvedValue(dashboard),
    });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue(currentVersion),
      save: jest.fn(async (payload: any) => (
        payload === currentVersion ? payload : { ...payload, id: 'version-working' }
      )),
    });
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      {} as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
    );

    const checkpoint = await service.saveDashboardVersion('dash-version', { versionNote: '应用模板前快照' } as any);

    expect(checkpoint).toEqual({
      versionId: 'version-working',
      versionNo: 5,
      snapshotVersionId: 'version-stable',
      snapshotVersionNo: 4,
    });
    expect(currentVersion.isCurrent).toBe(false);
    expect(currentVersion.configJson).toEqual(previousConfig);
    const workingVersion = dashboardVersionRepository.save.mock.calls
      .map(([payload]: [any]) => payload)
      .find((payload: any) => payload !== currentVersion);
    expect(workingVersion).toMatchObject({
      dashboardId: 'dash-version',
      versionNo: 5,
      configJson: previousConfig,
      isCurrent: true,
    });
  });

  it('preserves validated template origin and strips preview-only component data', () => {
    const service = new DashboardService(
      createRepository() as any,
      createRepository() as any,
      {} as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
    );
    const templateOrigin = {
      templateId: 'management-overview',
      templateVersion: 1,
      templateFingerprint: 'management-overview-v1',
      applyMode: 'replace',
      fieldMappings: {
        revenue: { analysisTableId: 'analysis-main', field: 'revenue' },
      },
    };

    const normalized = (service as any).normalizeConfig({
      components: [{
        id: 'chart_1',
        componentCode: 'chart_1',
        previewOnly: true,
        previewPending: false,
        previewData: { rows: [{ revenue: 1 }] },
        demoFixtureId: 'demo-only',
      }],
      filters: [],
      interactions: [],
      drilldowns: [],
      templateOrigin,
    });

    expect(normalized.templateOrigin).toEqual(templateOrigin);
    expect(normalized.components[0]).toEqual({ id: 'chart_1', componentCode: 'chart_1' });
  });
});
