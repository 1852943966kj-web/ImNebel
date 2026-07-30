import { DashboardResolutionService } from './dashboard-resolution.service';
import { projectAnalysisInput, projectAnalysisInputNode } from './analysis-flow-projection';

function repository(initial: any = null) {
  let current = initial;
  return {
    findOne: jest.fn(async () => current),
    create: jest.fn((value) => ({ ...value })),
    save: jest.fn(async (value) => {
      current = value;
      return value;
    }),
    delete: jest.fn(async () => ({ affected: 1 })),
  };
}

function createService(input: { analysis?: any; previous?: any } = {}) {
  const analysisRepository = repository(input.analysis ?? null);
  const resolutionRepository = repository(input.previous ?? null);
  const dependencyRepository = repository();
  const service = new DashboardResolutionService(
    analysisRepository as never,
    resolutionRepository as never,
    dependencyRepository as never,
  );
  return { service, analysisRepository, resolutionRepository, dependencyRepository };
}

describe('DashboardResolutionService', () => {
  it('freezes a filter option source directly from an analysis input without a dashboard chart reference', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        updatedAt: new Date('2026-07-29T00:00:00.000Z'),
        flowConfig: {
          flowVersion: 2,
          nodes: [
            {
              nodeId: 'source1',
              nodeType: 'source',
              outputNodeId: 'source_out',
              config: { fields: ['region', 'sales'] },
            },
            {
              nodeId: 'calc1',
              nodeType: 'computedField',
              inputNodeId: 'source_out',
              outputNodeId: 'calc_out',
              config: { fieldName: 'profit_rate', expression: 'profit / sales' },
            },
          ],
        },
      },
    });

    const resolved = await service.resolveFilterOptionSource({
      sourceId: 'analysis1',
      inputNodeId: 'calc_out',
      field: 'profit_rate',
    });

    expect(resolved).toMatchObject({
      datasetId: 'dataset1',
      inputNodeId: 'calc_out',
      sourceRevision: String(new Date('2026-07-29T00:00:00.000Z').getTime()),
      availableFields: ['region', 'sales', 'profit_rate'],
    });
    expect(JSON.stringify(resolved.flowSnapshot)).toContain('calc1');
  });

  it('does not rewrite a merged analysis filter option source back to the selected raw table', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis_merge',
        datasetId: 'dataset_merge',
        selectedTable: 'person_sales_table',
        updatedAt: new Date('2026-07-29T00:00:00.000Z'),
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source_sales', nodeType: 'source', outputNodeId: 'sales_out', config: { tableName: 'person_sales_table', fields: ['person_name', 'sales_amount'] } },
            { nodeId: 'source_target', nodeType: 'source', outputNodeId: 'target_out', config: { tableName: 'sales_target_table', fields: ['person_name', 'target_amount'] } },
            {
              nodeId: 'merge_sales_target',
              nodeType: 'dataMerge',
              inputNodeId: 'sales_out',
              outputNodeId: 'merge_out',
              config: {
                relations: [{ rightInputNodeId: 'target_out', selectedFields: [{ field: 'target_amount', alias: 'target_amount' }] }],
              },
            },
          ],
        },
      },
    });

    const resolved = await service.resolveFilterOptionSource({
      sourceId: 'analysis_merge',
      inputNodeId: 'merge_out',
      field: 'target_amount',
    });

    expect(resolved).toMatchObject({
      datasetId: 'dataset_merge',
      inputNodeId: 'merge_out',
      availableFields: ['person_name', 'sales_amount', 'target_amount'],
    });
    expect(resolved).not.toHaveProperty('sourceTableName');
  });

  it('keeps last-good when the analysis reference is missing', async () => {
    const { service } = createService({ previous: { lastGoodDefinition: { title: '旧标题' } } });
    const result = await service.resolveComponent({ dashboardId: 'd1', componentId: 'c1', analysisTableId: 'missing', analysisStepId: 'chart1' }, {}, {} as never);
    expect(result.definition).toEqual({ title: '旧标题' });
    expect(result.issue).toMatchObject({ code: 'REFERENCE_MISSING', missingFields: [] });
    expect(result.status).toBe('invalidDefinition');
  });

  it('reports STEP_MISSING without falling back to another chart node', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'other_chart', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent({ dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'missing_chart' }, {}, {} as never);

    expect(result.definition).toBeNull();
    expect(result.issue).toMatchObject({ code: 'STEP_MISSING', retryable: false, missingFields: [] });
    expect(result.status).toBe('invalidDefinition');
  });

  it('reports the real missing field names from the selected analysis input', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            {
              nodeId: 'chart1',
              nodeType: 'chart',
              inputNodeId: 'source_out',
              config: {
                chartType: 'bar',
                xField: ['region'],
                yFields: [{ field: 'missing_metric', aggregation: 'SUM' }],
                filters: [{ field: 'sales', operator: 'gt', value: 0 }],
              },
            },
          ],
        },
      },
    });

    const result = await service.resolveComponent({ dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' }, {}, {} as never);

    expect(result.issue).toMatchObject({ code: 'FIELD_MISSING', missingFields: ['missing_metric'] });
    expect(result.status).toBe('invalidDefinition');
  });

  it('validates ratio measures by numerator and denominator instead of requiring the synthetic ratio field', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['store', 'actual_sales', 'budget_target'] } },
            {
              nodeId: 'chart1',
              nodeType: 'chart',
              inputNodeId: 'source_out',
              config: {
                chartType: 'combo',
                roles: {
                  dimension: 'store',
                  measures: [
                    { field: 'actual_sales', aggregation: 'SUM' },
                    {
                      field: 'completion_rate',
                      aggregation: 'RATIO',
                      metricKind: 'ratio',
                      numeratorField: 'actual_sales',
                      denominatorField: 'budget_target',
                      numeratorAggregation: 'SUM',
                      denominatorAggregation: 'SUM',
                      ratioMultiplier: 100,
                    },
                  ],
                  lineMeasures: [{
                    field: 'completion_rate',
                    aggregation: 'RATIO',
                    metricKind: 'ratio',
                    numeratorField: 'actual_sales',
                    denominatorField: 'budget_target',
                    numeratorAggregation: 'SUM',
                    denominatorAggregation: 'SUM',
                    ratioMultiplier: 100,
                  }],
                },
              },
            },
          ],
        },
      },
    });

    const result = await service.resolveComponent({ dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' }, {}, {} as never);

    expect(result.status).toBe('ready');
    expect(result.definition).toMatchObject({
      yFields: [
        { field: 'actual_sales', aggregation: 'SUM' },
        {
          field: 'completion_rate',
          aggregation: 'RATIO',
          metricKind: 'ratio',
          numeratorField: 'actual_sales',
          denominatorField: 'budget_target',
          ratioMultiplier: 100,
        },
      ],
      lineMeasures: [{
        field: 'completion_rate',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: 'actual_sales',
        denominatorField: 'budget_target',
        ratioMultiplier: 100,
      }],
    });
    expect(result.definition.chartSpec.version).toBe(2);
    expect(result.definition.queryPlan.requiredFields).toContain('actual_sales');
    expect(result.definition.queryPlan.requiredFields).toContain('budget_target');
    expect(result.definition.queryPlan.requiredFields).not.toContain('completion_rate');
  });

  it('marks unavailable upstream flow sources as retryable SOURCE_UNAVAILABLE', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'missing_source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent({ dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' }, {}, {} as never);

    expect(result.definition).toBeNull();
    expect(result.issue).toMatchObject({ code: 'SOURCE_UNAVAILABLE', retryable: true, missingFields: [] });
    expect(result.status).toBe('stale');
  });

  it('returns an executable projection when the chart definition is locked', async () => {
    const chartSpecSnapshot = {
      version: 2,
      id: 'chart1',
      chartType: 'bar',
      dataSource: {
        kind: 'analysis',
        analysisTableId: 'analysis1',
        datasetId: 'dataset1',
        inputNodeId: 'calc_out',
      },
      dimensions: [{ id: 'region', field: 'region' }],
      measures: [{ id: 'profit', kind: 'value', field: 'profit', aggregation: 'SUM' }],
      encodings: { x: ['region'], y: ['profit'] },
      visual: {},
      interaction: {},
    };
    const queryPlanSnapshot = {
      chartId: 'chart1',
      inputNodeId: 'calc_out',
      dimensions: [{ id: 'region', field: 'region' }],
      measures: [{ id: 'profit', field: 'profit', aggregation: 'SUM' }],
      filters: [],
      requiredFields: ['region', 'profit'],
      cacheFields: ['region', 'profit'],
      fingerprint: 'locked-query-plan',
    };
    const { service, analysisRepository } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        updatedAt: new Date('2026-07-29T00:00:00.000Z'),
        flowConfig: {
          flowVersion: 2,
          nodes: [
            {
              nodeId: 'source1',
              nodeType: 'source',
              outputNodeId: 'source_out',
              config: { datasetId: 'dataset1', tableName: 'orders', fields: ['region', 'sales', 'cost'] },
            },
            {
              nodeId: 'calc1',
              nodeType: 'computedField',
              inputNodeId: 'source_out',
              outputNodeId: 'calc_out',
              config: { fieldName: 'profit', expression: '`sales` - `cost`' },
            },
            {
              nodeId: 'chart1',
              nodeType: 'chart',
              inputNodeId: 'calc_out',
              config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'profit' }] },
            },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      {
        dashboardId: 'd1',
        componentId: 'c1',
        sourceRef: {
          kind: 'analysisChart',
          analysisTableId: 'analysis1',
          analysisStepId: 'chart1',
          chartAssetId: 'chart1',
          sourceRevision: 'locked-revision',
          sourceFingerprint: 'locked-fingerprint',
        },
        chartSpecSnapshot,
        queryPlanSnapshot,
        dashboardOverrides: { lockSourceRevision: true },
      },
      {
        chartSpecSnapshot,
        queryPlanSnapshot,
        dashboardOverrides: { lockSourceRevision: true },
      },
      {} as never,
    );

    expect(analysisRepository.findOne).toHaveBeenCalledWith({ where: { id: 'analysis1' } });
    expect(result.status).toBe('ready');
    expect(result.definition).toMatchObject({
      datasetId: 'dataset1',
      inputNodeId: 'calc_out',
      chartSpecSnapshot,
      queryPlanSnapshot,
    });
    expect(result.projection).toMatchObject({
      inputNodeId: 'calc_out',
      outputFields: expect.arrayContaining(['region', 'profit']),
      datasetIds: ['dataset1'],
    });
    expect(JSON.stringify(result.projection.frozenFlowSnapshot)).toContain('calc1');
    expect(JSON.stringify(result.projection.frozenFlowSnapshot)).toContain('chart1');
  });

  it('normalizes a successful chart definition, stores dependency closure, and keeps runtime data out of last-good', async () => {
    const updatedAt = new Date('2026-07-11T08:00:00.000Z');
    const sourceRevision = String(updatedAt.getTime());
    const { service, resolutionRepository, dependencyRepository } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        updatedAt,
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { datasetId: 'dataset1', tableName: 'orders', fields: ['region', 'sales', 'stat_month'] } },
            {
              nodeId: 'agg1',
              nodeType: 'groupBy',
              inputNodeId: 'source_out',
              outputNodeId: 'agg_out',
              config: {
                groupFields: [{ field: 'region' }],
                aggregations: [{ field: 'sales', alias: 'sales_sum', method: 'SUM' }],
              },
            },
            {
              nodeId: 'chart1',
              nodeType: 'chart',
              inputNodeId: 'agg_out',
              config: {
                chartType: 'bar',
                title: '分析表标题',
                xField: ['region'],
                yFields: [{ field: 'sales_sum', aggregation: 'SUM', unit: '万', decimalPlaces: 2 }],
                filters: [{ field: 'region', operator: 'eq', value: '华东' }],
                customStyle: { showGridLines: false },
              },
            },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      {
        dashboardId: 'd1',
        componentId: 'c1',
        sourceRef: {
          kind: 'analysisChart',
          analysisTableId: 'analysis1',
          analysisStepId: 'chart1',
          chartAssetId: 'chart1',
          sourceRevision,
          sourceFingerprint: 'sha256:stale-client-fingerprint',
        },
      },
      {
        titleOverride: '看板标题',
        dashboardOverrides: { themeRole: 'hero', visual: { label: { visible: true } } },
        rows: [{ region: '华东', sales_sum: 1 }],
        filters: [{ field: 'runtime_only', operator: 'eq', value: 1 }],
      },
      {} as never,
    );

    expect(result.status).toBe('ready');
    expect(result.definition).toMatchObject({
      sourceRef: {
        kind: 'analysisChart',
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
        chartAssetId: 'chart1',
        sourceRevision,
        sourceFingerprint: expect.stringMatching(/^sha256:/),
      },
      title: '看板标题',
      chartType: 'bar',
      inputNodeId: 'agg_out',
      xField: ['region'],
      yFields: [{ field: 'sales_sum', unit: '万', decimalPlaces: 2 }],
      analysisFilters: [{ field: 'region', operator: 'eq', value: '华东' }],
      analysisVisualDefaults: { showGridLines: false },
      dashboardOverrides: { themeRole: 'hero', visual: { label: { visible: true } } },
    });
    expect(result.definition.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'SOURCE_FINGERPRINT_STALE', retryable: false }),
    ]));
    expect(result.definition.chartSpec.id).toBe('chart1');
    expect(result.definition.queryPlan.chartId).toBe('chart1');
    expect(result.definition.chartSpecSnapshot).toEqual(result.definition.chartSpec);
    expect(result.definition.queryPlanSnapshot).toEqual(result.definition.queryPlan);
    expect(result.definition.chartSpecSnapshot).not.toBe(result.definition.chartSpec);
    expect(result.definition.queryPlanSnapshot).not.toBe(result.definition.queryPlan);
    expect(result.definition.chartSpec.dataSource).toEqual({
      kind: 'analysis',
      analysisTableId: 'analysis1',
      inputNodeId: 'agg_out',
      datasetId: 'dataset1',
    });
    expect(result.definition.queryPlan.requiredFields).toEqual(expect.arrayContaining(['region', 'sales_sum']));
    expect(resolutionRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      status: 'ready',
      lastGoodDefinition: expect.not.objectContaining({ rows: expect.anything(), filters: expect.anything() }),
      availableFilterFields: expect.arrayContaining(['region', 'sales_sum']),
    }));
    expect(dependencyRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      dashboardId: 'd1',
      componentId: 'c1',
      analysisTableId: 'analysis1',
      inputNodeId: 'agg_out',
      datasetId: 'dataset1',
      upstreamNodeIds: ['source1', 'agg1'],
      upstreamFingerprints: expect.objectContaining({ source1: expect.any(String), agg1: expect.any(String) }),
    }));
    expect(dependencyRepository.delete).toHaveBeenCalledWith({
      dashboardId: 'd1',
      componentId: 'c1',
      analysisTableId: 'analysis1',
    });
  });

  it('migrates legacy analysis ids into a sourceRef without using the component id as chart identity', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      { dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' },
      {},
      {} as never,
    );

    expect(result.status).toBe('ready');
    expect(result.definition).toMatchObject({
      sourceRef: {
        kind: 'analysisChart',
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
        chartAssetId: 'chart1',
        sourceFingerprint: expect.stringMatching(/^sha256:/),
      },
    });
    expect(result.definition.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'SOURCE_REF_MIGRATED',
        message: expect.any(String),
      }),
    ]));
    expect(result.definition.chartSpec.id).toBe('chart1');
    expect(result.definition.queryPlan.chartId).toBe('chart1');
  });

  it('rejects dashboard overrides that try to change query semantics', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      { dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' },
      { dashboardOverrides: { visual: { yFields: ['profit'] } } },
      {} as never,
    );

    expect(result.definition).toBeNull();
    expect(result.issue).toMatchObject({
      code: 'INVALID_DASHBOARD_OVERRIDE',
      retryable: false,
      missingFields: ['visual.yFields'],
    });
    expect(result.status).toBe('invalidDefinition');
  });

  it('promotes legacy layout metadata without leaking it into chart visual overrides', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      { dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' },
      {
        dashboardOverrides: {
          themeRole: 'hero',
          layoutVariant: 'commandScreen',
          layoutSlot: 'canonical-slot',
          layoutGeometryCustomized: true,
          layoutGeometries: {
            commandScreen: { x: 30, y: 2, sizeX: 34, sizeY: 14 },
          },
          visual: { label: { visible: true } },
        },
        dashboardVisualOverrides: {
          component: { background: '#ffffff' },
          themeRole: 'panel',
          layoutVariant: 'business',
          layoutSlot: 'legacy-slot',
          layoutGeometryCustomized: false,
          showGridLines: false,
        },
      },
      {} as never,
    );

    expect(result.status).toBe('ready');
    expect(result.definition.dashboardOverrides).toEqual({
      themeRole: 'hero',
      layoutVariant: 'commandScreen',
      layoutSlot: 'canonical-slot',
      layoutGeometryCustomized: true,
      layoutGeometries: {
        commandScreen: { x: 30, y: 2, sizeX: 34, sizeY: 14 },
      },
      visual: {
        label: { visible: true },
        showGridLines: false,
      },
    });
  });

  it('normalizes retired stored presentation fields without weakening override validation', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      { dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' },
      {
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
      {} as never,
    );

    expect(result.status).toBe('ready');
    expect(result.definition.dashboardOverrides).toEqual({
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

  it('rejects legacy dashboardVisualOverrides that try to change query semantics', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      { dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' },
      { dashboardVisualOverrides: { yFields: ['profit'] } },
      {} as never,
    );

    expect(result.definition).toBeNull();
    expect(result.issue).toMatchObject({
      code: 'INVALID_DASHBOARD_OVERRIDE',
      retryable: false,
      missingFields: ['visual.yFields'],
    });
    expect(result.status).toBe('invalidDefinition');
  });

  it('rejects non-object dashboardOverrides instead of ignoring them', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
            { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'source_out', config: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'sales' }] } },
          ],
        },
      },
    });

    const result = await service.resolveComponent(
      { dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'chart1' },
      { dashboardOverrides: 'bad' },
      {} as never,
    );

    expect(result.definition).toBeNull();
    expect(result.issue).toMatchObject({
      code: 'INVALID_DASHBOARD_OVERRIDE',
      retryable: false,
      missingFields: ['dashboardOverrides'],
    });
    expect(result.status).toBe('invalidDefinition');
  });

  it('maps metric-card currentValue roles into canonical measures and value formatting', async () => {
    const { service } = createService({
      analysis: {
        id: 'analysis1',
        datasetId: 'dataset1',
        flowConfig: {
          flowVersion: 2,
          nodes: [
            { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['amount'] } },
            {
              nodeId: 'metric1',
              nodeType: 'chart',
              inputNodeId: 'source_out',
              config: {
                chartType: 'metricCard',
                roles: { currentValue: { field: 'amount', aggregation: 'SUM', unit: '万', decimalPlaces: 2 } },
              },
            },
          ],
        },
      },
    });

    const result = await service.resolveComponent({ dashboardId: 'd1', componentId: 'c1', analysisTableId: 'analysis1', analysisStepId: 'metric1' }, {}, {} as never);

    expect(result.status).toBe('ready');
    expect(result.definition).toMatchObject({
      yFields: [{ field: 'amount', unit: '万', decimalPlaces: 2 }],
      metricItems: [{ field: 'amount', unit: '万', decimalPlaces: 2 }],
    });
  });
});

