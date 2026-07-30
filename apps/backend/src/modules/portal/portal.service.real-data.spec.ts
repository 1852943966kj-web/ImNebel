import { PortalService } from './portal.service';
import { CommonStatus, DashboardStatus } from '../../database';
import {
  DASHBOARD_PRESENTATION_POLICY,
  DASHBOARD_PRESENTATION_POLICY_VERSION,
  dashboardThemeRuntimeFingerprint,
  resolveDashboardThemeSnapshot,
  stableFingerprint,
} from '@sanqingqi/schemas';

function createRepository(items: any[] = []) {
  const matchesValue = (actual: unknown, expected: any) => {
    if (expected && typeof expected === 'object' && '_value' in expected) {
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
    save: jest.fn(async (payload: any) => payload),
    delete: jest.fn(),
  };
}

function createBundle(publishRevision: string, overrides: Record<string, any> = {}) {
  return {
    dashboardId: 'dash1',
    publishRevision,
    dashboardConfigRevision: `config-${publishRevision}`,
    dashboardSnapshot: {
      canvasStyle: { width: 1920, themeId: 'soft-signal' },
      pages: [{ id: 'page_1', name: '第一页', order: 1 }],
      currentPageId: 'page_1',
      filters: [{ id: 'filter1', filterConfig: { field: 'region' } }],
      components: [
        {
          id: 'chart_1',
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '旧标题',
          viewConfig: {
            analysisTableId: 'analysis1',
            analysisStepId: 'chart1',
            chartType: 'bar',
            xField: ['月份'],
            yFields: [{ field: '销售额', aggregation: 'SUM', displayName: '销售额' }],
          },
        },
      ],
      layout: [],
      interactions: [],
      drilldowns: [],
    },
    resolvedDefinitions: {
      chart_1: {
        analysisTableId: 'analysis1',
        analysisStepId: 'chart1',
        datasetId: 'dataset1',
        inputNodeId: 'frozen_input',
        chartType: 'bar',
        title: `已发布标题 ${publishRevision}`,
        xField: ['月份'],
        yFields: [{ field: '销售额', aggregation: 'SUM', displayName: '销售额' }],
        barMeasures: [],
        lineMeasures: [],
        tableFields: [],
        metricItems: [],
        metricCardLayout: 'hero-support-1',
        sortField: '',
        sortDirection: '',
        analysisFilters: [],
        analysisVisualDefaults: {},
        sourceRevision: `analysis-${publishRevision}`,
        sourceFingerprint: `fingerprint-${publishRevision}`,
      },
    },
    resolutionSnapshots: {},
    queryPlans: {
      chart_1: {
        componentId: 'chart_1',
        analysisTableId: 'analysis1',
        inputNodeId: 'frozen_input',
        flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: `published_${publishRevision}` }] },
        requiredFields: ['月份', '销售额'],
        analysisFilters: [],
      },
    },
    analysisRevisions: { analysis1: `analysis-${publishRevision}` },
    dataRevision: `data-${publishRevision}`,
    permissionRevision: `permission-${publishRevision}`,
    themeSnapshot: { id: 'soft-signal', version: 1 },
    themeFingerprint: `theme-${publishRevision}`,
    presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
    presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
    presentationPolicySnapshot: DASHBOARD_PRESENTATION_POLICY,
    createdAt: `2026-07-11T00:00:0${publishRevision}.000Z`,
    ...overrides,
  };
}

