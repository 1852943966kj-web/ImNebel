import {
  DashboardAccessRuleEntity,
  DataRuleEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { PermissionService } from './permission.service';

function cloneItems(items: any[]) {
  return JSON.parse(JSON.stringify(items));
}

function matchesValue(actual: unknown, expected: any) {
  if (expected && typeof expected === 'object' && Array.isArray(expected._value)) {
    return expected._value.includes(actual);
  }
  return actual === expected;
}

function matchesWhere(item: any, where: any) {
  return Object.entries(where).every(([key, value]) => matchesValue(item[key], value));
}

function createRepository(items: any[] = []) {
  return {
    items,
    find: jest.fn(async (options?: any) => {
      if (!options?.where) return [...items];
      return items.filter((item) => matchesWhere(item, options.where));
    }),
    findOne: jest.fn(async (options?: any) => {
      if (!options?.where) return items[0] ?? null;
      return items.find((item) => matchesWhere(item, options.where)) ?? null;
    }),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => {
      const list = Array.isArray(payload) ? payload : [payload];
      for (const item of list) {
        if (!item.id) item.id = String(items.length + 1);
        const index = items.findIndex((row) => row.id === item.id);
        if (index >= 0) items[index] = item;
        else items.push(item);
      }
      return payload;
    }),
    delete: jest.fn(async (where: any) => {
      const remaining = items.filter((item) => !matchesWhere(item, where));
      const affected = items.length - remaining.length;
      items.splice(0, items.length, ...remaining);
      return { affected };
    }),
  };
}

function createTransactionalDataSource(repositoryMap: Map<unknown, any>) {
  const repositories = [...repositoryMap.values()];
  return {
    transaction: jest.fn(async (callback: any) => {
      const snapshots = repositories.map((repo) => cloneItems(repo.items));
      try {
        return await callback({
          getRepository: (entity: unknown) => repositoryMap.get(entity),
        });
      } catch (error) {
        repositories.forEach((repo, index) => {
          repo.items.splice(0, repo.items.length, ...snapshots[index]);
        });
        throw error;
      }
    }),
  };
}

describe('PermissionService role permission saving', () => {
  function createService() {
    const permissionRepository = createRepository([
      { id: 'p1', permissionCode: 'dashboard:view' },
      { id: 'p2', permissionCode: 'dashboard:publish' },
      { id: 'p3', permissionCode: 'role:manage' },
    ]);
    const rolePermissionRelRepository = createRepository([
      { id: 'rel1', roleId: 'role1', permissionId: 'p1' },
    ]);
    const permissionChangeLogRepository = createRepository([]);
    const repositoryMap = new Map<unknown, any>([
      [PermissionEntity, permissionRepository],
      [RolePermissionRelEntity, rolePermissionRelRepository],
      [DashboardAccessRuleEntity, createRepository()],
      [DataRuleEntity, createRepository()],
      [FieldRuleEntity, createRepository()],
      [UserEntity, createRepository()],
      [UserRoleRelEntity, createRepository()],
      [UserOwnerRelEntity, createRepository()],
      [PermissionChangeLogEntity, permissionChangeLogRepository],
    ]);
    const dataSource = createTransactionalDataSource(repositoryMap);
    const revisionService = { commitPermissionRevision: jest.fn(async () => '1') };
    const service = new (PermissionService as any)(
      permissionRepository,
      rolePermissionRelRepository,
      repositoryMap.get(DashboardAccessRuleEntity),
      repositoryMap.get(DataRuleEntity),
      repositoryMap.get(FieldRuleEntity),
      repositoryMap.get(UserEntity),
      repositoryMap.get(UserRoleRelEntity),
      repositoryMap.get(UserOwnerRelEntity),
      permissionChangeLogRepository,
      undefined,
      dataSource,
      revisionService,
    ) as PermissionService;

    return {
      service,
      permissionRepository,
      rolePermissionRelRepository,
      permissionChangeLogRepository,
      dataSource,
      revisionService,
    };
  }

  it('rejects unknown permission codes without deleting existing relations', async () => {
    const { service, rolePermissionRelRepository, dataSource } = createService();

    await expect(
      service.saveRolePermissions('role1', {
        permissionCodes: ['dashboard:view', 'missing:code'],
      } as any, 'admin1'),
    ).rejects.toThrow('权限码不存在');

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(rolePermissionRelRepository.items).toEqual([
      expect.objectContaining({ id: 'rel1', roleId: 'role1', permissionId: 'p1' }),
    ]);
  });

  it('deduplicates codes, writes before/after snapshots and real operator user', async () => {
    const { service, rolePermissionRelRepository, permissionChangeLogRepository, dataSource, revisionService } = createService();

    const result = await service.saveRolePermissions('role1', {
      permissionCodes: ['dashboard:publish', 'dashboard:publish', 'role:manage'],
    } as any, 'admin1');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      roleId: 'role1',
      permissionCodes: ['dashboard:publish', 'role:manage'],
    });
    expect(rolePermissionRelRepository.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ roleId: 'role1', permissionId: 'p2' }),
        expect.objectContaining({ roleId: 'role1', permissionId: 'p3' }),
      ]),
    );
    expect(permissionChangeLogRepository.items[0]).toEqual(
      expect.objectContaining({
        operatorUserId: 'admin1',
        beforeSnapshot: { permissionCodes: ['dashboard:view'] },
        afterSnapshot: { permissionCodes: ['dashboard:publish', 'role:manage'] },
      }),
    );
    expect(revisionService.commitPermissionRevision).toHaveBeenCalledWith({}, expect.any(Object));
  });

  it('rolls back old relations and logs when saving new relations fails', async () => {
    const { service, rolePermissionRelRepository, permissionChangeLogRepository } = createService();
    rolePermissionRelRepository.save.mockRejectedValueOnce(new Error('insert failed'));

    await expect(
      service.saveRolePermissions('role1', {
        permissionCodes: ['dashboard:publish'],
      } as any, 'admin1'),
    ).rejects.toThrow('insert failed');

    expect(rolePermissionRelRepository.items).toEqual([
      expect.objectContaining({ id: 'rel1', roleId: 'role1', permissionId: 'p1' }),
    ]);
    expect(permissionChangeLogRepository.items).toEqual([]);
  });
});
