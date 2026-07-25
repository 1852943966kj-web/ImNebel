import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-preview-experience-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('dashboardPreviewLayout.mjs', outdir);

await build({
  entryPoints: ['apps/shared/dashboardPreviewLayout.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardLayoutMode,
  resolveDashboardLayoutThemeId,
  resolveDashboardPreviewBackground,
  resolveDashboardPreviewChrome,
  resolveDashboardPreviewScale,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

function srgbChannel(value) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex) {
  const value = hex.replace('#', '');
  const [red, green, blue] = [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  return 0.2126 * srgbChannel(red) + 0.7152 * srgbChannel(green) + 0.0722 * srgbChannel(blue);
}

test('预览默认按可用宽度展示画布，不再被视口高度压缩出大面积左右留白', () => {
  const scale = resolveDashboardPreviewScale({
    canvasWidth: 1920,
    viewportWidth: 1884,
    horizontalPadding: 24,
  });

  assert.equal(scale, 0.96875);
  assert.ok((1920 * scale) / 1884 > 0.98);
});

test('预览宽度适配在窄视口可继续缩小，且不会把小画布无意义放大', () => {
  assert.equal(resolveDashboardPreviewScale({
    canvasWidth: 1920,
    viewportWidth: 384,
    horizontalPadding: 24,
  }), 0.1875);
  assert.equal(resolveDashboardPreviewScale({
    canvasWidth: 960,
    viewportWidth: 1440,
    horizontalPadding: 24,
  }), 1);
});

test('预览提供高度时必须同时适配宽高，完整显示画布而不是裁掉底部图表', () => {
  const scale = resolveDashboardPreviewScale({
    canvasWidth: 1920,
    canvasHeight: 1080,
    viewportWidth: 1564,
    viewportHeight: 816,
    horizontalPadding: 24,
    verticalPadding: 24,
  });

  assert.equal(scale, 792 / 1080);
  assert.ok(1920 * scale <= 1564 - 24);
  assert.ok(1080 * scale <= 816 - 24);
});

test('浅色看板使用明亮中性的预览壳，深色看板仍保留独立深色能力', () => {
  const light = resolveDashboardPreviewChrome('light');
  const dark = resolveDashboardPreviewChrome('dark');

  assert.ok(relativeLuminance(light.pageBackground) > 0.7);
  assert.ok(relativeLuminance(light.toolbarBackground) > 0.9);
  assert.ok(relativeLuminance(dark.pageBackground) < 0.15);
  assert.notEqual(light.pageBackground, dark.pageBackground);
});

test('预览工作区背景严格继承画布背景，而不是另设深浅底色', () => {
  assert.equal(resolveDashboardPreviewBackground('#f4f7fb', 'light'), '#f4f7fb');
  assert.equal(resolveDashboardPreviewBackground('#071426', 'dark'), '#071426');
  assert.equal(resolveDashboardPreviewBackground('', 'light'), '#eef2f7');
  assert.equal(resolveDashboardPreviewBackground(undefined, 'dark'), '#182230');
});

test('预览布局模式区分大屏和常规业务布局，并兼容旧配置', () => {
  assert.equal(resolveDashboardLayoutMode({ layoutMode: 'commandScreen' }), 'commandScreen');
  assert.equal(resolveDashboardLayoutMode({ layoutMode: 'business' }), 'business');
  assert.equal(resolveDashboardLayoutMode({}), 'commandScreen');
  assert.equal(resolveDashboardLayoutMode({ layoutMode: 'legacy' }), 'commandScreen');
});

test('旧看板配置必须按布局推断原型主题，保证编辑器、预览和用户端不回到默认白卡片', () => {
  assert.equal(resolveDashboardLayoutThemeId({ layoutMode: 'commandScreen', themeId: 'clean-light' }), 'commerce-command-dark');
  assert.equal(resolveDashboardLayoutThemeId({ layoutMode: 'business', themeId: 'platform-operations-light' }), 'business-management-light');
  assert.equal(resolveDashboardLayoutThemeId({ layoutMode: 'commandScreen', themeId: 'business-management-light' }), 'commerce-command-dark');
  assert.equal(resolveDashboardLayoutThemeId({ layoutMode: 'business', themeId: 'commerce-command-dark' }), 'business-management-light');
  assert.equal(resolveDashboardLayoutThemeId({ layoutMode: 'business', themeId: 'modern-business' }), 'modern-business');

  const commandCanvas = normalizeDashboardCanvasStyleForLayout({
    width: 1920,
    height: 1080,
    layoutMode: 'commandScreen',
    themeId: 'clean-light',
    backgroundColor: '#f0f2f5',
    backgroundImage: null,
    grid: 10,
  });
  assert.equal(commandCanvas.themeId, 'commerce-command-dark');
  assert.equal(commandCanvas.backgroundColor, '#f0f2f5',
    'registry 外的 legacy theme 必须保留显式背景色，不能被目标布局默认值覆盖');
  assert.equal(commandCanvas.backgroundImage, null,
    'registry 外的 legacy theme 必须保留显式空背景图，不能恢复目标布局图片');
  assert.equal(commandCanvas.layoutMode, 'commandScreen');

  const commandCanvasWithBusinessTheme = normalizeDashboardCanvasStyleForLayout({
    width: 1920,
    height: 1080,
    layoutMode: 'commandScreen',
    themeId: 'business-management-light',
    backgroundColor: '#eff8fb',
    backgroundImage: null,
    grid: 10,
  });
  assert.equal(commandCanvasWithBusinessTheme.themeId, 'commerce-command-dark');
  assert.equal(commandCanvasWithBusinessTheme.backgroundColor, '#031B31');
  assert.equal(commandCanvasWithBusinessTheme.backgroundImage, '/dashboard-templates/backgrounds/tmall-command-screen.webp');

  const businessCanvas = normalizeDashboardCanvasStyleForLayout({
    width: 1920,
    height: 1080,
    layoutMode: 'business',
    themeId: 'platform-operations-light',
    backgroundColor: '#f2f6fd',
    backgroundImage: null,
    grid: 10,
  });
  assert.equal(businessCanvas.themeId, 'business-management-light');
  assert.equal(businessCanvas.backgroundColor, '#f2f6fd',
    '已知且兼容目标布局的源 theme 必须保留显式背景色');
  assert.equal(businessCanvas.backgroundImage, null,
    '已知且兼容目标布局的源 theme 必须保留显式空背景图');
  assert.equal(businessCanvas.layoutMode, 'business');
});