function createPortalBundleHarness(options: {
  activePublishRevision?: string;
  bundles?: any[];
  dashboardService?: any;
  inheritDataRule?: boolean;
  revisionContext?: Record<string, any>;
} = {}) {
  const dashboardService = options.dashboardService ?? {
    getDashboardConfig: jest.fn(),
    previewDashboard: jest.fn(),
    getDashboardFilterOptions: jest.fn(),
    previewDashboardBundle: jest.fn().mockResolvedValue({
      dashboardId: 'dash1',
      filters: { region: '华东' },
      components: [
        {
          componentCode: 'chart_1',
          componentType: 'chart',
          title: '区域销售',
          sourceRevision: 'analysis-4',
          definitionFingerprint: 'fingerprint-4',
          sourceFingerprint: 'query-fingerprint-4',
          dataRevision: 'live-7',
          permissionRevision: 'live-9',
          categories: ['2026-07'],
          series: [{ name: '销售额', data: [100] }],
        },
      ],
    }),
    getDashboardFilterOptionsBundle: jest.fn().mockResolvedValue({
      field: 'region',
      options: [{ label: '华东', value: '华东' }],
    }),
  };
  const publishRepository = createRepository([
    {
      dashboardId: 'dash1',
      publishStatus: DashboardStatus.PUBLISHED,
      activePublishRevision: options.activePublishRevision ?? '4',
      inheritDataRule: options.inheritDataRule ?? true,
    },
  ]);
  const bundleRepository = createRepository(
    (options.bundles ?? [createBundle('4')]).map((bundle, index) => ({
      id: `bundle-${index + 1}`,
      dashboardId: bundle.dashboardId,
      publishRevision: bundle.publishRevision,
      themeFingerprint: bundle.themeFingerprint,
      bundleJson: bundle,
    })),
  );
  const liveRevisionContext = options.revisionContext ?? {
    dashboardId: 'dash1',
    dashboardConfigRevision: 'live-config',
    journalRevision: 'live-journal',
    analysisSetFingerprint: 'live-analysis',
    dataRevision: 'live-7',
    dataUpdatedAt: '2026-07-11T00:00:04.000Z',
    permissionRevision: 'live-9',
    publishRevision: options.activePublishRevision ?? '4',
    components: [{ componentId: 'chart_1', definitionRevision: 'live-definition', dataDependencyRevision: 'live-data' }],
  };
  const dashboardRevisionService = {
    getRevisionContext: jest.fn().mockResolvedValue(liveRevisionContext),
  };
  const service = new (PortalService as any)(
    createRepository([{ id: 'dash1', dashboardName: '看板', dashboardCode: 'dash', status: DashboardStatus.PUBLISHED }]) as any,
    publishRepository as any,
    createRepository([{ dashboardId: 'dash1', subjectType: 'user', subjectId: 'u1', status: CommonStatus.ACTIVE }]) as any,
    createRepository() as any,
    createRepository([{ dashboardId: 'dash1', isCurrent: true, configJson: { canvasStyle: { width: 1 } } }]) as any,
    createRepository() as any,
    createRepository() as any,
    createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
    createRepository() as any,
    createRepository() as any,
    createRepository() as any,
    createRepository() as any,
    dashboardService as any,
    bundleRepository as any,
    dashboardRevisionService as any,
  );
  return {
    service: service as PortalService,
    dashboardService,
    publishRepository,
    bundleRepository,
    dashboardRevisionService,
    liveRevisionContext,
  };
}

