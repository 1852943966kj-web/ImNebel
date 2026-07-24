import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createPinia, setActivePinia } from 'pinia';

const outdir = resolve('.tmp-dashboard-layout-theme-state-test');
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

function createBusinessStore(components = [], style = {}) {
  setActivePinia(createPinia());
  const store = useDashboardEditorStore();
  store.loadConfig(components, {
    width: 1920,
    height: 1080,
    scale: 1,
    layoutMode: 'business',
    backgroundColor: '#F4FBFC',
    backgroundImage: '/dashboard-templates/backgrounds/business-mist-light.webp',
    backgroundFit: 'cover',
    backgroundPosition: 'center center',
    backgroundImageHeight: null,
    backgroundOverlay: 'rgba(255,255,255,0.08)',
    grid: 10,
    themeId: 'business-mist-light',
    themeVersion: 1,
    dashboardVisualOverrides: { component: { borderWidth: 3 } },
    ...style,
  }, undefined, undefined, { recordSnapshot: false, resetBaseline: false });
  return store;
}

function createChartComponent() {
  return {
    id: 'chart-1',
    componentCode: 'chart-1',
    innerType: 'chart',
    pageId: 'page_1',
    x: 0,
    y: 0,
    sizeX: 24,
    sizeY: 12,
    style: {
      width: 480,
      height: 240,
      backgroundColor: '#ffffff',
      borderColor: '#e5edf6',
      borderWidth: 1,
      borderStyle: 'solid',
      borderRadius: 8,
    },
    attr: { isShow: true, isLock: false },
    commonBackground: { backgroundColor: '#ffffff', borderRadius: 8 },
    viewConfig: {
      title: '销售额',
      chartType: 'bar',
      analysisTableId: 'analysis-1',
      sourceRef: { kind: 'analysisChart', analysisTableId: 'analysis-1', chartAssetId: 'asset-1' },
      queryPlanSnapshot: { fingerprint: 'asset-1', dimensions: [], measures: [], filters: [], requiredFields: [] },
      dashboardVisualOverrides: { themeRole: 'panel' },
      barRadius: 1,
    },
  };
}

const regressionFailures = [];
function verifyRegression(name, verify) {
  try {
    verify();
  } catch (error) {
    regressionFailures.push(new Error(name, { cause: error }));
  }
}

const store = createBusinessStore();
assert.equal(store.canvasStyle.layoutVisualStates?.business?.themeId, 'business-mist-light', '旧配置载入时必须初始化当前布局状态');
store.recordSnapshot();

store.setLayoutMode('commandScreen');
assert.equal(store.themeId, 'commerce-command-dark');
store.applyDashboardVisualOverrides({ component: { borderWidth: 2 } });

store.setLayoutMode('business');
assert.equal(store.themeId, 'business-mist-light');
assert.equal(store.canvasStyle.backgroundImage, '/dashboard-templates/backgrounds/business-mist-light.webp');
assert.equal(store.canvasStyle.dashboardVisualOverrides?.component?.borderWidth, 3);
store.undo();
assert.equal(store.canvasStyle.layoutMode, 'commandScreen');
assert.equal(store.themeId, 'commerce-command-dark', '撤销布局切换必须同步顶层主题状态');
store.redo();
assert.equal(store.canvasStyle.layoutMode, 'business');
assert.equal(store.themeId, 'business-mist-light', '重做布局切换必须同步顶层主题状态');

store.setLayoutMode('commandScreen');
assert.equal(store.themeId, 'commerce-command-dark');
assert.equal(store.canvasStyle.dashboardVisualOverrides?.component?.borderWidth, 2);

const savedCanvasStyle = JSON.parse(JSON.stringify(store.canvasStyle));
setActivePinia(createPinia());
const reloaded = useDashboardEditorStore();
reloaded.loadConfig([], savedCanvasStyle, undefined, undefined, {
  recordSnapshot: false,
  resetBaseline: false,
});
reloaded.setLayoutMode('business');
assert.equal(reloaded.themeId, 'business-mist-light');
assert.equal(reloaded.canvasStyle.backgroundImage, '/dashboard-templates/backgrounds/business-mist-light.webp');
assert.equal(reloaded.canvasStyle.dashboardVisualOverrides?.component?.borderWidth, 3);
reloaded.setLayoutMode('commandScreen');
assert.equal(reloaded.canvasStyle.dashboardVisualOverrides?.component?.borderWidth, 2);

