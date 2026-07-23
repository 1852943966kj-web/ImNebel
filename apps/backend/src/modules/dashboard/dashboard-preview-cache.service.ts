import { Injectable } from '@nestjs/common';

export type DashboardPreviewCacheSurface = string;

export type DashboardPreviewCacheRequest = {
  dashboardId: string;
  surface: DashboardPreviewCacheSurface;
  generation: string;
  keyParts: Record<string, unknown>;
};

type DashboardPreviewCacheEntry = {
  scopeKey: string;
  expiresAt: number;
  value: unknown;
};

@Injectable()
export class DashboardPreviewCacheService {
  private readonly ttlMs = 15_000;
  private readonly maxEntries = 128;
  private readonly values = new Map<string, DashboardPreviewCacheEntry>();
  private readonly pending = new Map<string, Promise<unknown>>();
  private readonly generations = new Map<string, string>();

  async getOrCreate<T>(
    request: DashboardPreviewCacheRequest,
    factory: () => Promise<T>,
  ): Promise<T> {
    const scopeKey = this.scopeKey(request.dashboardId, request.surface);
    const generation = String(request.generation || '');
    if (this.generations.get(scopeKey) !== generation) {
      this.generations.set(scopeKey, generation);
      this.clearScope(scopeKey);
    }

    const key = this.cacheKey(scopeKey, request.keyParts);
    const now = Date.now();
    const cached = this.values.get(key);
    if (cached) {
      if (cached.expiresAt > now) {
        this.values.delete(key);
        this.values.set(key, cached);
        return this.withCacheHitEvidence(cached.value) as T;
      }
      this.values.delete(key);
    }

    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;

    const operation = Promise.resolve()
      .then(factory)
      .then((value) => {
        if (
          this.generations.get(scopeKey) === generation &&
          this.pending.get(key) === operation
        ) {
          this.values.set(key, {
            scopeKey,
            expiresAt: Date.now() + this.ttlMs,
            value,
          });
          this.trim();
        }
        return value;
      })
      .finally(() => {
        if (this.pending.get(key) === operation) this.pending.delete(key);
      });
    this.pending.set(key, operation);
    return operation;
  }

  clearDashboard(dashboardId: string) {
    const prefix = String(dashboardId || '').trim() + ':';
    for (const scopeKey of [...this.generations.keys()]) {
      if (scopeKey.startsWith(prefix)) {
        this.generations.delete(scopeKey);
        this.clearScope(scopeKey);
      }
    }
    for (const key of [...this.values.keys()]) {
      if (key.startsWith(prefix)) this.values.delete(key);
    }
    for (const key of [...this.pending.keys()]) {
      if (key.startsWith(prefix)) this.pending.delete(key);
    }
  }

  keys(): string[] {
    const now = Date.now();
    for (const [key, entry] of [...this.values.entries()]) {
      if (entry.expiresAt <= now) this.values.delete(key);
    }
    return [...this.values.keys()];
  }

  private trim() {
    while (this.values.size > this.maxEntries) {
      const oldest = [...this.values.keys()][0];
      if (!oldest) return;
      this.values.delete(oldest);
    }
  }

  private clearScope(scopeKey: string) {
    const prefix = scopeKey + ':';
    for (const [key, entry] of [...this.values.entries()]) {
      if (entry.scopeKey === scopeKey || key.startsWith(prefix))
        this.values.delete(key);
    }
    for (const key of [...this.pending.keys()]) {
      if (key.startsWith(prefix)) this.pending.delete(key);
    }
  }

  private cacheKey(
    scopeKey: string,
    keyParts: Record<string, unknown>,
  ): string {
    return scopeKey + ':' + this.stable(keyParts);
  }

  private scopeKey(
    dashboardId: string,
    surface: DashboardPreviewCacheSurface,
  ): string {
    return (
      String(dashboardId || '').trim() + ':' + String(surface || 'admin').trim()
    );
  }

  private withCacheHitEvidence<T>(value: T): T {
    const cloned = this.clone(value);
    if (!cloned || typeof cloned !== 'object' || Array.isArray(cloned)) return cloned;
    const response = cloned as Record<string, any>;
    if (!Array.isArray(response.components)) return cloned;

    let hitCount = 0;
    response.components = response.components.map((component: unknown) => {
      if (!component || typeof component !== 'object' || Array.isArray(component)) {
        return component;
      }
      hitCount += 1;
      return {
        ...(component as Record<string, unknown>),
        status: 'cacheHit',
        elapsedMs: 0,
      };
    });
    const existingCache = response.cache && typeof response.cache === 'object' && !Array.isArray(response.cache)
      ? response.cache
      : {};
    response.cache = {
      ...existingCache,
      status: 'hit',
      hitCount,
      missCount: 0,
      elapsedMs: 0,
    };
    return cloned;
  }

  private clone<T>(value: T): T {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value)) as T;
  }

  private stable(value: unknown): string {
    if (Array.isArray(value))
      return '[' + value.map((item) => this.stable(item)).join(',') + ']';
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      return (
        '{' +
        Object.keys(record)
          .sort()
          .map((key) => JSON.stringify(key) + ':' + this.stable(record[key]))
          .join(',') +
        '}'
      );
    }
    return JSON.stringify(value) ?? String(value);
  }
}
