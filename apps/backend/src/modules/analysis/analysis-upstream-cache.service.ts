import { Inject, Injectable, Optional } from '@nestjs/common';
import { DEFAULT_ANALYSIS_CACHE_LIMITS } from './analysis-cache.types';
import { AnalysisCacheMetricsService } from './analysis-cache-metrics.service';

export type AnalysisCacheEntry = {
  tableName: string;
  coverage?: Set<string>;
  client: { end: () => void | Promise<void> };
  bytes?: number;
};

type StoredEntry = {
  entry: AnalysisCacheEntry;
  coverage: Set<string>;
  expiresAt: number;
  generation: number;
  bytes: number;
};

type CacheOptions = {
  ttlMs: number;
  maxEntries: number;
};

export const ANALYSIS_UPSTREAM_CACHE_OPTIONS =
  'ANALYSIS_UPSTREAM_CACHE_OPTIONS';

@Injectable()
export class AnalysisUpstreamCacheService {
  private readonly entries = new Map<string, StoredEntry>();
  private readonly inflight = new Map<string, Promise<AnalysisCacheEntry>>();
  private readonly generationTokens = new Map<string, string>();
  private readonly options: CacheOptions;
  private generation = 0;

  constructor(
    @Optional()
    private readonly metrics: AnalysisCacheMetricsService = new AnalysisCacheMetricsService(),
    @Optional()
    @Inject(ANALYSIS_UPSTREAM_CACHE_OPTIONS)
    options: Partial<CacheOptions> = {},
  ) {
    this.options = {
      ttlMs: DEFAULT_ANALYSIS_CACHE_LIMITS.ttlMs,
      maxEntries: DEFAULT_ANALYSIS_CACHE_LIMITS.maxEntries,
      ...options,
    };
    this.refreshMetrics();
  }

  observeGeneration(scope: string, token: string): number {
    const previous = this.generationTokens.get(scope);
    if (previous !== token) {
      this.generationTokens.set(scope, token);
      this.generation += 1;
      this.refreshMetrics();
    }
    return this.generation;
  }

  async lookup(
    key: string,
    required: Set<string>,
  ): Promise<AnalysisCacheEntry | undefined> {
    const stored = this.entries.get(key);
    if (!stored) {
      this.metrics.increment('singleColdMiss');
      return undefined;
    }
    if (stored.expiresAt <= Date.now()) {
      this.entries.delete(key);
      this.metrics.increment('expiredMiss');
      await this.closeEntry(stored.entry);
      this.refreshMetrics();
      return undefined;
    }
    if (!this.hasCoverage(stored.coverage, required)) {
      this.metrics.increment('coverageMiss');
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, stored);
    this.metrics.increment('warmHit');
    return stored.entry;
  }

  async getOrCreateBatch(
    key: string,
    required: Set<string>,
    generation: number,
    factory: () => Promise<AnalysisCacheEntry>,
  ): Promise<AnalysisCacheEntry> {
    const warm = await this.lookupForBatch(key, required);
    if (warm) return warm;

    const pending = this.inflight.get(key);
    if (pending) {
      this.metrics.increment('singleFlightWait');
      return pending;
    }

    this.metrics.increment('admittedBuild');
    const build = (async () => {
      const built = await factory();
      if (generation !== this.generation) {
        this.metrics.increment('staleGenerationDiscard');
        await this.closeEntry(built);
        return built;
      }
      this.entries.set(key, {
        entry: built,
        coverage: new Set(built.coverage ?? required),
        expiresAt: Date.now() + this.options.ttlMs,
        generation,
        bytes: built.bytes ?? 0,
      });
      await this.evictOverflow();
      this.refreshMetrics();
      return built;
    })();

    this.inflight.set(key, build);
    this.refreshMetrics();
    try {
      return await build;
    } catch (error: unknown) {
      if (hasErrorCode(error, '57014')) this.metrics.increment('buildTimeout');
      throw error;
    } finally {
      this.inflight.delete(key);
      this.refreshMetrics();
    }
  }

  keys() {
    return [...this.entries.keys()];
  }

  private async lookupForBatch(key: string, required: Set<string>) {
    const stored = this.entries.get(key);
    if (!stored) return undefined;
    if (stored.expiresAt <= Date.now()) {
      this.entries.delete(key);
      this.metrics.increment('expiredMiss');
      await this.closeEntry(stored.entry);
      this.refreshMetrics();
      return undefined;
    }
    if (!this.hasCoverage(stored.coverage, required)) {
      this.metrics.increment('coverageMiss');
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, stored);
    this.metrics.increment('warmHit');
    return stored.entry;
  }

  private hasCoverage(available: Set<string>, required: Set<string>) {
    for (const field of required) {
      if (!available.has(field)) return false;
    }
    return true;
  }

  private async evictOverflow() {
    while (this.entries.size > this.options.maxEntries) {
      const oldestKey = [...this.entries.keys()][0];
      if (!oldestKey) return;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) await this.closeEntry(oldest.entry);
      this.metrics.increment('eviction');
    }
  }

  private async closeEntry(entry: AnalysisCacheEntry) {
    await entry.client.end();
  }

  private refreshMetrics() {
    const bytes = [...this.entries.values()].reduce(
      (sum, entry) => sum + entry.bytes,
      0,
    );
    this.metrics.setState({
      entries: this.entries.size,
      bytes,
      inflightBuilds: this.inflight.size,
      generation: this.generation,
    });
  }
}

function hasErrorCode(error: unknown, code: string): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { code?: unknown }).code === code;
}
