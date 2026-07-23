import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreviewBody,
  evaluateAcceptance,
  parseComponentIds,
  summarizeRuntimeCounters,
  summarizeDurations,
} from './benchmark-dashboard-query-cache.mjs';

test('summarizes component refresh, stale discard and warm cache counters', () => {
  assert.deepEqual(summarizeRuntimeCounters({
    componentIds: ['chart_a', 'chart_b'],
    samples: 3,
    before: { warmHit: 4, staleGenerationDiscard: 1 },
    after: { warmHit: 9, staleGenerationDiscard: 3 },
  }), {
    affectedComponents: 2,
    componentRefreshes: 6,
    warmCacheHits: 5,
    staleDiscarded: 2,
  });
});

test('acceptance enforces p95, speedup, hit and materialization limits', () => {
  assert.deepEqual(evaluateAcceptance({
    coldP95Ms: 1200,
    warmP95Ms: 250,
    warmSingleHits: 9,
    warmSingleRequests: 10,
    warmSingleMaterializations: 0,
    coldSingleMaterializations: 0,
    concurrentMaterializations: 1,
    crossPermissionHits: 0,
  }), { ok: true, failures: [] });
});

test('acceptance reports every failed dashboard cache SLO', () => {
  const result = evaluateAcceptance({
    coldP95Ms: 1700,
    warmP95Ms: 900,
    warmSingleHits: 7,
    warmSingleRequests: 10,
    warmSingleMaterializations: 1,
    coldSingleMaterializations: 1,
    concurrentMaterializations: 2,
    crossPermissionHits: 1,
  });

  assert.equal(result.ok, false);
  assert.deepEqual(result.failures, [
    'cold p95 1700ms exceeds 1500ms',
    'warm p95 900ms exceeds 300ms',
    'warm p95 900ms is not at least 50% faster than cold p95 1700ms',
    'warm single hit rate 70.00% is below 90%',
    'warm single materializations 1 exceeds 0',
    'cold single materializations 1 exceeds 0',
    '20-concurrent materializations 2 exceeds 1',
    'cross-permission hits 1 exceeds 0',
  ]);
});

test('summarizes durations with deterministic p50/p95/p99', () => {
  const summary = summarizeDurations([50, 10, 20, 30, 40]);

  assert.deepEqual(summary, {
    count: 5,
    minMs: 10,
    maxMs: 50,
    p50Ms: 30,
    p95Ms: 50,
    p99Ms: 50,
  });
});

test('requires exactly benchmark-ready component identifiers', () => {
  assert.deepEqual(parseComponentIds('a,b,c,d,e,f,g,h,i,j'), ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
  assert.throws(
    () => parseComponentIds('a,b,c'),
    /BI_BENCH_COMPONENT_IDS must contain at least 10 component ids/,
  );
});

test('warm single preview bodies vary interaction filters to bypass preview-cache-only hits', () => {
  assert.deepEqual(buildPreviewBody('warm-single-preview', ['component_a'], 7), {
    componentIds: ['component_a'],
    interactionFilters: {
      component_a: [{ field: 'benchmark_linkage', operator: 'eq', value: 'sample-7' }],
    },
  });
});

test('cold full preview bodies also vary interaction filters across samples', () => {
  assert.deepEqual(buildPreviewBody('cold-full-preview', ['a', 'b'], 3), {
    componentIds: ['a', 'b'],
    interactionFilters: {
      a: [{ field: 'benchmark_linkage', operator: 'eq', value: 'sample-3' }],
    },
  });
});

test('preview bodies can use a benchmark-provided real linkage field', () => {
  assert.deepEqual(buildPreviewBody('warm-single-preview', ['component_a'], 2, { linkageField: 'region_name' }), {
    componentIds: ['component_a'],
    interactionFilters: {
      component_a: [{ field: 'region_name', operator: 'eq', value: 'sample-2' }],
    },
  });
});
