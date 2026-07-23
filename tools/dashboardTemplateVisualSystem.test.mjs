import assert from 'node:assert/strict';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-template-visual-system-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const sharedOutfile = new URL('dashboardThemes.mjs', outdir);
const canonicalOutfile = new URL('dashboard-theme.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardThemes.ts'],
  outfile: fileURLToPath(sharedOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});
await build({
  entryPoints: ['packages/schemas/src/dashboard-theme.ts'],
  outfile: fileURLToPath(canonicalOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const themes = await import(pathToFileURL(fileURLToPath(sharedOutfile)).href);
const canonical = await import(pathToFileURL(fileURLToPath(canonicalOutfile)).href);
const adminSource = await readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8');
const backendSource = await readFile('apps/backend/src/modules/dashboard/dashboard.service.ts', 'utf8');
const filterSource = await readFile('apps/admin/src/editor-components/filter/Component.vue', 'utf8');
const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const themePreviewSource = await readFile('apps/admin/src/views/dashboard-center/DashboardThemePreview.vue', 'utf8');
const marketCardSource = await readFile('apps/admin/src/views/dashboard-center/template-market/DashboardTemplateCard.vue', 'utf8');
const marketPreviewSource = await readFile('apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue', 'utf8');

assert.equal(canonical.DEFAULT_NEW_DASHBOARD_THEME_ID, 'platform-operations-light');
assert.equal(themes.getDashboardTheme(undefined).id, 'clean-light');

assert.match(adminSource, /DEFAULT_NEW_DASHBOARD_THEME_ID/);
assert.match(
  adminSource,
  /const DEFAULT_CANVAS[\s\S]*?themeId:\s*DEFAULT_NEW_DASHBOARD_THEME_ID/,
  'Admin 新画布必须使用统一默认主题常量',
);
assert.match(
  adminSource,
  /const themeId\s*=\s*ref<string>\(DEFAULT_NEW_DASHBOARD_THEME_ID\)/,
  '主题状态必须允许加载目录中的任意主题 ID，而不是收窄为默认主题字面量',
);
assert.match(
  adminSource,
  /function resetEditor\([\s\S]*?themeId\.value\s*=\s*DEFAULT_NEW_DASHBOARD_THEME_ID/,
  'Admin 重置编辑器必须恢复新画布默认主题',
);

assert.match(backendSource, /DEFAULT_NEW_DASHBOARD_THEME_ID/);
assert.match(
  backendSource,
  /getDefaultConfig\(\)[\s\S]*?canvasStyle:[\s\S]*?themeId:\s*DEFAULT_NEW_DASHBOARD_THEME_ID/,
  'Backend 初始版本必须使用统一默认主题常量',
);

const switched = themes.applyDashboardTheme({
  canvasStyle: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: '/dashboard-templates/backgrounds/commerce-command-dark.webp',
    backgroundOverlay: 'rgba(2, 14, 25, 0.42)',
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundImageHeight: 1080,
  },
  components: [],
}, 'platform-operations-light');

assert.equal(switched.canvasStyle.backgroundImage, null);
assert.equal(switched.canvasStyle.backgroundOverlay, null);
assert.equal(switched.canvasStyle.backgroundFit, 'cover');
assert.equal(switched.canvasStyle.backgroundPosition, 'center');
assert.equal(switched.canvasStyle.backgroundImageHeight, undefined);

assert.match(filterSource, /renderTokens\.value\.mode/);
assert.match(portalSource, /dashboardTheme\.value\.mode/);
for (const [name, source] of [
  ['theme preview', themePreviewSource],
  ['market card', marketCardSource],
  ['market preview', marketPreviewSource],
]) {
  assert.doesNotMatch(source, /letter-spacing:\s*-(?:\d|\.)/, `${name} must not use negative letter spacing`);
}

console.log('dashboard template visual system tests passed');
