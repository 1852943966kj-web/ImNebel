import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-portal-publish-revision-sync-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('usePortalRevisionSync.mjs', outdir);

await build({
  entryPoints: ['apps/portal/src/composables/usePortalRevisionSync.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  PortalRevisionSyncCoordinator,
  acceptPortalDataResponse,
  nextPortalPollDelayMs,
  portalThemeFromSnapshot,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.equal(nextPortalPollDelayMs(0), 8000);
assert.equal(nextPortalPollDelayMs(0.5), 10000);
assert.equal(nextPortalPollDelayMs(1), 12000);

const hiddenTimers = [];
const hiddenCoordinator = new PortalRevisionSyncCoordinator({
  isVisible: () => false,
  setTimer: (callback, delay) => {
    hiddenTimers.push({ callback, delay });
    return hiddenTimers.length;
  },
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 304, etag: '"same"', data: null }),
});
hiddenCoordinator.start();
assert.equal(hiddenTimers.length, 0, 'hidden pages must not schedule polling');

let focusChecks = 0;
const focusCoordinator = new PortalRevisionSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => {
    focusChecks += 1;
    return { status: 304, etag: '"same"', data: null };
  },
});
await focusCoordinator.handleFocus();
assert.equal(focusChecks, 1, 'focus should check immediately');

let releaseSingleFlight;
let singleFlightFetches = 0;
const singleFlightCoordinator = new PortalRevisionSyncCoordinator({
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => {
    singleFlightFetches += 1;
    return new Promise((resolve) => {
      releaseSingleFlight = resolve;
    });
  },
});
const firstSingleFlight = singleFlightCoordinator.checkNow();
const secondSingleFlight = singleFlightCoordinator.checkNow();
await Promise.resolve();
assert.equal(singleFlightFetches, 1, 'overlapping revision checks must share one request');
releaseSingleFlight({ status: 304, etag: '"same"', data: null });
await Promise.all([firstSingleFlight, secondSingleFlight]);

let releaseStaleRouteCheck;
const staleRouteCoordinator = new PortalRevisionSyncCoordinator({
  initialRevision: { dashboardId: 'dash1', publishRevision: '4', dataRevision: '1', permissionRevision: '1' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => new Promise((resolve) => {
    releaseStaleRouteCheck = resolve;
  }),
});
const staleRouteCheck = staleRouteCoordinator.checkNow();
await Promise.resolve();
const routeTwoRevision = {
  dashboardId: 'dash2', publishRevision: '8', dataRevision: '1', permissionRevision: '1',
};
staleRouteCoordinator.setCurrentRevision(routeTwoRevision);
staleRouteCoordinator.setEtag(undefined);
releaseStaleRouteCheck({
  status: 200,
  etag: '"dash1-new"',
  data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '2' },
});
await staleRouteCheck;
assert.deepEqual(
  staleRouteCoordinator.getCurrentRevision(),
  routeTwoRevision,
  'a stale response from the previous route must not replace the current dashboard identity',
);

assert.equal(acceptPortalDataResponse({ publishRevision: '4' }, '5'), false);
assert.equal(acceptPortalDataResponse({ publishRevision: '5' }, '5'), true);

let reloads = 0;
let refreshes = 0;
const revisionResponses = [
  { status: 200, etag: '"p5"', data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '1', permissionRevision: '1' } },
  { status: 200, etag: '"d2"', data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1' } },
];
const coordinator = new PortalRevisionSyncCoordinator({
  initialRevision: { dashboardId: 'dash1', publishRevision: '4', dataRevision: '1', permissionRevision: '1' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => revisionResponses.shift() ?? { status: 304, etag: '"same"', data: null },
  onReload: () => {
    reloads += 1;
  },
  onRefreshData: () => {
    refreshes += 1;
  },
});
await coordinator.checkNow();
assert.equal(reloads, 1, 'active publish change should trigger exactly one full reload');
assert.equal(refreshes, 0, 'publish change should not run data-only refresh');
assert.deepEqual(coordinator.getCurrentRevision(), {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '1', permissionRevision: '1',
});
await coordinator.checkNow();
assert.equal(reloads, 1, 'data-only revision should not reload definitions');
assert.equal(refreshes, 1, 'data-only revision should refresh component data');

const failedRefreshEtags = [];
let failedRefreshAttempts = 0;
const previousDataRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '1', permissionRevision: '1',
};
const nextDataRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1',
};
const failedRefreshCoordinator = new PortalRevisionSyncCoordinator({
  initialRevision: previousDataRevision,
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async (etag) => {
    failedRefreshEtags.push(etag);
    return { status: 200, etag: '"data-2"', data: nextDataRevision };
  },
  onRefreshData: async () => {
    failedRefreshAttempts += 1;
    if (failedRefreshAttempts === 1) throw new Error('data refresh failed');
  },
});
failedRefreshCoordinator.setEtag('"data-1"');
await assert.rejects(failedRefreshCoordinator.checkNow(), /data refresh failed/);
assert.deepEqual(
  failedRefreshCoordinator.getCurrentRevision(),
  previousDataRevision,
  'failed data refresh must leave the committed revision unchanged',
);
await failedRefreshCoordinator.checkNow();
assert.deepEqual(
  failedRefreshEtags,
  ['"data-1"', '"data-1"'],
  'failed data refresh must retry with the previous ETag',
);
assert.deepEqual(failedRefreshCoordinator.getCurrentRevision(), nextDataRevision);

