import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-dashboard-component-semantics-test');
const outfile = resolve(outdir, 'dashboardComponentSemantics.mjs');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/shared/dashboardComponentSemantics.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const { resolveDashboardChartType } = await import(
    `${pathToFileURL(outfile).href}?v=${Date.now()}`
  );

  assert.equal(resolveDashboardChartType({
    innerType: 'chart',
    viewConfig: { chartSpec: { chartType: 'table' } },
  }), 'table', 'canonical chartSpec must work without a legacy chartType');

  assert.equal(resolveDashboardChartType({
    innerType: 'chart',
    viewConfig: { chartType: 'table' },
  }), 'table', 'legacy chartType must remain a supported fallback');

  assert.equal(resolveDashboardChartType({
    innerType: 'chart',
    viewConfig: { chartSpec: { chartType: 'table' }, chartType: 'bar' },
  }), 'table', 'canonical chartSpec must win over conflicting legacy chartType');

  assert.equal(resolveDashboardChartType({
    innerType: 'chart',
    viewConfig: {
      chartSpecSnapshot: { chartType: 'combo' },
      chartSpec: { chartType: 'line' },
      chartType: 'bar',
    },
  }), 'combo', 'published chartSpecSnapshot must win over mutable and legacy definitions');

  assert.equal(resolveDashboardChartType({ innerType: 'metricCard' }), 'metricCard');
  assert.equal(resolveDashboardChartType({ innerType: 'chart' }), 'bar');
  console.log('dashboard component semantics tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
