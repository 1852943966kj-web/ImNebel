import { Test } from '@nestjs/testing';
import { AnalysisCacheMetricsService } from './analysis-cache-metrics.service';
import { AnalysisUpstreamCacheService, AnalysisCacheEntry } from './analysis-upstream-cache.service';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function entry(fields: string[] = ['region', 'amount']): AnalysisCacheEntry {
  return {
    tableName: 'tmp_upstream',
    coverage: new Set(fields),
    client: { end: jest.fn(async () => undefined) },
    bytes: 128,
  };
}

describe('AnalysisUpstreamCacheService', () => {
  it('resolves from the Nest provider graph without a cache options provider', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [AnalysisCacheMetricsService, AnalysisUpstreamCacheService],
    }).compile();

    expect(moduleRef.get(AnalysisUpstreamCacheService)).toBeInstanceOf(AnalysisUpstreamCacheService);
    await moduleRef.close();
  });

  it('never creates on a single-target cold lookup', async () => {
    const metrics = new AnalysisCacheMetricsService();
    const cache = new AnalysisUpstreamCacheService(metrics);
    const factory = jest.fn(async () => entry());

    expect(await cache.lookup('analysis:key', new Set(['region']))).toBeUndefined();

    expect(factory).not.toHaveBeenCalled();
    expect(metrics.snapshot().singleColdMiss).toBe(1);
  });

  it('returns warm entries only when coverage is a superset', async () => {
    const metrics = new AnalysisCacheMetricsService();
    const cache = new AnalysisUpstreamCacheService(metrics);

    await cache.getOrCreateBatch('analysis:key', new Set(['region', 'amount']), 0, async () => entry(['region', 'amount']));

    expect(await cache.lookup('analysis:key', new Set(['region']))).toBeDefined();
    expect(await cache.lookup('analysis:key', new Set(['city']))).toBeUndefined();
    expect(metrics.snapshot()).toMatchObject({ warmHit: 1, coverageMiss: 1 });
  });

  it('deduplicates twenty concurrent admissible builds', async () => {
    const metrics = new AnalysisCacheMetricsService();
    const cache = new AnalysisUpstreamCacheService(metrics);
    const factory = jest.fn(async () => entry());
    const fields = new Set(['region', 'amount']);

    await Promise.all(Array.from({ length: 20 }, () =>
      cache.getOrCreateBatch('analysis:key', fields, 0, factory)));

    expect(factory).toHaveBeenCalledTimes(1);
    expect(metrics.snapshot()).toMatchObject({ admittedBuild: 1, singleFlightWait: 19 });
  });

  it('does not admit an old in-flight generation after revision observation', async () => {
    const metrics = new AnalysisCacheMetricsService();
    const cache = new AnalysisUpstreamCacheService(metrics);
    const scope = 'analysis1:input1';
    const generation = cache.observeGeneration(scope, 'revision-a');
    const deferredFactory = deferred<AnalysisCacheEntry>();
    const pending = cache.getOrCreateBatch('analysis:key', new Set(['region']), generation, () => deferredFactory.promise);

    cache.observeGeneration(scope, 'revision-b');
    const built = entry(['region']);
    deferredFactory.resolve(built);

    await expect(pending).resolves.toBe(built);
    expect(await cache.lookup('analysis:key', new Set(['region']))).toBeUndefined();
    expect(built.client.end).toHaveBeenCalledTimes(1);
    expect(metrics.snapshot().staleGenerationDiscard).toBe(1);
  });

  it('evicts least-recently-used entries and closes clients once', async () => {
    const metrics = new AnalysisCacheMetricsService();
    const cache = new AnalysisUpstreamCacheService(metrics, { maxEntries: 2, ttlMs: 60_000 });
    const first = entry(['a']);
    const second = entry(['b']);
    const third = entry(['c']);

    await cache.getOrCreateBatch('k1', new Set(['a']), 0, async () => first);
    await cache.getOrCreateBatch('k2', new Set(['b']), 0, async () => second);
    await cache.lookup('k1', new Set(['a']));
    await cache.getOrCreateBatch('k3', new Set(['c']), 0, async () => third);

    expect(await cache.lookup('k2', new Set(['b']))).toBeUndefined();
    expect(second.client.end).toHaveBeenCalledTimes(1);
    expect(metrics.snapshot().eviction).toBe(1);
  });
});
