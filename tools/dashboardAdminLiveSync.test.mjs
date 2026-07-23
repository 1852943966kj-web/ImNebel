import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

function createDeferred() {
  let resolvePromise;
  const promise = new Promise((resolve) => { resolvePromise = resolve; });
  return { promise, resolve: resolvePromise };
}

const outdir = new URL('../.tmp-dashboard-admin-live-sync-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('useDashboardLiveSync.mjs', outdir);

await build({
  entryPoints: ['apps/admin/src/composables/useDashboardLiveSync.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  AdminDashboardLiveSyncCoordinator,
  mergeAnalysisOwnedComponentDefinitions,
  nextDashboardPollDelayMs,
  shouldApplyAcceptedRevisionContext,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.equal(
  typeof shouldApplyAcceptedRevisionContext,
  'function',
  'Editor 必须通过可执行策略决定是否接受远端 config revision',
);

assert.equal(nextDashboardPollDelayMs(0), 4000);
assert.equal(nextDashboardPollDelayMs(0.5), 5000);
assert.equal(nextDashboardPollDelayMs(1), 6000);

const hiddenTimers = [];
const hiddenCoordinator = new AdminDashboardLiveSyncCoordinator({
  isVisible: () => false,
  setTimer: (callback, delay) => {
    hiddenTimers.push({ callback, delay });
    return hiddenTimers.length;
  },
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 304, etag: '"same"', data: null }),
});
hiddenCoordinator.start();
assert.equal(hiddenTimers.length, 0, 'hidden admin pages must not schedule polling');

let focusChecks = 0;
const focusCoordinator = new AdminDashboardLiveSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => {
    focusChecks += 1;
    return { status: 304, etag: '"same"', data: null };
  },
});
await focusCoordinator.handleFocus();
assert.equal(focusChecks, 1, 'focus should check the dashboard revision immediately');

const localComponents = [
  {
    id: 'chart1',
    componentCode: 'chart1',
    innerType: 'chart',
    x: 2,
    y: 3,
    sizeX: 24,
    sizeY: 12,
    attr: { linkage: { data: [{ id: 'link1' }] } },
    viewConfig: {
      analysisTableId: 'analysis1',
      analysisStepId: 'step1',
      datasetId: 'old-dataset',
      inputNodeId: 'old-node',
      chartType: 'bar',
      title: 'Old title',
      xField: ['old_month'],
      yFields: [{ field: 'old_amount', aggregation: 'SUM' }],
      barMeasures: [{ field: 'old_amount', aggregation: 'SUM' }],
      lineMeasures: [],
      tableFields: [],
      metricItems: [],
      metricCardLayout: 'hero-support-1',
      sortField: 'old_amount',
      sortDirection: 'desc',
      analysisFilters: [{ field: 'region', operator: 'eq', value: 'east' }],
      analysisVisualDefaults: { palette: ['#111111'] },
      dashboardFilterBindings: [{ filterId: 'f1', targetField: 'old_month' }],
      dashboardVisualOverrides: { title: 'Local override' },
      clickLinkage: {
        enabled: true,
        sourceField: 'old_month',
        mode: 'single',
        targets: [{ componentId: 'chart2', targetField: 'month' }],
      },
      drilldown: {
        enabled: true,
        levels: [{ field: 'country', label: '国家', granularity: 'none' }],
      },
    },
  },
];

