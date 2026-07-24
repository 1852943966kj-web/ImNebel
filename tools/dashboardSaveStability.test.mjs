import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-save-stability-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('useDashboardLiveSync.mjs', outdir);
const storeOutfile = new URL('dashboardEditorStore.mjs', outdir);

await Promise.all([
  build({
    entryPoints: ['apps/admin/src/composables/useDashboardLiveSync.ts'],
    outfile: fileURLToPath(outfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
  build({
    stdin: {
      contents: `
        import { createPinia, setActivePinia } from 'pinia';
        import { useDashboardEditorStore } from './apps/admin/src/stores/dashboardEditor.ts';

        export function createDashboardEditorStore() {
          setActivePinia(createPinia());
          return useDashboardEditorStore();
        }
      `,
      loader: 'ts',
      resolveDir: process.cwd(),
      sourcefile: 'dashboardEditorStoreHarness.ts',
    },
    outfile: fileURLToPath(storeOutfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
]);

const {
  AdminDashboardDraftPersistenceCoordinator,
  AdminDashboardLiveSyncCoordinator,
} = await import(
  pathToFileURL(fileURLToPath(outfile)).href
);
const { createDashboardEditorStore } = await import(
  pathToFileURL(fileURLToPath(storeOutfile)).href
);

function functionBody(source, signature) {
  const signatureIndex = source.indexOf(signature);
  assert.notEqual(signatureIndex, -1, `missing function: ${signature}`);
  const bodyStart = source.indexOf('{', signatureIndex);
  assert.notEqual(bodyStart, -1, `missing function body: ${signature}`);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') depth -= 1;
    if (depth === 0) return source.slice(bodyStart + 1, index);
  }
  throw new Error(`unterminated function body: ${signature}`);
}

test('分析表保存只持久化配置，不隐式刷新预览数据', async () => {
  const source = await readFile(
    'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
    'utf8',
  );
  const body = functionBody(source, 'async function handleSave()');
  assert.match(body, /await put\(/);
  assert.doesNotMatch(body, /refreshPreview\s*\(/);
});

test('本地保存确认同时推进配置与日志游标', () => {
  const coordinator = new AdminDashboardLiveSyncCoordinator({
    initialRevision: {
      dashboardId: 'dashboard-1',
      dashboardConfigRevision: '4',
      journalRevision: '10',
      analysisSetFingerprint: 'analysis-1',
      dataRevision: '8',
      permissionRevision: '2',
      components: [],
    },
    isVisible: () => true,
    fetchRevision: async () => ({ status: 304, data: null }),
  });

  coordinator.acknowledgeLocalConfigSave({
    configRevision: '5',
    journalRevision: '11',
  });

  assert.equal(coordinator.getCurrentRevision()?.dashboardConfigRevision, '5');
  assert.equal(coordinator.getCurrentRevision()?.journalRevision, '11');
});

test('并发保存复用同一 in-flight 请求', async () => {
  assert.equal(
    typeof AdminDashboardDraftPersistenceCoordinator,
    'function',
    'missing AdminDashboardDraftPersistenceCoordinator',
  );
  const coordinator = new AdminDashboardDraftPersistenceCoordinator();
  let calls = 0;
  let resolveRequest;
  const request = new Promise((resolve) => { resolveRequest = resolve; });

  const first = coordinator.run(() => {
    calls += 1;
    return request;
  });
  const second = coordinator.run(() => {
    calls += 1;
    return Promise.resolve({ configRevision: 'unexpected' });
  });

  assert.strictEqual(second, first);
  assert.equal(calls, 1);
  resolveRequest({ configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await first, { configRevision: '2', journalRevision: '3' });

  await coordinator.run(async () => {
    calls += 1;
    return { configRevision: '3', journalRevision: '4' };
  });
  assert.equal(calls, 2);
});

test('转场 flush 在当前保存后串行保存点击时快照', async () => {
  const coordinator = new AdminDashboardDraftPersistenceCoordinator();
  assert.equal(
    typeof coordinator.flush,
    'function',
    'missing coordinator.flush',
  );
  const events = [];
  let resolveFirst;
  const firstRequest = new Promise((resolve) => { resolveFirst = resolve; });
  const first = coordinator.run(() => {
    events.push('S1:start');
    return firstRequest;
  }, 'S1');
  const flushed = coordinator.flush('S2', async () => {
    events.push('S2:start');
    return { configRevision: '3', journalRevision: '4' };
  });

  assert.deepEqual(events, ['S1:start']);
  resolveFirst({ configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await first, { configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await flushed, { configRevision: '3', journalRevision: '4' });
  assert.deepEqual(events, ['S1:start', 'S2:start']);
});

test('转场 flush 命中非尾快照时重新排到队尾', async () => {
  const coordinator = new AdminDashboardDraftPersistenceCoordinator();
  const events = [];
  let resolveFirst;
  const firstRequest = new Promise((resolve) => { resolveFirst = resolve; });
  const firstB = coordinator.run(() => {
    events.push('B1:start');
    return firstRequest;
  }, 'B');
  const queuedC = coordinator.flush('C', async () => {
    events.push('C:start');
    return { configRevision: '3', journalRevision: '4' };
  });
  const finalB = coordinator.flush('B', async () => {
    events.push('B2:start');
    return { configRevision: '4', journalRevision: '5' };
  });

  assert.deepEqual(events, ['B1:start']);
  resolveFirst({ configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await firstB, { configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await queuedC, { configRevision: '3', journalRevision: '4' });
  assert.deepEqual(await finalB, { configRevision: '4', journalRevision: '5' });
  assert.deepEqual(events, ['B1:start', 'C:start', 'B2:start']);
});

test('界面回到基线时 pending 保存仍需 flush 当前快照', async () => {
  const coordinator = new AdminDashboardDraftPersistenceCoordinator();
  assert.equal(typeof coordinator.hasPending, 'function', 'missing coordinator.hasPending');
  const events = [];
  let resolveB;
  const requestB = new Promise((resolve) => { resolveB = resolve; });
  const pendingB = coordinator.run(() => {
    events.push('B:start');
    return requestB;
  }, 'B');
  assert.equal(coordinator.hasPending(), true);

  const restoredA = coordinator.flush('A', async () => {
    events.push('A:start');
    return { configRevision: '3', journalRevision: '4' };
  });
  assert.deepEqual(events, ['B:start']);
  resolveB({ configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await pendingB, { configRevision: '2', journalRevision: '3' });
  assert.deepEqual(await restoredA, { configRevision: '3', journalRevision: '4' });
  assert.deepEqual(events, ['B:start', 'A:start']);
  assert.equal(coordinator.hasPending(), false);
});

test('保存失败后清除 in-flight 以便重试', async () => {
  assert.equal(
    typeof AdminDashboardDraftPersistenceCoordinator,
    'function',
    'missing AdminDashboardDraftPersistenceCoordinator',
  );
  const coordinator = new AdminDashboardDraftPersistenceCoordinator();
  let calls = 0;
  let rejectRequest;
  const failedRequest = new Promise((_, reject) => { rejectRequest = reject; });
  const first = coordinator.run(() => {
    calls += 1;
    return failedRequest;
  });
  const rejection = assert.rejects(first, /save failed/);
  rejectRequest(new Error('save failed'));
  await rejection;

  const retried = await coordinator.run(async () => {
    calls += 1;
    return { configRevision: '2', journalRevision: '3' };
  });
  assert.deepEqual(retried, { configRevision: '2', journalRevision: '3' });
  assert.equal(calls, 2);
});

test('保存确认使用请求时业务快照且不覆盖期间的新编辑', () => {
  const store = createDashboardEditorStore();
  assert.equal(
    typeof store.captureBusinessSnapshot,
    'function',
    'missing store.captureBusinessSnapshot',
  );
  store.dashboardName = '请求名称';
  store.componentData.push({ id: 'saved-component', style: {} });
  const savedBusinessSnapshot = store.captureBusinessSnapshot();

  store.dashboardName = '请求期间的新名称';
  store.componentData.push({ id: 'new-component', style: {} });
  store.markSavedRevision(
    { configRevision: '2', journalRevision: '3' },
    savedBusinessSnapshot,
  );

  assert.equal(store.dashboardName, '请求期间的新名称');
  assert.equal(store.isDirty, true);
  store.dashboardName = '请求名称';
  store.componentData.pop();
  assert.equal(store.isDirty, false);
});

test('自定义组件尺寸经过保存与重载后保持几何和像素尺寸', () => {
  const canvasStyle = {
    width: 1920,
    height: 1080,
    scale: 1,
    grid: 5,
    layoutMode: 'commandScreen',
    backgroundColor: '#ffffff',
    backgroundImage: null,
  };
  const slotComponents = [
    { id: 'store-chart', label: '店铺销售额', chartType: 'bar' },
    { id: 'staff-chart', label: '人员销售额', chartType: 'combo' },
    { id: 'category-chart', label: '品类销售额', chartType: 'line' },
  ].map((item, index) => ({
    ...item,
    componentCode: item.id,
    innerType: 'chart',
    componentType: 'chart',
    pageId: 'page_1',
    x: index * 10,
    y: index * 10,
    sizeX: 10,
    sizeY: 10,
    style: { width: 100, height: 100, opacity: 1 },
    attr: { isShow: true },
    commonBackground: {},
    viewConfig: { chartType: item.chartType, title: item.label },
  }));
  const desired = [
    { id: 'store-chart', x: 2, y: 2, sizeX: 10, sizeY: 10, width: 100, height: 100 },
    { id: 'staff-chart', x: 18, y: 4, sizeX: 20, sizeY: 15, width: 200, height: 150 },
    { id: 'category-chart', x: 4, y: 24, sizeX: 72, sizeY: 26, width: 720, height: 260 },
  ];

  const source = createDashboardEditorStore();
  source.loadConfig(slotComponents, canvasStyle, [{ id: 'page_1', name: '页面1', order: 1 }], 'page_1');
  desired.forEach((rect) => {
    const component = source.componentData.find((item) => item.id === rect.id);
    const start = { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY };
    source.updateComponentPosition(rect.id, rect);
    assert.equal(source.commitComponentTransform(rect.id, start), true);
  });
  const saved = JSON.parse(source.captureBusinessSnapshot());

  const restored = createDashboardEditorStore();
  restored.loadConfig(saved.components, saved.canvasStyle, saved.pages, saved.currentPageId, {
    recordSnapshot: false,
  });
  desired.forEach((expected) => {
    const component = restored.componentData.find((item) => item.id === expected.id);
    assert.ok(component, `missing restored component ${expected.id}`);
    assert.deepEqual(
      { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY },
      { x: expected.x, y: expected.y, sizeX: expected.sizeX, sizeY: expected.sizeY },
      `${expected.id} logical geometry must survive save and reload`,
    );
    assert.deepEqual(
      { width: component.style.width, height: component.style.height },
      { width: expected.width, height: expected.height },
      `${expected.id} pixel geometry must survive save and reload`,
    );
  });
});

test('看板保存链路消费完整保存游标，不请求预览数据', async () => {
  const editorSource = await readFile(
    'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
    'utf8',
  );
  const saveSnapshotBody = functionBody(editorSource, 'async function saveDashboardDraftSnapshot(');
  const persistBody = functionBody(editorSource, 'async function persistDashboardDraft()');
  const flushBody = functionBody(editorSource, 'async function flushDashboardDraft()');
  assert.match(saveSnapshotBody, /store\.markSavedRevision\(result,\s*snapshot\.businessSnapshot\)/);
  assert.match(saveSnapshotBody, /liveSync\.acknowledgeLocalConfigSave\(result\)/);
  assert.match(saveSnapshotBody, /return result/);
  assert.match(persistBody, /dashboardDraftPersistence\.run\(/);
  assert.match(flushBody, /const snapshot = captureDashboardDraft\(\)/);
  assert.match(
    flushBody,
    /dashboardDraftPersistence\.flush\(\s*snapshot\.businessSnapshot,/s,
  );
  assert.doesNotMatch(flushBody, /\bwhile\b|\bfor\s*\(/);
  assert.doesNotMatch(persistBody, /catch\s*\(/);
  assert.doesNotMatch(saveSnapshotBody, /catch\s*\(/);
  assert.doesNotMatch(saveSnapshotBody, /previewDashboard\s*\(|refreshEditorData\s*\(|loadEditorData\s*\(/);

  const typeSource = await readFile('apps/admin/src/types/dashboard-center.ts', 'utf8');
  assert.match(
    typeSource,
    /interface DashboardConfigSaveResult\s*{[^}]*configRevision:\s*string;[^}]*journalRevision:\s*string;/s,
  );
});

test('看板名称参与保存与重开基线，不能恢复为旧名称', async () => {
  const editorSource = await readFile(
    'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
    'utf8',
  );
  const payloadBody = functionBody(editorSource, 'function buildDashboardConfigPayload(dashboardName: string)');
  const captureBody = functionBody(editorSource, 'function captureDashboardDraft()');
  const saveSnapshotBody = functionBody(editorSource, 'async function saveDashboardDraftSnapshot(');
  assert.match(payloadBody, /return\s*{\s*dashboardName,/s);
  assert.match(captureBody, /buildDashboardConfigPayload\(dashboardName\)/);
  assert.match(captureBody, /businessSnapshot:\s*store\.captureBusinessSnapshot\(\)/);
  assert.doesNotMatch(saveSnapshotBody, /store\.dashboardName\s*=\s*snapshot\.dashboardName/);
  assert.doesNotMatch(editorSource, /\bupdateDashboard\s*\(/);

  const loadBody = functionBody(editorSource, 'async function loadEditorData(request: EditorLoadRequest)');
  assert.match(
    loadBody,
    /store\.dashboardName\s*=\s*detail\.dashboardName;[\s\S]*store\.loadConfig\(/,
  );

  const storeSource = await readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8');
  const businessSnapshotBody = functionBody(storeSource, 'function createBusinessSnapshot(');
  assert.match(businessSnapshotBody, /dashboardName/);
  assert.match(
    storeSource,
    /createBusinessSnapshot\(componentData\.value,\s*canvasStyle\.value,\s*pages\.value,\s*currentPageId\.value,\s*dashboardName\.value\)/s,
  );
});

test('预览和发布只在草稿保存成功后继续', async () => {
  const source = await readFile(
    'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
    'utf8',
  );
  const persistBody = functionBody(source, 'async function persistDashboardDraft()');
  const flushBody = functionBody(source, 'async function flushDashboardDraft()');
  const previewBody = functionBody(source, 'async function handlePreview()');
  const publishBody = functionBody(source, 'async function handlePublish()');

  assert.doesNotMatch(persistBody, /catch\s*\(/);
  assert.match(
    previewBody,
    /store\.isDirty\s*\|\|\s*dashboardDraftPersistence\.hasPending\(\)[\s\S]*await flushDashboardDraft\(\)[\s\S]*await router\.push/,
  );
  assert.equal((previewBody.match(/flushDashboardDraft\s*\(/g) || []).length, 1);
  assert.match(flushBody, /captureDashboardDraft\(\)/);
  assert.match(publishBody, /const saved = await flushDashboardDraft\(\)/);
  assert.match(
    publishBody,
    /await publishDashboard\(store\.dashboardId,\s*saved\.configRevision\)/,
  );
});

test('空名称和保存冲突都会阻断发布', async () => {
  const source = await readFile(
    'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
    'utf8',
  );
  const captureBody = functionBody(source, 'function captureDashboardDraft()');
  const publishBody = functionBody(source, 'async function handlePublish()');
  const notifyBody = functionBody(source, 'function notifySaveFailure(error: any)');

  assert.match(
    captureBody,
    /const dashboardName = store\.dashboardName\.trim\(\);[\s\S]*if \(!dashboardName\)[\s\S]*throw new Error\(["']看板名称不能为空["']\)[\s\S]*buildDashboardConfigPayload/,
  );
  assert.match(
    publishBody,
    /try\s*{[\s\S]*const saved = await flushDashboardDraft\(\)[\s\S]*await publishDashboard\(store\.dashboardId,\s*saved\.configRevision\)[\s\S]*}\s*catch\s*\(/,
  );
  assert.match(publishBody, /catch\s*\([^)]*\)\s*{[\s\S]*notifySaveFailure\(/);
  assert.equal((publishBody.match(/publishDashboard\s*\(/g) || []).length, 1);
  assert.match(notifyBody, /response\?\.status\s*===\s*409[\s\S]*markRemoteConfigConflict\(\)/);
});

test('发布请求携带目标配置版本并返回发布结果', async () => {
  const serviceSource = await readFile(
    'apps/admin/src/services/dashboardCenter.ts',
    'utf8',
  );
  const typeSource = await readFile(
    'apps/admin/src/types/dashboard-center.ts',
    'utf8',
  );

  assert.match(
    serviceSource,
    /function publishDashboard\(\s*dashboardId: string,\s*expectedConfigRevision\?: string,\s*\): Promise<DashboardPublishResult>/s,
  );
  const publishServiceBody = functionBody(serviceSource, 'export async function publishDashboard(');
  assert.match(
    publishServiceBody,
    /let resolvedConfigRevision\s*=\s*expectedConfigRevision/,
  );
  assert.match(
    publishServiceBody,
    /if \(!resolvedConfigRevision\)[\s\S]*getDashboardRevisions\(dashboardId,\s*['"]0['"]\)[\s\S]*\.data\?\.dashboardConfigRevision/,
  );
  assert.match(
    publishServiceBody,
    /if \(!resolvedConfigRevision\)[\s\S]*throw new Error\(['"]DASHBOARD_CONFIG_REVISION_MISSING['"]\)/,
  );
  assert.match(
    publishServiceBody,
    /post<DashboardPublishResult>\(\s*`\/api\/admin\/dashboards\/\$\{dashboardId\}\/publish`,\s*{\s*expectedConfigRevision:\s*resolvedConfigRevision\s*},?\s*\)/s,
  );
  assert.match(
    typeSource,
    /interface DashboardPublishResult\s*{[^}]*dashboardId:\s*string;[^}]*status:\s*string;[^}]*publishedAt:\s*string;[^}]*publishRevision:\s*string;/s,
  );
});

test('发布中心单参入口由 service 补齐目标配置版本', async () => {
  const listSource = await readFile(
    'apps/admin/src/views/publish-center/PublishDashboardsView.vue',
    'utf8',
  );
  const detailSource = await readFile(
    'apps/admin/src/views/publish-center/PublishDashboardDetailView.vue',
    'utf8',
  );
  const listPublishBody = functionBody(listSource, 'async function handlePublish(record: PublishItem)');
  const detailPublishBody = functionBody(detailSource, 'async function handlePublish()');

  assert.match(listPublishBody, /await publishDashboard\(record\.dashboardId\)/);
  assert.equal((listPublishBody.match(/publishDashboard\s*\(/g) || []).length, 1);
  assert.match(detailPublishBody, /await publishDashboard\(dashboardId\)/);
  assert.equal((detailPublishBody.match(/publishDashboard\s*\(/g) || []).length, 1);
});
