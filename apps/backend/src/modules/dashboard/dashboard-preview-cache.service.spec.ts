import { DashboardPreviewCacheService } from './dashboard-preview-cache.service';
import { DashboardService } from './dashboard.service';

function createRepository(findOneValue: any = null) {
  return {
    findOne: jest.fn().mockResolvedValue(findOneValue),
    find: jest.fn().mockResolvedValue([]),
  };
}

describe('DashboardPreviewCacheService', () => {
  it('deduplicates pending preview builds for the same revision-aware key', async () => {
    const cache = new DashboardPreviewCacheService();
    const factory = jest.fn(async () => ({ components: [{ id: 'chart1' }] }));

    const [first, second] = await Promise.all([
      cache.getOrCreate({
        dashboardId: 'dash1',
        surface: 'admin',
        generation: 'config:1:data:1:permission:1',
        keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '1', dataRevision: '1', permissionRevision: '1' },
      }, factory),
      cache.getOrCreate({
        dashboardId: 'dash1',
        surface: 'admin',
        generation: 'config:1:data:1:permission:1',
        keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '1', dataRevision: '1', permissionRevision: '1' },
      }, factory),
    ]);

    expect(first).toEqual(second);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(cache.keys()).toHaveLength(1);
  });

  it('misses when any revision key part changes', async () => {
    const cache = new DashboardPreviewCacheService();
    const factory = jest
      .fn()
      .mockResolvedValueOnce({ value: 'first' })
      .mockResolvedValueOnce({ value: 'second' });

    await cache.getOrCreate({
      dashboardId: 'dash1',
      surface: 'admin',
      generation: 'config:1:data:1:permission:1',
      keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '1', dataRevision: '1', permissionRevision: '1' },
    }, factory);
    const second = await cache.getOrCreate({
      dashboardId: 'dash1',
      surface: 'admin',
      generation: 'config:2:data:1:permission:1',
      keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '2', dataRevision: '1', permissionRevision: '1' },
    }, factory);

    expect(second).toEqual({ value: 'second' });
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('adds truthful cache hit evidence to cached dashboard preview responses', async () => {
    const cache = new DashboardPreviewCacheService();
    const factory = jest.fn(async () => ({
      dashboardId: 'dash1',
      components: [{ componentCode: 'chart1', status: 'fresh', elapsedMs: 23 }],
      cache: { status: 'miss', hitCount: 0, missCount: 1 },
    }));
    const request = {
      dashboardId: 'dash1',
      surface: 'admin',
      generation: 'config:1:data:1:permission:1',
      keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '1', dataRevision: '1', permissionRevision: '1' },
    };

    const first = await cache.getOrCreate(request, factory);
    const second = await cache.getOrCreate(request, factory);

    expect(first.cache).toMatchObject({ status: 'miss', hitCount: 0, missCount: 1 });
    expect(second.cache).toMatchObject({ status: 'hit', hitCount: 1, missCount: 0 });
    expect(second.components[0]).toMatchObject({ status: 'cacheHit', elapsedMs: 0 });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('uses live data and permission revisions for portal bundle cache keys', async () => {
    const firstRevision = {
      dashboardId: 'dash1',
      dashboardConfigRevision: 'live-config',
      journalRevision: 'live-journal-1',
      analysisSetFingerprint: 'live-analysis',
      dataRevision: 'live-7',
      permissionRevision: 'live-9',
      components: [{ componentId: 'chart_1', definitionRevision: 'definition-1', dataDependencyRevision: 'dependency-7' }],
    };
    const secondRevision = {
      ...firstRevision,
      journalRevision: 'live-journal-2',
      dataRevision: 'live-8',
      permissionRevision: 'live-10',
      components: [{ componentId: 'chart_1', definitionRevision: 'definition-1', dataDependencyRevision: 'dependency-8' }],
    };
    const dashboardRevisionService = {
      getRevisionContext: jest.fn()
        .mockResolvedValueOnce(firstRevision)
        .mockResolvedValueOnce(secondRevision),
    };
    const previewCache = {
      getOrCreate: jest.fn(async (identity: any) => identity),
      clearDashboard: jest.fn(),
    };
    const service = new DashboardService(
      createRepository({ id: 'dash1' }) as any,
      createRepository() as any,
      {} as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      undefined as any,
      dashboardRevisionService as any,
      previewCache as any,
    );
    const bundle = {
      dashboardId: 'dash1',
      publishRevision: '4',
      dashboardConfigRevision: 'config-4',
      dashboardSnapshot: {
        layout: [],
        components: [{ id: 'chart_1', componentCode: 'chart_1', componentType: 'chart' }],
        filters: [],
        interactions: [],
        drilldowns: [],
      },
      resolvedDefinitions: {},
      queryPlans: {},
      dataRevision: 'frozen-data-4',
      permissionRevision: 'frozen-permission-4',
    } as any;

    await service.previewDashboardBundle('dash1', bundle, { refreshReason: 'initialLoad' } as any);
    await service.previewDashboardBundle('dash1', bundle, { refreshReason: 'filterChange' } as any);

    expect(previewCache.getOrCreate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        keyParts: expect.objectContaining({
          dashboardConfigRevision: 'config-4',
          dataRevision: 'live-7',
          permissionRevision: 'live-9',
          publishRevision: '4',
          request: expect.objectContaining({ refreshReason: 'initialLoad' }),
        }),
      }),
      expect.any(Function),
    );
    expect(previewCache.getOrCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        keyParts: expect.objectContaining({
          dashboardConfigRevision: 'config-4',
          dataRevision: 'live-8',
          permissionRevision: 'live-10',
          publishRevision: '4',
          request: expect.objectContaining({ refreshReason: 'filterChange' }),
        }),
      }),
      expect.any(Function),
    );
  });

  it('does not let an old pending preview refill a newer generation', async () => {
    const cache = new DashboardPreviewCacheService();
    let resolveOld!: (value: { value: string }) => void;
    const old = cache.getOrCreate({
      dashboardId: 'dash1',
      surface: 'admin',
      generation: 'config:1:data:1:permission:1',
      keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '1', dataRevision: '1', permissionRevision: '1' },
    }, () => new Promise((resolve) => { resolveOld = resolve; }));

    const fresh = await cache.getOrCreate({
      dashboardId: 'dash1',
      surface: 'admin',
      generation: 'config:2:data:1:permission:1',
      keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '2', dataRevision: '1', permissionRevision: '1' },
    }, async () => ({ value: 'fresh' }));
    resolveOld({ value: 'old' });

    await expect(old).resolves.toEqual({ value: 'old' });
    expect(fresh).toEqual({ value: 'fresh' });
    expect(cache.keys()).toHaveLength(1);
    expect(cache.keys()[0]).toContain('"dashboardConfigRevision":"2"');
  });

  it('clears all cached and pending entries for a dashboard', async () => {
    const cache = new DashboardPreviewCacheService();
    await cache.getOrCreate({
      dashboardId: 'dash1',
      surface: 'admin',
      generation: 'config:1',
      keyParts: { dashboardId: 'dash1', dashboardConfigRevision: '1' },
    }, async () => ({ ok: true }));

    cache.clearDashboard('dash1');

    expect(cache.keys()).toEqual([]);
  });
});