const merged = mergeAnalysisOwnedComponentDefinitions(localComponents, [
  {
    componentId: 'chart1',
    component: {
      x: 99,
      y: 99,
      sizeX: 99,
      sizeY: 99,
      attr: { linkage: { data: [{ id: 'remote-link' }] } },
      viewConfig: {
        analysisTableId: 'analysis1',
        analysisStepId: 'step1',
        datasetId: 'new-dataset',
        inputNodeId: 'new-node',
        chartType: 'line',
        title: 'New title',
        xField: ['new_month'],
        yFields: [{ field: 'new_amount', aggregation: 'AVG' }],
        barMeasures: [],
        lineMeasures: [{ field: 'new_amount', aggregation: 'AVG' }],
        tableFields: ['new_month', 'new_amount'],
        metricItems: [{ field: 'new_amount', aggregation: 'AVG' }],
        metricCardLayout: 'compact-2',
        sortField: 'new_amount',
        sortDirection: 'asc',
        analysisFilters: [{ field: 'region', operator: 'eq', value: 'north' }],
        analysisVisualDefaults: { palette: ['#ABCDEF'] },
        dashboardFilterBindings: [{ filterId: 'remote', targetField: 'new_month' }],
        dashboardVisualOverrides: { title: 'Remote override' },
        clickLinkage: {
          enabled: false,
          sourceField: 'new_month',
          mode: 'single',
          targets: [{ componentId: 'chart3', targetField: 'month' }],
        },
        drilldown: {
          enabled: false,
          levels: [{ field: 'city', label: '城市', granularity: 'none' }],
        },
      },
    },
  },
]);

const mergedChart = merged.components[0];
assert.equal(merged.changedIds.includes('chart1'), true);
assert.equal(mergedChart.x, 2, 'dirty merge must keep local geometry');
assert.equal(mergedChart.sizeX, 24, 'dirty merge must keep local size');
assert.deepEqual(mergedChart.attr.linkage.data, [{ id: 'link1' }], 'dirty merge must keep local linkage attr');
assert.equal(mergedChart.viewConfig.datasetId, 'new-dataset');
assert.equal(mergedChart.viewConfig.inputNodeId, 'new-node');
assert.equal(mergedChart.viewConfig.chartType, 'line');
assert.equal(mergedChart.viewConfig.title, 'New title');
assert.deepEqual(mergedChart.viewConfig.xField, ['new_month']);
assert.deepEqual(mergedChart.viewConfig.yFields, [{ field: 'new_amount', aggregation: 'AVG' }]);
assert.deepEqual(mergedChart.viewConfig.dashboardFilterBindings, [{ filterId: 'f1', targetField: 'old_month' }]);
assert.deepEqual(mergedChart.viewConfig.dashboardVisualOverrides, { title: 'Local override' });
assert.deepEqual(mergedChart.viewConfig.clickLinkage.targets, [{ componentId: 'chart2', targetField: 'month' }]);
assert.deepEqual(mergedChart.viewConfig.drilldown.levels, [{ field: 'country', label: '国家', granularity: 'none' }]);

const explicitMetricLayout = mergeAnalysisOwnedComponentDefinitions([
  {
    id: 'metric1',
    viewConfig: {
      chartType: 'metricCard',
      metricCardLayout: 'equal-pair',
      metricCardSchemaVersion: 2,
    },
  },
], [{
  componentId: 'metric1',
  definition: {
    chartType: 'metricCard',
    metricCardLayout: 'hero-support-1',
  },
}]);
assert.equal(explicitMetricLayout.components[0].viewConfig.metricCardLayout, 'equal-pair');
assert.equal(explicitMetricLayout.components[0].viewConfig.metricCardSchemaVersion, 2);

const deltaEvents = [];
const deltaCoordinator = new AdminDashboardLiveSyncCoordinator({
  initialRevision: {
    dashboardId: 'dash1',
    dashboardConfigRevision: '4',
    journalRevision: '10',
    analysisSetFingerprint: 'a1',
    dataRevision: '7',
    permissionRevision: '2',
    components: [],
  },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({
    status: 200,
    etag: '"j11"',
    data: {
      dashboardId: 'dash1',
      dashboardConfigRevision: '4',
      journalRevision: '11',
      analysisSetFingerprint: 'a2',
      dataRevision: '8',
      permissionRevision: '2',
      components: [],
      removedIds: ['removed-chart'],
      definitionChangedIds: ['chart1'],
      dataChangedIds: ['chart2'],
      requiresConfigReload: false,
      syncIssues: [],
    },
  }),
  onRemoveComponents: (ids) => deltaEvents.push(['remove', ids]),
  onFetchComponentDefinitions: async (ids) => {
    deltaEvents.push(['fetch-definitions', ids]);
    return [{ componentId: 'chart1', component: { viewConfig: { title: 'New title' } } }];
  },
  onMergeAnalysisDefinitions: (fragments) => deltaEvents.push(['merge-definitions', fragments.map((item) => item.componentId)]),
  onRefreshData: (ids) => deltaEvents.push(['refresh-data', ids]),
});
await deltaCoordinator.checkNow();
assert.deepEqual(deltaEvents, [
  ['remove', ['removed-chart']],
  ['fetch-definitions', ['chart1']],
  ['merge-definitions', ['chart1']],
  ['refresh-data', ['chart2']],
]);

const editorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
assert.match(
  editorSource,
  /DashboardRequestCoordinator/,
  '管理端编辑器 live sync 数据刷新必须使用 DashboardRequestCoordinator',
);
assert.match(
  editorSource,
  /onRefreshData:\s*\(ids\)\s*=>\s*refreshEditorData\(ids,\s*["']dataRevision["']\)/,
  '管理端编辑器 live sync 数据刷新必须传 dataRevision 原因',
);
assert.match(
  editorSource,
  /runAbortable[\s\S]*previewDashboard[\s\S]*signal/,
  '管理端编辑器 live sync preview 请求必须支持取消旧的重叠组件请求',
);
assert.match(
  editorSource,
  /async function refreshEditorData[\s\S]*const requestToken = editorRequestCoordinator\.beginComponentRequest\(targetComponentIds\)/,
  '管理端编辑器局部刷新必须创建组件级请求代际',
);
assert.match(
  editorSource,
  /currentComponentsFromResponse\(\s*requestToken,[\s\S]*targetComponentIds,/,
  '管理端编辑器局部刷新必须按组件过滤响应结果',
);
assert.match(
  editorSource,
  /const currentTargetComponentIds = editorRequestCoordinator\.currentComponentIdsForRequest\(requestToken,\s*targetComponentIds\)/,
  '管理端编辑器局部刷新必须计算当前仍属于该请求的组件范围',
);
assert.match(
  editorSource,
  /isCurrentForComponents\(requestToken,\s*targetComponentIds\)/,
  '管理端编辑器局部刷新必须使用组件级代际判断过期响应',
);
assert.match(
  editorSource,
  /mergeEditorPreviewData\(\{\s*\.\.\.\(preview as any\),\s*components:\s*currentResponseComponents\s*\},\s*currentTargetComponentIds\)/,
  '管理端编辑器局部刷新必须只对当前仍属于该请求的组件清理 pending 并合并数据',
);
assert.match(
  editorSource,
  /catch[\s\S]*currentComponentIdsForRequest\(requestToken,\s*targetComponentIds\)[\s\S]*currentTargetComponentIds\.forEach/,
  '管理端编辑器局部刷新失败时不得用旧请求 scope 清理已被新请求接管的组件 pending',
);

let conflictCount = 0;
let reloadCount = 0;
let dirtyMergeCount = 0;
const conflictCoordinator = new AdminDashboardLiveSyncCoordinator({
  initialRevision: {
    dashboardId: 'dash1',
    dashboardConfigRevision: '4',
    journalRevision: '10',
    analysisSetFingerprint: 'a1',
    dataRevision: '7',
    permissionRevision: '2',
    components: [],
  },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  isDirty: () => true,
  fetchRevision: async () => ({
    status: 200,
    etag: '"j12"',
    data: {
      dashboardId: 'dash1',
      dashboardConfigRevision: '5',
      journalRevision: '12',
      analysisSetFingerprint: 'a3',
      dataRevision: '9',
      permissionRevision: '2',
      components: [],
      removedIds: [],
      definitionChangedIds: ['chart1'],
      dataChangedIds: [],
      requiresConfigReload: true,
      syncIssues: [],
    },
  }),
  onFetchComponentDefinitions: async () => [{ componentId: 'chart1', component: { viewConfig: { title: 'Dirty-safe title' } } }],
  onMergeAnalysisDefinitions: () => {
    dirtyMergeCount += 1;
  },
  onRemoteConfigConflict: () => {
    conflictCount += 1;
  },
  onReloadConfig: () => {
    reloadCount += 1;
  },
});
await conflictCoordinator.checkNow();
assert.equal(dirtyMergeCount, 1, 'dirty config reload should still merge analysis-owned fragments');
assert.equal(conflictCount, 1, 'dirty config reload should raise a remote config conflict');
assert.equal(reloadCount, 0, 'dirty config reload must not replace the local draft');

function revision(overrides = {}) {
  return {
    dashboardId: 'dash1',
    dashboardConfigRevision: '5',
    journalRevision: '12',
    analysisSetFingerprint: 'a3',
    dataRevision: '9',
    permissionRevision: '2',
    components: [],
    removedIds: [],
    definitionChangedIds: [],
    dataChangedIds: [],
    requiresConfigReload: false,
    syncIssues: [],
    ...overrides,
  };
}

assert.equal(
  shouldApplyAcceptedRevisionContext(revision({ requiresConfigReload: true }), true),
  false,
  'dirty 草稿遇到 config reload 时必须保留本地 config revision',
);
assert.equal(
  shouldApplyAcceptedRevisionContext(revision({ requiresConfigReload: false }), true),
  true,
  '仅 analysis/data 增量不得阻止 dirty 草稿接受 revision context',
);
assert.equal(
  shouldApplyAcceptedRevisionContext(revision({ requiresConfigReload: true }), false),
  true,
  '非 dirty 编辑器必须接受 reload 后的远端 revision context',
);

async function assertStoppedFetchHasNoEffects(label, nextRevision, dirty = false) {
  const fetchGate = createDeferred();
  const events = [];
  const coordinator = new AdminDashboardLiveSyncCoordinator({
    isVisible: () => true,
    setTimer: () => 1,
    clearTimer: () => {},
    isDirty: () => dirty,
    fetchRevision: () => fetchGate.promise,
    onRemoveComponents: (ids) => events.push(['remove', ids]),
    onFetchComponentDefinitions: async (ids) => {
      events.push(['fetch-definitions', ids]);
      return ids.map((componentId) => ({ componentId, definition: {} }));
    },
    onMergeAnalysisDefinitions: (fragments) => events.push(['merge', fragments.length]),
    onRefreshData: (ids) => events.push(['refresh', ids]),
    onReloadConfig: () => events.push(['reload']),
    onRemoteConfigConflict: () => events.push(['conflict']),
    onRevisionAccepted: () => events.push(['accepted']),
  });
  coordinator.start();
  const run = coordinator.checkNow();
  await Promise.resolve();
  coordinator.stop();
  fetchGate.resolve({ status: 200, etag: '"stopped"', data: nextRevision });
  await run;
  assert.deepEqual(events, [], `${label}: stop 后释放 fetch 不得触发任何应用回调`);
  assert.equal(coordinator.getCurrentRevision(), null, `${label}: stop 后不得接受 revision`);
}

await assertStoppedFetchHasNoEffects('delta', revision({
  removedIds: ['removed-chart'],
  definitionChangedIds: ['chart1'],
  dataChangedIds: ['chart2'],
}));
await assertStoppedFetchHasNoEffects('reload', revision({ requiresConfigReload: true }));
await assertStoppedFetchHasNoEffects('conflict', revision({
  requiresConfigReload: true,
  definitionChangedIds: ['chart1'],
  dataChangedIds: ['chart2'],
}), true);

const restartOldFetch = createDeferred();
const restartEvents = [];
let restartFetchCount = 0;
const restartCoordinator = new AdminDashboardLiveSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => {
    restartFetchCount += 1;
    if (restartFetchCount === 1) return restartOldFetch.promise;
    return { status: 200, etag: '"new"', data: revision({ journalRevision: 'new' }) };
  },
  onRevisionAccepted: (accepted) => restartEvents.push(['accepted', accepted.journalRevision]),
});
restartCoordinator.start();
const oldRun = restartCoordinator.checkNow();
await Promise.resolve();
restartCoordinator.stop();
restartCoordinator.start();
restartOldFetch.resolve({ status: 200, etag: '"old"', data: revision({ journalRevision: 'old' }) });
await oldRun;
assert.deepEqual(restartEvents, [], 'stop -> start 后旧 lifecycle 响应不得影响新 run');
await restartCoordinator.checkNow();
assert.deepEqual(restartEvents, [['accepted', 'new']], '新 lifecycle 只能接受自己的 revision');
assert.equal(restartCoordinator.getCurrentRevision()?.journalRevision, 'new');

const removeGate = createDeferred();
const boundaryEvents = [];
const boundaryRequestedEtags = [];
let boundaryFetchCount = 0;
const boundaryCoordinator = new AdminDashboardLiveSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async (etag) => {
    boundaryRequestedEtags.push(etag);
    boundaryFetchCount += 1;
    if (boundaryFetchCount > 1) return { status: 304, etag: undefined, data: null };
    return {
      status: 200,
      etag: '"boundary"',
      data: revision({
        removedIds: ['removed-chart'],
        definitionChangedIds: ['chart1'],
        dataChangedIds: ['chart2'],
      }),
    };
  },
  onRemoveComponents: async () => {
    boundaryEvents.push('remove-start');
    await removeGate.promise;
  },
  onFetchComponentDefinitions: async () => {
    boundaryEvents.push('fetch-definitions');
    return [];
  },
  onRefreshData: () => boundaryEvents.push('refresh'),
  onRevisionAccepted: () => boundaryEvents.push('accepted'),
});
boundaryCoordinator.start();
const boundaryRun = boundaryCoordinator.checkNow();
while (!boundaryEvents.includes('remove-start')) await Promise.resolve();
boundaryCoordinator.stop();
removeGate.resolve();
await boundaryRun;
assert.deepEqual(
  boundaryEvents,
  ['remove-start'],
  'applyRevision callback await 后发现 stop 必须停止后续 merge/refresh/accepted',
);
assert.equal(boundaryCoordinator.getCurrentRevision(), null, '中途 stop 不得提交 currentRevision');
boundaryCoordinator.start();
await boundaryCoordinator.checkNow();
assert.equal(boundaryRequestedEtags[1], undefined, '中途 stop 不得把旧 response ETag 带入新 lifecycle');

