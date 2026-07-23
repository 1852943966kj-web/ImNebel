import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-dashboard-theme-runtime-test');
const outfile = resolve(outdir, 'dashboardThemeRuntime.mjs');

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

const {
  resolveDashboardComponentSurface,
  resolveDashboardThemeRuntime,
  themesForDashboardLayout,
} = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const businessDefault = resolveDashboardThemeRuntime({ layoutMode: 'business' });
assert.equal(businessDefault.id, 'business-management-light');
assert.equal(businessDefault.layoutMode, 'business');
assert.equal(businessDefault.mode, 'light');
assert.equal(businessDefault.canvas.backgroundColor, '#FFFFFF');
assert.equal(businessDefault.canvas.backgroundImage, null);
assert.equal(businessDefault.tokens.canvas.background, '#FFFFFF');
assert.equal(businessDefault.tokens.surface.plot, 'transparent');

const businessMist = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
});
assert.equal(businessMist.id, 'business-mist-light');
assert.equal(
  businessMist.canvas.backgroundImage,
  '/dashboard-templates/backgrounds/business-mist-light.webp',
);
assert.notDeepEqual(businessMist.tokens.chart.palette, businessDefault.tokens.chart.palette);
assert.notEqual(businessMist.tokens.chart.axis, businessDefault.tokens.chart.axis);
assert.notEqual(businessMist.fingerprint, businessDefault.fingerprint);

const incompatibleTheme = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'commerce-command-dark',
});
assert.equal(incompatibleTheme.id, 'business-management-light');
assert.equal(incompatibleTheme.canvas.backgroundImage, null);

const commandDefault = resolveDashboardThemeRuntime({ layoutMode: 'commandScreen' });
assert.equal(commandDefault.id, 'commerce-command-dark');
assert.equal(commandDefault.layoutMode, 'commandScreen');
assert.equal(commandDefault.mode, 'dark');
assert.equal(
  commandDefault.canvas.backgroundImage,
  '/dashboard-templates/backgrounds/tmall-command-screen.webp',
);

assert.deepEqual(
  themesForDashboardLayout('business').map((theme) => theme.id),
  ['business-management-light', 'business-mist-light'],
);
assert.deepEqual(
  themesForDashboardLayout('commandScreen').map((theme) => theme.id),
  ['commerce-command-dark'],
);

const repeatedBusinessMist = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
});
assert.equal(repeatedBusinessMist.fingerprint, businessMist.fingerprint);
assert.deepEqual(repeatedBusinessMist, businessMist);

const publishedMistSnapshot = structuredClone(businessMist.tokens);
publishedMistSnapshot.chart.axis = '#315A72';
const publishedMist = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  themeSnapshot: publishedMistSnapshot,
});
assert.equal(publishedMist.tokens.chart.axis, '#315A72');
assert.notEqual(publishedMist.fingerprint, businessMist.fingerprint);

const wrongThemeSnapshot = structuredClone(commandDefault.tokens);
wrongThemeSnapshot.chart.axis = '#FF00FF';
const mistWithWrongSnapshot = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-mist-light',
  themeSnapshot: wrongThemeSnapshot,
});
assert.equal(mistWithWrongSnapshot.tokens.chart.axis, businessMist.tokens.chart.axis);
assert.notEqual(mistWithWrongSnapshot.tokens.chart.axis, '#FF00FF');

const componentOverride = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-management-light',
  dashboardOverrides: {
    component: { background: '#F8FAFC' },
  },
});
assert.equal(componentOverride.tokens.surface.component, '#F8FAFC');
assert.notEqual(componentOverride.fingerprint, businessDefault.fingerprint);

const componentChromeOverride = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  themeId: 'business-management-light',
  dashboardOverrides: {
    component: {
      border: '#315A72',
      borderWidth: 3,
      radius: 4,
      shadow: 'none',
    },
  },
});
assert.equal(componentChromeOverride.tokens.panel.innerBorder, '#315A72');
assert.equal(componentChromeOverride.tokens.panel.radius, 4);
assert.equal(componentChromeOverride.tokens.panel.shadow, 'none');
assert.equal(componentChromeOverride.component.border, '#315A72');
assert.equal(componentChromeOverride.component.borderWidth, 3);
assert.equal(componentChromeOverride.component.radius, 4);
assert.equal(componentChromeOverride.component.shadow, 'none');
assert.notEqual(componentChromeOverride.fingerprint, businessDefault.fingerprint);

const normalizedBorderWidthOverride = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  dashboardOverrides: { component: { borderWidth: 99 } },
});
assert.equal(normalizedBorderWidthOverride.component.borderWidth, 8);
const normalizedNegativeBorderWidthOverride = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  dashboardOverrides: { component: { borderWidth: -3 } },
});
assert.equal(normalizedNegativeBorderWidthOverride.component.borderWidth, 0);

const transparentBusinessChart = resolveDashboardComponentSurface({
  componentKind: 'chart',
  themeRuntime: businessDefault,
});
assert.deepEqual(transparentBusinessChart, {
  backgroundColor: 'transparent',
  border: '0px solid transparent',
  boxShadow: 'none',
});

for (const componentKind of ['metricCard', 'filter', 'table']) {
  const surface = resolveDashboardComponentSurface({
    componentKind,
    themeRuntime: businessDefault,
  });
  assert.notEqual(surface.backgroundColor, 'transparent', `${componentKind} 必须保留主题表面`);
}

const explicitBusinessChartRuntime = resolveDashboardThemeRuntime({
  layoutMode: 'business',
  dashboardOverrides: {
    component: {
      background: 'rgba(255, 255, 255, 0.72)',
      border: '#D7E2F0',
      borderWidth: 1,
      shadow: '0 8px 24px rgba(30, 52, 85, 0.08)',
    },
  },
});
const explicitBusinessChart = resolveDashboardComponentSurface({
  componentKind: 'chart',
  themeRuntime: explicitBusinessChartRuntime,
  borderStyle: 'dashed',
  dashboardVisualOverrides: {
    component: {
      background: 'rgba(255, 255, 255, 0.72)',
      border: '#D7E2F0',
      borderWidth: 1,
      shadow: '0 8px 24px rgba(30, 52, 85, 0.08)',
    },
  },
});
assert.deepEqual(explicitBusinessChart, {
  backgroundColor: 'transparent',
  border: '0px solid transparent',
  boxShadow: 'none',
});

const commandScreenChart = resolveDashboardComponentSurface({
  componentKind: 'chart',
  themeRuntime: commandDefault,
});
assert.notEqual(commandScreenChart.backgroundColor, 'transparent');

console.log('dashboard theme runtime tests passed');
