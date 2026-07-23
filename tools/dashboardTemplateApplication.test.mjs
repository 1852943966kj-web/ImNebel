import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-template-application-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('templateApplication.mjs', outdir);
await build({
  entryPoints: ['apps/admin/src/views/dashboard-center/template-market/templateApplication.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  applyTemplateToNewDashboard,
  replaceDashboardWithTemplate,
  undoTemplateApplication,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

const template = {
  id: 'application-fixture',
  version: 1,
  name: '应用编排样板',
  description: '测试模板应用编排',
  industry: 'ecommerce',
  style: 'clear-operations',
  form: 'single-page',
  themeId: 'platform-operations-light',
  canvas: { width: 1920, height: 1080, grid: 10 },
  pages: [{ id: 'overview', name: '总览', order: 1 }],
  analysisSlots: [{ id: 'main', label: '经营分析表', required: true }],
  fieldRoles: [
    { id: 'date', label: '日期', analysisSlotId: 'main', role: 'dimension', expectedTypes: ['date'], required: true, aliases: ['统计日期'] },
    { id: 'sales', label: '销售额', analysisSlotId: 'main', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', required: true, aliases: ['GMV'] },
  ],
  filterContexts: [],
  assets: { thumbnail: '/dashboard-templates/thumbnails/application-fixture.png', entries: [] },
  demoFixtureId: 'application-fixture',
  components: [{
    id: 'sales-trend',
    pageId: 'overview',
    kind: 'chart',
    label: '销售趋势',
    position: { x: 2, y: 8, sizeX: 92, sizeY: 42 },
    requiredRoleIds: ['date', 'sales'],
    optional: false,
    chart: {
      analysisSlotId: 'main',
      chartType: 'line',
      title: '销售趋势',
      dimensions: [{ id: 'date', fieldRoleId: 'date' }],
      measures: [{ id: 'sales', kind: 'value', fieldRoleId: 'sales', aggregation: 'SUM' }],
      encodings: { x: ['date'], y: ['sales'], line: ['sales'] },
      visual: {},
      interaction: {},
    },
  }],
  fingerprint: 'application-fixture-v1',
};

const mapping = {
  analysisSlots: { main: { analysisTableId: 'analysis-main', datasetId: 'dataset-main' } },
  fields: {
    date: { field: 'date', displayName: '日期', type: 'date' },
    sales: { field: 'sales', displayName: '销售额', type: 'number' },
  },
  confirmedRoleIds: ['date', 'sales'],
};

const newDashboardForm = {
  dashboardCode: 'TPL_APP_001',
  dashboardName: '模板应用看板',
  description: '由模板创建',
};

const revision = {
  status: 200,
  data: { dashboardId: 'dashboard-1', dashboardConfigRevision: '7', journalRevision: '3', components: [] },
};

const replaceCalls = [];
const replaceAudit = [];
const replaceResult = await replaceDashboardWithTemplate({
  dashboardId: 'dashboard-1',
  template,
  mapping,
}, {
  getDashboardConfig: async () => {
    replaceCalls.push('get-config');
    return { components: [], filters: [], interactions: [], drilldowns: [] };
  },
  getDashboardRevisions: async (dashboardId, since) => {
    assert.equal(dashboardId, 'dashboard-1');
    assert.equal(since, '0');
    replaceCalls.push('get-revision');
    return revision;
  },
  saveDashboardVersion: async () => {
    replaceCalls.push('save-version');
    return { versionId: 'working-2', versionNo: 2, snapshotVersionId: 'snapshot-1', snapshotVersionNo: 1 };
  },
  saveDashboardConfig: async (_dashboardId, config, configRevision) => {
    replaceCalls.push('save-config');
    replaceAudit.push('save-config');
    assert.equal(configRevision, '7');
    assert.equal(config.templateOrigin.templateId, template.id);
    assert.equal(JSON.stringify(config).includes('previewOnly'), false);
    return { configRevision: '8' };
  },
  assertNoTemplateDemoLeak: (config) => {
    replaceAudit.push('audit');
    assert.equal(JSON.stringify(config).includes('template-preview-only'), false);
    return true;
  },
});

assert.deepEqual(replaceCalls, [
  'get-config',
  'get-revision',
  'save-version',
  'save-config',
]);
assert.deepEqual(replaceAudit, ['audit', 'save-config']);
assert.equal(replaceResult.status, 'success');
assert.equal(replaceResult.snapshotVersionId, 'snapshot-1');

let saveAfterSnapshotFailure = 0;
const snapshotFailure = await replaceDashboardWithTemplate({
  dashboardId: 'dashboard-1', template, mapping,
}, {
  getDashboardConfig: async () => ({ components: [], filters: [], interactions: [], drilldowns: [] }),
  getDashboardRevisions: async () => revision,
  saveDashboardVersion: async () => { throw new Error('snapshot failed'); },
  saveDashboardConfig: async () => { saveAfterSnapshotFailure += 1; return { configRevision: '8' }; },
});
assert.equal(snapshotFailure.status, 'error');
assert.equal(saveAfterSnapshotFailure, 0, '快照失败后绝不能保存模板配置');

let conflictSaveCalls = 0;
const conflictResult = await replaceDashboardWithTemplate({
  dashboardId: 'dashboard-1', template, mapping,
}, {
  getDashboardConfig: async () => ({ components: [], filters: [], interactions: [], drilldowns: [] }),
  getDashboardRevisions: async () => revision,
  saveDashboardVersion: async () => ({ versionId: 'working-2', versionNo: 2, snapshotVersionId: 'snapshot-1', snapshotVersionNo: 1 }),
  saveDashboardConfig: async () => {
    conflictSaveCalls += 1;
    const error = new Error('revision conflict');
    error.response = { status: 409 };
    throw error;
  },
});
assert.equal(conflictResult.status, 'conflict');
assert.equal(conflictSaveCalls, 1, '版本冲突不得盲目重试');

let createCalls = 0;
let createConfigAttempts = 0;
const createAudit = [];
const createDependencies = {
  createDashboard: async () => {
    createCalls += 1;
    return { dashboardId: 'created-dashboard' };
  },
  getDashboardRevisions: async () => ({
    ...revision,
    data: { ...revision.data, dashboardId: 'created-dashboard', dashboardConfigRevision: '1' },
  }),
  saveDashboardConfig: async () => {
    createConfigAttempts += 1;
    createAudit.push('save-config');
    if (createConfigAttempts === 1) throw new Error('temporary save failure');
    return { configRevision: '2' };
  },
  assertNoTemplateDemoLeak: () => {
    createAudit.push('audit');
    return true;
  },
};
const firstCreate = await applyTemplateToNewDashboard({
  template, mapping, dashboard: newDashboardForm,
}, createDependencies);
assert.equal(firstCreate.status, 'error');
assert.deepEqual(firstCreate.retryState, { dashboardId: 'created-dashboard' });
const retriedCreate = await applyTemplateToNewDashboard({
  template,
  mapping,
  dashboard: newDashboardForm,
  retryState: firstCreate.retryState,
}, createDependencies);
assert.equal(retriedCreate.status, 'success');
assert.equal(retriedCreate.dashboardId, 'created-dashboard');
assert.equal(createCalls, 1, '配置保存重试必须复用已经创建的看板');
assert.deepEqual(createAudit, ['audit', 'save-config', 'audit', 'save-config']);

let missingRevisionSaveCalls = 0;
const missingRevisionResult = await applyTemplateToNewDashboard({
  template, mapping, dashboard: newDashboardForm,
}, {
  createDashboard: async () => ({ dashboardId: 'missing-revision-dashboard' }),
  getDashboardRevisions: async () => ({ status: 200, data: null }),
  saveDashboardConfig: async () => { missingRevisionSaveCalls += 1; return { configRevision: '2' }; },
});
assert.equal(missingRevisionResult.status, 'error');
assert.equal(missingRevisionResult.code, 'MISSING_CONFIG_REVISION');
assert.equal(missingRevisionSaveCalls, 0);
assert.deepEqual(missingRevisionResult.retryState, { dashboardId: 'missing-revision-dashboard' });

const snapshotConfig = {
  canvasStyle: { width: 1920, height: 1080, scale: 1, backgroundColor: '#fff', backgroundImage: null, grid: 10 },
  components: [{ id: 'old', componentCode: 'old', component: 'UserView', innerType: 'chart', label: '旧图表' }],
  filters: [], interactions: [], drilldowns: [],
};
const undoCalls = [];
const undoAudit = [];
const undoResult = await undoTemplateApplication({
  dashboardId: 'dashboard-1',
  snapshotVersionId: 'snapshot-exact',
}, {
  getDashboardVersions: async () => {
    undoCalls.push('get-versions');
    return [
      { id: 'other', dashboardId: 'dashboard-1', versionNo: 3, configJson: { components: [] }, isCurrent: true },
      { id: 'snapshot-exact', dashboardId: 'dashboard-1', versionNo: 1, configJson: snapshotConfig, isCurrent: false },
    ];
  },
  getDashboardRevisions: async (_dashboardId, since) => {
    assert.equal(since, '0');
    undoCalls.push('get-revision');
    return revision;
  },
  saveDashboardConfig: async (_dashboardId, config, configRevision) => {
    undoCalls.push('save-config');
    undoAudit.push('save-config');
    assert.deepEqual(config, snapshotConfig);
    assert.equal(configRevision, '7');
    return { configRevision: '8' };
  },
  assertNoTemplateDemoLeak: () => {
    undoAudit.push('audit');
    return true;
  },
});
assert.equal(undoResult.status, 'success');
assert.deepEqual(undoCalls, ['get-versions', 'get-revision', 'save-config']);
assert.deepEqual(undoAudit, ['audit', 'save-config']);

console.log('dashboard template application tests passed');
