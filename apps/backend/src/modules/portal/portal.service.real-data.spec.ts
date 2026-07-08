import { PortalService } from './portal.service';
import { CommonStatus, DashboardStatus } from '../../database';

function createRepository(items: any[] = []) {
  return {
    find: jest.fn(async (options?: any) => {
      if (!options?.where) return [...items];
      return items.filter((item) =>
        Object.entries(options.where).every(([key, value]) => {
          if (value && typeof value === 'object' && '_value' in (value as any)) {
            return (value as any)._value.includes(item[key]);
          }
          return item[key] === value;
        }),
      );
    }),
    findOne: jest.fn(async (options?: any) => {
      if (!options?.where) return items[0] ?? null;
      return (
        items.find((item) =>
          Object.entries(options.where).every(([key, value]) => item[key] === value),
        ) ?? null
      );
    }),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => payload),
    delete: jest.fn(),
  };
}

describe('PortalService real dashboard data', () => {
  it('reuses DashboardService.previewDashboard with current user instead of returning mock series', async () => {
    const dashboardService = {
      previewDashboard: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        datasetId: 'ds1',
        filters: { region: '华东' },
        components: [
          {
            componentCode: 'chart_1',
            componentType: 'chart',
            title: '区域销售',
            categories: ['华东'],
            series: [{ name: '销售额', data: [100] }],
          },
        ],
      }),
    };
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: '看板', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository([
        {
          dashboardId: 'dash1',
          isCurrent: true,
          configJson: {
            canvasStyle: { width: 1920 },
            pages: [{ id: 'page_1', name: '第一页', order: 1 }],
            currentPageId: 'page_1',
          },
        },
      ]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      dashboardService as any,
    );

    const result = await service.getPortalDashboardData('dash1', 'u1', {
      filters: { region: '华东' },
    });

    expect(dashboardService.previewDashboard).toHaveBeenCalledWith('dash1', expect.objectContaining({
      filters: { region: '华东' },
      userId: 'u1',
      accessContext: 'portal',
      dataRuleMode: 'inherit',
    }));
    expect(result.components).toEqual([
      expect.objectContaining({
        componentCode: 'chart_1',
        series: [{ name: '销售额', data: [100] }],
      }),
    ]);
    expect(JSON.stringify(result)).not.toContain('演示数据');
  });

  it('drops simulateUserId from portal dashboard data payload and keeps current token user', async () => {
    const dashboardService = {
      previewDashboard: jest.fn().mockResolvedValue({
        dashboardId: 'dash1',
        filters: {},
        components: [],
      }),
    };
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: '看板', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository([{ dashboardId: 'dash1', isCurrent: true, configJson: {} }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      dashboardService as any,
    );

    await service.getPortalDashboardData('dash1', 'u1', {
      filters: { region: '华东' },
      simulateUserId: 'admin-user',
      accessContext: 'adminDesign',
    });

    expect(dashboardService.previewDashboard).toHaveBeenCalledWith('dash1', expect.objectContaining({
      filters: { region: '华东' },
      userId: 'u1',
      accessContext: 'portal',
      dataRuleMode: 'inherit',
    }));
    expect(dashboardService.previewDashboard.mock.calls[0][1]).not.toHaveProperty('simulateUserId');
  });

  it('reuses DashboardService filter options with current portal user', async () => {
    const dashboardService = {
      getDashboardFilterOptions: jest.fn().mockResolvedValue({
        field: 'region',
        options: [{ label: '华东', value: '华东' }],
      }),
    };
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: '看板', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository([{ dashboardId: 'dash1', isCurrent: true, configJson: {} }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      dashboardService as any,
    );

    const result = await service.getPortalDashboardFilterOptions('dash1', 'filter1', 'u1');

    expect(dashboardService.getDashboardFilterOptions).toHaveBeenCalledWith('dash1', 'filter1', {
      userId: 'u1',
    });
    expect(result.options).toEqual([{ label: '华东', value: '华东' }]);
  });

  it('allows portal visibility from dashboard access rules configured in permission center', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'permission-center-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository() as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: 'active' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getPortalDashboards('u1');

    expect(result.list).toEqual([
      expect.objectContaining({
        dashboardId: 'dash1',
        dashboardName: 'permission-center-dashboard',
      }),
    ]);
  });

  it('blocks portal visibility across departments when allowCrossDept is disabled', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'dept-a-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED, allowCrossDept: false }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'dept', subjectId: 'dept-a', status: CommonStatus.ACTIVE }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u2', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u2', deptId: 'dept-b', adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getPortalDashboards('u2');

    expect(result.list).toEqual([]);
  });

  it('allows portal visibility across departments when allowCrossDept is enabled', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'dept-a-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED, allowCrossDept: true }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'dept', subjectId: 'dept-a', status: CommonStatus.ACTIVE }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u2', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u2', deptId: 'dept-b', adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getPortalDashboards('u2');

    expect(result.list).toEqual([
      expect.objectContaining({ dashboardId: 'dash1', dashboardName: 'dept-a-dashboard' }),
    ]);
  });

  it('marks portal dashboard data queries to skip row rules when publish config does not inherit them', async () => {
    const dashboardService = {
      previewDashboard: jest.fn().mockResolvedValue({ dashboardId: 'dash1', filters: {}, components: [] }),
    };
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'no-inherit-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED, inheritDataRule: false }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository([{ dashboardId: 'dash1', isCurrent: true, configJson: {} }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      dashboardService as any,
    );

    await service.getPortalDashboardData('dash1', 'u1', {});

    expect(dashboardService.previewDashboard).toHaveBeenCalledWith('dash1', expect.objectContaining({
      userId: 'u1',
      accessContext: 'portal',
      dataRuleMode: 'skip',
    }));
  });

  it('ignores disabled publish scope rules when calculating portal visibility', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'hidden-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.INACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getPortalDashboards('u1');

    expect(result.list).toEqual([]);
  });

  it('uses publish category name from category table instead of hard-coded mock names', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'classified-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED, categoryId: 'cat1' }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'cat1', categoryName: '经营分析', status: CommonStatus.ACTIVE }]) as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getPortalDashboards('u1');

    expect(result.list[0]).toEqual(
      expect.objectContaining({
        categoryName: '经营分析',
      }),
    );
  });

  it('hides favorite dashboards that are unpublished or no longer visible to the user', async () => {
    const service = new PortalService(
      createRepository([
        { id: 'visible', dashboardName: 'visible-dashboard', dashboardCode: 'visible', status: DashboardStatus.PUBLISHED },
        { id: 'revoked', dashboardName: 'revoked-dashboard', dashboardCode: 'revoked', status: DashboardStatus.PUBLISHED },
        { id: 'offline', dashboardName: 'offline-dashboard', dashboardCode: 'offline', status: DashboardStatus.PUBLISHED },
      ]) as any,
      createRepository([
        { dashboardId: 'visible', publishStatus: DashboardStatus.PUBLISHED },
        { dashboardId: 'revoked', publishStatus: DashboardStatus.PUBLISHED },
        { dashboardId: 'offline', publishStatus: DashboardStatus.OFFLINE },
      ]) as any,
      createRepository([{ dashboardId: 'visible', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([
        { userId: 'u1', dashboardId: 'visible', createdAt: new Date('2026-01-01') },
        { userId: 'u1', dashboardId: 'revoked', createdAt: new Date('2026-01-02') },
        { userId: 'u1', dashboardId: 'offline', createdAt: new Date('2026-01-03') },
      ]) as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getFavorites('u1');

    expect(result).toEqual([
      expect.objectContaining({ dashboardId: 'visible', dashboardName: 'visible-dashboard' }),
    ]);
    expect(JSON.stringify(result)).not.toContain('revoked-dashboard');
    expect(JSON.stringify(result)).not.toContain('offline-dashboard');
  });

  it('hides recent dashboards that are unpublished or no longer visible to the user', async () => {
    const service = new PortalService(
      createRepository([
        { id: 'visible', dashboardName: 'visible-dashboard', dashboardCode: 'visible', status: DashboardStatus.PUBLISHED },
        { id: 'revoked', dashboardName: 'revoked-dashboard', dashboardCode: 'revoked', status: DashboardStatus.PUBLISHED },
      ]) as any,
      createRepository([
        { dashboardId: 'visible', publishStatus: DashboardStatus.PUBLISHED },
        { dashboardId: 'revoked', publishStatus: DashboardStatus.PUBLISHED },
      ]) as any,
      createRepository([{ dashboardId: 'visible', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([
        { userId: 'u1', dashboardId: 'visible', lastViewedAt: new Date('2026-01-02'), viewCount: 2 },
        { userId: 'u1', dashboardId: 'revoked', lastViewedAt: new Date('2026-01-03'), viewCount: 3 },
      ]) as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user' }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getRecentDashboards('u1');

    expect(result).toEqual([
      expect.objectContaining({ dashboardId: 'visible', dashboardName: 'visible-dashboard' }),
    ]);
    expect(JSON.stringify(result)).not.toContain('revoked-dashboard');
  });
});
