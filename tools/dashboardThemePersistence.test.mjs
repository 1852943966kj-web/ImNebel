import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const sources = Object.fromEntries(await Promise.all(Object.entries({
  editor: 'apps/admin/src/stores/dashboardEditor.ts',
  layoutVisualState: 'apps/admin/src/stores/dashboardLayoutVisualState.ts',
  editorView: 'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  publish: 'apps/backend/src/modules/publish/dashboard-publish-bundle.service.ts',
  portalService: 'apps/backend/src/modules/portal/portal.service.ts',
  portal: 'apps/portal/src/views/portal/PortalDashboardView.vue',
}).map(async ([name, path]) => [name, await readFile(path, 'utf8')])));

assert.match(sources.layoutVisualState, /business:\s*'business-management-light'/);
assert.match(sources.layoutVisualState, /commandScreen:\s*'commerce-command-dark'/);
assert.match(sources.editor, /rememberDashboardLayoutVisualState/, 'layout switch must remember the current visual state');
assert.match(sources.editor, /applyDashboardLayoutVisualState/, 'layout switch must restore the saved target visual state');
assert.match(sources.editor, /materializeDashboardLayoutVariant/, 'layout switch must materialize positions without rebuilding semantic definitions');
assert.match(
  sources.editor,
  /function syncThemeSnapshot[\s\S]*canvasStyle\.value\.themeId = selectedTheme\.id[\s\S]*themeId\.value = selectedTheme\.id[\s\S]*themeSnapshot\.value/,
  'layout switch must atomically update canvas, store and theme snapshot truth sources',
);
assert.match(sources.editorView, /canvasStyle:\s*store\.canvasStyle/, 'save payload must persist layout, theme, background and visual overrides together');

assert.match(sources.publish, /dashboardThemeRuntimeFingerprint/, 'publish must fingerprint the complete runtime, not tokens alone');
assert.match(sources.publish, /themeSnapshot:\s*themeRuntimeSnapshot/, 'publish bundle must freeze the complete runtime snapshot');
for (const field of ['layoutMode', 'canvas', 'tokens', 'component', 'fingerprint']) {
  assert.match(sources.publish, new RegExp(field), `published theme runtime must include ${field}`);
}
assert.match(sources.portalService, /bundle\.themeSnapshot/, 'portal service must return the published theme snapshot');
assert.match(sources.portal, /themeSnapshot:\s*dashboard\.value\?\.themeSnapshot/, 'portal runtime must consume the published snapshot');
assert.match(sources.portal, /DashboardCanvasBackground/, 'portal must render the frozen canvas through the shared background layer');
assert.match(sources.portal, /publishedThemeCanvas/, 'portal canvas appearance must prefer a full published runtime snapshot');
const collectOverridesBody = sources.publish.match(/private collectDashboardThemeOverrides[\s\S]*?\n  \}/)?.[0] || '';
assert.doesNotMatch(collectOverridesBody, /snapshot\.components/, 'component overrides must never be promoted to page theme overrides');

const outdir = resolve('.tmp-dashboard-theme-persistence-test');
const outfile = resolve(outdir, 'persistence.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  stdin: {
    resolveDir: resolve('.'),
    sourcefile: 'dashboard-theme-persistence-entry.ts',
    contents: `
      export {
        dashboardThemeRuntimeFingerprint,
        isDashboardThemeRuntimeSnapshot,
        normalizeDashboardCanvasStyleForLayout,
      } from './packages/schemas/src/dashboard-theme.ts';
      export { resolveDashboardThemeRuntime } from './apps/shared/dashboardThemeRuntime.ts';
    `,
  },
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  dashboardThemeRuntimeFingerprint,
  isDashboardThemeRuntimeSnapshot,
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardThemeRuntime,
} = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const business = normalizeDashboardCanvasStyleForLayout({ layoutMode: 'business' });
assert.equal(business.themeId, 'business-management-light');
assert.equal(business.backgroundColor, '#FFFFFF');
assert.equal(business.backgroundImage, null);

const mist = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  backgroundColor: '#F4FBFC',
  backgroundImage: '/dashboard-templates/backgrounds/business-mist-light.webp',
});
assert.equal(mist.themeId, 'business-mist-light');
assert.equal(mist.backgroundImage, '/dashboard-templates/backgrounds/business-mist-light.webp');

const customizedBusiness = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'business',
  themeId: 'business-management-light',
  themeVersion: 7,
  backgroundColor: '#123456',
  backgroundImage: '/custom-business.png',
  backgroundFit: 'contain',
});
assert.equal(customizedBusiness.backgroundColor, '#123456', 'layout normalization must preserve an explicit canvas color');
assert.equal(customizedBusiness.backgroundImage, '/custom-business.png', 'layout normalization must preserve an explicit canvas image');
assert.equal(customizedBusiness.backgroundFit, 'contain', 'layout normalization must preserve an explicit canvas fit');
assert.equal(customizedBusiness.themeVersion, 7, 'layout normalization must preserve an explicit theme version');

const command = normalizeDashboardCanvasStyleForLayout({ layoutMode: 'commandScreen' });
assert.equal(command.themeId, 'commerce-command-dark');
assert.equal(command.backgroundImage, '/dashboard-templates/backgrounds/tmall-command-screen.webp');
const unknownTheme = normalizeDashboardCanvasStyleForLayout({
  layoutMode: 'business',
  themeId: 'unknown-third-party-theme',
});
assert.equal(unknownTheme.themeId, 'business-management-light', 'unknown theme ids must fall back before publish');

const runtime = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  dashboardOverrides: { component: { borderWidth: 3 } },
});
const publishedSnapshot = structuredClone(runtime);
publishedSnapshot.canvas.backgroundColor = '#EAF7FA';
publishedSnapshot.canvas.backgroundImage = '/dashboard-templates/backgrounds/historical-mist.webp';
publishedSnapshot.fingerprint = dashboardThemeRuntimeFingerprint(publishedSnapshot);
assert.equal(isDashboardThemeRuntimeSnapshot(publishedSnapshot), true);
assert.equal(isDashboardThemeRuntimeSnapshot(publishedSnapshot.tokens), false, 'legacy token snapshots must not be mistaken for full runtimes');

const portalRuntime = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  themeSnapshot: publishedSnapshot,
  dashboardOverrides: { component: { borderWidth: 3 } },
});
assert.equal(portalRuntime.canvas.backgroundColor, '#EAF7FA');
assert.equal(portalRuntime.canvas.backgroundImage, '/dashboard-templates/backgrounds/historical-mist.webp');
assert.equal(portalRuntime.component.borderWidth, 3);
assert.equal(portalRuntime.fingerprint, publishedSnapshot.fingerprint);
assert.deepEqual(portalRuntime.tokens, publishedSnapshot.tokens);

const fullLegacyRuntime = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'clean-light',
});
const restoredFullLegacyRuntime = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-management-light',
  themeSnapshot: fullLegacyRuntime,
});
assert.equal(restoredFullLegacyRuntime.id, 'clean-light', 'valid full snapshots must win before legacy-id fallback');
assert.equal(restoredFullLegacyRuntime.fingerprint, fullLegacyRuntime.fingerprint);

const restoredTokenOnlyLegacy = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-management-light',
  themeSnapshot: fullLegacyRuntime.tokens,
});
assert.equal(restoredTokenOnlyLegacy.id, 'business-management-light', 'legacy token-only snapshots should follow layout compatibility rules');

await rm(outdir, { recursive: true, force: true });
console.log('dashboard theme persistence tests passed');
