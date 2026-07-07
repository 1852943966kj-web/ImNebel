import { CommonStatus } from '../../database';
import { PermissionService } from './permission.service';

describe('PermissionService row permission rules', () => {
  function createMutableRepository(initialItems: any[] = []) {
    const items = [...initialItems];
    let nextId = items.length + 1;
    return {
      items,
      create: jest.fn((payload: any) => ({ ...payload })),
      save: jest.fn(async (entity: any) => {
        if (!entity.id) {
          entity.id = String(nextId++);
          items.push(entity);
          return entity;
        }
        const index = items.findIndex((item) => item.id === entity.id);
        if (index >= 0) items[index] = entity;
        else items.push(entity);
        return entity;
      }),
      find: jest.fn(async (options?: any) => {
        let result = items;
        if (options?.where) {
          result = result.filter((item: any) =>
            Object.entries(options.where).every(([key, value]) => item[key] === value),
          );
        }
        return [...result];
      }),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return (
          items.find((item: any) =>
            Object.entries(options.where).every(([key, value]) => item[key] === value),
          ) ?? null
        );
      }),
      delete: jest.fn(async (where: any) => {
        const index = items.findIndex((item: any) =>
          Object.entries(where).every(([key, value]) => item[key] === value),
        );
        if (index >= 0) items.splice(index, 1);
        return { affected: index >= 0 ? 1 : 0 };
      }),
    };
  }

  function createReadRepository(items: any[] = []) {
    return {
      find: jest.fn(async () => [...items]),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return (
          items.find((item: any) =>
            Object.entries(options.where).every(([key, value]) => item[key] === value),
          ) ?? null
        );
      }),
      create: jest.fn((payload: any) => ({ ...payload })),
      save: jest.fn(async (payload: any) => payload),
      delete: jest.fn(async () => ({ affected: 1 })),
    };
  }

  function createService(options?: {
    dataRules?: any[];
    fieldRules?: any[];
    resolverResult?: any;
    users?: any[];
    userRoleRels?: any[];
    userOwnerRels?: any[];
  }) {
    const dataRuleRepository = createMutableRepository(options?.dataRules ?? []);
    const changeLogRepository = createReadRepository();
    const resolver = {
      resolveRowPermission: jest.fn(async () =>
        options?.resolverResult ?? {
          whereSql: '"t0"."region" = $1',
          params: ['华东'],
          matchedRules: [{ ruleId: '1', ruleName: '区域规则', reason: 'dept:d1' }],
          denied: false,
        },
      ),
    };
    const service = new (PermissionService as any)(
      createReadRepository(),
      createReadRepository(),
      createReadRepository(),
      dataRuleRepository,
      createReadRepository(options?.fieldRules ?? []),
      createReadRepository(options?.users ?? []),
      createReadRepository(options?.userRoleRels ?? []),
      createReadRepository(options?.userOwnerRels ?? []),
      changeLogRepository,
      resolver,
    );

    return { service: service as PermissionService, dataRuleRepository, changeLogRepository, resolver };
  }

  it('creates a row permission rule using the unified ruleValue shape', async () => {
    const { service, dataRuleRepository } = createService();

    const saved = await (service as any).createRowPermissionRule({
      ruleName: 'east-sales-rule',
      enabled: true,
      scope: { type: 'dashboard', dashboardId: 'dash1', datasetId: 'ds1' },
      subject: { type: 'dept', id: 'd1' },
      filter: {
        fieldCode: 'region',
        operator: 'eq',
        valueSource: 'fixed',
        value: 'east',
      },
      priority: 5,
    });

    expect(saved.id).toBe('1');
    expect(saved).toMatchObject({
      ruleName: 'east-sales-rule',
      enabled: true,
      scope: { type: 'dashboard', dashboardId: 'dash1', datasetId: 'ds1' },
      subject: { type: 'dept', id: 'd1' },
      filter: {
        fieldCode: 'region',
        operator: 'eq',
        valueSource: 'fixed',
        value: 'east',
      },
    });
    expect(dataRuleRepository.items[0]).toMatchObject({
      datasetId: 'ds1',
      subjectType: 'dept',
      subjectId: 'd1',
      fieldCode: 'region',
      operator: 'eq',
      priority: 5,
      status: CommonStatus.ACTIVE,
      ruleValue: {
        name: 'east-sales-rule',
        scope: { type: 'dashboard', dashboardId: 'dash1', datasetId: 'ds1' },
        valueSource: 'fixed',
        value: 'east',
      },
    });
  });

  it('updates, disables and deletes row permission rules without changing route shape', async () => {
    const { service, dataRuleRepository } = createService({
      dataRules: [
        {
          id: '10',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: { name: 'old-rule', value: 'east' },
          status: CommonStatus.ACTIVE,
          priority: 0,
        },
      ],
    });

    const updated = await (service as any).updateRowPermissionRule('10', {
      ruleName: 'updated-rule',
      enabled: false,
      scope: { type: 'dataset', datasetId: 'ds1' },
      subject: { type: 'role', id: 'role1' },
      filter: {
        fieldCode: 'store_code',
        operator: 'in',
        valueSource: 'fixed',
        values: ['S001', 'S002'],
      },
    });

    expect(updated).toMatchObject({
      id: '10',
      enabled: false,
      ruleName: 'updated-rule',
      subject: { type: 'role', id: 'role1' },
      filter: {
        fieldCode: 'store_code',
        operator: 'in',
        valueSource: 'fixed',
        values: ['S001', 'S002'],
      },
    });
    expect(dataRuleRepository.items[0]).toMatchObject({
      subjectType: 'role',
      subjectId: 'role1',
      fieldCode: 'store_code',
      operator: 'in',
      ruleValue: {
        name: 'updated-rule',
        values: ['S001', 'S002'],
      },
    });

    const deleted = await (service as any).deleteRowPermissionRule('10');
    expect(deleted).toEqual({ success: true });
    expect(dataRuleRepository.items).toEqual([]);
  });

  it('lists existing legacy data rules as row permission rules', async () => {
    const { service } = createService({
      dataRules: [
        {
          id: '1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: { name: '区域规则', value: '华东', scope: { type: 'dataset', datasetId: 'ds1' } },
          status: CommonStatus.ACTIVE,
          priority: 0,
        },
      ],
    });

    const list = await (service as any).getRowPermissionRules({ datasetId: 'ds1' });

    expect(list).toEqual([
      expect.objectContaining({
        id: '1',
        ruleName: '区域规则',
        enabled: true,
        scope: { type: 'dataset', datasetId: 'ds1' },
        subject: { type: 'dept', id: 'd1' },
        filter: {
          fieldCode: 'region',
          operator: 'eq',
          valueSource: 'fixed',
          value: '华东',
        },
      }),
    ]);
  });

  it('keeps legacy data-rules GET route compatible by returning row permission shape', async () => {
    const { service } = createService({
      dataRules: [
        {
          id: '2',
          datasetId: 'ds1',
          subjectType: 'role',
          subjectId: 'role1',
          fieldCode: 'store_code',
          operator: 'in',
          ruleValue: {
            name: '门店规则',
            values: ['S001', 'S002'],
            scope: { type: 'dataset', datasetId: 'ds1' },
          },
          status: CommonStatus.ACTIVE,
          priority: 10,
        },
      ],
    });

    const list = await (service as any).getDataRules('ds1');

    expect(list).toEqual([
      expect.objectContaining({
        id: '2',
        ruleName: '门店规则',
        enabled: true,
        subject: { type: 'role', id: 'role1' },
        filter: {
          fieldCode: 'store_code',
          operator: 'in',
          valueSource: 'fixed',
          values: ['S001', 'S002'],
        },
      }),
    ]);
  });

  it('previews row permission rules through PermissionResolverService', async () => {
    const { service, resolver } = createService();

    const result = await (service as any).previewRowPermission({
      userId: 'u1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
      chartId: 'chart1',
      availableFields: ['region', 'store_code'],
    });

    expect(resolver.resolveRowPermission).toHaveBeenCalledWith({
      userId: 'u1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
      chartId: 'chart1',
      analysisTableId: undefined,
      tableAlias: 't0',
      availableFields: ['region', 'store_code'],
    });
    expect(result).toMatchObject({
      whereSql: '"t0"."region" = $1',
      params: ['华东'],
      denied: false,
    });
  });

  it('returns a parameter error instead of internal error when row permission preview misses userId', async () => {
    const { service, resolver } = createService();

    await expect(
      (service as any).previewRowPermission({
        datasetId: 'ds1',
        availableFields: ['region'],
      }),
    ).rejects.toThrow('权限预览必须选择用户');
    expect(resolver.resolveRowPermission).not.toHaveBeenCalled();
  });

  it('keeps legacy permission-preview aligned with PermissionResolverService when dataset scope is provided', async () => {
    const { service, resolver } = createService({
      users: [{ id: 'u1', deptId: 'd1' }],
      dataRules: [
        {
          id: '1',
          datasetId: 'ds1',
          subjectType: 'dept',
          subjectId: 'd1',
          fieldCode: 'region',
          operator: 'eq',
          ruleValue: { name: 'region-rule', value: 'east' },
          status: CommonStatus.ACTIVE,
          priority: 0,
        },
      ],
    });

    const result = await (service as any).previewPermissions({
      userId: 'u1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
    });

    expect(resolver.resolveRowPermission).toHaveBeenCalledWith({
      userId: 'u1',
      datasetId: 'ds1',
      dashboardId: 'dash1',
      tableAlias: 't0',
      availableFields: ['region'],
    });
    expect(result.rowPermission).toMatchObject({
      whereSql: '"t0"."region" = $1',
      denied: false,
    });
  });

  it('resolves matched field rules for user department and roles', async () => {
    const { service } = createService({
      users: [{ id: 'u1', deptId: 'dept_tmall' }],
      userRoleRels: [{ userId: 'u1', roleId: 'role_user' }],
      fieldRules: [
        {
          id: 'f1',
          datasetId: 'ds1',
          fieldCode: 'cost',
          subjectType: 'dept',
          subjectId: 'dept_tmall',
          accessType: 'hidden',
          maskPattern: null,
          status: CommonStatus.ACTIVE,
        },
        {
          id: 'f2',
          datasetId: 'ds1',
          fieldCode: 'mobile',
          subjectType: 'role',
          subjectId: 'role_user',
          accessType: 'mask',
          maskPattern: 'keep3_4',
          status: CommonStatus.ACTIVE,
        },
        {
          id: 'f3',
          datasetId: 'ds1',
          fieldCode: 'profit',
          subjectType: 'dept',
          subjectId: 'dept_jd',
          accessType: 'hidden',
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await (service as any).resolveFieldPermissions({
      datasetId: 'ds1',
      userId: 'u1',
    });

    expect(result.hiddenFields).toEqual(['cost']);
    expect(result.maskRules).toEqual([{ fieldCode: 'mobile', maskPattern: 'keep3_4' }]);
  });
});