reloaded.beginThemeTrial();
reloaded.trialTheme('clean-light');
reloaded.cancelThemeTrial();
assert.equal(reloaded.themeId, 'commerce-command-dark', '取消主题试用必须恢复当前布局主题');
assert.equal(reloaded.canvasStyle.layoutVisualStates?.business?.themeId, 'business-mist-light', '取消主题试用不得破坏其他布局状态');

reloaded.beginThemeTrial();
reloaded.trialTheme('clean-light');
reloaded.commitThemeTrial();
reloaded.setLayoutMode('business');
reloaded.setLayoutMode('commandScreen');
assert.equal(reloaded.themeId, 'clean-light', '提交主题试用后当前布局必须记住新主题');

verifyRegression('保存重载必须保留当前布局的自定义背景', () => {
  const customized = createBusinessStore([], {
    backgroundColor: '#123456',
    backgroundImage: '/custom-business.png',
    backgroundFit: 'contain',
  });
  const saved = JSON.parse(JSON.stringify(customized.canvasStyle));
  setActivePinia(createPinia());
  const restored = useDashboardEditorStore();
  restored.loadConfig([], saved, undefined, undefined, { recordSnapshot: false, resetBaseline: false });
  assert.equal(restored.canvasStyle.backgroundColor, '#123456');
  assert.equal(restored.canvasStyle.backgroundImage, '/custom-business.png');
  assert.equal(restored.canvasStyle.backgroundFit, 'contain');
});

verifyRegression('旧配置缺少背景字段时必须使用当前布局默认背景', () => {
  setActivePinia(createPinia());
  const migrated = useDashboardEditorStore();
  migrated.loadConfig([], {
    width: 1920,
    height: 1080,
    scale: 1,
    layoutMode: 'business',
    grid: 10,
  }, undefined, undefined, { recordSnapshot: false, resetBaseline: false });
  assert.equal(migrated.canvasStyle.backgroundColor, '#FFFFFF');
  assert.equal(migrated.canvasStyle.backgroundImage, null);
});

verifyRegression('首次进入目标布局必须使用干净的目标默认视觉', () => {
  const firstSwitch = createBusinessStore([], {
    dashboardVisualOverrides: { component: { borderWidth: 3 }, barRadius: 9 },
  });
  firstSwitch.setLayoutMode('commandScreen');
  assert.equal(firstSwitch.themeId, 'commerce-command-dark');
  assert.equal(firstSwitch.canvasStyle.dashboardVisualOverrides?.component?.borderWidth, undefined);
  assert.equal(firstSwitch.canvasStyle.dashboardVisualOverrides?.barRadius, undefined);
});

verifyRegression('页面视觉覆盖不得永久改写组件自身视觉', () => {
  const isolated = createBusinessStore([createChartComponent()]);
  const before = JSON.parse(JSON.stringify(
    isolated.componentData.find((component) => component.id === 'chart-1')?.viewConfig,
  ));
  isolated.applyDashboardVisualOverrides({ barRadius: 9, roundedBars: true });
  const chart = isolated.componentData.find((component) => component.id === 'chart-1');
  assert.equal(chart?.viewConfig?.barRadius, before.barRadius);
  assert.equal(chart?.viewConfig?.roundedBars, before.roundedBars);
  assert.deepEqual(chart?.viewConfig?.dashboardVisualOverrides, before.dashboardVisualOverrides);
});

verifyRegression('取消主题试用后 redo 不得复活试用状态', () => {
  const transactional = createBusinessStore();
  transactional.recordSnapshot();
  transactional.beginThemeTrial();
  transactional.trialTheme('business-mist-light');
  transactional.applyDashboardVisualOverrides({ component: { borderWidth: 4 }, barRadius: 7 });
  transactional.cancelThemeTrial();
  transactional.undo();
  transactional.redo();
  assert.equal(transactional.themeId, 'business-mist-light');
  assert.equal(transactional.canvasStyle.dashboardVisualOverrides?.component?.borderWidth, 3);
  assert.equal(transactional.canvasStyle.dashboardVisualOverrides?.barRadius, undefined);
});