describe('projectAnalysisInput', () => {
  it('projects a named input node without requiring a chart step', () => {
    const projection = projectAnalysisInputNode({
      flowVersion: 2,
      nodes: [
        { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { fields: ['region', 'sales'] } },
        { nodeId: 'calc1', nodeType: 'computedField', inputNodeId: 'source_out', outputNodeId: 'calc_out', config: { fieldName: 'profit_rate' } },
        { nodeId: 'unrelated', nodeType: 'source', outputNodeId: 'other_out', config: { fields: ['other'] } },
      ],
    }, 'calc_out');

    expect(projection.inputNodeId).toBe('calc_out');
    expect(projection.upstreamNodeIds).toEqual(['source1', 'calc1']);
    expect(projection.outputFields).toEqual(['region', 'sales', 'profit_rate']);
    expect(JSON.stringify(projection.frozenFlowSnapshot)).not.toContain('unrelated');
  });

  it('uses the exact v1 chart step and projects linear upstream output fields', () => {
    const projection = projectAnalysisInput([
      { stepId: 'calc1', stepType: 'computedField', outputNodeId: 'calc_out', config: { fieldName: 'profit_rate', expression: 'profit / sales' } },
      {
        stepId: 'agg1',
        stepType: 'groupBy',
        inputNodeId: 'calc_out',
        outputNodeId: 'agg_out',
        config: {
          groupFields: [{ field: 'region', alias: '区域' }],
          aggregations: [{ field: 'sales', alias: '销售额', method: 'SUM' }],
        },
      },
      { stepId: 'chart_target', stepType: 'chart', inputNodeId: 'agg_out', config: { chartType: 'bar' } },
      { stepId: 'chart_other', stepType: 'chart', inputNodeId: 'calc_out', config: { chartType: 'line' } },
    ], 'chart_target');

    expect(projection.chartStep).toMatchObject({ stepId: 'chart_target' });
    expect(projection.inputNodeId).toBe('agg_out');
    expect(projection.upstreamNodeIds).toEqual(['calc1', 'agg1']);
    expect(projection.outputFields).toEqual(['区域', '销售额']);
  });

  it('projects v2 computed, field-setting, merge, group and time-compare fields from the required closure only', () => {
    const projection = projectAnalysisInput({
      flowVersion: 2,
      nodes: [
        { nodeId: 'source1', nodeType: 'source', outputNodeId: 'source_out', config: { datasetId: 'dataset1', fields: ['region', 'sales', 'stat_month'] } },
        { nodeId: 'calc1', nodeType: 'computedField', inputNodeId: 'source_out', outputNodeId: 'calc_out', config: { fieldName: 'profit_rate', expression: 'profit / sales' } },
        { nodeId: 'visible1', nodeType: 'fieldSetting', inputNodeId: 'calc_out', outputNodeId: 'visible_out', config: { visibleFields: ['region', 'sales', 'stat_month', 'profit_rate'] } },
        {
          nodeId: 'merge1',
          nodeType: 'dataMerge',
          inputNodeId: 'visible_out',
          outputNodeId: 'merge_out',
          config: {
            relations: [{
              rightTableName: 'target',
              conditions: [{ leftField: 'region', rightField: 'region' }],
              selectedFields: [{ field: 'target_amount', alias: 'target' }],
            }],
          },
        },
        {
          nodeId: 'agg1',
          nodeType: 'groupBy',
          inputNodeId: 'merge_out',
          outputNodeId: 'agg_out',
          config: {
            groupFields: [{ field: 'region' }, { field: 'stat_month' }],
            aggregations: [{ field: 'sales', alias: 'sales_sum' }, { field: 'target', alias: 'target_sum' }],
          },
        },
        {
          nodeId: 'compare1',
          nodeType: 'timeCompare',
          inputNodeId: 'agg_out',
          outputNodeId: 'compare_out',
          config: {
            dateField: 'stat_month',
            measureFields: [{ field: 'sales_sum', alias: 'sales_sum' }],
            compareTypes: ['mom', 'yoy'],
          },
        },
        { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'compare_out', config: { chartType: 'line' } },
        { nodeId: 'unused', nodeType: 'computedField', inputNodeId: 'source_out', outputNodeId: 'unused_out', config: { fieldName: 'unused_field', expression: '1' } },
      ],
    }, 'chart1');

    expect(projection.upstreamNodeIds).toEqual(['source1', 'calc1', 'visible1', 'merge1', 'agg1', 'compare1']);
    expect(projection.datasetIds).toEqual(['dataset1']);
    expect(projection.outputFields).toEqual(expect.arrayContaining([
      'region',
      'stat_month',
      'sales_sum',
      'target_sum',
      'sales_sum_上期',
      'sales_sum_去年同期',
      'sales_sum_环比',
      'sales_sum_同比',
    ]));
    expect(JSON.stringify(projection.frozenFlowSnapshot)).toContain('chart1');
    expect(JSON.stringify(projection.frozenFlowSnapshot)).not.toContain('unused');
  });

  it('preserves left-side output fields when projecting a dataMerge with a right input node', () => {
    const projection = projectAnalysisInput({
      flowVersion: 2,
      nodes: [
        { nodeId: 'left_source', nodeType: 'source', outputNodeId: 'left_source_out', config: { fields: ['store', 'amount'] } },
        {
          nodeId: 'left_group',
          nodeType: 'groupBy',
          inputNodeId: 'left_source_out',
          outputNodeId: 'left_group_out',
          config: {
            groupFields: [{ field: 'store', alias: 'store' }],
            aggregations: [{ field: 'amount', alias: 'actual_sales', method: 'SUM' }],
          },
        },
        { nodeId: 'right_source', nodeType: 'source', outputNodeId: 'right_source_out', config: { fields: ['store', 'budget'] } },
        {
          nodeId: 'right_group',
          nodeType: 'groupBy',
          inputNodeId: 'right_source_out',
          outputNodeId: 'right_group_out',
          config: {
            groupFields: [{ field: 'store', alias: 'store' }],
            aggregations: [{ field: 'budget', alias: 'sales_target', method: 'SUM' }],
          },
        },
        {
          nodeId: 'merge',
          nodeType: 'dataMerge',
          inputNodeId: 'left_group_out',
          outputNodeId: 'merge_out',
          config: {
            relations: [{
              mergeMode: 'leftRight',
              leftInputNodeId: 'left_group_out',
              rightInputNodeId: 'right_group_out',
              selectedFields: [{ field: 'sales_target', alias: 'sales_target' }],
            }],
          },
        },
        { nodeId: 'chart1', nodeType: 'chart', inputNodeId: 'merge_out', config: { chartType: 'bar' } },
      ],
    }, 'chart1');

    expect(projection.outputFields).toEqual(expect.arrayContaining([
      'store',
      'actual_sales',
      'sales_target',
    ]));
  });
});
