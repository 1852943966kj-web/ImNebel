import { BadRequestException } from '@nestjs/common';
import { CommonStatus } from '../../database';
import { PermissionService } from './permission.service';

describe('PermissionService subject references', () => {
  function createRepository(initialItems: any[] = []) {
    const items = [...initialItems];
    let nextId = items.length + 1;
    return {
      items,
      find: jest.fn(async (options?: any) => {
        if (!options?.where) return [...items];
        return items.filter((item) =>
          Object.entries(options.where).every(([key, value]) => item[key] === value),
        );
      }),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return items.find((item) =>
          Object.entries(options.where).every(([key, value]) => item[key] === value),
        ) ?? null;
      }),
      create: jest.fn((payload: any) => ({ ...payload })),
      save: jest.fn(async (entity: any) => {
        if (!entity.id) entity.id = String(nextId++);
        const index = items.findIndex((item) => item.id === entity.id);
        if (index >= 0) items[index] = entity;
        else items.push(entity);
        return entity;
      }),
      delete: jest.fn(async () => ({ affected: 1 })),
    };
  }

  function createService() {
    const dashboardRules = createRepository([
      {
        id: 'access1',
        dashboardId: 'dash1',
        subjectType: 'role',
        subjectId: 'role1',
        subjectName: null,
        status: CommonStatus.ACTIVE,
      },
    ]);
    const dataRules = createRepository([
      {
        id: 'row1',
        datasetId: 'ds1',
        subjectType: 'user',
        subjectId: 'user1',
        subjectName: null,
        subjectSecondaryLabel: null,
        fieldCode: 'region',
        operator: 'eq',
        ruleValue: { name: '区域规则', value: '华东' },
        priority: 0,
        status: CommonStatus.ACTIVE,
      },
    ]);
    const fieldRules = createRepository([
      {
        id: 'field1',
        datasetId: 'ds1',
        fieldCode: 'mobile',
        subjectType: 'dept',
        subjectId: 'dept1',
        subjectName: null,
        subjectSecondaryLabel: null,
        accessType: 'mask',
        maskPattern: '***',
        status: CommonStatus.ACTIVE,
      },
    ]);
    const roles = createRepository([
      {
        id: 'role1',
        roleName: '销售经理',
        roleCode: 'sales_manager',
        status: CommonStatus.ACTIVE,
      },
    ]);
    const departments = createRepository([
      {
        id: 'dept1',
        deptName: '华东销售部',
        deptCode: 'east_sales',
        status: CommonStatus.ACTIVE,
      },
    ]);
    const users = createRepository([
      {
        id: 'user1',
        username: '张三',
        userCode: 'zhangsan',
        status: CommonStatus.ACTIVE,
      },
    ]);
    const changeLogs = createRepository();
    const revisionService = { commitPermissionRevision: jest.fn(async () => '1') };
    const resolver = { resolveRowPermission: jest.fn() };
    const service = new (PermissionService as any)(
      createRepository(),
      createRepository(),
      dashboardRules,
      dataRules,
      fieldRules,
      users,
      createRepository(),
      createRepository(),
      changeLogs,
      resolver,
      undefined,
      revisionService,
      roles,
      departments,
    ) as PermissionService;

    return { service, dashboardRules, dataRules, fieldRules, changeLogs };
  }

  it('returns current business names for dashboard, row and field permission subjects', async () => {
    const { service } = createService();

    await expect(service.getDashboardAccessRules('dash1')).resolves.toEqual([
      expect.objectContaining({
        subjectName: '销售经理',
        subject: {
          type: 'role',
          id: 'role1',
          displayName: '销售经理',
          secondaryLabel: 'sales_manager',
        },
      }),
    ]);
    await expect(service.getRowPermissionRules({ datasetId: 'ds1' })).resolves.toEqual([
      expect.objectContaining({
        subject: {
          type: 'user',
          id: 'user1',
          displayName: '张三',
          secondaryLabel: 'zhangsan',
        },
      }),
    ]);
    await expect(service.getFieldRules('ds1')).resolves.toEqual([
      expect.objectContaining({
        subject: {
          type: 'dept',
          id: 'dept1',
          displayName: '华东销售部',
          secondaryLabel: 'east_sales',
        },
      }),
    ]);
  });

  it('resolves and stores the subject snapshot from subject type and id only', async () => {
    const { service, dashboardRules, dataRules, fieldRules } = createService();

    await service.createDashboardAccessRule('dash1', {
      subjectType: 'role',
      subjectId: 'role1',
    });
    await (service as any).createRowPermissionRule({
      ruleName: '用户规则',
      enabled: true,
      scope: { type: 'dataset', datasetId: 'ds1' },
      subject: { type: 'user', id: 'user1' },
      filter: { fieldCode: 'region', operator: 'eq', valueSource: 'fixed', value: '华东' },
    });
    await service.createFieldRule('ds1', {
      fieldCode: 'mobile',
      subjectType: 'dept',
      subjectId: 'dept1',
      accessType: 'mask',
      maskPattern: '***',
    });

    expect(dashboardRules.items.at(-1)).toMatchObject({ subjectName: '销售经理' });
    expect(dataRules.items.at(-1)).toMatchObject({
      subjectName: '张三',
      subjectSecondaryLabel: 'zhangsan',
    });
    expect(fieldRules.items.at(-1)).toMatchObject({
      subjectName: '华东销售部',
      subjectSecondaryLabel: 'east_sales',
    });
  });

  it('rejects unknown permission subjects before saving a rule', async () => {
    const { service, dashboardRules } = createService();

    await expect(
      service.createDashboardAccessRule('dash1', {
        subjectType: 'role',
        subjectId: 'missing-role',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(dashboardRules.save).not.toHaveBeenCalled();
  });

  it('keeps the business subject snapshot in permission deletion audits', async () => {
    const { service, changeLogs } = createService();

    await service.deleteDashboardAccessRule('access1', 'admin1');
    await service.deleteRowPermissionRule('row1', 'admin1');
    await service.deleteFieldRule('field1', 'admin1');

    expect(changeLogs.items).toEqual([
      expect.objectContaining({
        changeType: 'dashboard_access_rule_delete',
        beforeSnapshot: expect.objectContaining({
          subject: expect.objectContaining({ displayName: '销售经理' }),
        }),
      }),
      expect.objectContaining({
        changeType: 'row_permission_rule_delete',
        beforeSnapshot: expect.objectContaining({
          subject: expect.objectContaining({ displayName: '张三' }),
        }),
      }),
      expect.objectContaining({
        changeType: 'field_rule_delete',
        beforeSnapshot: expect.objectContaining({
          subject: expect.objectContaining({ displayName: '华东销售部' }),
        }),
      }),
    ]);
  });
});