let permissionRevalidations = 0;
let permissionDataRefreshes = 0;
const previousPermissionRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1',
};
const nextPermissionRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '3', permissionRevision: '2',
};
const permissionCoordinator = new PortalRevisionSyncCoordinator({
  initialRevision: previousPermissionRevision,
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 200, etag: '"permission-2"', data: nextPermissionRevision }),
  onRefreshData: () => {
    permissionDataRefreshes += 1;
  },
  onRevalidatePermission: async () => {
    permissionRevalidations += 1;
    assert.deepEqual(
      permissionCoordinator.getCurrentRevision(),
      previousPermissionRevision,
      'permission revalidation must run before committing the new identity',
    );
  },
});
await permissionCoordinator.checkNow();
assert.equal(permissionRevalidations, 1, 'permission changes require a dedicated revalidation callback');
assert.equal(permissionDataRefreshes, 0, 'permission changes must not use the data-only refresh callback');
assert.deepEqual(permissionCoordinator.getCurrentRevision(), nextPermissionRevision);

const viewSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
assert.match(viewSource, /onRevalidatePermission\s*:/, 'Portal view must clear and revalidate on permission changes');
assert.doesNotMatch(viewSource, /onReload:\s*\(\)\s*=>\s*\{\s*void loadAll\(\)/, 'reload callback must return the real load promise');
assert.doesNotMatch(viewSource, /onRefreshData:\s*\(\)\s*=>\s*\{[\s\S]*?void fetchComponentData\(/, 'data callback must return the real refresh promise');
assert.match(viewSource, /clearProtectedPortalState/, 'permission denial must clear protected dashboard state');

const portalApiSource = await readFile('apps/portal/src/services/api.ts', 'utf8');
assert.match(portalApiSource, /parseApiEnvelope/, 'raw requests must distinguish wrapped and bare JSON responses');
assert.match(portalApiSource, /response\.ok/, 'raw requests must reject HTTP errors such as permission revocation');

const frozenTheme = portalThemeFromSnapshot(
  {
    id: 'soft-signal',
    version: 99,
    chart: { palette: ['#ABCDEF'], axis: '#111111', grid: '#222222', barRadius: 7 },
    canvas: { background: '#FAFAFA' },
    surface: { component: '#FEFEFE' },
    border: { subtle: '#CCCCCC' },
    text: { primary: '#010101', secondary: '#020202', muted: '#030303' },
    tooltip: { background: '#040404', text: '#FFFFFF' },
  },
  {
    id: 'soft-signal',
    version: 1,
    palette: ['#000000'],
    canvas: { backgroundColor: '#000000' },
    component: { backgroundColor: '#000000', borderColor: '#000000', borderRadius: 1, boxShadow: 'none' },
    text: { primary: '#000000', secondary: '#000000', muted: '#000000' },
    chart: {
      axisColor: '#000000',
      splitLineColor: '#000000',
      showGridLines: true,
      roundedBars: false,
      barRadius: 1,
      tooltipBackground: '#000000',
      tooltipText: '#000000',
    },
  },
);
assert.equal(frozenTheme.version, 99);
assert.equal(frozenTheme.palette[0], '#ABCDEF');
assert.equal(frozenTheme.canvas.backgroundColor, '#FAFAFA');
assert.equal(frozenTheme.text.primary, '#010101');

console.log('portal publish revision sync tests passed');
