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

  function createService(permissionResolver?: any) {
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
    );

    return { service, ingestion, fields };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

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
