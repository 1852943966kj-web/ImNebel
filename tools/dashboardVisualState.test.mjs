import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-visual-state-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('dashboardVisualState.mjs', outdir);
await build({ entryPoints: ['apps/shared/dashboardVisualState.ts'], outfile: fileURLToPath(outfile), bundle: true, platform: 'node', format: 'esm' });
const {
  resolveDashboardComponentRenderState,
  resolveRuntimeChartComponentRenderState,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.deepEqual(resolveDashboardComponentRenderState({ configured: false }), { phase: 'idle', content: 'unconfigured', freshness: 'fresh' });
assert.equal(resolveDashboardComponentRenderState({ configured: true, pending: true }).phase, 'loading');
assert.equal(resolveDashboardComponentRenderState({ configured: true, rows: [] }).content, 'empty');
assert.equal(resolveDashboardComponentRenderState({ configured: true, rows: [{ value: 0 }] }).content, 'data');
assert.deepEqual(resolveDashboardComponentRenderState({
  configured: true, refreshing: true, rows: [{ value: 12 }],
  error: { kind: 'query', code: 'QUERY_FAILED', message: '查询失败', retryable: true },
}), {
  phase: 'error', content: 'data', freshness: 'stale',
  issue: { kind: 'query', code: 'QUERY_FAILED', message: '查询失败', retryable: true },
});
assert.equal(resolveDashboardComponentRenderState({ configured: true, rows: [{ value: 12 }], invalidDefinition: true }).issue.kind, 'invalidDefinition');
assert.equal(resolveDashboardComponentRenderState({ configured: true, runtimeState: 'loading' }).phase, 'loading');
assert.equal(resolveDashboardComponentRenderState({ configured: true, runtimeState: 'empty' }).content, 'empty');
assert.equal(resolveDashboardComponentRenderState({ configured: true, runtimeState: 'invalid-config' }).issue.kind, 'invalidDefinition');
assert.equal(resolveDashboardComponentRenderState({ configured: true, runtimeState: 'query-error' }).issue.kind, 'query');
assert.equal(resolveDashboardComponentRenderState({ configured: true, runtimeState: 'stale-data', rows: [{ value: 12 }] }).freshness, 'stale');
assert.deepEqual(
  resolveDashboardComponentRenderState({
    configured: true,
    runtimeState: 'loading',
    rows: [{ value: 12 }],
    hasLastSuccess: true,
  }),
  { phase: 'loading', content: 'empty', freshness: 'fresh' },
  'runtime loading 必须阻断残留数据内容',
);
assert.deepEqual(
  resolveDashboardComponentRenderState({
    configured: true,
    runtimeState: 'query-error',
    rows: [{ value: 12 }],
    hasLastSuccess: true,
  }),
  {
    phase: 'error',
    content: 'empty',
    freshness: 'stale',
    issue: { kind: 'query', code: 'CHART_QUERY_FAILED', message: '图表数据加载失败', retryable: true },
  },
  'runtime query-error 必须阻断残留数据内容',
);
assert.deepEqual(
  resolveDashboardComponentRenderState({
    configured: true,
    runtimeState: 'invalid-config',
    rows: [{ value: 12 }],
    hasLastSuccess: true,
  }),
  {
    phase: 'error',
    content: 'empty',
    freshness: 'stale',
    issue: { kind: 'invalidDefinition', code: 'INVALID_DEFINITION', message: '图表定义已失效', retryable: false },
  },
  'runtime invalid-config 必须阻断残留数据内容',
);

const explicitDataState = { phase: 'ready', content: 'data', freshness: 'refreshing' };
assert.deepEqual(
  resolveRuntimeChartComponentRenderState({
    isTableChart: true,
    rows: [{ value: 12 }],
    hasChartData: false,
    runtimeState: 'loading',
    renderState: explicitDataState,
  }),
  { phase: 'loading', content: 'empty', freshness: 'fresh' },
  '显式 data renderState 也必须服从 runtime loading',
);
const explicitQueryIssue = {
  kind: 'query',
  code: 'CUSTOM_QUERY_FAILED',
  message: '保留调用方错误详情',
  retryable: false,
};
assert.deepEqual(
  resolveRuntimeChartComponentRenderState({
    isTableChart: false,
    rows: [{ value: 12 }],
    hasChartData: false,
    runtimeState: 'query-error',
    renderState: {
      phase: 'error',
      content: 'data',
      freshness: 'stale',
      issue: explicitQueryIssue,
    },
  }),
  { phase: 'error', content: 'empty', freshness: 'stale', issue: explicitQueryIssue },
  '显式 query issue 应保留详情但不得泄漏旧内容',
);
console.log('dashboard visual state tests passed');