describe('PortalService real dashboard data', () => {
  it('returns detail and data from the requested immutable publish revision', async () => {
    const { service, dashboardService, dashboardRevisionService, liveRevisionContext } = createPortalBundleHarness();

    const detail = await service.getPortalDashboardDetail('dash1', 'u1');
    const result = await service.getPortalDashboardData('dash1', 'u1', {
      publishRevision: detail.publishRevision,
      filters: { region: '华东' },
      componentIds: ['chart_1'],
    });

    expect(detail).toMatchObject({
      dashboardId: 'dash1',
      publishRevision: '4',
      dashboardConfigRevision: 'config-4',
      dataRevision: 'live-7',
      permissionRevision: 'live-9',
      themeFingerprint: 'theme-4',
      dataUpdatedAt: '2026-07-11T00:00:04.000Z',
      presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
      presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
      components: [
        expect.objectContaining({
          componentCode: 'chart_1',
          viewConfig: expect.objectContaining({ title: '已发布标题 4' }),
        }),
      ],
    });
    expect(result).toMatchObject({
      dashboardId: 'dash1',
      publishRevision: '4',
      dashboardConfigRevision: 'config-4',
      dataRevision: 'live-7',
      permissionRevision: 'live-9',
      presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
      presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
      components: [
        expect.objectContaining({
          componentCode: 'chart_1',
          definitionFingerprint: 'fingerprint-4',
          sourceFingerprint: 'query-fingerprint-4',
          rows: [{ 月份: '2026-07', 销售额: 100 }],
          columns: [
            { key: '月份', title: '月份' },
            { key: '销售额', title: '销售额' },
          ],
          fieldDisplayNames: {
            月份: '月份',
            销售额: '销售额',
          },
          filters: { region: '华东' },
          dataUpdatedAt: '2026-07-11T00:00:04.000Z',
          qualityWarnings: [],
          series: [{ name: '销售额', data: [100] }],
        }),
      ],
    });
    expect(result).not.toHaveProperty('tableData');
    expect(dashboardService.getDashboardConfig).not.toHaveBeenCalled();
    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(dashboardService.previewDashboardBundle).toHaveBeenCalledWith(
      'dash1',
      expect.objectContaining({
        publishRevision: '4',
        queryPlans: {
          chart_1: expect.objectContaining({ flowSnapshot: { flowVersion: 2, nodes: [{ nodeId: 'published_4' }] } }),
        },
      }),
      expect.objectContaining({
        publishRevision: '4',
        filters: { region: '华东' },
        componentIds: ['chart_1'],
        userId: 'u1',
        accessContext: 'portal',
        dataRuleMode: 'inherit',
      }),
      liveRevisionContext,
    );
    expect(dashboardRevisionService.getRevisionContext).toHaveBeenNthCalledWith(
      1,
      'dash1',
      undefined,
      { surface: 'portal', publishRevision: '4' },
    );
    expect(dashboardRevisionService.getRevisionContext).toHaveBeenNthCalledWith(
      2,
      'dash1',
      ['chart_1'],
      { surface: 'portal', publishRevision: '4' },
    );
    expect(JSON.stringify(result)).not.toContain('演示数据');
  });

  it('uses the frozen full runtime canvas instead of the current or draft canvas background', async () => {
    const baseBundle = createBundle('4');
    const tokens = resolveDashboardThemeSnapshot({ themeId: 'business-mist-light' });
    const runtimeBase = {
      id: tokens.id,
      version: tokens.version,
      mode: tokens.mode,
      layoutMode: 'business' as const,
      canvas: {
        backgroundColor: '#EAF7FA',
        backgroundImage: '/dashboard-templates/backgrounds/historical-mist.webp',
        backgroundFit: 'contain' as const,
        backgroundPosition: 'center top',
        backgroundOverlay: 'rgba(255,255,255,0.08)',
      },
      tokens,
      component: {
        background: tokens.surface.component,
        border: tokens.panel.innerBorder,
        borderWidth: 3,
        radius: tokens.panel.radius,
        shadow: tokens.panel.shadow,
      },
    };
    const themeFingerprint = dashboardThemeRuntimeFingerprint(runtimeBase);
    const themeSnapshot = { ...runtimeBase, fingerprint: themeFingerprint };
    const bundle = createBundle('4', {
      layoutMode: 'business',
      dashboardSnapshot: {
        ...baseBundle.dashboardSnapshot,
        canvasStyle: {
          width: 1920,
          height: 1080,
          layoutMode: 'business',
          themeId: 'business-mist-light',
          backgroundImage: '/dashboard-templates/backgrounds/current-mist.webp',
        },
      },
      themeSnapshot,
      themeFingerprint,
    });
    const { service } = createPortalBundleHarness({ bundles: [bundle] });

    const detail = await service.getPortalDashboardDetail('dash1', 'u1');

    expect(detail.themeFingerprint).toBe(themeFingerprint);
    expect(detail.themeSnapshot).toEqual(themeSnapshot);
    expect(detail.canvasStyle).toMatchObject({
      layoutMode: 'business',
      themeId: 'business-mist-light',
      backgroundColor: '#EAF7FA',
      backgroundImage: '/dashboard-templates/backgrounds/historical-mist.webp',
      backgroundFit: 'contain',
      backgroundPosition: 'center top',
      backgroundOverlay: 'rgba(255,255,255,0.08)',
    });
  });

  it('does not forward client supplied revision identity fields to dashboard preview', async () => {
    const { service, dashboardService } = createPortalBundleHarness();

    await service.getPortalDashboardData('dash1', 'u1', {
      publishRevision: '4',
      componentIds: ['chart_1'],
      sourceRevision: 'client-old-source',
      dataRevision: 'client-old-data',
      permissionRevision: 'client-old-permission',
      userScopeFingerprint: 'client-old-scope',
    });

    expect(dashboardService.previewDashboardBundle).toHaveBeenCalledWith(
      'dash1',
      expect.any(Object),
      expect.not.objectContaining({
        sourceRevision: 'client-old-source',
        dataRevision: 'client-old-data',
        permissionRevision: 'client-old-permission',
        userScopeFingerprint: 'client-old-scope',
      }),
      expect.any(Object),
    );
    expect(dashboardService.previewDashboardBundle).toHaveBeenCalledWith(
      'dash1',
      expect.any(Object),
      expect.objectContaining({
        userId: 'u1',
        accessContext: 'portal',
        dataRuleMode: 'inherit',
      }),
      expect.any(Object),
    );
  });

  it('uses publish/data revision time instead of dashboard config updatedAt for portal dataUpdatedAt', async () => {
    const { service } = createPortalBundleHarness({
      bundles: [
        createBundle('4', {
          createdAt: '2026-07-15T09:30:00.000Z',
        }),
      ],
      revisionContext: {
        dashboardId: 'dash1',
        dashboardConfigRevision: 'live-config',
        journalRevision: 'live-journal',
        analysisSetFingerprint: 'live-analysis',
        dataRevision: 'live-7',
        permissionRevision: 'live-9',
        publishRevision: '4',
        components: [{ componentId: 'chart_1', definitionRevision: 'live-definition', dataDependencyRevision: 'live-data' }],
      },
    });

    const detail = await service.getPortalDashboardDetail('dash1', 'u1');

    expect(detail.updatedAt).not.toBe(detail.dataUpdatedAt);
    expect(detail.dataUpdatedAt).toBe('2026-07-15T09:30:00.000Z');
  });

  it('builds portal revision responses and ETags from live data and permission revisions', async () => {
    const { service } = createPortalBundleHarness();

    const first = await service.getPortalDashboardRevisions('dash1', 'u1');
    const unchanged = await service.getPortalDashboardRevisions('dash1', 'u1', first.etag);

    expect(first).toEqual({
      status: 200,
      etag: '"portal:dash1:4:live-7:live-9"',
      data: expect.objectContaining({
        dashboardId: 'dash1',
        publishRevision: '4',
        dashboardConfigRevision: 'config-4',
        dataRevision: 'live-7',
        permissionRevision: 'live-9',
        presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
        presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
      }),
    });
    expect(unchanged).toEqual({
      status: 304,
      etag: first.etag,
      data: null,
    });
  });

  it('maps a fully historical policy-less bundle to adaptive-reading-v1', async () => {
    const historical = createBundle('4');
    delete historical.presentationPolicyVersion;
    delete historical.presentationPolicyFingerprint;
    delete historical.presentationPolicySnapshot;
    const { service } = createPortalBundleHarness({ bundles: [historical] });

    const detail = await service.getPortalDashboardDetail('dash1', 'u1');

    expect(detail).toMatchObject({
      presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
      presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
      presentationPolicySnapshot: DASHBOARD_PRESENTATION_POLICY,
    });
  });

  it.each([
    ['partially missing', createBundle('4', { presentationPolicyFingerprint: undefined })],
    ['unknown version', createBundle('4', { presentationPolicyVersion: 'adaptive-reading-v2' })],
    ['fingerprint mismatch', createBundle('4', { presentationPolicyFingerprint: 'sha256:invalid' })],
  ])('rejects %s presentation policy metadata', async (_caseName, bundle) => {
    const { service } = createPortalBundleHarness({ bundles: [bundle] });

    await expect(service.getPortalDashboardDetail('dash1', 'u1'))
      .rejects.toThrow('发布快照展示策略不兼容');
  });

  it('continues serving the requested revision after the active pointer changes', async () => {
    const { service, publishRepository, dashboardService } = createPortalBundleHarness({
      activePublishRevision: '4',
      bundles: [createBundle('4'), createBundle('5')],
    });
    publishRepository.items[0].activePublishRevision = '5';

    const result = await service.getPortalDashboardData('dash1', 'u1', {
      publishRevision: '4',
      filters: { region: '华东' },
      componentIds: ['chart_1'],
    });

    expect(result.publishRevision).toBe('4');
    expect(dashboardService.previewDashboardBundle).toHaveBeenCalledWith(
      'dash1',
      expect.objectContaining({ publishRevision: '4', themeFingerprint: 'theme-4' }),
      expect.any(Object),
      expect.objectContaining({ dataRevision: 'live-7', permissionRevision: 'live-9' }),
    );
  });

  it('drops simulateUserId from portal bundle data payload and keeps current token user', async () => {
    const { service, dashboardService } = createPortalBundleHarness();

    await service.getPortalDashboardData('dash1', 'u1', {
      publishRevision: '4',
      filters: { region: '华东' },
      simulateUserId: 'admin-user',
      accessContext: 'adminDesign',
    });

    expect(dashboardService.previewDashboard).not.toHaveBeenCalled();
    expect(dashboardService.previewDashboardBundle).toHaveBeenCalledWith('dash1', expect.any(Object), expect.objectContaining({
      publishRevision: '4',
      filters: { region: '华东' },
      userId: 'u1',
      accessContext: 'portal',
      dataRuleMode: 'inherit',
    }), expect.objectContaining({ dataRevision: 'live-7', permissionRevision: 'live-9' }));
    expect(dashboardService.previewDashboardBundle.mock.calls[0][2]).not.toHaveProperty('simulateUserId');
  });

  it('uses the requested publish revision when loading portal filter options', async () => {
    const { service, dashboardService } = createPortalBundleHarness({
      activePublishRevision: '5',
      bundles: [createBundle('4'), createBundle('5')],
    });

    const result = await service.getPortalDashboardFilterOptions('dash1', 'filter1', 'u1', { publishRevision: '4' });

    expect(dashboardService.getDashboardFilterOptions).not.toHaveBeenCalled();
    expect(dashboardService.getDashboardFilterOptionsBundle).toHaveBeenCalledWith('dash1', 'filter1', expect.objectContaining({
      publishRevision: '4',
    }), {
      userId: 'u1',
      accessContext: 'portal',
    });
    expect(result.options).toEqual([{ label: '华东', value: '华东' }]);
  });

  it('rejects portal filter option requests that omit the visible publish revision', async () => {
    const { service, dashboardService } = createPortalBundleHarness();

    await expect(service.getPortalDashboardFilterOptions('dash1', 'filter1', 'u1', {}))
      .rejects.toThrow('缺少 publishRevision');
    expect(dashboardService.getDashboardFilterOptionsBundle).not.toHaveBeenCalled();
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
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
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

  it('allows admin operators to verify published dashboards in portal without weakening normal user rules', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'published-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([
        { id: 'admin-user', deptId: null, adminLevel: 'admin', status: CommonStatus.ACTIVE },
        { id: 'plain-user', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE },
      ]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    await expect(service.getPortalDashboards('admin-user')).resolves.toMatchObject({
      list: [expect.objectContaining({ dashboardId: 'dash1', dashboardName: 'published-dashboard' })],
    });
    await expect(service.getPortalDashboards('plain-user')).resolves.toMatchObject({ list: [] });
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
      createRepository([{ id: 'u2', deptId: 'dept-b', adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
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
      createRepository([{ id: 'u2', deptId: 'dept-b', adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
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

  it('marks portal bundle data queries to skip row rules when publish config does not inherit them', async () => {
    const { service, dashboardService } = createPortalBundleHarness({ inheritDataRule: false });

    await service.getPortalDashboardData('dash1', 'u1', { publishRevision: '4' });

    expect(dashboardService.previewDashboardBundle).toHaveBeenCalledWith('dash1', expect.any(Object), expect.objectContaining({
      userId: 'u1',
      accessContext: 'portal',
      dataRuleMode: 'skip',
    }), expect.objectContaining({ dataRevision: 'live-7', permissionRevision: 'live-9' }));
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
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      { previewDashboard: jest.fn() } as any,
    );

    const result = await service.getPortalDashboards('u1');

    expect(result.list).toEqual([]);
  });

  it('revokes portal visibility immediately when a related role is inactive', async () => {
    const service = new PortalService(
      createRepository([{ id: 'dash1', dashboardName: 'role-dashboard', status: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', publishStatus: DashboardStatus.PUBLISHED }]) as any,
      createRepository([{ dashboardId: 'dash1', subjectType: 'role', subjectId: 'r1', status: CommonStatus.ACTIVE }]) as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository() as any,
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
      createRepository([{ id: 'r1', status: CommonStatus.INACTIVE }]) as any,
      createRepository([{ userId: 'u1', roleId: 'r1' }]) as any,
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
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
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
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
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
      createRepository([{ id: 'u1', deptId: null, adminLevel: 'user', status: CommonStatus.ACTIVE }]) as any,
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
