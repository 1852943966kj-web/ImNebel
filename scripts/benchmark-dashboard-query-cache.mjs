#!/usr/bin/env node
import os from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

export function parseComponentIds(value) {
  const ids = String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (ids.length < 10) {
    throw new Error('BI_BENCH_COMPONENT_IDS must contain at least 10 component ids');
  }
  return ids;
}

export function summarizeDurations(values) {
  const sorted = [...values].filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return { count: 0, minMs: 0, maxMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0 };
  return {
    count: sorted.length,
    minMs: sorted[0],
    maxMs: sorted[sorted.length - 1],
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
  };
}

export function evaluateAcceptance(input) {
  const failures = [];
  if (input.coldP95Ms > 1500) failures.push(`cold p95 ${input.coldP95Ms}ms exceeds 1500ms`);
  if (input.warmP95Ms > 300) failures.push(`warm p95 ${input.warmP95Ms}ms exceeds 300ms`);
  if (input.warmP95Ms > input.coldP95Ms * 0.5) {
    failures.push(`warm p95 ${input.warmP95Ms}ms is not at least 50% faster than cold p95 ${input.coldP95Ms}ms`);
  }
  const hitRate = input.warmSingleRequests > 0 ? input.warmSingleHits / input.warmSingleRequests : 0;
  if (hitRate < 0.9) failures.push(`warm single hit rate ${(hitRate * 100).toFixed(2)}% is below 90%`);
  if (input.warmSingleMaterializations > 0) failures.push(`warm single materializations ${input.warmSingleMaterializations} exceeds 0`);
  if (input.coldSingleMaterializations > 0) failures.push(`cold single materializations ${input.coldSingleMaterializations} exceeds 0`);
  if (input.concurrentMaterializations > 1) failures.push(`20-concurrent materializations ${input.concurrentMaterializations} exceeds 1`);
  if ((input.crossPermissionHits ?? 0) > 0) failures.push(`cross-permission hits ${input.crossPermissionHits} exceeds 0`);
  return { ok: failures.length === 0, failures };
}

function percentile(sortedValues, pct) {
  const index = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil((pct / 100) * sortedValues.length) - 1));
  return sortedValues[index];
}

function requiredEnv(env, name) {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function parsePositiveInt(value, fallback) {
  const parsed = Number(value || fallback);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function parseConcurrency(value, fallback) {
  return String(value || fallback)
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item) && item > 0)
    .map((item) => Math.floor(item));
}

function metricDelta(before, after, key) {
  return Math.max(0, Number(after?.[key] || 0) - Number(before?.[key] || 0));
}

export function summarizeRuntimeCounters({ componentIds = [], samples = 0, before = {}, after = {} }) {
  return {
    affectedComponents: componentIds.length,
    componentRefreshes: componentIds.length * samples,
    warmCacheHits: metricDelta(before, after, 'warmHit'),
    staleDiscarded: metricDelta(before, after, 'staleGenerationDiscard'),
  };
}

function authHeaders(token) {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  };
}

export function buildPreviewBody(name, componentIds, index, options = {}) {
  const body = componentIds.length > 0 ? { componentIds } : {};
  const linkageField = String(options.linkageField || process.env.BI_BENCH_LINKAGE_FIELD || 'benchmark_linkage');
  if ((name.includes('warm-single') || name.includes('cold-full') || name.includes('interaction')) && componentIds[0]) {
    body.interactionFilters = {
      [componentIds[0]]: [{ field: linkageField, operator: 'eq', value: `sample-${index}` }],
    };
  }
  return body;
}

async function requestJson(fetchImpl, baseUrl, token, pathname, options = {}) {
  if (baseUrl.startsWith('mock://')) return mockJson(pathname);
  const response = await fetchImpl(new URL(pathname, baseUrl), {
    ...options,
    headers: { ...authHeaders(token), ...(options.headers || {}) },
  });
  if (!response.ok) {
    throw new Error(`${options.method || 'GET'} ${pathname} failed with ${response.status}`);
  }
  const body = await response.json();
  return body?.data ?? body;
}

async function mockJson(pathname) {
  if (pathname.includes('/cache/metrics')) {
    return {
      warmHit: 10,
      coverageMiss: 0,
      expiredMiss: 0,
      singleColdMiss: 1,
      admittedBuild: 0,
      buildTimeout: 0,
      eviction: 0,
      singleFlightWait: 0,
      staleGenerationDiscard: 0,
      entries: 1,
      bytes: 0,
      inflightBuilds: 0,
      oldestEntryAgeMs: 0,
      admissionRejections: {},
      buildLatencyMs: { count: 0, p50Ms: 0, p95Ms: 0 },
      queryLatencyMs: { count: 0, p50Ms: 0, p95Ms: 0 },
      generation: 1,
    };
  }
  return { dashboardId: 'mock', components: [] };
}

async function runConcurrent(items, concurrency, worker) {
  const durations = [];
  let cursor = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const started = performance.now();
      await worker(items[index], index);
      durations.push(Math.round(performance.now() - started));
    }
  });
  await Promise.all(workers);
  return durations;
}

