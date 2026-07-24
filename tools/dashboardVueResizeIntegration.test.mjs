import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import vue from '@vitejs/plugin-vue';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const workspaceRoot = resolve(import.meta.dirname, '..');
const harnessRoot = resolve(workspaceRoot, '.tmp/dashboard-vue-resize-integration');

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH
        || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

const mockVChartSource = `
import { defineComponent, h } from 'vue';

export default defineComponent({
  name: 'ResizeTestVChart',
  inheritAttrs: false,
  setup(_props, { attrs, expose }) {
    expose({
      resize(size) {
        window.__chartResizeCalls.push({ width: size.width, height: size.height });
      },
    });
    return () => h('div', { ...attrs, 'data-v-chart-mock': 'true' });
  },
});
`;

const harnessSource = `
import { createApp, h, nextTick, reactive, ref } from 'vue';
import { createPinia } from 'pinia';
import RuntimeChartRenderer from '@runtime-chart-renderer';
import EditorComponent from '@editor-component';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import { resolveDashboardThemeRuntime } from '@shared/dashboardThemeRuntime';

window.__chartResizeCalls = [];
window.__resizeObservers = [];
window.__resizeFrames = new Map();
let nextFrameId = 1;

class TestResizeObserver {
  constructor(callback) {
    this.callback = callback;
    this.target = null;
    this.disconnectCount = 0;
    window.__resizeObservers.push(this);
  }
  observe(target) {
    this.target = target;
  }
  disconnect() {
    this.disconnectCount += 1;
  }
  fire(width, height) {
    this.callback([{ target: this.target, contentRect: { width, height } }], this);
  }
}

window.ResizeObserver = TestResizeObserver;
window.requestAnimationFrame = (callback) => {
  const id = nextFrameId++;
  window.__resizeFrames.set(id, callback);
  return id;
};
window.cancelAnimationFrame = (id) => {
  window.__resizeFrames.delete(id);
};

function flushFrames() {
  const frames = [...window.__resizeFrames.entries()];
  window.__resizeFrames.clear();
  frames.forEach(([, callback]) => callback(performance.now()));
  return frames.length;
}

function runtimeObservers() {
  return window.__resizeObservers.filter((observer) =>
    observer.target?.classList?.contains('runtime-chart-plot'));
}

const theme = resolveDashboardThemeRuntime({ layoutMode: 'business' });
const spec = {
  id: 'resize-integration-chart',
  version: 2,
  chartType: 'bar',
  title: '尺寸集成测试',
  dataSource: { kind: 'analysis', analysisTableId: 'fixture' },
  dimensions: [{ id: 'category', field: 'category', displayName: '类目' }],
  measures: [{ id: 'sales', kind: 'value', field: 'sales', aggregation: 'SUM', displayName: '销售额' }],
  encodings: { x: ['category'], y: ['sales'] },
  visual: { label: { visible: true } },
  interaction: {},
};
const result = {
  chartId: spec.id,
  state: 'ready',
  rows: [{ category: 'A', sales: 10 }, { category: 'B', sales: 20 }],
  categories: ['A', 'B'],
  series: [{ id: 'sales', name: '销售额', data: [10, 20] }],
  diagnostics: [],
  sourceFingerprint: 'fixture',
};

const runtimeVisible = ref(true);
const runtimeApp = createApp({
  setup() {
    return () => runtimeVisible.value
      ? h(RuntimeChartRenderer, {
          spec,
          result,
          theme,
          container: { width: 320, height: 220, role: 'panel', density: 'normal' },
        })
      : null;
  },
});
runtimeApp.mount('#runtime-root');

const editorPinia = createPinia();
const editorElement = reactive({
  id: 'keyboard-resize-component',
  componentCode: 'keyboard-resize-component',
  innerType: 'unknown',
  label: '键盘缩放组件',
  x: 10,
  y: 10,
  sizeX: 20,
  sizeY: 12,
  style: { opacity: 1, borderStyle: 'solid', color: '' },
  attr: { isLock: false },
  viewConfig: {},
});
const editorEvents = [];
const snapshotDeltas = [];
let transformStartRect = null;
const editorApp = createApp({
  setup() {
    const store = useDashboardEditorStore();
    store.componentData = [editorElement];
    return () => h(EditorComponent, {
      element: editorElement,
      isActive: true,
      gridSize: 10,
      scale: 1,
      themeRuntime: theme,
      onTransformStart(payload) {
        transformStartRect = { ...payload.rect };
        editorEvents.push({ type: 'transformStart', payload });
      },
      onUpdatePosition(payload) {
        Object.assign(editorElement, payload);
        editorEvents.push({ type: 'updatePosition', payload });
      },
      onTransformEnd(payload) {
        editorEvents.push({ type: 'transformEnd', payload });
        const before = store.snapshotData.length;
        store.commitComponentTransform(editorElement.id, transformStartRect);
        snapshotDeltas.push(store.snapshotData.length - before);
        transformStartRect = null;
      },
    });
  },
});
editorApp.use(editorPinia);
editorApp.mount('#editor-root');

window.__resizeHarness = {
  async ready() {
    await nextTick();
    await nextTick();
    return true;
  },
  flushFrames,
  runtimeObserverCount: () => runtimeObservers().length,
  runtimeObserverState: () => runtimeObservers().map((observer) => ({
    disconnectCount: observer.disconnectCount,
  })),
  fireRuntimeObserver(index, width, height) {
    runtimeObservers()[index].fire(width, height);
  },
  chartResizeCalls: () => [...window.__chartResizeCalls],
  async setRuntimeVisible(visible) {
    runtimeVisible.value = visible;
    await nextTick();
    await nextTick();
  },
  editorEvents: () => [...editorEvents],
  snapshotDeltas: () => [...snapshotDeltas],
  overlayFocusRing: () => document
    .querySelector('.transform-interaction-overlay')
    ?.style.getPropertyValue('--dashboard-focus-ring') || '',
  unmount() {
    runtimeApp.unmount();
    editorApp.unmount();
  },
};

await window.__resizeHarness.ready();
window.__resizeHarnessReady = true;
`;

