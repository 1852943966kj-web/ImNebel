import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-sync-client-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('dashboardSyncClient.mjs', outdir);

await build({
  entryPoints: ['apps/shared/dashboardSyncClient.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { DashboardSyncCoordinator, shouldAcceptComponentResponse } = await import(pathToFileURL(fileURLToPath(outfile)).href);
const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');

assert.match(portalSource, /publishRevision/, 'portal 数据请求必须绑定发布版本');
assert.match(portalSource, /requestCoordinator\.currentComponentsFromResponse\(requestToken,[\s\S]*requestCoordinator\.isCurrentForComponents\(requestToken,\s*componentIds\)/, 'portal 旧响应不得写回 components');

const coordinator = new DashboardSyncCoordinator();
const config1 = coordinator.beginConfig();
const a1 = coordinator.beginComponent('a');
const b1 = coordinator.beginComponent('b');
const a2 = coordinator.beginComponent('a');

assert.equal(coordinator.currentConfig(), config1);
assert.equal(coordinator.acceptComponent('a', a1, config1), false);
assert.equal(coordinator.acceptComponent('b', b1, config1), true);
assert.equal(coordinator.acceptComponent('a', a2, config1), true);

const config2 = coordinator.beginConfig();
assert.notEqual(config2, config1);
assert.equal(coordinator.acceptComponent('b', b1, config1), false);
assert.equal(shouldAcceptComponentResponse({
  currentGeneration: 4,
  responseGeneration: 3,
  responseComponentId: 'chart_sales_trend',
}), false);
assert.equal(shouldAcceptComponentResponse({
  currentGeneration: 4,
  responseGeneration: 4,
  responseComponentId: 'chart_sales_trend',
  expectedComponentId: 'chart_sales_trend',
}), true);
assert.equal(shouldAcceptComponentResponse({
  currentGeneration: 4,
  responseGeneration: 4,
  responseComponentId: 'chart_sales_trend',
  expectedComponentId: 'chart_region_rank',
}), false);

console.log('dashboard sync client tests passed');
