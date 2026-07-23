import { createHash } from 'node:crypto';
import { DEFAULT_ANALYSIS_CACHE_LIMITS, UpstreamCacheIdentity } from './analysis-cache.types';

export type ChartQueryCacheKeyInput = {
  analysisTableId: string;
  inputNodeId: string;
  chartAssetId?: string;
  queryPlanFingerprint: string;
  filterFingerprint: string;
  sourceRevision: string;
  dataRevision: string;
  permissionRevision: string;
  userScopeFingerprint: string;
};

export function decideBatchAdmission(estimate: { componentCount: number; fieldCount: number; estimatedRows: number; estimatedBytes: number; estimatedBuildMs?: number }, limits = DEFAULT_ANALYSIS_CACHE_LIMITS) {
  if (estimate.componentCount < limits.minComponents) return { admitted: false, reason: 'component-count' } as const;
  if (estimate.fieldCount > limits.maxFields) return { admitted: false, reason: 'field-count' } as const;
  if (estimate.estimatedRows > limits.maxEstimatedRows) return { admitted: false, reason: 'estimated-rows' } as const;
  if (estimate.estimatedBytes > limits.maxEstimatedBytes) return { admitted: false, reason: 'estimated-bytes' } as const;
  if ((estimate.estimatedBuildMs ?? 0) > limits.buildBudgetMs) return { admitted: false, reason: 'build-timeout' } as const;
  return { admitted: true, reason: 'admitted' } as const;
}

export function collectUpstreamCoverage(requests: Array<Record<string, any>>): Set<string> {
  const fields = new Set<string>();
  const add = (value: unknown) => { if (typeof value === 'string' && value) fields.add(value); };
  for (const request of requests) {
    for (const value of request.fields ?? []) add(value);
    for (const entry of request.dimensions ?? []) add(entry.field);
    for (const entry of request.measures ?? []) { add(entry.field); add(entry.numeratorField); add(entry.denominatorField); }
    for (const entry of request.filters ?? []) add(entry.field);
    for (const value of request.cacheFields ?? []) add(value);
    for (const value of request.dedupeFields ?? []) add(value);
  }
  return fields;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, stable((value as Record<string, unknown>)[key])]));
}

export function makeUpstreamCacheKey(identity: UpstreamCacheIdentity): string {
  return createHash('sha256').update(JSON.stringify(stable(identity))).digest('hex');
}

export function buildChartQueryCacheKey(input: ChartQueryCacheKeyInput): string {
  return createHash('sha256').update(JSON.stringify(stable({
    analysisTableId: input.analysisTableId,
    inputNodeId: input.inputNodeId,
    chartAssetId: input.chartAssetId || '',
    queryPlanFingerprint: input.queryPlanFingerprint,
    filterFingerprint: input.filterFingerprint,
    sourceRevision: input.sourceRevision,
    dataRevision: input.dataRevision,
    permissionRevision: input.permissionRevision,
    userScopeFingerprint: input.userScopeFingerprint,
  }))).digest('hex');
}
