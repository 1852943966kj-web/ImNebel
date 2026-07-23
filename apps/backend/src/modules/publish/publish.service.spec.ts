import {
  CategoryEntity,
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardEntity,
  DashboardPublishEntity,
  DashboardPublishBundleEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
  CatalogEntity,
} from '../../database';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PublishController } from './publish.controller';
import { PublishService } from './publish.service';

function createRepository(items: any[] = [], onSave?: (item: any) => void) {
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
        onSave?.(item);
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
    const manager = {
      getRepository: jest.fn((entity: unknown) => repositoryMap.get(entity)),
      query: jest.fn(async () => []),
    };
    return {
      manager,
      transaction: jest.fn(async (callback: any) => {
        const snapshots = repositories.map((repo) => cloneItems(repo.items));
        try {
          return await callback(manager);
        } catch (error) {
          repositories.forEach((repo, index) => {
            repo.items.splice(0, repo.items.length, ...snapshots[index]);
          });
          throw error;
        }
      }),
    };
  }

  function createService(options: {
    transaction?: boolean;
    bundleBuilder?: any | null;
    publishSaveOrder?: string[];
    revisionService?: any | null;
  } = {}) {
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
        activePublishRevision: '3',
        allowExport: true,
        inheritDataRule: true,
      },
    ], (item) => {
      if (item.activePublishRevision && options.publishSaveOrder) options.publishSaveOrder.push('switch-pointer');
    });
    const dashboardPublishBundleRepository = createRepository([]);
    const dashboardScopeRuleRepository = createRepository([]);
    const dashboardAccessRuleRepository = createRepository([]);
    const publishLogRepository = createRepository([]);
    const repositoryMap = new Map<unknown, any>([
      [CatalogEntity, catalogRepository],
      [CategoryEntity, categoryRepository],
      [DashboardEntity, dashboardRepository],
      [DashboardPublishEntity, dashboardPublishRepository],
      [DashboardPublishBundleEntity, dashboardPublishBundleRepository],
      [DashboardScopeRuleEntity, dashboardScopeRuleRepository],
      [DashboardAccessRuleEntity, dashboardAccessRuleRepository],
      [DashboardPublishLogEntity, publishLogRepository],
    ]);
    const dataSource = options.transaction === false
      ? undefined
      : createTransactionalDataSource(repositoryMap);
    const defaultCandidate = {
      dashboardId: 'dash1',
      dashboardConfigRevision: '5',
      dataRevision: '3',
      permissionRevision: '8',
      contextFingerprint: 'context-1',
    };
    const defaultBundleBuilder = {
      buildCandidate: jest.fn(async () => defaultCandidate),
      assertCandidateStillCurrent: jest.fn(async () => undefined),
      insertBundle: jest.fn(async (manager: any, candidate: any, publishRevision: string) => {
        const repository = manager.getRepository(DashboardPublishBundleEntity);
        return repository.save(repository.create({
          dashboardId: candidate.dashboardId,
          publishRevision,
          themeFingerprint: 'theme-1',
          bundleJson: { dashboardId: candidate.dashboardId, publishRevision },
        }));
      }),
    };
    const bundleBuilder = options.bundleBuilder === null
      ? undefined
      : options.bundleBuilder ?? defaultBundleBuilder;
    const defaultRevisionService = {
      commitPermissionRevision: jest.fn(async () => '9'),
    };
    const revisionService = options.revisionService === null
      ? undefined
      : options.revisionService ?? defaultRevisionService;

    const service = new (PublishService as any)(
      catalogRepository,
      categoryRepository,
      dashboardRepository,
      dashboardPublishRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
      publishLogRepository,
      dataSource,
      bundleBuilder,
      revisionService,
    ) as PublishService;

    return {
      service,
      catalogRepository,
      categoryRepository,
      dashboardRepository,
      dashboardPublishRepository,
      dashboardPublishBundleRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
      publishLogRepository,
      dataSource,
      bundleBuilder,
      revisionService,
    };
  }

  function addDefaultAudience(repository: ReturnType<typeof createRepository>) {
    repository.items.push({
      id: 'scope-default',
      dashboardId: 'dash1',
      subjectType: 'role',
      subjectId: 'role_default',
      status: CommonStatus.ACTIVE,
    });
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

  it('builds publish summaries from publish entity instead of dashboard status', async () => {
    const {
      service,
      dashboardRepository,
      dashboardPublishRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
      catalogRepository,
      categoryRepository,
    } = createService();
    catalogRepository.items.push({
      id: '11',
      catalogName: '经营总览',
      status: CommonStatus.ACTIVE,
    });
    categoryRepository.items.push({
      id: '22',
      categoryName: '销售分析',
      status: CommonStatus.ACTIVE,
    });
    dashboardRepository.items[0] = {
      id: 'dash1',
      dashboardName: '销售看板',
      dashboardCode: 'sales_dashboard',
      description: '用于发布中心',
      status: DashboardStatus.DRAFT,
      allowExport: false,
      updatedAt: '2026-07-15T08:00:00.000Z',
    };
    dashboardPublishRepository.items[0] = {
      id: 'pub1',
      dashboardId: 'dash1',
      publishStatus: DashboardStatus.PUBLISHED,
      activePublishRevision: '7',
      catalogId: '11',
      categoryId: '22',
      allowExport: true,
      inheritDataRule: false,
      publishedAt: '2026-07-15T09:30:00.000Z',
      updatedAt: '2026-07-15T09:31:00.000Z',
    };
    dashboardScopeRuleRepository.items.splice(0);
    dashboardScopeRuleRepository.items.push(
      { id: 'scope-role', dashboardId: 'dash1', subjectType: 'role', subjectId: 'role1', status: CommonStatus.ACTIVE },
      { id: 'scope-dept', dashboardId: 'dash1', subjectType: 'dept', subjectId: 'dept1', status: CommonStatus.ACTIVE },
    );
    dashboardAccessRuleRepository.items.push(
      { id: 'access-user', dashboardId: 'dash1', subjectType: 'user', subjectId: 'user1', status: CommonStatus.ACTIVE },
    );

    const result = await (service as any).listDashboardPublishSummaries({
      keyword: '销售',
      pageNo: 1,
      pageSize: 20,
    });

    expect(result).toMatchObject({
      total: 1,
      pageNo: 1,
      pageSize: 20,
      list: [
        {
          dashboardId: 'dash1',
          dashboardName: '销售看板',
          publishStatus: DashboardStatus.PUBLISHED,
          publishRevision: '7',
          dataBindingStatus: 'ready',
          catalogSummary: { id: '11', name: '经营总览', configured: true },
          categorySummary: { id: '22', name: '销售分析', configured: true },
          audienceSummary: { roleCount: 1, departmentCount: 1, userCount: 1 },
          allowExport: true,
          inheritDataRule: false,
          publishedAt: '2026-07-15T09:30:00.000Z',
          blockingIssues: [],
          updatedAt: '2026-07-15T09:31:00.000Z',
        },
      ],
    });
  });

  it('blocks quick publish from the list when catalog or category is not configured', async () => {
    const {
      service,
      dashboardRepository,
      dashboardPublishRepository,
    } = createService();
    dashboardRepository.items[0] = {
      id: 'dash1',
      dashboardName: '缺配置看板',
      dashboardCode: 'missing_config_dashboard',
      description: '',
      status: DashboardStatus.DRAFT,
      allowExport: false,
      updatedAt: '2026-07-15T08:00:00.000Z',
    };
    dashboardPublishRepository.items[0] = {
      id: 'pub1',
      dashboardId: 'dash1',
      publishStatus: DashboardStatus.DRAFT,
      activePublishRevision: '7',
      allowExport: false,
      inheritDataRule: true,
      updatedAt: '2026-07-15T09:31:00.000Z',
    };

    const result = await (service as any).listDashboardPublishSummaries({
      pageNo: 1,
      pageSize: 20,
    });

    expect(result.list[0]).toMatchObject({
      catalogSummary: { id: null, name: '未配置目录', configured: false },
      categorySummary: { id: null, name: '未配置分类', configured: false },
      blockingIssues: expect.arrayContaining([
        { code: 'CATALOG_MISSING', message: '尚未选择发布目录' },
        { code: 'CATEGORY_MISSING', message: '尚未选择发布分类' },
      ]),
    });
  });

  it('blocks quick publish from the list when no portal audience is configured', async () => {
    const {
      service,
      dashboardRepository,
      dashboardPublishRepository,
      dashboardScopeRuleRepository,
      dashboardAccessRuleRepository,
    } = createService();
    dashboardRepository.items[0] = {
      id: 'dash1',
      dashboardName: '无受众看板',
      dashboardCode: 'missing_audience_dashboard',
      description: '',
      status: DashboardStatus.DRAFT,
      allowExport: false,
      updatedAt: '2026-07-15T08:00:00.000Z',
    };
    dashboardPublishRepository.items[0] = {
      id: 'pub1',
      dashboardId: 'dash1',
      publishStatus: DashboardStatus.DRAFT,
      activePublishRevision: '7',
      catalogId: '11',
      categoryId: '22',
      allowExport: false,
      inheritDataRule: true,
      updatedAt: '2026-07-15T09:31:00.000Z',
    };
    dashboardScopeRuleRepository.items.splice(0);
    dashboardAccessRuleRepository.items.splice(0);

    const result = await (service as any).listDashboardPublishSummaries({
      pageNo: 1,
      pageSize: 20,
    });

    expect(result.list[0]).toMatchObject({
      audienceSummary: { roleCount: 0, departmentCount: 0, userCount: 0 },
      blockingIssues: expect.arrayContaining([
        { code: 'AUDIENCE_MISSING', message: '至少配置一个访问受众，否则门户不可见' },
      ]),
    });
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
    const { service, publishLogRepository, dashboardScopeRuleRepository } = createService();
    addDefaultAudience(dashboardScopeRuleRepository);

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
    const { service, publishLogRepository, dashboardScopeRuleRepository } = createService();
    addDefaultAudience(dashboardScopeRuleRepository);

    await service.publishDashboard('dash1', 'admin1', '5');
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

  it('refuses to publish when no active portal audience is configured', async () => {
    const { service, dashboardScopeRuleRepository, dashboardAccessRuleRepository } = createService();
    dashboardScopeRuleRepository.items.splice(0);
    dashboardAccessRuleRepository.items.splice(0);

    await expect(service.publishDashboard('dash1', 'admin1', '5'))
      .rejects.toThrow('至少配置一个访问受众');
  });

  it('rolls back publish status, dashboard status, and log when taking dashboard offline fails', async () => {
    const { service, dashboardRepository, dashboardPublishRepository, publishLogRepository } = createService({
      transaction: true,
    });
    dashboardRepository.items[0].status = DashboardStatus.PUBLISHED;
    dashboardPublishRepository.items[0].publishStatus = DashboardStatus.PUBLISHED;
    dashboardPublishRepository.items[0].activePublishRevision = '7';
    publishLogRepository.save.mockRejectedValueOnce(new Error('offline log failed'));

    await expect(service.offlineDashboard('dash1', 'admin1')).rejects.toThrow('offline log failed');

    expect(dashboardRepository.items[0].status).toBe(DashboardStatus.PUBLISHED);
    expect(dashboardPublishRepository.items[0].publishStatus).toBe(DashboardStatus.PUBLISHED);
    expect(dashboardPublishRepository.items[0].activePublishRevision).toBe('7');
    expect(publishLogRepository.items).toHaveLength(0);
  });

  it('keeps the old active pointer when bundle construction fails', async () => {
    const bundleBuilder = {
      buildCandidate: jest.fn(async () => {
        throw new Error('FIELD_MISSING');
      }),
    };
    const { service, dashboardPublishRepository, dashboardPublishBundleRepository } = createService({
      transaction: true,
      bundleBuilder,
    });
    dashboardPublishRepository.items[0].activePublishRevision = '4';

    await expect(service.publishDashboard('dash1', 'admin1', '5')).rejects.toThrow('FIELD_MISSING');

    expect(dashboardPublishRepository.items[0].activePublishRevision).toBe('4');
    expect(dashboardPublishBundleRepository.items).toHaveLength(0);
  });

  it('freezes the publish bundle before switching the active pointer', async () => {
    const writeOrder: string[] = [];
    const candidate = {
      dashboardId: 'dash1',
      dashboardConfigRevision: '6',
      dataRevision: '3',
      permissionRevision: '8',
      contextFingerprint: 'context-1',
    };
    const bundleBuilder = {
      buildCandidate: jest.fn(async () => candidate),
      assertCandidateStillCurrent: jest.fn(async () => undefined),
      insertBundle: jest.fn(async (manager: any, _candidate: any, publishRevision: string) => {
        writeOrder.push('insert-bundle');
        const repository = manager.getRepository(DashboardPublishBundleEntity);
        const entity = repository.create({
          dashboardId: 'dash1',
          publishRevision,
          themeFingerprint: 'theme-1',
          bundleJson: {
            dashboardId: 'dash1',
            publishRevision,
            queryPlans: { chart1: { flowSnapshot: { nodes: [] } } },
            themeFingerprint: 'theme-1',
          },
        });
        return repository.save(entity);
      }),
    };
    const {
      service,
      dashboardPublishRepository,
      dashboardPublishBundleRepository,
      dashboardScopeRuleRepository,
      publishLogRepository,
    } = createService({
      transaction: true,
      bundleBuilder,
      publishSaveOrder: writeOrder,
    });
    addDefaultAudience(dashboardScopeRuleRepository);

    const result = await service.publishDashboard('dash1', 'admin1', '5');

    expect(result).toMatchObject({
      dashboardId: 'dash1',
      status: DashboardStatus.PUBLISHED,
      publishRevision: '4',
    });
    expect(bundleBuilder.assertCandidateStillCurrent).toHaveBeenCalledWith(candidate, expect.any(Object));
    expect(dashboardPublishRepository.items[0].activePublishRevision).toBe('4');
    expect(dashboardPublishBundleRepository.items[0].bundleJson).toMatchObject({
      publishRevision: '4',
      queryPlans: { chart1: { flowSnapshot: expect.any(Object) } },
      themeFingerprint: 'theme-1',
    });
    expect(writeOrder).toEqual(['insert-bundle', 'switch-pointer']);
    expect(publishLogRepository.items[0].afterSnapshot).toEqual(
      expect.objectContaining({
        publishRevision: '4',
        status: DashboardStatus.PUBLISHED,
      }),
    );
  });

  it('passes the target config revision into candidate construction', async () => {
    const { service, bundleBuilder, dashboardScopeRuleRepository } = createService();
    addDefaultAudience(dashboardScopeRuleRepository);

    await service.publishDashboard('dash1', 'admin1', '5');

    expect(bundleBuilder.buildCandidate).toHaveBeenCalledWith('dash1', '5');
  });

  it('takes publish and config advisory locks before reading the publish row', async () => {
    const { service, dataSource, bundleBuilder, dashboardPublishRepository, dashboardScopeRuleRepository } = createService();
    addDefaultAudience(dashboardScopeRuleRepository);

    const result = await service.publishDashboard('dash1', 'admin1', '5');

    expect(dataSource.manager.query.mock.calls).toEqual([
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dashboard-publish:dash1']],
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dashboard-config:dash1']],
    ]);
    expect(dataSource.manager.query.mock.invocationCallOrder[1])
      .toBeLessThan(dashboardPublishRepository.findOne.mock.invocationCallOrder[0]);
    expect(dashboardPublishRepository.findOne.mock.invocationCallOrder[0])
      .toBeLessThan(bundleBuilder.assertCandidateStillCurrent.mock.invocationCallOrder[0]);
    expect(bundleBuilder.assertCandidateStillCurrent.mock.invocationCallOrder[0])
      .toBeLessThan(bundleBuilder.insertBundle.mock.invocationCallOrder[0]);
    expect(result.publishRevision).toBe('4');
  });

  it('serializes the first publish even when no publish row exists', async () => {
    const { service, dataSource, dashboardPublishRepository, dashboardScopeRuleRepository } = createService();
    addDefaultAudience(dashboardScopeRuleRepository);
    dashboardPublishRepository.items.splice(0);

    const result = await service.publishDashboard('dash1', 'admin1', '5');

    expect(dataSource.manager.query).toHaveBeenNthCalledWith(
      1,
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['dashboard-publish:dash1'],
    );
    expect(result.publishRevision).toBe('1');
    expect(dashboardPublishRepository.items[0].activePublishRevision).toBe('1');
  });

  it('rolls back the inserted bundle when switching the active pointer fails', async () => {
    const { service, dashboardPublishRepository, dashboardPublishBundleRepository, dashboardScopeRuleRepository } = createService();
    addDefaultAudience(dashboardScopeRuleRepository);
    dashboardPublishRepository.save.mockRejectedValueOnce(new Error('pointer save failed'));

    await expect(service.publishDashboard('dash1', 'admin1', '5')).rejects.toThrow('pointer save failed');

    expect(dashboardPublishRepository.items[0].activePublishRevision).toBe('3');
    expect(dashboardPublishBundleRepository.items).toHaveLength(0);
  });

  it('fails explicitly when atomic publish dependencies are unavailable', async () => {
    const withoutDataSource = createService({ transaction: false }).service;
    const withoutBundleBuilder = createService({ bundleBuilder: null }).service;

    await expect(withoutDataSource.publishDashboard('dash1', 'admin1', '5'))
      .rejects.toThrow('DataSource unavailable');
    await expect(withoutBundleBuilder.publishDashboard('dash1', 'admin1', '5'))
      .rejects.toThrow('DashboardPublishBundleService unavailable');
  });

  it('commits permission revision after saving rules in the same transaction', async () => {
    const { service, dataSource, revisionService, dashboardAccessRuleRepository } = createService();

    await service.savePublishConfig('dash1', {
      allowExport: true,
      inheritDataRule: true,
      roleIds: ['role_user'],
    });

    expect(revisionService.commitPermissionRevision).toHaveBeenCalledWith(
      { dashboardIds: ['dash1'] },
      dataSource.manager,
    );
    expect(dashboardAccessRuleRepository.save.mock.invocationCallOrder.at(-1))
      .toBeLessThan(revisionService.commitPermissionRevision.mock.invocationCallOrder[0]);
  });

  it('fails explicitly when permission revision transaction dependencies are unavailable', async () => {
    const withoutDataSource = createService({ transaction: false }).service;
    const withoutRevisionService = createService({ revisionService: null }).service;

    await expect(withoutDataSource.savePublishConfig('dash1', {
      allowExport: true,
      inheritDataRule: true,
    })).rejects.toThrow('DataSource unavailable');
    await expect(withoutRevisionService.savePublishConfig('dash1', {
      allowExport: true,
      inheritDataRule: true,
    })).rejects.toThrow('DashboardRevisionService unavailable');
  });
});

describe('PublishController publish contract', () => {
  it('requires a non-empty expected config revision DTO field', () => {
    let dtoModule: any;
    expect(() => {
      dtoModule = require('./dto/publish-dashboard.dto');
    }).not.toThrow();

    const missing = plainToInstance(dtoModule.PublishDashboardDto, {});
    const valid = plainToInstance(dtoModule.PublishDashboardDto, { expectedConfigRevision: '5' });

    expect(validateSync(missing)).not.toHaveLength(0);
    expect(validateSync(valid)).toHaveLength(0);
  });

  it('passes the required expected config revision from request body to the service', async () => {
    const publishDashboard = jest.fn(async () => ({ publishRevision: '1' }));
    const controller = new PublishController({ publishDashboard } as any);

    await (controller as any).publishDashboard(
      'dash1',
      { expectedConfigRevision: '5' },
      'admin1',
    );

    expect(publishDashboard).toHaveBeenCalledWith('dash1', 'admin1', '5');
  });

  it('exposes dedicated publish summary list endpoint', async () => {
    const listDashboardPublishSummaries = jest.fn(async () => ({ list: [], total: 0, pageNo: 1, pageSize: 20 }));
    const controller = new PublishController({ listDashboardPublishSummaries } as any);

    const result = await (controller as any).listDashboardPublishSummaries({
      keyword: '销售',
      pageNo: '2',
      pageSize: '10',
    });

    expect(listDashboardPublishSummaries).toHaveBeenCalledWith({
      keyword: '销售',
      pageNo: '2',
      pageSize: '10',
    });
    expect(result).toEqual({ list: [], total: 0, pageNo: 1, pageSize: 20 });
  });
});
