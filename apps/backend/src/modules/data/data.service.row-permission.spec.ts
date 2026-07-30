import { Client } from 'pg';
import { CommonStatus, DatasetStatus } from '../../database';
import { DataService } from './data.service';

jest.mock('pg', () => ({
  Client: jest.fn(),
}));

describe('DataService row permission', () => {
  function createRepository(items: any[] = []) {
    return {
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return (
          items.find((item) =>
            Object.entries(options.where).every(([key, value]) => item[key] === value),
          ) ?? null
        );
      }),
      find: jest.fn(async (options?: any) => {
        if (!options?.where) return [...items];
        return items.filter((item) =>
          Object.entries(options.where).every(([key, value]) => item[key] === value),
        );
      }),
      findAndCount: jest.fn(async () => [items, items.length]),
      create: jest.fn((payload: any) => ({ ...payload })),
      save: jest.fn(async (payload: any) => payload),
      delete: jest.fn(async () => ({ affected: 1 })),
    };
  }

  function createService(permissionResolver?: any, permissionService?: any) {
    const dataset = {
      id: 'ds1',
      datasetCode: 'sales',
      datasetName: 'Sales',
      sourceId: 'src1',
      status: DatasetStatus.ACTIVE,
    };
    const fields = [
      {
        datasetId: 'ds1',
        physicalFieldName: 'region',
        businessFieldCode: 'regionCode',
        businessFieldName: '区域',
        sourceTableName: 'Sales',
        status: CommonStatus.ACTIVE,
      },
      {
        datasetId: 'ds1',
        physicalFieldName: 'amount',
        businessFieldCode: 'amount',
        businessFieldName: '销售额',
        sourceTableName: 'Sales',
        status: CommonStatus.ACTIVE,
      },
      {
        datasetId: 'ds1',
        physicalFieldName: 'cost',
        businessFieldCode: 'cost',
        businessFieldName: '成本',
        sourceTableName: 'Sales',
        status: CommonStatus.ACTIVE,
      },
      {
        datasetId: 'ds1',
        physicalFieldName: 'mobile',
        businessFieldCode: 'phone_code',
        businessFieldName: '手机号',
        sourceTableName: 'Sales',
        status: CommonStatus.ACTIVE,
      },
    ];
    const ingestion = {
      getIngestedTableName: jest.fn(() => 'ds_ds1__sales'),
      tableExists: jest.fn(async () => true),
      getRowCount: jest.fn(async () => 2),
    };

    const service = new DataService(
      createRepository() as any,
      createRepository([dataset]) as any,
      createRepository(fields) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      ingestion as any,
      permissionResolver,
      permissionService,
    );

    return { service, ingestion, fields };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function allowAllRowPermissionResolver() {
    return {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '',
        params: [],
        matchedRules: [],
        denied: false,
      }),
    };
  }

  function hiddenCostPermissionService(hiddenField = 'cost') {
    return {
      resolveFieldPermissions: jest.fn().mockResolvedValue({
        hiddenFields: [hiddenField],
        maskRules: [],
        matchedRules: [],
      }),
    };
  }

  it('queryDataset appends row permission conditions for the current user', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ region: '华东', amount: 120 }] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '"t0"."region" = $1',
        params: ['华东'],
        matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'owner:region' }],
        denied: false,
      }),
    };
    const { service } = createService(permissionResolver);

    const result = await service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: ['region'],
      measures: [{ field: 'amount', aggregation: 'SUM' }],
      userId: 'u1',
    } as any);

    expect(query.mock.calls[0][0]).toContain('FROM "ds_ds1__sales" AS "t0"');
    expect(query.mock.calls[0][0]).toContain('WHERE "t0"."region" = $1');
    expect(query.mock.calls[0][0]).toContain('GROUP BY "t0"."region"');
    expect(query.mock.calls[0][1]).toEqual(['华东']);
    expect(result.rowPermission).toEqual({
      denied: false,
      matchedRules: [{ ruleId: 'r1', ruleName: '区域规则', reason: 'owner:region' }],
    });
    expect(permissionResolver.resolveRowPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        datasetId: 'ds1',
        tableAlias: 't0',
        availableFields: expect.arrayContaining(['region', 'regionCode', '区域', 'amount', '销售额']),
        fieldMap: expect.objectContaining({
          regionCode: 'region',
          区域: 'region',
          amount: 'amount',
          销售额: 'amount',
        }),
      }),
    );
    expect(end).toHaveBeenCalled();
  });

  it('bounds grouped dimension queries used for filter option discovery', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ region: '华东' }] });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const { service } = createService(allowAllRowPermissionResolver());

    await service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: ['region'],
      measures: [],
      orderBy: [{ field: 'region', direction: 'asc' }],
      limit: 501,
      userId: 'u1',
    } as any);

    expect(query.mock.calls[0][0]).toContain('GROUP BY "t0"."region"');
    expect(query.mock.calls[0][0]).toContain('LIMIT 501');
  });

  it('queryDataset fails closed for AI HTML when the current user is missing', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const permissionResolver = {
      resolveRowPermission: jest.fn(),
    };
    const { service } = createService(permissionResolver);

    const result = await service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: [],
      measures: [],
      accessContext: 'aiHtml',
    });

    expect(query.mock.calls[0][0]).toContain('WHERE 1 = 0');
    expect(query.mock.calls[0][1]).toEqual([]);
    expect(result.rows).toEqual([]);
    expect(result.rowPermission).toEqual({ denied: true, matchedRules: [] });
    expect(permissionResolver.resolveRowPermission).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalled();
  });

  it('queryDataset forwards the AI HTML access context to the row permission resolver', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '1 = 0',
        params: [],
        matchedRules: [],
        denied: true,
      }),
    };
    const { service } = createService(permissionResolver);

    await service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: [],
      measures: [],
      userId: 'u1',
      accessContext: 'aiHtml',
    });

    expect(permissionResolver.resolveRowPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        datasetId: 'ds1',
        accessContext: 'aiHtml',
      }),
    );
    expect(query.mock.calls[0][0]).toContain('WHERE 1 = 0');
  });

  it('queryDataset hides and masks fields for the current user', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ region: '华东', amount: 120, cost: 80, mobile: '13812345678' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const permissionService = {
      resolveFieldPermissions: jest.fn().mockResolvedValue({
        hiddenFields: ['cost'],
        maskRules: [{ fieldCode: 'mobile', maskPattern: 'keep3_4' }],
      }),
    };
    const { service } = createService(allowAllRowPermissionResolver(), permissionService);

    const result = await service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: [],
      measures: [],
      userId: 'u1',
    } as any);

    expect(query.mock.calls[0][0]).not.toContain('SELECT "t0".*');
    expect(query.mock.calls[0][0]).toContain('"t0"."region"');
    expect(query.mock.calls[0][0]).not.toContain('"t0"."cost"');
    expect(result.rows).toEqual([{ region: '华东', amount: 120, mobile: '138****5678' }]);
    expect(JSON.stringify(result.rows)).not.toContain('cost');
  });

  it('normalizes physical, business-name and case variants during result defense', async () => {
    const query = jest.fn().mockResolvedValue({
      rows: [{
        region: '华东',
        cost: 80,
        COST: 81,
        成本: 82,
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
    const permissionService = {
      resolveFieldPermissions: jest.fn().mockResolvedValue({
        hiddenFields: ['成本'],
        maskRules: [{ fieldCode: 'phone_code', maskPattern: 'keep3_4' }],
      }),
    };
    const { service } = createService(allowAllRowPermissionResolver(), permissionService);

    const result = await service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: [],
      measures: [],
      userId: 'u1',
    } as any);

    expect(result.rows).toEqual([{
      region: '华东',
      mobile: '138****5678',
      MOBILE: '139****5678',
      手机号: '137****5678',
    }]);
  });

  it.each([
    ['detail selection', { fields: ['cost'], dimensions: [], measures: [] }],
    ['dimension selection', { dimensions: ['cost'], measures: [] }],
    ['aggregate with an output alias', { dimensions: [], measures: [{ field: 'cost', aggregation: 'SUM', alias: 'safe_total' }] }],
    ['ratio numerator', {
      dimensions: [],
      measures: [{
        field: 'ratio',
        aggregation: 'RATIO',
        metricKind: 'ratio',
        numeratorField: 'cost',
        denominatorField: 'amount',
      }],
    }],
    ['filter', { dimensions: ['region'], measures: [], filters: [{ field: 'cost', value: 10 }] }],
    ['sort', { fields: ['region'], dimensions: [], measures: [], orderBy: [{ field: 'cost', direction: 'desc' }] }],
  ])('rejects a hidden field before SQL when used for %s', async (_label, queryPayload) => {
    const { service } = createService(
      allowAllRowPermissionResolver(),
      hiddenCostPermissionService(),
    );

    await expect(service.queryDataset('ds1', {
      tableName: 'Sales',
      userId: 'u1',
      ...queryPayload,
    } as any)).rejects.toThrow('字段权限拒绝');

    expect(Client).not.toHaveBeenCalled();
  });

  it('resolves a hidden business name to its physical field before query validation', async () => {
    const { service } = createService(
      allowAllRowPermissionResolver(),
      hiddenCostPermissionService('成本'),
    );

    await expect(service.queryDataset('ds1', {
      tableName: 'Sales',
      dimensions: [],
      measures: [{ field: 'cost', aggregation: 'SUM' }],
      userId: 'u1',
    })).rejects.toThrow('字段权限拒绝');

    expect(Client).not.toHaveBeenCalled();
  });

  it('getFullData hides and masks fields for the current user', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce({ rows: [{ cnt: '1' }] })
      .mockResolvedValueOnce({ rows: [{ region: '华东', cost: 80, mobile: '13812345678' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const permissionService = {
      resolveFieldPermissions: jest.fn().mockResolvedValue({
        hiddenFields: ['cost'],
        maskRules: [{ fieldCode: 'mobile', maskPattern: 'keep3_4' }],
      }),
    };
    const { service } = createService(allowAllRowPermissionResolver(), permissionService);

    const result = await service.getFullData('ds1', 'Sales', 1, 500, 'u1');

    expect(result.rows).toEqual([{ region: '华东', mobile: '138****5678' }]);
  });

  it('clamps getFullData page size before building SQL', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce({ rows: [{ cnt: '1' }] })
      .mockResolvedValueOnce({ rows: [{ region: '华东' }] });
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end: jest.fn().mockResolvedValue(undefined),
    }));
    const { service } = createService(allowAllRowPermissionResolver());

    const result = await service.getFullData('ds1', 'Sales', 1, 50000, 'u1');

    expect(query.mock.calls[1][0]).toContain('LIMIT 1000 OFFSET 0');
    expect(result.pageSize).toBe(1000);
  });

  it('previewDataset hides fields and masks rows for the current user', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ region: '华东', cost: 80, mobile: '13812345678' }] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const permissionService = {
      resolveFieldPermissions: jest.fn().mockResolvedValue({
        hiddenFields: ['cost'],
        maskRules: [{ fieldCode: 'mobile', maskPattern: 'keep3_4' }],
      }),
    };
    const { service } = createService(undefined, permissionService);

    const result = await service.previewDataset('ds1', 'Sales', { userId: 'u1' } as any);

    expect(result.rows).toEqual([{ region: '华东', mobile: '138****5678' }]);
    expect(result.fields.map((field: any) => field.physicalFieldName)).not.toContain('cost');
  });

  it('getFullData fails closed when a scoped user has no matching row permission rule', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce({ rows: [{ cnt: '0' }] })
      .mockResolvedValueOnce({ rows: [] });
    const end = jest.fn().mockResolvedValue(undefined);
    (Client as unknown as jest.Mock).mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      query,
      end,
    }));
    const permissionResolver = {
      resolveRowPermission: jest.fn().mockResolvedValue({
        whereSql: '1 = 0',
        params: [],
        matchedRules: [],
        denied: true,
      }),
    };
    const { service } = createService(permissionResolver);

    const result = await service.getFullData('ds1', 'Sales', 1, 500, 'u1');

    expect(query.mock.calls[0][0]).toContain('WHERE 1 = 0');
    expect(query.mock.calls[1][0]).toContain('WHERE 1 = 0');
    expect(result.rows).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.rowPermission).toEqual({ denied: true, matchedRules: [] });
    expect(end).toHaveBeenCalled();
  });
});
