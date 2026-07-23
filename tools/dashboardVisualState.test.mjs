import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-visual-state-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('dashboardVisualState.mjs', outdir);
await build({ entryPoints: ['apps/shared/dashboardVisualState.ts'], outfile: fileURLToPath(outfile), bundle: true, platform: 'node', format: 'esm' });
const { resolveDashboardComponentRenderState } = await import(pathToFileURL(fileURLToPath(outfile)).href);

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
console.log('dashboard visual state tests passed');