const acceptedGate = createDeferred();
const acceptedEvents = [];
const acceptedBoundaryCoordinator = new AdminDashboardLiveSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({
    status: 200,
    etag: '"accepted-boundary"',
    data: revision({ journalRevision: 'accepted-boundary' }),
  }),
  onRevisionAccepted: async () => {
    acceptedEvents.push('accepted-start');
    await acceptedGate.promise;
  },
});
acceptedBoundaryCoordinator.start();
const acceptedBoundaryRun = acceptedBoundaryCoordinator.checkNow();
while (!acceptedEvents.includes('accepted-start')) await Promise.resolve();
acceptedBoundaryCoordinator.stop();
acceptedGate.resolve();
await acceptedBoundaryRun;
assert.equal(acceptedBoundaryCoordinator.getCurrentRevision(), null, 'accepted callback await 中 stop 不得提交 currentRevision');

const reloadAccepted = [];
const reloadRequestedEtags = [];
let reloadFetchCount = 0;
let reloadCoordinator;
const freshReloadRevision = revision({ dashboardConfigRevision: '6', journalRevision: '13' });
reloadCoordinator = new AdminDashboardLiveSyncCoordinator({
  initialRevision: revision({ dashboardConfigRevision: '4', journalRevision: '11' }),
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async (etag) => {
    reloadRequestedEtags.push(etag);
    reloadFetchCount += 1;
    if (reloadFetchCount === 1) {
      return {
        status: 200,
        etag: '"poll-12"',
        data: revision({
          dashboardConfigRevision: '5',
          journalRevision: '12',
          requiresConfigReload: true,
        }),
      };
    }
    return { status: 304, etag: undefined, data: null };
  },
  onReloadConfig: async () => {
    reloadCoordinator.setEtag('"reload-13"');
    reloadCoordinator.setCurrentRevision(freshReloadRevision);
  },
  onRevisionAccepted: (next, etag) => reloadAccepted.push([next.journalRevision, etag]),
});
await reloadCoordinator.checkNow();
assert.equal(
  reloadCoordinator.getCurrentRevision()?.journalRevision,
  '13',
  'reload 内取得的更新 revision 必须胜出',
);
assert.deepEqual(reloadAccepted, [], 'poll-12 已被 reload-13 取代，不得再次 accepted');
await reloadCoordinator.checkNow();
assert.equal(reloadRequestedEtags[1], '"reload-13"', '后续轮询必须使用 reload 提交的 ETag');

