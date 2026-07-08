import {
  CategoryEntity,
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
  CatalogEntity,
} from '../../database';
import { PublishService } from './publish.service';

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
    remove: jest.fn(async (payload: any[]) => {
      for (const item of payload) {
        const index = items.findIndex((row) => row.id === item.id);
        if (index >= 0) items.splice(index, 1);
      }
      return payload;
    }),
    delete: jest.fn(async (where: any) => {
      const remaining = items.filter((item) => !matchesWhere(item, where));
      items.splice(0, items.length, ...remaining);
      return { affected: 1 };
    }),
  };
}

describe('PublishService permission integration', () => {
  function cloneItems(items: any[]) {
    return JSON.parse(JSON.stringify(items));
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

  function createService(options: { transaction?: boolean } = {}) {
    const catalogRepository = createRepository();
    const categoryRepository = createRepository();
    const dashboardRepository = createRepository([
      { id: 'dash1', allowExport: false, status: DashboardStatus.PUBLISHED },
    ]);
    const dashboardPublishRepository = createRepository([
      {
        id: 'pub1',
        dashboardId: 'dash1',
        publishStatus: DashboardStatus.PUBLISHED,
        allowExport: true,
        inheritDataRule: true,
      },
    ]);
    const dashboardScopeRuleRepository = createRepository([]);
    const dashboardAccessRuleRepository = createRepository([]);
    const publishLogRepository = createRepository([]);
    const repositoryMap = new Map<unknown, any>([
      [CatalogEntity, catalogRepository],
      [CategoryEntity, categoryRepository],
      [DashboardEntity, dashboardRepository],
      [DashboardPublishEntity, dashboardPublishRepository],
      [DashboardScopeRuleEntity, dashboardScopeRuleRepository],
      [DashboardAccessRuleEntity, dashboardAccessRuleRepository],
      [DashboardPublishLogEntity, publishLogRepository],
    ]);
    const dataSource = options.transaction ? createTransactionalDataSource(repositoryMap) : undefined;

    const service = new (PublishService as any)(
      catalogRepository,
      categoryRepository,
      dashboardRepository,
      dashboardPublishRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
      publishLogRepository,
      dataSource,
    ) as PublishService;

    return {
      service,
      dashboardPublishRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
      publishLogRepository,
      dataSource,
    };
  }

  it('does not change publish status when saving distribution settings', async () => {
    const { service, dashboardPublishRepository } = createService();

    await service.savePublishConfig('dash1', {
      status: 'draft',
      allowExport: true,
      inheritDataRule: true,
      deptIds: ['dept_tmall'],
    });

    expect(dashboardPublishRepository.items[0].publishStatus).toBe(DashboardStatus.PUBLISHED);
  });

  it('syncs publish distribution scope into dashboard access rules for permission center', async () => {
    const { service, dashboardAccessRuleRepository } = createService();

    await service.savePublishConfig('dash1', {
      allowExport: true,
      inheritDataRule: true,
      roleIds: ['role_user'],
      deptIds: ['dept_tmall'],
      userIds: ['u1'],
    });

    expect(dashboardAccessRuleRepository.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dashboardId: 'dash1',
          subjectType: 'role',
          subjectId: 'role_user',
          status: CommonStatus.ACTIVE,
        }),
        expect.objectContaining({
          dashboardId: 'dash1',
          subjectType: 'dept',
          subjectId: 'dept_tmall',
          status: CommonStatus.ACTIVE,
        }),
        expect.objectContaining({
          dashboardId: 'dash1',
          subjectType: 'user',
          subjectId: 'u1',
          status: CommonStatus.ACTIVE,
        }),
      ]),
    );
  });

  it('reads dashboard access rules when loading publish config', async () => {
    const { service, dashboardAccessRuleRepository } = createService();
    dashboardAccessRuleRepository.items.push(
      {
        id: 'access1',
        dashboardId: 'dash1',
        subjectType: 'dept',
        subjectId: 'dept_tmall',
        status: CommonStatus.ACTIVE,
      },
      {
        id: 'access2',
        dashboardId: 'dash1',
        subjectType: 'user',
        subjectId: 'u1',
        status: CommonStatus.ACTIVE,
      },
    );

    const result = await service.getPublishConfig('dash1');

    expect(result.deptIds).toEqual(['dept_tmall']);
    expect(result.userIds).toEqual(['u1']);
  });

  it('rolls back publish config and distribution rules when access rule saving fails', async () => {
    const {
      service,
      dashboardPublishRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
      dataSource,
    } = createService({ transaction: true });
    dashboardScopeRuleRepository.items.push({
      id: 'scope-old',
      dashboardId: 'dash1',
      subjectType: 'dept',
      subjectId: 'dept_old',
      status: CommonStatus.ACTIVE,
    });
    dashboardAccessRuleRepository.items.push({
      id: 'access-old',
      dashboardId: 'dash1',
      subjectType: 'dept',
      subjectId: 'dept_old',
      status: CommonStatus.ACTIVE,
    });
    dashboardAccessRuleRepository.save.mockRejectedValueOnce(new Error('access save failed'));

    await expect(
      service.savePublishConfig('dash1', {
        allowExport: false,
        inheritDataRule: false,
        deptIds: ['dept_new'],
      }),
    ).rejects.toThrow('access save failed');

    expect(dataSource?.transaction).toHaveBeenCalledTimes(1);
    expect(dashboardPublishRepository.items[0]).toEqual(
      expect.objectContaining({
        allowExport: true,
        inheritDataRule: true,
      }),
    );
    expect(dashboardScopeRuleRepository.items).toEqual([
      expect.objectContaining({ id: 'scope-old', subjectId: 'dept_old' }),
    ]);
    expect(dashboardAccessRuleRepository.items).toEqual([
      expect.objectContaining({ id: 'access-old', subjectId: 'dept_old' }),
    ]);
  });

  it('writes real operator user when saving publish config', async () => {
    const { service, publishLogRepository } = createService();

    await service.savePublishConfig('dash1', {
      allowExport: false,
      inheritDataRule: false,
      deptIds: ['dept_new'],
    }, 'admin1');

    expect(publishLogRepository.items).toEqual([
      expect.objectContaining({
        dashboardId: 'dash1',
        operatorUserId: 'admin1',
        actionType: 'config_update',
        resultStatus: 'success',
      }),
    ]);
  });

  it('writes real operator user when publishing and taking dashboard offline', async () => {
    const { service, publishLogRepository } = createService();

    await service.publishDashboard('dash1', 'admin1');
    await service.offlineDashboard('dash1', 'admin1');

    expect(publishLogRepository.items).toEqual([
      expect.objectContaining({
        dashboardId: 'dash1',
        operatorUserId: 'admin1',
        actionType: 'publish',
      }),
      expect.objectContaining({
        dashboardId: 'dash1',
        operatorUserId: 'admin1',
        actionType: 'offline',
      }),
    ]);
  });
});
