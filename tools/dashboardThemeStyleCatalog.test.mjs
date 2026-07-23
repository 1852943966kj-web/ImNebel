import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-dashboard-theme-style-catalog-test');
const outfile = resolve(outdir, 'catalog.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [resolve('apps/shared/dashboardThemeRuntime.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { themesForDashboardLayout } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
const businessThemes = themesForDashboardLayout('business');
assert.deepEqual(businessThemes.map((theme) => theme.id), [
  'business-management-light',
  'business-mist-light',
]);
assert.equal(businessThemes[0].canvas.backgroundImage, null);
assert.equal(
  businessThemes[1].canvas.backgroundImage,
  '/dashboard-templates/backgrounds/business-mist-light.webp',
);
assert.deepEqual(
  themesForDashboardLayout('commandScreen').map((theme) => theme.id),
  ['commerce-command-dark'],
);

const manifest = JSON.parse(await readFile(
  'apps/shared/public/dashboard-templates/asset-manifest.json',
  'utf8',
));
const entries = new Map(manifest.entries.map((entry) => [entry.path, entry]));
assert.deepEqual(
  entries.get('/dashboard-templates/backgrounds/business-mist-light.webp'),
  {
    path: '/dashboard-templates/backgrounds/business-mist-light.webp',
    kind: 'canvas-background',
    width: 1295,
    height: 1214,
    origin: 'original',
    license: 'project-original',
    sha256: entries.get('/dashboard-templates/backgrounds/business-mist-light.webp')?.sha256,
  },
);
assert.match(entries.get('/dashboard-templates/backgrounds/business-mist-light.webp')?.sha256 || '', /^[a-f0-9]{64}$/);
assert.equal(entries.get('/dashboard-templates/backgrounds/tmall-command-screen.webp')?.width, 1672);
assert.equal(entries.get('/dashboard-templates/backgrounds/tmall-command-screen.webp')?.height, 941);
assert.equal(entries.get('/dashboard-templates/backgrounds/tmall-command-screen.webp')?.kind, 'canvas-background');

await rm(outdir, { recursive: true, force: true });
console.log('dashboard theme style catalog tests passed');