const localSaveFetch = createDeferred();
const localSaveAccepted = [];
const localSaveRequestedEtags = [];
let localSaveFetchCount = 0;
const localSaveCoordinator = new AdminDashboardLiveSyncCoordinator({
  initialRevision: revision({ dashboardConfigRevision: '4', journalRevision: '11' }),
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async (etag) => {
    localSaveRequestedEtags.push(etag);
    localSaveFetchCount += 1;
    if (localSaveFetchCount === 1) return localSaveFetch.promise;
    return { status: 304, etag: undefined, data: null };
  },
  onRevisionAccepted: (next, etag) => localSaveAccepted.push([next.journalRevision, etag]),
});
localSaveCoordinator.setEtag('"before-save"');
const localSaveOldRun = localSaveCoordinator.checkNow();
await Promise.resolve();
localSaveCoordinator.acknowledgeLocalConfigSave({
  configRevision: '6',
  journalRevision: '13',
});
localSaveFetch.resolve({
  status: 200,
  etag: '"poll-12"',
  data: revision({ dashboardConfigRevision: '5', journalRevision: '12' }),
});
await localSaveOldRun;
assert.equal(
  localSaveCoordinator.getCurrentRevision()?.journalRevision,
  '13',
  '本地保存确认的新 revision 不得被在途旧 poll 回退',
);
assert.deepEqual(localSaveAccepted, [], '本地保存后返回的旧 poll 不得再次 accepted');
await localSaveCoordinator.checkNow();
assert.equal(
  localSaveRequestedEtags[1],
  '"before-save"',
  '本地保存后返回的旧 poll ETag 不得进入下一轮请求',
);

