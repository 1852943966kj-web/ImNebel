import { JwtStrategy } from './jwt.strategy';
import { CommonStatus } from '../../database';

function createRepository(items: any[] = []) {
  const matchesValue = (actual: unknown, expected: any) => {
    if (expected && typeof expected === 'object' && Array.isArray(expected._value)) {
      return expected._value.includes(actual);
    }
    return actual === expected;
  };
  const matchesWhere = (item: any, where: any) =>
    Object.entries(where).every(([key, value]) => matchesValue(item[key], value));

  return {
    findOne: jest.fn(async (options?: any) => {
      if (!options?.where) return items[0] ?? null;
      return items.find((item) => matchesWhere(item, options.where)) ?? null;
    }),
    find: jest.fn(async (options?: any) => {
      if (!options?.where) return [...items];
      return items.filter((item) => matchesWhere(item, options.where));
    }),
  };
}

describe('JwtStrategy permissions', () => {
  it('attaches active role permission codes to the current user payload', async () => {
    const strategy = new JwtStrategy(
      createRepository([
        {
          id: 'u1',
          userCode: 'builder',
          username: 'Builder',
          deptId: 'd1',
          adminLevel: 'builder',
          status: CommonStatus.ACTIVE,
        },
      ]) as any,
      { get: jest.fn((key: string) => (key === 'JWT_SECRET' ? 'test-secret' : 'test')) } as any,
    );
    (strategy as any).userRoleRelRepository = createRepository([{ userId: 'u1', roleId: 'r1' }]);
    (strategy as any).roleRepository = createRepository([
      { id: 'r1', status: CommonStatus.ACTIVE },
    ]);
    (strategy as any).rolePermissionRelRepository = createRepository([
      { roleId: 'r1', permissionId: 'p1' },
      { roleId: 'r1', permissionId: 'p2' },
    ]);
    (strategy as any).permissionRepository = createRepository([
      { id: 'p1', permissionCode: 'dashboard:view', status: CommonStatus.ACTIVE },
      { id: 'p2', permissionCode: 'dashboard:publish', status: CommonStatus.ACTIVE },
      { id: 'p3', permissionCode: 'role:manage', status: CommonStatus.INACTIVE },
    ]);

    const result = await strategy.validate({
      sub: 'u1',
      username: 'Builder',
      adminLevel: 'builder',
    });

    expect(result.permissionCodes).toEqual(['dashboard:view', 'dashboard:publish']);
  });

  it('removes function permissions immediately when the related role is inactive', async () => {
    const strategy = new JwtStrategy(
      createRepository([{
        id: 'u1',
        userCode: 'viewer',
        username: 'Viewer',
        deptId: null,
        adminLevel: 'user',
        status: CommonStatus.ACTIVE,
      }]) as any,
      { get: jest.fn((key: string) => (key === 'JWT_SECRET' ? 'test-secret' : 'test')) } as any,
    );
    (strategy as any).userRoleRelRepository = createRepository([{ userId: 'u1', roleId: 'r1' }]);
    (strategy as any).roleRepository = createRepository([{ id: 'r1', status: CommonStatus.INACTIVE }]);
    (strategy as any).rolePermissionRelRepository = createRepository([{ roleId: 'r1', permissionId: 'p1' }]);
    (strategy as any).permissionRepository = createRepository([
      { id: 'p1', permissionCode: 'dashboard:view', status: CommonStatus.ACTIVE },
    ]);

    const result = await strategy.validate({ sub: 'u1', username: 'Viewer', adminLevel: 'user' });

    expect(result.permissionCodes).toEqual([]);
    expect((strategy as any).rolePermissionRelRepository.find).not.toHaveBeenCalled();
  });
});
