import 'reflect-metadata';

import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  CatalogEntity,
  CategoryEntity,
  DashboardAccessRuleEntity,
  DashboardEntity,
  DashboardPublishBundleEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
} from '../src/database';
import { PublishService } from '../src/modules/publish/publish.service';

jest.setTimeout(120_000);

const databaseUrl = process.env.PRODUCT_UI_TEST_DATABASE_URL;
if (!databaseUrl) throw new Error('PRODUCT_UI_TEST_DATABASE_URL is required');
const databaseName = new URL(databaseUrl).pathname.replace(/^\//, '');
if (!databaseName.startsWith('product_ui_test_')) throw new Error('refusing non-test database');
const testPrefix = `product_ui_test_${Date.now()}_${randomBytes(4).toString('hex')}`;

describe('product UI remediation publish transaction e2e', () => {
  let dataSource: DataSource;
  let dashboardId: string;
  let failBundleInsert = false;

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      entities: [
        CatalogEntity,
        CategoryEntity,
        DashboardEntity,
        DashboardPublishEntity,
        DashboardScopeRuleEntity,
        DashboardAccessRuleEntity,
        DashboardPublishLogEntity,
        DashboardPublishBundleEntity,
      ],
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    const dashboardRepository = dataSource.getRepository(DashboardEntity);
    const dashboard = await dashboardRepository.save(dashboardRepository.create({
      dashboardCode: `${testPrefix}_dashboard`,
      dashboardName: `${testPrefix} 发布事务看板`,
      description: 'Task 17 disposable publish fixture',
      coverImageUrl: null,
      datasetId: null,
      status: DashboardStatus.DRAFT,
      currentVersionNo: 1,
      allowExport: true,
      allowDetailView: true,
    }));
    dashboardId = dashboard.id;
  });

  afterAll(async () => {
    if (!dataSource?.isInitialized) return;
    await dataSource.getRepository(DashboardPublishLogEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardPublishBundleEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardAccessRuleEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardScopeRuleEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardPublishEntity).delete({ dashboardId });
    await dataSource.getRepository(DashboardEntity).delete({ id: dashboardId });
    await dataSource.destroy();
  });

  function createService() {
    const candidate = {
      dashboardId,
      dashboardConfigRevision: '1',
      dashboardSnapshot: { components: [] },
      resolvedDefinitions: {},
      resolutionSnapshots: {},
      queryPlans: {},
      analysisRevisions: {},
      dataRevision: '1',
      permissionRevision: '1',
      themeSnapshot: {},
      themeFingerprint: `${testPrefix}:theme`,
      presentationPolicyVersion: 'test',
      presentationPolicyFingerprint: `${testPrefix}:policy`,
      presentationPolicySnapshot: {},
      revisionContext: {
        dashboardId,
        dashboardConfigRevision: '1',
        journalRevision: '0',
        analysisSetFingerprint: '',
        dataRevision: '1',
        permissionRevision: '1',
        components: [],
      },
      contextFingerprint: `${testPrefix}:context`,
    };
    const bundleService = {
      buildCandidate: jest.fn(async () => candidate),
      assertCandidateStillCurrent: jest.fn(async () => undefined),
      insertBundle: jest.fn(async (manager: any, _candidate: any, publishRevision: string) => {
        const repository = manager.getRepository(DashboardPublishBundleEntity);
        await repository.save(repository.create({
          dashboardId,
          publishRevision,
          bundleJson: { dashboardId, publishRevision, testPrefix },
          themeFingerprint: `${testPrefix}:theme`,
        }));
        if (failBundleInsert) throw new Error('transaction rollback probe');
      }),
    };
    return new PublishService(
      dataSource.getRepository(CatalogEntity),
      dataSource.getRepository(CategoryEntity),
      dataSource.getRepository(DashboardEntity),
      dataSource.getRepository(DashboardPublishEntity),
      dataSource.getRepository(DashboardScopeRuleEntity),
      dataSource.getRepository(DashboardAccessRuleEntity),
      dataSource.getRepository(DashboardPublishLogEntity),
      dataSource,
      bundleService as any,
    );
  }

  it('publishes, republishes, rolls back a failed transaction, and goes offline', async () => {
    const service = createService();
    const first = await service.publishDashboard(dashboardId, '1', '1');
    expect(first).toMatchObject({ status: DashboardStatus.PUBLISHED, publishRevision: '1' });

    const republish = await service.publishDashboard(dashboardId, '1', '1');
    expect(republish).toMatchObject({ status: DashboardStatus.PUBLISHED, publishRevision: '2' });

    failBundleInsert = true;
    await expect(service.publishDashboard(dashboardId, '1', '1')).rejects.toThrow('transaction rollback probe');
    failBundleInsert = false;
    expect(await dataSource.getRepository(DashboardPublishEntity).findOneByOrFail({ dashboardId }))
      .toMatchObject({ activePublishRevision: '2', publishStatus: DashboardStatus.PUBLISHED });
    expect(await dataSource.getRepository(DashboardPublishBundleEntity).count({ where: { dashboardId } })).toBe(2);

    const offline = await service.offlineDashboard(dashboardId, '1');
    expect(offline).toEqual({ dashboardId, status: DashboardStatus.OFFLINE });
    expect(await dataSource.getRepository(DashboardEntity).findOneByOrFail({ id: dashboardId }))
      .toMatchObject({ status: DashboardStatus.OFFLINE });

    const actions = (await dataSource.getRepository(DashboardPublishLogEntity).find({ where: { dashboardId } }))
      .map((entry) => entry.actionType);
    expect(actions).toEqual(['publish', 'publish', 'offline']);
  });
});
