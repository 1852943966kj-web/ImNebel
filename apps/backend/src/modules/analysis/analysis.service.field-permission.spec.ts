import { ForbiddenException } from '@nestjs/common';
import { Client } from 'pg';
import { AnalysisService } from './analysis.service';

jest.mock('pg', () => ({
  Client: jest.fn(),
}));

describe('AnalysisService field permission preflight', () => {
  const baseFields = [
    {
      datasetId: 'ds1',
      sourceTableName: 'sales',
      physicalFieldName: 'shop',
      businessFieldCode: 'shop_code',
      businessFieldName: '店铺',
      status: 'active',
    },
    {
      datasetId: 'ds1',
      sourceTableName: 'sales',
      physicalFieldName: 'revenue',
      businessFieldCode: 'revenue_code',
      businessFieldName: '收入',
      status: 'active',
    },
    {
      datasetId: 'ds1',
      sourceTableName: 'sales',
      physicalFieldName: 'cost',
      businessFieldCode: 'cost_code',
      businessFieldName: '成本',
      status: 'active',
    },
    {
      datasetId: 'ds1',
      sourceTableName: 'sales',
      physicalFieldName: 'mobile',
      businessFieldCode: 'phone_code',
      businessFieldName: '手机号',
      status: 'active',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function createDatasetFieldRepository(fields: any[]) {
    return {
      find: jest.fn(async (options?: any) => {
        const expected = options?.where?.datasetId;
        if (!expected) return [...fields];
        if (typeof expected === 'string') {
          return fields.filter((field) => field.datasetId === expected);
        }
        const ids = Array.isArray(expected?._value) ? expected._value : [];
        return ids.length ? fields.filter((field) => ids.includes(field.datasetId)) : [...fields];
      }),
    };
  }

  function createService(options?: {
    flowConfig?: any;
    fields?: any[];
    hiddenByDataset?: Record<string, string[]>;
    maskRulesByDataset?: Record<string, Array<{ fieldCode: string; maskPattern?: string }>>;
  }) {
    const entity = {
      id: 'analysis1',
      datasetId: 'ds1',
      selectedTable: 'sales',
      status: 'active',
      flowConfig: options?.flowConfig ?? [],
    };
    const analysisTableRepository = {
      findOne: jest.fn().mockResolvedValue(entity),
    };
    const datasetFieldRepository = createDatasetFieldRepository(options?.fields ?? baseFields);
    const permissionService = {
      resolveFieldPermissions: jest.fn(async ({ datasetId }: { datasetId: string }) => ({
        hiddenFields: options?.hiddenByDataset?.[datasetId] ?? (datasetId === 'ds1' ? ['cost_code'] : []),
        maskRules: options?.maskRulesByDataset?.[datasetId] ?? [],
        matchedRules: [],
      })),
    };
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '',
        params: [],
        matchedRules: [],
        denied: false,
      }),
    };
    const service = new AnalysisService(
      analysisTableRepository as any,
      {} as any,
      datasetFieldRepository as any,
      permissionResolver as any,
      permissionService as any,
    );
    return { service, permissionService, datasetFieldRepository };
  }

  it.each([
    ['明细字段', { fields: ['成本'] }],
    ['维度', { dimensions: [{ field: 'cost', alias: '公开成本' }], measures: [] }],
    ['聚合指标', { dimensions: [], measures: [{ field: 'cost_code', aggregation: 'SUM' }] }],
    ['比例分母', {
      dimensions: [],
      measures: [{
        field: 'margin_rate',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: 'revenue',
        denominatorField: 'cost',
      }],
    }],
    ['筛选', { fields: ['shop'], filters: [{ field: 'cost', operator: 'gt', value: 0 }] }],
    ['排序', { fields: ['shop'], orderBy: [{ field: 'cost', direction: 'desc' }] }],
  ])('rejects hidden %s before opening a database client', async (_label, payload) => {
    const { service } = createService();

    await expect(service.queryAnalysisData('analysis1', {
      ...payload,
      userId: 'u1',
    })).rejects.toBeInstanceOf(ForbiddenException);

    expect(Client).not.toHaveBeenCalled();
  });

  it.each([
    [
      'legacy flow',
      [{
        stepType: 'computedField',
        config: { fieldName: 'margin', expression: '`revenue` - `cost`' },
      }],
    ],
    [
      'v2 flow',
      {
        flowVersion: 2,
        nodes: [
          {
            nodeId: 'source1',
            nodeType: 'source',
            outputNodeId: 'source1_out',
            config: { datasetId: 'ds1', tableName: 'sales' },
          },
          {
            nodeId: 'computed1',
            nodeType: 'computedField',
            inputNodeId: 'source1_out',
            outputNodeId: 'computed1_out',
            config: { fieldName: 'margin', expression: '`revenue` - `成本`' },
          },
        ],
      },
    ],
  ])('rejects hidden computed-field lineage in %s', async (_label, flowConfig) => {
    const { service } = createService({ flowConfig });

    await expect(service.queryAnalysisData('analysis1', {
      userId: 'u1',
      fields: ['margin'],
      inputNodeId: 'computed1_out',
    })).rejects.toBeInstanceOf(ForbiddenException);

    expect(Client).not.toHaveBeenCalled();
  });

  it.each([
    ['JOIN 左键', 'cost', 'public_key', ['public_value']],
    ['JOIN 右键', 'public_key', 'secret_key', ['public_value']],
    ['JOIN 右表选择字段', 'public_key', 'public_key', ['secret_value']],
  ])('rejects a hidden %s in legacy merge flow', async (_label, leftField, rightField, selectedFields) => {
    const fields = [
      ...baseFields,
      {
        datasetId: 'ds1',
        sourceTableName: 'sales',
        physicalFieldName: 'public_key',
        businessFieldCode: 'public_key',
        businessFieldName: '公开键',
        status: 'active',
      },
      {
        datasetId: 'ds2',
        sourceTableName: 'targets',
        physicalFieldName: 'public_key',
        businessFieldCode: 'public_key',
        businessFieldName: '公开键',
        status: 'active',
      },
      {
        datasetId: 'ds2',
        sourceTableName: 'targets',
        physicalFieldName: 'secret_key',
        businessFieldCode: 'secret_key',
        businessFieldName: '机密键',
        status: 'active',
      },
      {
        datasetId: 'ds2',
        sourceTableName: 'targets',
        physicalFieldName: 'public_value',
        businessFieldCode: 'public_value',
        businessFieldName: '公开值',
        status: 'active',
      },
      {
        datasetId: 'ds2',
        sourceTableName: 'targets',
        physicalFieldName: 'secret_value',
        businessFieldCode: 'secret_value',
        businessFieldName: '机密值',
        status: 'active',
      },
    ];
    const flowConfig = [{
      stepType: 'dataMerge',
      config: {
        relations: [{
          rightDatasetId: 'ds2',
          rightTableName: 'targets',
          conditions: [{ leftField, rightField }],
          selectedFields,
        }],
      },
    }];
    const { service } = createService({
      flowConfig,
      fields,
      hiddenByDataset: { ds1: ['cost_code'], ds2: ['secret_key', 'secret_value'] },
    });

    await expect(service.queryAnalysisData('analysis1', {
      userId: 'u1',
      fields: ['shop'],
    })).rejects.toBeInstanceOf(ForbiddenException);

    expect(Client).not.toHaveBeenCalled();
  });

  it.each([
    ['JOIN 右键', 'secret_key', ['public_value']],
    ['JOIN 右表选择字段', 'public_key', ['secret_value']],
  ])('rejects a hidden %s referenced through a v2 right-input lineage', async (_label, rightField, selectedFields) => {
    const fields = [
      ...baseFields,
      {
        datasetId: 'ds1', sourceTableName: 'sales', physicalFieldName: 'public_key',
        businessFieldCode: 'public_key', businessFieldName: '公开键', status: 'active',
      },
      {
        datasetId: 'ds2', sourceTableName: 'targets', physicalFieldName: 'secret_key',
        businessFieldCode: 'secret_key', businessFieldName: '机密键', status: 'active',
      },
      {
        datasetId: 'ds2', sourceTableName: 'targets', physicalFieldName: 'public_value',
        businessFieldCode: 'public_value', businessFieldName: '公开值', status: 'active',
      },
      {
        datasetId: 'ds2', sourceTableName: 'targets', physicalFieldName: 'public_key',
        businessFieldCode: 'public_key', businessFieldName: '公开键', status: 'active',
      },
      {
        datasetId: 'ds2', sourceTableName: 'targets', physicalFieldName: 'secret_value',
        businessFieldCode: 'secret_value', businessFieldName: '机密值', status: 'active',
      },
    ];
    const flowConfig = {
      flowVersion: 2,
      nodes: [
        { nodeId: 'left', nodeType: 'source', outputNodeId: 'left_out', config: { datasetId: 'ds1', tableName: 'sales' } },
        { nodeId: 'right', nodeType: 'source', outputNodeId: 'right_out', config: { datasetId: 'ds2', tableName: 'targets' } },
        {
          nodeId: 'merge',
          nodeType: 'dataMerge',
          inputNodeId: 'left_out',
          outputNodeId: 'merge_out',
          config: {
            relations: [{
              rightInputNodeId: 'right_out',
              rightDatasetId: 'ds2',
              conditions: [{ leftField: 'public_key', rightField }],
              selectedFields,
            }],
          },
        },
      ],
    };
    const { service } = createService({
      flowConfig,
      fields,
      hiddenByDataset: { ds1: ['cost_code'], ds2: ['secret_key', 'secret_value'] },
    });

    await expect(service.queryAnalysisData('analysis1', {
      userId: 'u1',
      fields: ['shop'],
      inputNodeId: 'merge_out',
    })).rejects.toBeInstanceOf(ForbiddenException);

    expect(Client).not.toHaveBeenCalled();
  });

  it('rejects hidden batch cache fields before materialization', async () => {
    const { service } = createService();
    const requests = ['chart1', 'chart2'].map((key) => ({
      key,
      payload: {
        userId: 'u1',
        fields: ['shop'],
        cacheFields: ['cost'],
      },
    }));

    await expect(service.queryAnalysisDataBatch('analysis1', requests))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(Client).not.toHaveBeenCalled();
  });

  it('rejects a hidden preview flow field without falling back to the base table', async () => {
    const { service } = createService({
      flowConfig: [{
        stepType: 'computedField',
        config: { fieldName: 'margin', expression: '`revenue` - `cost`' },
      }],
    });

    await expect(service.previewAnalysisTable('analysis1', { userId: 'u1' }))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(Client).not.toHaveBeenCalled();
  });

  it('validates hidden formula fields before opening a database client', async () => {
    const { service } = createService();

    const result = await service.validateExpression('analysis1', {
      userId: 'u1',
      expression: '`revenue` - `cost`',
    });

    expect(result).toMatchObject({ valid: false });
    expect(result.error).toContain('字段权限拒绝');
    expect(Client).not.toHaveBeenCalled();
  });

  it('keeps a single computed column in a permission-projected v2 preview', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({ rows: [{ shop: 'A', doubled_revenue: 200 }] });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const flowConfig = {
      flowVersion: 2,
      nodes: [
        {
          nodeId: 'source1',
          nodeType: 'source',
          outputNodeId: 'source1_out',
          config: { datasetId: 'ds1', tableName: 'sales' },
        },
        {
          nodeId: 'computed1',
          nodeType: 'computedField',
          inputNodeId: 'source1_out',
          outputNodeId: 'computed1_out',
          config: { fieldName: 'doubled_revenue', expression: '`revenue` * 2' },
        },
      ],
    };
    const { service } = createService({ flowConfig });

    const result = await service.previewAnalysisTable('analysis1', { userId: 'u1' });

    const dataSql = String(query.mock.calls[1][0]);
    expect(dataSql).not.toContain('"t0"."cost"');
    expect(dataSql.match(/AS "doubled_revenue"/g)).toHaveLength(1);
    expect(result.rows).toEqual([{ shop: 'A', doubled_revenue: 200 }]);
  });

  it('uses safe projection and reapplies normalized hide and mask rules to returned rows', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      .mockResolvedValueOnce({
        rows: [{
          shop: 'A',
          cost: 10,
          COST: 11,
          成本: 12,
          mobile: '13812345678',
          MOBILE: '13912345678',
          手机号: '13712345678',
        }],
      });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const { service } = createService({
      maskRulesByDataset: {
        ds1: [{ fieldCode: 'phone_code', maskPattern: 'keep3_4' }],
      },
    });

    const result = await service.previewAnalysisTable('analysis1', { userId: 'u1' });

    const dataSql = String(query.mock.calls[1][0]);
    expect(dataSql).toContain('"t0"."shop"');
    expect(dataSql).not.toContain('"t0"."cost"');
    expect(result.rows).toEqual([{
      shop: 'A',
      mobile: '138****5678',
      MOBILE: '139****5678',
      手机号: '137****5678',
    }]);
  });
});