const emptyInitialSaveFetch = createDeferred();
const emptyInitialSaveAccepted = [];
let emptyInitialSaveFetchCount = 0;
const emptyInitialSaveCoordinator = new AdminDashboardLiveSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: () => {
    emptyInitialSaveFetchCount += 1;
    return emptyInitialSaveFetch.promise;
  },
  onRevisionAccepted: (next) => emptyInitialSaveAccepted.push(next.journalRevision),
});
const emptyInitialSaveOldRun = emptyInitialSaveCoordinator.checkNow();
assert.equal(emptyInitialSaveFetchCount, 1, '无 initialRevision 的旧 poll 必须先进入在途状态');
emptyInitialSaveCoordinator.acknowledgeLocalConfigSave({
  configRevision: '6',
  journalRevision: '13',
});
emptyInitialSaveFetch.resolve({
  status: 200,
  etag: '"poll-12"',
  data: revision({ dashboardConfigRevision: '5', journalRevision: '12' }),
});
await emptyInitialSaveOldRun;
assert.deepEqual(
  emptyInitialSaveAccepted,
  [],
  '无 initialRevision 时本地保存确认仍必须使在途旧 poll 失效',
);
assert.equal(
  emptyInitialSaveCoordinator.getCurrentRevision(),
  null,
  '不完整保存回执不得合成 revision，旧 poll 也不得回填 currentRevision',
);

console.log('dashboard admin live sync tests passed');
