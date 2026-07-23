import {
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardScopeRuleEntity,
  DataRuleEntity,
  FieldRuleEntity,
  RoleEntity,
  RolePermissionRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateUserOwnerRelationDto } from './dto/create-user-owner-relation.dto';
import { OrgService } from './org.service';

describe('OrgService user owner relations', () => {
  function createRepository(items: any[] = []) {
    const matchesValue = (actual: unknown, expected: any) => {
      if (expected && typeof expected === 'object' && Array.isArray(expected._value)) {
        return expected._value.includes(actual);
      }
      if (expected && typeof expected === 'object' && expected._type === 'like') {
        const keyword = String(expected._value ?? '').replace(/^%|%$/g, '');
        return String(actual ?? '').includes(keyword);
      }
      return actual === expected;
    };
    const matchesWhere = (item: any, where: any) =>
      Object.entries(where).every(([key, value]) => matchesValue(item[key], value));

    return {
      items,
      find: jest.fn(async (options?: any) => {
        if (!options?.where) return [...items];
        if (Array.isArray(options.where)) {
          return items.filter((item) => options.where.some((where: any) => matchesWhere(item, where)));
        }
        return items.filter((item) => matchesWhere(item, options.where));
      }),
      findAndCount: jest.fn(async (options?: any) => {
        let rows = [...items];
        if (options?.where) {
          rows = Array.isArray(options.where)
            ? rows.filter((item) => options.where.some((where: any) => matchesWhere(item, where)))
            : rows.filter((item) => matchesWhere(item, options.where));
        }
        return [rows, rows.length];
      }),
      findOne: jest.fn(async (options?: any) => {
        if (!options?.where) return items[0] ?? null;
        return (
          items.find((item) => matchesWhere(item, options.where)) ?? null
        );
      }),
      create: jest.fn((payload: any) => ({ ...payload })),
      save: jest.fn(async (payload: any) => {
        if (!payload.id) payload.id = String(items.length + 1);
        const index = items.findIndex((item) => item.id === payload.id);
        if (index >= 0) items[index] = payload;
        else items.push(payload);
        return payload;
      }),
      delete: jest.fn(async (criteria?: any) => {
        const before = items.length;
        const where = typeof criteria === 'object' ? criteria : { id: criteria };
        for (let index = items.length - 1; index >= 0; index -= 1) {
          if (matchesWhere(items[index], where)) {
            items.splice(index, 1);
          }
        }
        return { affected: before - items.length };
      }),
    };
  }

  function createService(ownerRows: any[] = []) {
    const userRepository = createRepository([{ id: 'u1', userCode: 'U001', username: 'User One' }]);
    const departmentRepository = createRepository([{ id: 'dept1', deptCode: 'tmall', deptName: '天猫部' }]);
    const ownerRepository = createRepository(ownerRows);
    const operationLogRepository = createRepository([]);
    const revisionService = { commitPermissionRevision: jest.fn(async () => '1') };
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      createRepository() as any,
      ownerRepository as any,
      undefined,
      operationLogRepository as any,
      revisionService as any,
    );
    return { service, ownerRepository, operationLogRepository, departmentRepository, revisionService };
  }

  it('returns user display fields with owner relations', async () => {
    const { service } = createService([
      {
        id: 'rel1',
        userId: 'u1',
        ownerType: 'region',
        ownerObjectCode: 'R001',
        ownerObjectName: 'East',
        status: CommonStatus.ACTIVE,
      },
    ]);

    const list = await service.getUserOwnerRelations();

    expect(list).toEqual([
      expect.objectContaining({
        id: 'rel1',
        userId: 'u1',
        username: 'User One',
        userName: 'User One',
        userCode: 'U001',
      }),
    ]);
  });

  it('accepts frontend alias fields when creating user owner relations', async () => {
    const { service, ownerRepository, revisionService } = createService();

    const saved = await service.createUserOwnerRelation({
      userId: 'u1',
      ownerType: 'store',
      ownerCode: 'S001',
      ownerName: '门店1',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    } as any);

    expect(saved).toMatchObject({
      userId: 'u1',
      ownerType: 'store',
      ownerObjectCode: 'S001',
      ownerObjectName: '门店1',
      status: CommonStatus.ACTIVE,
    });
    expect(ownerRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerObjectCode: 'S001',
        ownerObjectName: '门店1',
      }),
    );
    expect(saved.effectiveFrom).toBeInstanceOf(Date);
    expect(saved.effectiveTo).toBeInstanceOf(Date);
    expect(revisionService.commitPermissionRevision).toHaveBeenCalledWith({});
  });

  it('increments permission revision after department mutations', async () => {
    const { service, revisionService } = createService();

    await service.updateDepartment('dept1', { deptName: '天猫业务部' } as any, 'admin1');

    expect(revisionService.commitPermissionRevision).toHaveBeenCalledWith({});
  });

  it('keeps frontend alias fields after validation whitelist', () => {
    const dto = plainToInstance(CreateUserOwnerRelationDto, {
      userId: 'u1',
      ownerType: 'region',
      ownerCode: 'R001',
      ownerName: '华东',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });

    const errors = validateSync(dto, { whitelist: true });

    expect(errors).toEqual([]);
    expect((dto as any).ownerCode).toBe('R001');
    expect((dto as any).ownerName).toBe('华东');
    expect((dto as any).validFrom).toBe('2026-01-01');
    expect((dto as any).validTo).toBe('2026-12-31');
  });

  it('returns readable Chinese validation messages for owner relation required fields', async () => {
    const { service } = createService();

    await expect(service.createUserOwnerRelation({
      userId: 'u1',
      ownerType: 'region',
      ownerObjectName: '华东',
    } as any)).rejects.toThrow('归属对象编码不能为空');

    await expect(service.createUserOwnerRelation({
      userId: 'u1',
      ownerType: 'region',
      ownerObjectCode: 'R001',
    } as any)).rejects.toThrow('归属对象名称不能为空');
  });

  it('ensures internal BI departments and test users idempotently', async () => {
    const userRepository = createRepository([]);
    const departmentRepository = createRepository([]);
    const roleRepository = createRepository([{ id: 'role_user', roleCode: 'user', roleName: '普通用户' }]);
    const ownerRepository = createRepository([]);
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      roleRepository as any,
      ownerRepository as any,
    );

    const result = await service.ensureInternalBiAccounts();

    expect(result.departments).toHaveLength(6);
    expect(result.testAccounts).toEqual([
      expect.objectContaining({ deptName: '天猫部', userCode: 'tmall_test', password: 'tmall123' }),
      expect.objectContaining({ deptName: '京东部', userCode: 'jd_test', password: 'jd123' }),
      expect.objectContaining({ deptName: '内容电商部', userCode: 'content_test', password: 'content123' }),
      expect.objectContaining({ deptName: '拼多多部', userCode: 'pdd_test', password: 'pdd123' }),
      expect.objectContaining({ deptName: '财务部', userCode: 'finance_test', password: 'finance123' }),
      expect.objectContaining({ deptName: '技术部', userCode: 'tech_test', password: 'tech123' }),
    ]);
    expect(departmentRepository.items.map((item: any) => item.deptCode)).toEqual([
      'tmall',
      'jd',
      'content_ecommerce',
      'pdd',
      'finance',
      'tech',
    ]);
    expect(userRepository.items.map((item: any) => item.userCode)).toEqual([
      'tmall_test',
      'jd_test',
      'content_test',
      'pdd_test',
      'finance_test',
      'tech_test',
    ]);
    expect(userRepository.items.every((item: any) => Boolean(item.passwordHash))).toBe(true);

    await service.ensureInternalBiAccounts();

    expect(departmentRepository.items).toHaveLength(6);
    expect(userRepository.items).toHaveLength(6);
  });

  it('ensures internal BI departments and test users on module init', async () => {
    const userRepository = createRepository([]);
    const departmentRepository = createRepository([]);
    const roleRepository = createRepository([{ id: 'role_user', roleCode: 'user', roleName: 'viewer' }]);
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      roleRepository as any,
      createRepository() as any,
      createRepository() as any,
    );

    await (service as any).onModuleInit();

    expect(departmentRepository.items.map((item: any) => item.deptCode)).toEqual([
      'tmall',
      'jd',
      'content_ecommerce',
      'pdd',
      'finance',
      'tech',
    ]);
    expect(userRepository.items.map((item: any) => item.userCode)).toEqual([
      'tmall_test',
      'jd_test',
      'content_test',
      'pdd_test',
      'finance_test',
      'tech_test',
    ]);
  });

  it('does not auto-create internal BI test accounts in production by default', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const userRepository = createRepository([]);
    const departmentRepository = createRepository([]);
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      createRepository([{ id: 'role_user', roleCode: 'user', roleName: 'viewer' }]) as any,
      createRepository() as any,
      createRepository() as any,
    );

    try {
      await (service as any).onModuleInit();
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }

    expect(departmentRepository.items).toEqual([]);
    expect(userRepository.items).toEqual([]);
  });

  it('blocks manual internal BI test account initialization in production by default', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const userRepository = createRepository([]);
    const departmentRepository = createRepository([]);
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      createRepository([{ id: 'role_user', roleCode: 'user', roleName: 'viewer' }]) as any,
      createRepository() as any,
      createRepository() as any,
    );

    try {
      await expect(service.ensureInternalBiAccounts()).rejects.toThrow(
        '生产环境未启用内部测试账号初始化',
      );
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }

    expect(departmentRepository.items).toEqual([]);
    expect(userRepository.items).toEqual([]);
  });

  it('filters users by department and status', async () => {
    const userRepository = createRepository([
      { id: 'u1', userCode: 'a', username: 'A', deptId: 'd1', status: CommonStatus.ACTIVE },
      { id: 'u2', userCode: 'b', username: 'B', deptId: 'd1', status: CommonStatus.INACTIVE },
      { id: 'u3', userCode: 'c', username: 'C', deptId: 'd2', status: CommonStatus.ACTIVE },
    ]);
    const departmentRepository = createRepository([{ id: 'd1', deptCode: 'tmall', deptName: 'Tmall' }]);
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      createRepository() as any,
      createRepository() as any,
    );

    const result = await service.getUsers({
      pageNo: 1,
      pageSize: 20,
      deptId: 'd1',
      status: CommonStatus.ACTIVE,
    } as any);

    expect(result.list.map((item: any) => item.userCode)).toEqual(['a']);
    expect(userRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ deptId: 'd1', status: CommonStatus.ACTIVE }),
      }),
    );
  });

  it('enables and deletes users', async () => {
    const userRepository = createRepository([
      { id: 'u1', userCode: 'a', username: 'A', status: CommonStatus.INACTIVE },
    ]);
    const ownerRepository = createRepository([
      { id: 'o1', userId: 'u1', ownerType: 'store', ownerObjectCode: 'S001' },
    ]);
    const userRoleRepository = createRepository([
      { id: 'ur1', userId: 'u1', roleId: 'r1' },
    ]);
    const service = new OrgService(
      userRepository as any,
      createRepository() as any,
      createRepository() as any,
      ownerRepository as any,
      userRoleRepository as any,
    );

    const enabled = await service.enableUser('u1');
    await service.deleteUser('u1');

    expect(enabled.status).toBe(CommonStatus.ACTIVE);
    expect(userRepository.items).toEqual([]);
    expect(ownerRepository.items).toEqual([]);
    expect(userRoleRepository.items).toEqual([]);
  });

  it('enables and deletes departments', async () => {
    const departmentRepository = createRepository([
      { id: 'd1', deptCode: 'tmall', deptName: 'Tmall', status: CommonStatus.INACTIVE },
    ]);
    const service = new OrgService(
      createRepository() as any,
      departmentRepository as any,
      createRepository() as any,
      createRepository() as any,
    );

    const enabled = await service.enableDepartment('d1');
    await service.deleteDepartment('d1');

    expect(enabled.status).toBe(CommonStatus.ACTIVE);
    expect(departmentRepository.items).toEqual([]);
  });

  it('returns known initial password only for internal test accounts', async () => {
    const userRepository = createRepository([
      { id: 'u1', userCode: 'tmall_test', username: 'Tmall Test', status: CommonStatus.ACTIVE },
      { id: 'u2', userCode: 'normal_user', username: 'Normal', status: CommonStatus.ACTIVE, initialPassword: 'normal123' },
    ]);
    const service = new OrgService(
      userRepository as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const result = await service.getUsers({ pageNo: 1, pageSize: 20 } as any);

    expect(result.list).toEqual([
      expect.objectContaining({
        userCode: 'tmall_test',
        isInternalTestAccount: true,
        initialPassword: 'tmall123',
        testPassword: 'tmall123',
      }),
      expect.objectContaining({
        userCode: 'normal_user',
        isInternalTestAccount: false,
        initialPassword: 'normal123',
        testPassword: null,
      }),
    ]);
  });

  it('stores initial password when creating users so the management page can display it', async () => {
    const userRepository = createRepository([]);
    const service = new OrgService(
      userRepository as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const created = await service.createUser({
      userCode: 'new_user',
      username: 'New User',
      password: 'custom123',
    } as any);

    expect(created.initialPassword).toBe('custom123');
    expect(created.passwordHash).toBeTruthy();

    const result = await service.getUsers({ pageNo: 1, pageSize: 20 } as any);
    expect(result.list[0]).toEqual(
      expect.objectContaining({
        userCode: 'new_user',
        initialPassword: 'custom123',
      }),
    );
  });

  it('uses a deterministic default initial password when the create form leaves password blank', async () => {
    const userRepository = createRepository([]);
    const service = new OrgService(
      userRepository as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const created = await service.createUser({
      userCode: 'blank_pwd',
      username: 'Blank Password',
    } as any);

    expect(created.initialPassword).toBe('blank_pwd123');
  });

  it('searches users by username, login account, mobile, or email', async () => {
    const userRepository = createRepository([
      { id: 'u1', userCode: 'alpha', username: 'Alpha', mobile: '13800000001', email: 'alpha@example.com' },
      { id: 'u2', userCode: 'beta', username: 'Beta', mobile: '13900000002', email: 'beta@example.com' },
    ]);
    const service = new OrgService(
      userRepository as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
    );

    const result = await service.getUsers({ pageNo: 1, pageSize: 20, keyword: '13900000002' } as any);

    expect(result.list.map((item: any) => item.userCode)).toEqual(['beta']);
  });

  it('writes organization operation logs with the current operator', async () => {
    const userRepository = createRepository([]);
    const departmentRepository = createRepository([]);
    const operationLogRepository = createRepository([]);
    const service = new OrgService(
      userRepository as any,
      departmentRepository as any,
      createRepository() as any,
      createRepository() as any,
      undefined,
      operationLogRepository as any,
    );

    const user = await service.createUser({
      userCode: 'new_user',
      username: 'New User',
      password: 'custom123',
    } as any, 'admin1');
    const dept = await service.createDepartment({
      deptCode: 'sales',
      deptName: 'Sales',
    } as any, 'admin1');
    await service.disableUser(user.id, 'admin1');
    await service.deleteDepartment(dept.id, 'admin1');

    expect(operationLogRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        operatorUserId: 'admin1',
        moduleCode: 'org',
        actionCode: 'create_user',
        objectType: 'user',
        objectId: user.id,
        objectName: 'New User',
        resultStatus: 'success',
      }),
    );
    expect(operationLogRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        operatorUserId: 'admin1',
        moduleCode: 'org',
        actionCode: 'delete_department',
        objectType: 'department',
        objectId: dept.id,
      }),
    );
  });

  it('atomically disables, enables and deletes roles with permission revisions', async () => {
    const roleRepository = createRepository([
      { id: 'r1', roleCode: 'custom_role', roleName: 'Custom', status: CommonStatus.INACTIVE },
    ]);
    const userRoleRepository = createRepository([{ id: 'ur1', userId: 'u1', roleId: 'r1' }]);
    const rolePermissionRepository = createRepository([{ id: 'rp1', roleId: 'r1', permissionId: 'p1' }]);
    const dashboardAccessRepository = createRepository([{ id: 'da1', subjectType: 'role', subjectId: 'r1' }]);
    const dashboardScopeRepository = createRepository([{ id: 'ds1', subjectType: 'role', subjectId: 'r1' }]);
    const dataRuleRepository = createRepository([{ id: 'dr1', subjectType: 'role', subjectId: 'r1' }]);
    const fieldRuleRepository = createRepository([{ id: 'fr1', subjectType: 'role', subjectId: 'r1' }]);
    const revisionService = { commitPermissionRevision: jest.fn(async () => '1') };
    const repositories = new Map<any, any>([
      [RoleEntity, roleRepository],
      [UserRoleRelEntity, userRoleRepository],
      [RolePermissionRelEntity, rolePermissionRepository],
      [DashboardAccessRuleEntity, dashboardAccessRepository],
      [DashboardScopeRuleEntity, dashboardScopeRepository],
      [DataRuleEntity, dataRuleRepository],
      [FieldRuleEntity, fieldRuleRepository],
    ]);
    const dataSource = {
      transaction: jest.fn(async (callback: any) => callback({
        getRepository: (entity: any) => repositories.get(entity),
      })),
    };
    const service = new OrgService(
      createRepository() as any,
      createRepository() as any,
      roleRepository as any,
      createRepository() as any,
      userRoleRepository as any,
      undefined,
      revisionService as any,
      dataSource as any,
    );

    const disabled = await service.disableRole('r1');
    expect(disabled.status).toBe(CommonStatus.INACTIVE);

    const enabled = await service.enableRole('r1');
    await service.deleteRole('r1');

    expect(enabled.status).toBe(CommonStatus.ACTIVE);
    expect(roleRepository.items).toEqual([]);
    expect(userRoleRepository.items).toEqual([]);
    expect(rolePermissionRepository.items).toEqual([]);
    expect(dashboardAccessRepository.items).toEqual([]);
    expect(dashboardScopeRepository.items).toEqual([]);
    expect(dataRuleRepository.items).toEqual([]);
    expect(fieldRuleRepository.items).toEqual([]);
    expect(dataSource.transaction).toHaveBeenCalledTimes(3);
    expect(revisionService.commitPermissionRevision).toHaveBeenCalledTimes(3);
    expect(revisionService.commitPermissionRevision).toHaveBeenNthCalledWith(1, {}, expect.any(Object));
    expect(revisionService.commitPermissionRevision).toHaveBeenNthCalledWith(2, {}, expect.any(Object));
    expect(revisionService.commitPermissionRevision).toHaveBeenNthCalledWith(3, {}, expect.any(Object));
  });
});
