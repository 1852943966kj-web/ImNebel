import { AuthController } from './auth.controller';

describe('AuthController menus', () => {
  it('filters admin menus by current user permission codes', async () => {
    const controller = new AuthController({} as any);

    const menus = await (controller as any).getMenus({
      adminLevel: 'builder',
      permissionCodes: ['dashboard:view', 'dataset:view'],
    });

    expect(menus.map((item: any) => item.key)).toEqual([
      'dashboard',
      'data',
      'bi-dashboard',
    ]);
  });

  it('keeps all menus visible for super_admin', async () => {
    const controller = new AuthController({} as any);

    const menus = await (controller as any).getMenus({
      adminLevel: 'super_admin',
      permissionCodes: [],
    });

    expect(menus.map((item: any) => item.key)).toEqual([
      'dashboard',
      'org',
      'permission',
      'data',
      'bi-dashboard',
      'publish',
      'audit',
      'ai-provider',
    ]);
  });

  it('shows AI Provider settings only with the dedicated permission', async () => {
    const controller = new AuthController({} as any);

    const withoutPermission = await (controller as any).getMenus({
      adminLevel: 'admin',
      permissionCodes: ['system:settings'],
    });
    const withPermission = await (controller as any).getMenus({
      adminLevel: 'admin',
      permissionCodes: ['ai-provider:manage'],
    });

    expect(withoutPermission.map((item: any) => item.key)).not.toContain(
      'ai-provider',
    );
    expect(withPermission.map((item: any) => item.key)).toContain(
      'ai-provider',
    );
  });

  it('returns current permission codes with the user profile', async () => {
    const authService = {
      getCurrentUser: jest.fn(async () => ({
        userId: '1',
        username: 'Admin',
      })),
    };
    const controller = new AuthController(authService as any);

    await expect(
      (controller as any).getCurrentUser({
        userId: '1',
        permissionCodes: ['ai-provider:manage'],
      }),
    ).resolves.toEqual({
      userId: '1',
      username: 'Admin',
      permissionCodes: ['ai-provider:manage'],
    });
  });
});
