import { ForbiddenException } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { REQUIRE_PERMISSION_METADATA_KEY } from '../decorators/require-permission.decorator';

function createExecutionContext(user: any) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    getHandler: () => function handler() {},
    getClass: () => class TestController {},
  } as any;
}

function createGuard(requiredPermissions: string[] = []) {
  const reflector = {
    getAllAndOverride: jest.fn((key: string) =>
      key === REQUIRE_PERMISSION_METADATA_KEY ? requiredPermissions : undefined,
    ),
  };
  return new AdminGuard(reflector as any);
}

describe('AdminGuard permission codes', () => {
  it('blocks builder users when a required permission code is missing', () => {
    const guard = createGuard(['user:manage']);

    expect(() =>
      guard.canActivate(
        createExecutionContext({
          userId: 'builder1',
          adminLevel: 'builder',
          permissionCodes: ['dashboard:view'],
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows admin users when their role grants the required permission code', () => {
    const guard = createGuard(['dashboard:publish']);

    expect(
      guard.canActivate(
        createExecutionContext({
          userId: 'admin1',
          adminLevel: 'admin',
          permissionCodes: ['dashboard:view', 'dashboard:publish'],
        }),
      ),
    ).toBe(true);
  });

  it('allows super_admin users to access required permissions', () => {
    const guard = createGuard(['role:manage']);

    expect(
      guard.canActivate(
        createExecutionContext({
          userId: 'super1',
          adminLevel: 'super_admin',
          permissionCodes: [],
        }),
      ),
    ).toBe(true);
  });
});