test('mounted Vue resize ownership and keyboard interactions remain behaviorally connected', { timeout: 90_000 }, async () => {
  await mkdir(harnessRoot, { recursive: true });
  const mockVChartPath = resolve(harnessRoot, 'mock-v-chart.ts');
  await writeFile(resolve(harnessRoot, 'index.html'), `
    <!doctype html>
    <html lang="zh-CN">
      <head><meta charset="UTF-8"><title>Dashboard resize integration</title></head>
      <body>
        <div id="runtime-root"></div>
        <div id="editor-root"></div>
        <script type="module" src="/main.ts"></script>
      </body>
    </html>
  `, 'utf8');
  await writeFile(resolve(harnessRoot, 'main.ts'), harnessSource, 'utf8');
  await writeFile(mockVChartPath, mockVChartSource, 'utf8');

  const server = await createServer({
    root: harnessRoot,
    configFile: false,
    logLevel: 'error',
    plugins: [vue()],
    resolve: {
      alias: [
        { find: 'vue-echarts', replacement: mockVChartPath },
        { find: '@runtime-chart-renderer', replacement: resolve(workspaceRoot, 'apps/shared/components/RuntimeChartRenderer.vue') },
        { find: '@editor-component', replacement: resolve(workspaceRoot, 'apps/admin/src/editor-components/canvas/EditorComponent.vue') },
        { find: '@shared', replacement: resolve(workspaceRoot, 'apps/shared') },
        { find: /^@\//, replacement: `${resolve(workspaceRoot, 'apps/admin/src').replaceAll('\\', '/')}/` },
      ],
    },
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      fs: { allow: [workspaceRoot] },
    },
  });
  const browser = await launchBrowser();

  try {
    await server.listen();
    const address = server.httpServer?.address();
    assert.ok(address && typeof address === 'object');
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const browserErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') browserErrors.push(message.text());
    });
    page.on('pageerror', (error) => browserErrors.push(error.message));
    await page.goto(`http://127.0.0.1:${address.port}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__resizeHarnessReady === true);

    assert.equal(
      await page.evaluate(() => window.__resizeHarness.runtimeObserverCount()),
      1,
      'the mounted runtime renderer must own exactly one plot ResizeObserver',
    );
    await page.evaluate(() => window.__resizeHarness.flushFrames());
    const callsBeforeBurst = await page.evaluate(() => window.__resizeHarness.chartResizeCalls().length);
    await page.evaluate(() => {
      window.__resizeHarness.fireRuntimeObserver(0, 340, 200);
      window.__resizeHarness.fireRuntimeObserver(0, 360, 210);
      window.__resizeHarness.flushFrames();
    });
    const callsAfterBurst = await page.evaluate(() => window.__resizeHarness.chartResizeCalls());
    assert.equal(callsAfterBurst.length, callsBeforeBurst + 1, 'one animation frame must produce one chart resize');
    assert.deepEqual(callsAfterBurst.at(-1), { width: 360, height: 210 }, 'the frame must commit the latest observed size');

    await page.evaluate(() => window.__resizeHarness.setRuntimeVisible(false));
    assert.deepEqual(
      await page.evaluate(() => window.__resizeHarness.runtimeObserverState()),
      [{ disconnectCount: 1 }],
      'unmount must disconnect the runtime plot observer exactly once',
    );
    const callsBeforeStaleObserver = await page.evaluate(() => window.__resizeHarness.chartResizeCalls().length);
    await page.evaluate(() => {
      window.__resizeHarness.fireRuntimeObserver(0, 420, 260);
      window.__resizeHarness.flushFrames();
    });
    assert.equal(
      await page.evaluate(() => window.__resizeHarness.chartResizeCalls().length),
      callsBeforeStaleObserver,
      'a stale observer callback must not resize after unmount',
    );

    await page.evaluate(() => window.__resizeHarness.setRuntimeVisible(true));
    assert.equal(await page.evaluate(() => window.__resizeHarness.runtimeObserverCount()), 2);
    await page.evaluate(() => window.__resizeHarness.flushFrames());
    const callsBeforeGenerationCheck = await page.evaluate(() => window.__resizeHarness.chartResizeCalls().length);
    await page.evaluate(() => {
      window.__resizeHarness.fireRuntimeObserver(0, 500, 300);
      window.__resizeHarness.fireRuntimeObserver(1, 380, 230);
      window.__resizeHarness.flushFrames();
    });
    const generationCalls = await page.evaluate(() => window.__resizeHarness.chartResizeCalls());
    assert.equal(generationCalls.length, callsBeforeGenerationCheck + 1, 'only the current observer generation may commit');
    assert.deepEqual(generationCalls.at(-1), { width: 380, height: 230 });

    const handles = page.locator('.resize-handle');
    assert.equal(await handles.count(), 8, 'all eight Teleport resize handles must mount');
    assert.notEqual(
      await page.evaluate(() => window.__resizeHarness.overlayFocusRing().trim()),
      '',
      'the teleported interaction overlay must carry its focus-ring token',
    );
    const keyByDirection = {
      nw: 'ArrowLeft',
      n: 'ArrowUp',
      ne: 'ArrowRight',
      w: 'ArrowLeft',
      e: 'ArrowRight',
      sw: 'ArrowLeft',
      s: 'ArrowDown',
      se: 'ArrowRight',
    };
    for (const [direction, key] of Object.entries(keyByDirection)) {
      await page.locator(`[data-resize-direction="${direction}"]`).press(key);
    }
    const emitted = await page.evaluate(() => window.__resizeHarness.editorEvents());
    assert.deepEqual(
      emitted.map((event) => event.type),
      Array.from({ length: 8 }, () => ['transformStart', 'updatePosition', 'transformEnd']).flat(),
      'every keyboard resize must emit one ordered transform transaction',
    );
    assert.deepEqual(
      await page.evaluate(() => window.__resizeHarness.snapshotDeltas()),
      Array(8).fill(1),
      'each keyboard resize transaction must create exactly one history snapshot',
    );

    await page.evaluate(() => window.__resizeHarness.unmount());
    assert.deepEqual(browserErrors, [], 'the mounted integration flow must not emit browser errors');
  } finally {
    await browser.close();
    await server.close();
  }
});
