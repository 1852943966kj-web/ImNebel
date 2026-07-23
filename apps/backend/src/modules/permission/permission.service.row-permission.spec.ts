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
    const matchesValue = (actual: unknown, expected: any) => {
      if (expected && typeof expected === 'object' && Array.isArray(expected._value)) {
        return expected._value.includes(actual);
      }
      return actual === expected;
    };
    return {
      find: jest.fn(async (options?: any) => {
        if (!options?.where) return [...items];
        return items.filter((item) =>
          Object.entries(options.where).every(([key, value]) => matchesValue(item[key], value)),
        );
      }),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return (
          items.find((item: any) =>
            Object.entries(options.where).every(([key, value]) => matchesValue(item[key], value)),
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
    resolverError?: Error;
    users?: any[];
    userRoleRels?: any[];
    roles?: any[];
    departments?: any[];
    userOwnerRels?: any[];
  }) {
    const dataRuleRepository = createMutableRepository(options?.dataRules ?? []);
    const changeLogRepository = createReadRepository();
    const resolver = {
      resolveRowPermission: jest.fn(async () => {
        if (options?.resolverError) throw options.resolverError;
        return options?.resolverResult ?? {
          whereSql: '"t0"."region" = $1',
          params: ['华东'],
          matchedRules: [{ ruleId: '1', ruleName: '区域规则', reason: 'dept:d1' }],
          denied: false,
        };
      }),
    };
    const revisionService = { commitPermissionRevision: jest.fn(async () => '1') };
    const roleRows = options?.roles
      ?? [
        { id: 'role1', roleCode: 'role1', roleName: '默认角色', status: CommonStatus.ACTIVE },
        ...(options?.userRoleRels ?? []).map((relation) => ({
          id: relation.roleId,
          roleCode: relation.roleId,
          roleName: relation.roleId,
          status: CommonStatus.ACTIVE,
        })),
      ];
    const departmentRows = options?.departments
      ?? [
        { id: 'd1', deptCode: 'd1', deptName: '默认部门', status: CommonStatus.ACTIVE },
        ...(options?.users ?? [])
          .filter((user) => user.deptId && user.deptId !== 'd1')
          .map((user) => ({
            id: user.deptId,
            deptCode: user.deptId,
            deptName: user.deptId,
            status: CommonStatus.ACTIVE,
          })),
      ];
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
      undefined,
      revisionService,
      createReadRepository(roleRows),
      createReadRepository(departmentRows),
    );

    return { service: service as PermissionService, dataRuleRepository, changeLogRepository, resolver, revisionService };
  }

  it('creates a row permission rule using the unified ruleValue shape', async () => {
    const { service, dataRuleRepository, revisionService } = createService();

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
    expect(revisionService.commitPermissionRevision).toHaveBeenCalledWith({
      datasetIds: ['ds1'],
      dashboardIds: ['dash1'],
    });
  });

  it('increments permission revision after field rule mutation', async () => {
    const { service, revisionService } = createService();

    await service.createFieldRule('ds1', {
      fieldCode: 'profit',
      subjectType: 'role',
      subjectId: 'role1',
      accessType: 'mask',
      maskPattern: '***',
    } as any, 'admin1');

    expect(revisionService.commitPermissionRevision).toHaveBeenCalledWith({ datasetIds: ['ds1'] });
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
        subject: expect.objectContaining({ type: 'dept', id: 'd1' }),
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
        subject: expect.objectContaining({ type: 'role', id: 'role1' }),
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
      kind: 'restricted',
      message: '当前用户命中 1 条行权限规则',
      whereSql: '"t0"."region" = $1',
      params: ['华东'],
      denied: false,
    });
  });

  it('returns an explicit error state when row permission preview fails', async () => {
    const { service } = createService({
      resolverError: new Error('database unavailable'),
    });

    await expect(
      (service as any).previewRowPermission({
        userId: 'u1',
        datasetId: 'ds1',
        availableFields: ['region'],
      }),
    ).resolves.toEqual({
      kind: 'error',
      message: '权限预览失败，请稍后重试',
      whereSql: '1 = 0',
      params: [],
      matchedRules: [],
      denied: true,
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
      users: [{ id: 'u1', deptId: 'd1', status: CommonStatus.ACTIVE }],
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
      users: [{ id: 'u1', deptId: 'dept_tmall', status: CommonStatus.ACTIVE }],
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

  it('ignores field rules granted only through an inactive role', async () => {
    const { service } = createService({
      users: [{ id: 'u1', deptId: null, status: CommonStatus.ACTIVE }],
      userRoleRels: [{ userId: 'u1', roleId: 'role_disabled' }],
      roles: [{ id: 'role_disabled', status: CommonStatus.INACTIVE }],
      fieldRules: [{
        id: 'f1',
        datasetId: 'ds1',
        fieldCode: 'cost',
        subjectType: 'role',
        subjectId: 'role_disabled',
        accessType: 'hidden',
        status: CommonStatus.ACTIVE,
      }],
    });

    const result = await service.resolveFieldPermissions({ datasetId: 'ds1', userId: 'u1' });

    expect(result.hiddenFields).toEqual([]);
    expect(result.matchedRules).toEqual([]);
  });

  it('matches field rules by subject type instead of subject id alone', async () => {
    const { service } = createService({
      users: [{ id: 'shared-id', deptId: null, status: CommonStatus.ACTIVE }],
      fieldRules: [
        {
          id: 'role-rule',
          datasetId: 'ds1',
          fieldCode: 'cost',
          subjectType: 'role',
          subjectId: 'shared-id',
          accessType: 'hidden',
          status: CommonStatus.ACTIVE,
        },
        {
          id: 'user-rule',
          datasetId: 'ds1',
          fieldCode: 'mobile',
          subjectType: 'user',
          subjectId: 'shared-id',
          accessType: 'mask',
          maskPattern: 'keep3_4',
          status: CommonStatus.ACTIVE,
        },
      ],
    });

    const result = await service.resolveFieldPermissions({ datasetId: 'ds1', userId: 'shared-id' });

    expect(result.hiddenFields).toEqual([]);
    expect(result.maskRules).toEqual([{ fieldCode: 'mobile', maskPattern: 'keep3_4' }]);
  });

  it('ignores department field rules when the department is inactive', async () => {
    const { service } = createService({
      users: [{ id: 'u1', deptId: 'dept1', status: CommonStatus.ACTIVE }],
      departments: [{ id: 'dept1', status: CommonStatus.INACTIVE }],
      fieldRules: [{
        id: 'dept-rule',
        datasetId: 'ds1',
        fieldCode: 'cost',
        subjectType: 'dept',
        subjectId: 'dept1',
        accessType: 'hidden',
        status: CommonStatus.ACTIVE,
      }],
    });

    const result = await service.resolveFieldPermissions({ datasetId: 'ds1', userId: 'u1' });

    expect(result.hiddenFields).toEqual([]);
    expect(result.matchedRules).toEqual([]);
  });

  it('excludes inactive departments from permission preview subjects and field rules', async () => {
    const { service } = createService({
      users: [{ id: 'u1', deptId: 'dept1', status: CommonStatus.ACTIVE }],
      departments: [{ id: 'dept1', status: CommonStatus.INACTIVE }],
      fieldRules: [{
        id: 'dept-rule',
        datasetId: 'ds1',
        fieldCode: 'cost',
        subjectType: 'dept',
        subjectId: 'dept1',
        accessType: 'hidden',
        status: CommonStatus.ACTIVE,
      }],
    });

    const result = await service.previewPermissions({ userId: 'u1', datasetId: 'ds1' });

    expect(result.subjects?.dept).toEqual([]);
    expect(result.fieldRules).toEqual([]);
  });

  it('uses the runtime field-subject matcher for all-subject permission previews', async () => {
    const { service } = createService({
      users: [{ id: 'u1', deptId: null, status: CommonStatus.ACTIVE }],
      fieldRules: [{
        id: 'all-rule',
        datasetId: 'ds1',
        fieldCode: 'cost',
        subjectType: 'all',
        subjectId: '*',
        accessType: 'hidden',
        status: CommonStatus.ACTIVE,
      }],
    });

    const result = await service.previewPermissions({ userId: 'u1', datasetId: 'ds1' });

    expect(result.fieldRules).toEqual([expect.objectContaining({ id: 'all-rule' })]);
  });
});
