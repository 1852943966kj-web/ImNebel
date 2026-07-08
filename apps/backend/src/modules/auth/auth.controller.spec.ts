import { AuthController } from './auth.controller';

describe('AuthController menus', () => {
  it('filters admin menus by current user permission codes', async () => {
    const controller = new AuthController({} as any);

    const menus = await (controller as any).getMenus({
      adminLevel: 'builder',
      permissionCodes: ['dashboard:view', 'dataset:view'],
    });

    expect(menus.map((item: any) => item.key)).toEqual(['dashboard', 'data', 'bi-dashboard']);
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
    ]);
  });
});
