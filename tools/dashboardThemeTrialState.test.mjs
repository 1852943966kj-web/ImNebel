import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createPinia, setActivePinia } from 'pinia';

const outdir = resolve('.tmp-dashboard-theme-trial-state-test');
const outfile = resolve(outdir, 'dashboardEditorStore.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [resolve('apps/admin/src/stores/dashboardEditor.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  alias: {
    '@': resolve('apps/admin/src'),
    '@shared': resolve('apps/shared'),
    '@sanqingqi/schemas': resolve('packages/schemas/src/index.ts'),
  },
  external: ['vue', 'pinia'],
});

const { useDashboardEditorStore } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
setActivePinia(createPinia());
const store = useDashboardEditorStore();
store.loadConfig([], {
  width: 1920,
  height: 1080,
  scale: 1,
  layoutMode: 'business',
  backgroundColor: '#FFFFFF',
  backgroundImage: null,
  grid: 10,
  themeId: 'business-management-light',
  themeVersion: 1,
}, undefined, undefined, { recordSnapshot: false, resetBaseline: false });

const baselineTokens = JSON.parse(JSON.stringify(store.themeSnapshot));
assert.equal(store.canvasStyle.backgroundImage, null);
assert.equal(store.themeId, 'business-management-light');
assert.equal(store.themeSnapshot.id, 'business-management-light');

store.beginThemeTrial();
store.trialTheme('business-mist-light');
assert.equal(store.themeId, 'business-mist-light');
assert.equal(store.themeSnapshot.id, 'business-mist-light');
assert.equal(
  store.canvasStyle.backgroundImage,
  '/dashboard-templates/backgrounds/business-mist-light.webp',
);
store.applyDashboardVisualOverrides({
  component: { border: '#315A72', radius: 4 },
  barRadius: 3,
});
assert.equal(store.themeSnapshot.panel.innerBorder, '#315A72');
assert.equal(store.themeSnapshot.chart.bar.radius, 3);

store.cancelThemeTrial();
assert.equal(store.themeId, 'business-management-light');
assert.equal(store.canvasStyle.backgroundImage, null);
assert.deepEqual(JSON.parse(JSON.stringify(store.themeSnapshot)), baselineTokens);

store.beginThemeTrial();
store.trialTheme('business-mist-light');
store.commitThemeTrial();
store.cancelThemeTrial();
assert.equal(store.themeId, 'business-mist-light', 'committed trial must not be rolled back');

await rm(outdir, { recursive: true, force: true });
console.log('dashboard theme trial state tests passed');