verifyRegression('美化预设必须回退到当前布局兼容主题', () => {
  const compatible = createBusinessStore();
  compatible.setLayoutMode('commandScreen');
  compatible.applyDashboardBeautifyPreset('business-management');
  assert.equal(compatible.canvasStyle.themeId, 'commerce-command-dark');
  assert.equal(compatible.themeId, 'commerce-command-dark');
  assert.equal(compatible.themeSnapshot.id, 'commerce-command-dark');
});

verifyRegression('setCanvasStyle 必须原子同步主题真源', () => {
  const synchronized = createBusinessStore([], {
    themeId: 'business-management-light',
    backgroundColor: '#FFFFFF',
    backgroundImage: null,
  });
  synchronized.setCanvasStyle({ themeId: 'business-mist-light', themeVersion: 1 });
  assert.equal(synchronized.canvasStyle.themeId, 'business-mist-light');
  assert.equal(synchronized.themeId, 'business-mist-light');
  assert.equal(synchronized.themeSnapshot.id, 'business-mist-light');
});

verifyRegression('每种布局必须恢复自己的自定义组件几何', () => {
  const adaptive = createBusinessStore([createChartComponent()]);
  let component = adaptive.componentData.find((item) => item.id === 'chart-1');
  const businessStart = { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY };
  adaptive.updateComponentPosition('chart-1', { x: 3, y: 11, sizeX: 40, sizeY: 17 });
  adaptive.commitComponentTransform('chart-1', businessStart);
  component = adaptive.componentData.find((item) => item.id === 'chart-1');
  assert.deepEqual(component.viewConfig.dashboardOverrides.layoutGeometries.business, {
    x: 3, y: 11, sizeX: 40, sizeY: 17,
  });

  adaptive.setLayoutMode('commandScreen');
  component = adaptive.componentData.find((item) => item.id === 'chart-1');
  const commandStart = { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY };
  adaptive.updateComponentPosition('chart-1', { x: 30, y: 2, sizeX: 32, sizeY: 14 });
  adaptive.commitComponentTransform('chart-1', commandStart);
  adaptive.setLayoutMode('business');
  component = adaptive.componentData.find((item) => item.id === 'chart-1');
  assert.deepEqual([component.x, component.y, component.sizeX, component.sizeY], [3, 11, 40, 17]);
  adaptive.setLayoutMode('commandScreen');
  component = adaptive.componentData.find((item) => item.id === 'chart-1');
  assert.deepEqual([component.x, component.y, component.sizeX, component.sizeY], [30, 2, 32, 14]);
});

verifyRegression('无 layoutSlot 的组件变形也必须声明当前布局几何 ownership', () => {
  const unmatched = createChartComponent();
  unmatched.id = 'note-1';
  unmatched.componentCode = 'note-1';
  unmatched.innerType = 'text';
  unmatched.viewConfig = { title: '运营备注', dashboardOverrides: {}, dashboardVisualOverrides: {} };
  const adaptive = createBusinessStore([unmatched]);
  const component = adaptive.componentData.find((item) => item.id === 'note-1');
  const start = { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY };
  adaptive.updateComponentPosition('note-1', { x: 5, y: 6, sizeX: 18, sizeY: 9 });
  adaptive.commitComponentTransform('note-1', start);
  const changed = adaptive.componentData.find((item) => item.id === 'note-1');
  assert.equal(changed.viewConfig.dashboardOverrides.layoutGeometryCustomized, true);
  assert.deepEqual(changed.viewConfig.dashboardOverrides.layoutGeometries.business, {
    x: 5, y: 6, sizeX: 18, sizeY: 9,
  });
});

if (regressionFailures.length > 0) {
  throw new AggregateError(regressionFailures, 'dashboard layout theme state regressions');
}

await rm(outdir, { recursive: true, force: true });
console.log('dashboard layout theme state tests passed');
