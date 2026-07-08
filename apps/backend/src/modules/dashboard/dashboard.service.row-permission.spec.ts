import { DashboardService } from './dashboard.service';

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
        rows: [{ region: '华东' }, { region: '华南' }, { region: '华东' }],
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
        userId: 'u1',
        dashboardId: 'dash1',
        chartId: 'chart1',
      }),
    );
    expect(result).toEqual({
      field: 'region',
      options: [
        { label: '华东', value: '华东' },
        { label: '华南', value: '华南' },
      ],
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
});