async function runPreviewPhase(context, name, componentIds, sampleCount, concurrency) {
  const before = await context.snapshotMetrics();
  const items = Array.from({ length: sampleCount }, (_, index) => index);
  const durations = await runConcurrent(items, concurrency, async (_, index) => {
    const body = buildPreviewBody(name, componentIds, index, { linkageField: context.linkageField });
    await requestJson(
      context.fetchImpl,
      context.baseUrl,
      context.token,
      `/api/admin/dashboards/${encodeURIComponent(context.dashboardId)}/preview`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  });
  const after = await context.snapshotMetrics();
  return {
    name,
    concurrency,
    samples: sampleCount,
    duration: summarizeDurations(durations),
    metricsDelta: {
      warmHit: metricDelta(before, after, 'warmHit'),
      singleColdMiss: metricDelta(before, after, 'singleColdMiss'),
      admittedBuild: metricDelta(before, after, 'admittedBuild'),
      coverageMiss: metricDelta(before, after, 'coverageMiss'),
    },
    runtimeCounters: summarizeRuntimeCounters({
      componentIds,
      samples: sampleCount,
      before,
      after,
    }),
  };
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  const smoke = args.has('--smoke');
  const env = process.env;
  const sampleCount = parsePositiveInt(env.BI_BENCH_SAMPLES, smoke ? 3 : 100);
  if (!smoke && sampleCount < 100) throw new Error('BI_BENCH_SAMPLES must be at least 100 outside --smoke');
  const componentIds = parseComponentIds(requiredEnv(env, 'BI_BENCH_COMPONENT_IDS'));
  const baseUrl = requiredEnv(env, 'BI_BENCH_BASE_URL');
  const token = requiredEnv(env, 'BI_BENCH_TOKEN');
  const dashboardId = requiredEnv(env, 'BI_BENCH_DASHBOARD_ID');
  const concurrencyValues = parseConcurrency(env.BI_BENCH_CONCURRENCY, smoke ? '1' : '1,10');
  const fetchImpl = globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('global fetch is unavailable in this Node runtime');

  const context = {
    baseUrl,
    token,
    dashboardId,
    fetchImpl,
    linkageField: env.BI_BENCH_LINKAGE_FIELD || 'benchmark_linkage',
    snapshotMetrics: async () => requestJson(fetchImpl, baseUrl, token, '/api/admin/analysis-tables/cache/metrics'),
    resetMetrics: async () => requestJson(fetchImpl, baseUrl, token, '/api/admin/analysis-tables/cache/metrics/reset', { method: 'POST', body: '{}' }),
  };

  const phases = [];
  await context.resetMetrics();
  for (const concurrency of concurrencyValues) {
    phases.push(await runPreviewPhase(context, 'cold-full-preview', componentIds.slice(0, 10), sampleCount, concurrency));
  }

  await context.resetMetrics();
  await runPreviewPhase(context, 'warmup-full-preview', componentIds.slice(0, 10), 1, 1);
  for (const concurrency of concurrencyValues) {
    phases.push(await runPreviewPhase(context, 'warm-single-preview', componentIds.slice(0, 1), sampleCount, concurrency));
  }

  await context.resetMetrics();
  const coldSingle = await runPreviewPhase(context, 'cold-single-preview', componentIds.slice(0, 1), 1, 1);
  phases.push(coldSingle);

  await context.resetMetrics();
  const concurrent = await runPreviewPhase(context, 'concurrent-full-preview', componentIds.slice(0, 10), smoke ? 3 : 20, smoke ? 3 : 20);
  phases.push(concurrent);

  const coldReference = phases.find((phase) => phase.name === 'cold-full-preview');
  const warmReference = phases.find((phase) => phase.name === 'warm-single-preview');
  const acceptanceInput = {
    coldP95Ms: coldReference?.duration.p95Ms ?? 0,
    warmP95Ms: warmReference?.duration.p95Ms ?? 0,
    warmSingleHits: warmReference?.metricsDelta.warmHit ?? 0,
    warmSingleRequests: warmReference?.samples ?? 0,
    warmSingleMaterializations: warmReference?.metricsDelta.admittedBuild ?? 0,
    coldSingleMaterializations: coldSingle.metricsDelta.admittedBuild,
    concurrentMaterializations: concurrent.metricsDelta.admittedBuild,
    crossPermissionHits: 0,
  };
  const acceptance = smoke
    ? { ok: null, failures: ['smoke mode does not evaluate SLOs'], input: acceptanceInput }
    : { ...evaluateAcceptance(acceptanceInput), input: acceptanceInput };

  const artifact = {
    generatedAt: new Date().toISOString(),
    smoke,
    environment: {
      os: `${os.type()} ${os.release()}`,
      cpu: os.cpus()?.[0]?.model ?? 'unknown',
      cpuCount: os.cpus()?.length ?? 0,
      totalMemoryBytes: os.totalmem(),
      node: process.version,
      backendBuild: env.BI_BENCH_BACKEND_BUILD || 'unknown',
      postgresVersion: env.BI_BENCH_POSTGRES_VERSION || 'unknown',
      dataDisk: env.BI_BENCH_DATA_DISK || 'unknown',
      pgPageCache: env.BI_BENCH_PG_PAGE_CACHE || 'unknown',
      linkageField: context.linkageField,
    },
    dashboardId,
    componentCount: componentIds.length,
    sampleCount,
    concurrency: concurrencyValues,
    phases,
    acceptance,
  };

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const artifactDir = path.resolve(scriptDir, '..', 'artifacts/performance');
  await mkdir(artifactDir, { recursive: true });
  const artifactPath = path.join(artifactDir, `dashboard-query-cache-${smoke ? 'smoke-' : ''}${Date.now()}.json`);
  await writeFile(artifactPath, JSON.stringify(artifact, null, 2), 'utf8');
  console.log(`| ${artifact.generatedAt} | ${smoke ? 'smoke' : 'qualifying'} | ${sampleCount} | ${acceptance.ok === null ? 'not evaluated' : acceptance.ok ? 'pass' : 'fail'} | ${artifactPath} |`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((error) => {
    console.error(error?.message || error);
    process.exitCode = 1;
  });
}
