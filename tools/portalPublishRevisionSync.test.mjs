import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-portal-publish-revision-sync-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('usePortalRevisionSync.mjs', outdir);
const runtimeOutfile = new URL('dashboardRuntime.mjs', outdir);

await build({
  entryPoints: ['apps/portal/src/composables/usePortalRevisionSync.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

await build({
  entryPoints: ['apps/shared/dashboardRuntime.ts'],
  outfile: fileURLToPath(runtimeOutfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  PortalRevisionSyncCoordinator,
  acceptPortalDataResponse,
  enforcePortalPartialDataGuard,
  hasExactPortalComponentSet,
  nextPortalPollDelayMs,
  parsePortalRevisionIdentity,
  portalDashboardDataComponentIds,
  portalThemeFromSnapshot,
  resolvePortalDataApplyPlan,
  resolvePortalPartialDataGuard,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);
const { DashboardRequestCoordinator } = await import(pathToFileURL(fileURLToPath(runtimeOutfile)).href);

const completeRevisionIdentity = {
  dashboardId: 'dashboard-identity-contract',
  publishRevision: '7',
  dataRevision: '11',
  permissionRevision: '13',
  dashboardConfigRevision: '17',
  presentationPolicyVersion: 'adaptive-reading-v1',
  presentationPolicyFingerprint: 'sha256:identity-contract',
};
assert.deepEqual(parsePortalRevisionIdentity(completeRevisionIdentity), completeRevisionIdentity);
for (const key of Object.keys(completeRevisionIdentity)) {
  const missing = { ...completeRevisionIdentity };
  delete missing[key];
  assert.equal(parsePortalRevisionIdentity(missing), null, `revision identity must reject a missing ${key}`);
  assert.equal(
    parsePortalRevisionIdentity({ ...completeRevisionIdentity, [key]: '   ' }),
    null,
    `revision identity must reject an empty ${key}`,
  );
}
assert.equal(parsePortalRevisionIdentity(null), null);
assert.equal(parsePortalRevisionIdentity('not-an-identity'), null);

assert.deepEqual(
  portalDashboardDataComponentIds([
    { id: 'page-one-filter', innerType: 'filter', pageId: 'page-1' },
    { id: 'page-two-chart', innerType: 'chart', pageId: 'page-2' },
    { componentCode: 'page-three-metric', innerType: 'metricCard', pageId: 'page-3' },
    { id: 'page-three-text', innerType: 'text', pageId: 'page-3' },
  ]),
  ['page-two-chart', 'page-three-metric'],
  'a coordinated data revision refresh must target every data component across dashboard pages even when the current page has none',
);

const interleavedRequestCoordinator = new DashboardRequestCoordinator();
const coordinatedToken = interleavedRequestCoordinator.beginComponentRequest(['chart-a', 'chart-b']);
interleavedRequestCoordinator.beginComponentRequest(['chart-a']);
const coordinatedResponseComponents = [{ id: 'chart-a' }, { id: 'chart-b' }];
const stillCurrentCoordinatedComponents = interleavedRequestCoordinator.currentComponentsFromResponse(
  coordinatedToken,
  coordinatedResponseComponents,
  ['chart-a', 'chart-b'],
);
assert.deepEqual(stillCurrentCoordinatedComponents, [{ id: 'chart-b' }], 'the fixture must reproduce one stale and one current component');
const coordinatedApplyPlan = resolvePortalDataApplyPlan({
  coordinatedRevisionTarget: true,
  expectedComponentIds: ['chart-a', 'chart-b'],
  responseComponents: coordinatedResponseComponents,
  currentResponseComponents: stillCurrentCoordinatedComponents,
  requestStillFullyCurrent: interleavedRequestCoordinator.isCurrentForComponents(coordinatedToken, ['chart-a', 'chart-b']),
});
assert.equal(coordinatedApplyPlan.apply, false, 'a coordinated revision activation must reject the whole response when any component token is stale');
assert.deepEqual(coordinatedApplyPlan.components, [], 'a rejected coordinated response must not expose a partially current component set');

const localApplyPlan = resolvePortalDataApplyPlan({
  coordinatedRevisionTarget: false,
  expectedComponentIds: ['chart-a', 'chart-b'],
  responseComponents: coordinatedResponseComponents,
  currentResponseComponents: stillCurrentCoordinatedComponents,
  requestStillFullyCurrent: false,
});
assert.equal(localApplyPlan.apply, true, 'an ordinary same-revision local request may keep independently current component results');
assert.deepEqual(localApplyPlan.components, [{ id: 'chart-b' }]);

const revision67 = {
  dashboardId: '20',
  publishRevision: '67',
  dataRevision: 'd1',
  permissionRevision: 'p1',
};
const revision68 = { ...revision67, publishRevision: '68' };
const atomicStateEtags = [];
let atomicStateReloads = 0;
const atomicStateCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: revision67 },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async (etag) => {
    atomicStateEtags.push(etag);
    return etag === 'etag-68'
      ? { status: 304, etag: 'etag-68', data: null }
      : { status: 200, etag: 'etag-68', data: revision68 };
  },
  onReload: async () => {
    atomicStateReloads += 1;
    return revision68;
  },
});
await atomicStateCoordinator.checkNow();
atomicStateCoordinator.commitState({ revision: revision67 });
assert.equal(
  atomicStateCoordinator.getState().etag,
  undefined,
  'committing an older content snapshot must atomically discard the newer ETag',
);
await atomicStateCoordinator.checkNow();
assert.notEqual(
  atomicStateCoordinator.getState().revision?.publishRevision,
  '67',
  'discarding a candidate snapshot must leave the next poll able to activate the newer publish',
);
assert.equal(atomicStateReloads, 2);
assert.deepEqual(atomicStateEtags, [undefined, undefined]);

const dataRevision1 = { ...revision68, dataRevision: 'd1' };
const dataRevision2 = { ...revision68, dataRevision: 'd2' };
const activationBoundaryEvents = [];
let activationBoundaryCoordinator;
activationBoundaryCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: dataRevision1, etag: 'etag-d1' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 200, etag: 'etag-d2', data: dataRevision2 }),
  onRefreshData: async () => ({
    revision: dataRevision2,
    commit: () => {
      const committed = activationBoundaryCoordinator.getState();
      activationBoundaryEvents.push(`content:${committed.revision?.dataRevision}:${committed.etag}`);
    },
  }),
  onCommit: (state) => {
    activationBoundaryEvents.push(`identity:${state.revision?.dataRevision}:${state.etag}`);
  },
});
await activationBoundaryCoordinator.checkNow();
assert.deepEqual(
  activationBoundaryEvents,
  ['content:d2:etag-d2', 'identity:d2:etag-d2'],
  'candidate content must activate against the matching revision and ETag before observers are notified',
);

const missingEtagCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: revision67, etag: 'etag-67' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 200, data: revision68 }),
  onReload: async () => revision68,
});
await missingEtagCoordinator.checkNow();
assert.deepEqual(
  missingEtagCoordinator.getState(),
  { revision: revision68, etag: undefined },
  'a successful newer snapshot without an ETag must clear the previous snapshot ETag',
);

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
  initialState: {
    revision: { dashboardId: 'dash1', publishRevision: '4', dataRevision: '1', permissionRevision: '1' },
    etag: '"dash1-old"',
  },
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
staleRouteCoordinator.commitState({ revision: routeTwoRevision });
releaseStaleRouteCheck({
  status: 200,
  etag: '"dash1-new"',
  data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '2' },
});
await staleRouteCheck;
assert.deepEqual(
  staleRouteCoordinator.getState().revision,
  routeTwoRevision,
  'a stale response from the previous route must not replace the current dashboard identity',
);

assert.equal(acceptPortalDataResponse({ publishRevision: '4' }, '5'), false);
assert.equal(acceptPortalDataResponse({ publishRevision: '5' }, '5'), true);
const expectedDataResponseRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1',
};
assert.equal(
  acceptPortalDataResponse(expectedDataResponseRevision, expectedDataResponseRevision),
  true,
  'a response with the complete expected identity must be accepted',
);
assert.equal(
  acceptPortalDataResponse({ ...expectedDataResponseRevision, dataRevision: '1' }, expectedDataResponseRevision),
  false,
  'a response with an old data revision must be rejected before it reaches the canvas',
);
assert.equal(
  acceptPortalDataResponse({ ...expectedDataResponseRevision, permissionRevision: '2' }, expectedDataResponseRevision),
  false,
  'a response with a different permission revision must be rejected before it reaches the canvas',
);
assert.equal(
  acceptPortalDataResponse(
    { ...expectedDataResponseRevision, presentationPolicyFingerprint: 'policy-old' },
    { ...expectedDataResponseRevision, presentationPolicyFingerprint: 'policy-new' },
  ),
  false,
  'optional presentation identity fields are part of the atomic revision identity',
);

const partialRequestRevision = {
  ...expectedDataResponseRevision,
  presentationPolicyVersion: 'policy-1',
  presentationPolicyFingerprint: 'fingerprint-1',
};
const partialDataDriftDecision = resolvePortalPartialDataGuard({
  committedRevision: partialRequestRevision,
  requestRevision: partialRequestRevision,
  responseRevision: { ...partialRequestRevision, dataRevision: '3' },
  coordinatedRevisionTarget: false,
});
assert.deepEqual(
  resolvePortalPartialDataGuard({
    committedRevision: partialRequestRevision,
    requestRevision: partialRequestRevision,
    responseRevision: partialRequestRevision,
    coordinatedRevisionTarget: false,
  }),
  { apply: true, clearProtected: false, reconcile: false },
  'a partial response may merge only when the complete identity is unchanged',
);
assert.deepEqual(
  partialDataDriftDecision,
  { apply: false, clearProtected: false, reconcile: true },
  'a partial response with a newer data revision must stay out of the committed snapshot',
);
assert.deepEqual(
  resolvePortalPartialDataGuard({
    committedRevision: partialRequestRevision,
    requestRevision: partialRequestRevision,
    responseRevision: { ...partialRequestRevision, permissionRevision: '2' },
    coordinatedRevisionTarget: false,
  }),
  { apply: false, clearProtected: true, reconcile: true },
  'a partial response with a new permission revision must clear protected content before reconciliation',
);
assert.deepEqual(
  resolvePortalPartialDataGuard({
    committedRevision: { ...partialRequestRevision, dataRevision: '3' },
    requestRevision: partialRequestRevision,
    responseRevision: partialRequestRevision,
    coordinatedRevisionTarget: false,
  }),
  { apply: false, clearProtected: false, reconcile: false },
  'an ordinary partial response must be discarded when the committed identity advanced in flight',
);
assert.deepEqual(
  resolvePortalPartialDataGuard({
    committedRevision: partialRequestRevision,
    requestRevision: { ...partialRequestRevision, dataRevision: '3' },
    responseRevision: { ...partialRequestRevision, dataRevision: '3' },
    coordinatedRevisionTarget: true,
  }),
  { apply: true, clearProtected: false, reconcile: false },
  'the coordinator may apply its exact target before atomically committing that target identity',
);
const partialGuardState = new PortalRevisionSyncCoordinator({
  initialState: { revision: partialRequestRevision, etag: 'partial-etag-1' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 304, etag: 'partial-etag-1', data: null }),
});
let partialProtectedContentVisible = true;
let partialReconciliations = 0;
assert.equal(
  enforcePortalPartialDataGuard(partialDataDriftDecision, {
    clearProtected: () => { partialProtectedContentVisible = false; },
    reconcile: () => { partialReconciliations += 1; },
  }),
  false,
);
assert.equal(partialProtectedContentVisible, true, 'data revision drift must preserve the complete old snapshot');
assert.equal(partialReconciliations, 1, 'data revision drift must return ownership to the revision coordinator');
assert.deepEqual(
  partialGuardState.getState(),
  { revision: partialRequestRevision, etag: 'partial-etag-1' },
  'rejecting a partial data revision must preserve the old revision and ETag for retry',
);
const permissionDriftDecision = resolvePortalPartialDataGuard({
  committedRevision: partialRequestRevision,
  requestRevision: partialRequestRevision,
  responseRevision: { ...partialRequestRevision, permissionRevision: '2' },
  coordinatedRevisionTarget: false,
});
assert.equal(
  enforcePortalPartialDataGuard(permissionDriftDecision, {
    clearProtected: () => { partialProtectedContentVisible = false; },
    reconcile: () => { partialReconciliations += 1; },
  }),
  false,
);
assert.equal(partialProtectedContentVisible, false, 'permission revision drift must immediately clear protected content');
assert.equal(partialReconciliations, 2, 'permission revision drift must return ownership to the revision coordinator');
assert.deepEqual(
  partialGuardState.getState(),
  { revision: partialRequestRevision, etag: 'partial-etag-1' },
  'permission drift must not commit its identity from a partial response',
);
assert.equal(hasExactPortalComponentSet(['A', 'B'], [{ componentCode: 'B' }, { componentCode: 'A' }]), true);
assert.equal(hasExactPortalComponentSet(['A', 'B'], [{ componentCode: 'A' }, { componentCode: 'A' }]), false);
assert.equal(hasExactPortalComponentSet(['A', 'B'], [{ componentCode: 'A' }]), false);
assert.equal(hasExactPortalComponentSet(['A', 'B'], [{ componentCode: 'A' }, { componentCode: 'C' }]), false);

const mismatchedReloadPrevious = {
  dashboardId: 'dash1', publishRevision: '4', dataRevision: '1', permissionRevision: '1',
};
const mismatchedReloadTarget = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1',
};
const mismatchedReloadCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: mismatchedReloadPrevious, etag: '"publish-4"' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 200, etag: '"publish-5"', data: mismatchedReloadTarget }),
  onReload: async () => mismatchedReloadPrevious,
});
await assert.rejects(
  mismatchedReloadCoordinator.checkNow(),
  /revision identity/i,
  'the coordinator must reject a reload callback that applied a different revision than the poll target',
);
assert.deepEqual(
  mismatchedReloadCoordinator.getState(),
  { revision: mismatchedReloadPrevious, etag: '"publish-4"' },
  'a mismatched applied revision must preserve the previous revision and ETag for retry',
);

const mismatchedRefreshCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: mismatchedReloadPrevious, etag: '"data-1"' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({
    status: 200,
    etag: '"data-2"',
    data: { ...mismatchedReloadPrevious, dataRevision: '2' },
  }),
  onRefreshData: async () => mismatchedReloadPrevious,
});
await assert.rejects(mismatchedRefreshCoordinator.checkNow(), /revision identity/i);
assert.deepEqual(
  mismatchedRefreshCoordinator.getState(),
  { revision: mismatchedReloadPrevious, etag: '"data-1"' },
  'a data refresh that applied the old identity must preserve the old state for retry',
);

const previousPolicyRevision = {
  ...mismatchedReloadPrevious,
  dashboardConfigRevision: 'config-4',
  presentationPolicyFingerprint: 'policy-1',
};
const nextPolicyRevision = {
  ...previousPolicyRevision,
  dashboardConfigRevision: 'config-5',
  presentationPolicyFingerprint: 'policy-2',
};
let policyReloads = 0;
const policyCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: previousPolicyRevision, etag: '"policy-1"' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({ status: 200, etag: '"policy-2"', data: nextPolicyRevision }),
  onReload: async (revision) => {
    policyReloads += 1;
    return revision;
  },
});
await policyCoordinator.checkNow();
assert.equal(policyReloads, 1, 'unclassified full-identity changes must fall back to a complete reload');
assert.deepEqual(policyCoordinator.getState(), { revision: nextPolicyRevision, etag: '"policy-2"' });

let reloads = 0;
let refreshes = 0;
const revisionResponses = [
  { status: 200, etag: '"p5"', data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '1', permissionRevision: '1' } },
  { status: 200, etag: '"d2"', data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1' } },
];
const coordinator = new PortalRevisionSyncCoordinator({
  initialState: {
    revision: { dashboardId: 'dash1', publishRevision: '4', dataRevision: '1', permissionRevision: '1' },
  },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => revisionResponses.shift() ?? { status: 304, etag: '"same"', data: null },
  onReload: (revision) => {
    reloads += 1;
    return revision;
  },
  onRefreshData: (revision) => {
    refreshes += 1;
    return revision;
  },
});
await coordinator.checkNow();
assert.equal(reloads, 1, 'active publish change should trigger exactly one full reload');
assert.equal(refreshes, 0, 'publish change should not run data-only refresh');
assert.deepEqual(coordinator.getState().revision, {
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
  initialState: { revision: previousDataRevision, etag: '"data-1"' },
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
    return nextDataRevision;
  },
});
await assert.rejects(failedRefreshCoordinator.checkNow(), /data refresh failed/);
assert.deepEqual(
  failedRefreshCoordinator.getState(),
  { revision: previousDataRevision, etag: '"data-1"' },
  'failed data refresh must leave the complete committed state unchanged',
);
assert.deepEqual(
  failedRefreshCoordinator.getState().revision,
  previousDataRevision,
  'failed data refresh must leave the committed revision unchanged',
);
await failedRefreshCoordinator.checkNow();
assert.deepEqual(
  failedRefreshEtags,
  ['"data-1"', '"data-1"'],
  'failed data refresh must retry with the previous ETag',
);
assert.deepEqual(failedRefreshCoordinator.getState(), { revision: nextDataRevision, etag: '"data-2"' });

const previousPublishRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1',
};
const nextPublishRevision = {
  dashboardId: 'dash1', publishRevision: '6', dataRevision: '3', permissionRevision: '1',
};
const failedReloadEtags = [];
let failedReloadAttempts = 0;
const failedReloadCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: previousPublishRevision, etag: '"publish-5"' },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async (etag) => {
    failedReloadEtags.push(etag);
    return { status: 200, etag: '"publish-6"', data: nextPublishRevision };
  },
  onReload: async () => {
    failedReloadAttempts += 1;
    if (failedReloadAttempts === 1) throw new Error('full reload failed');
    return nextPublishRevision;
  },
});
await assert.rejects(failedReloadCoordinator.checkNow(), /full reload failed/);
assert.deepEqual(
  failedReloadCoordinator.getState(),
  { revision: previousPublishRevision, etag: '"publish-5"' },
  'failed full reload must preserve the old visible revision and its matching ETag',
);
await failedReloadCoordinator.checkNow();
assert.deepEqual(failedReloadEtags, ['"publish-5"', '"publish-5"']);
assert.deepEqual(failedReloadCoordinator.getState(), { revision: nextPublishRevision, etag: '"publish-6"' });

let permissionRevalidations = 0;
let permissionDataRefreshes = 0;
const previousPermissionRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1',
};
const nextPermissionRevision = {
  dashboardId: 'dash1', publishRevision: '5', dataRevision: '3', permissionRevision: '2',
};
const permissionCoordinator = new PortalRevisionSyncCoordinator({
  initialState: { revision: previousPermissionRevision },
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
      permissionCoordinator.getState().revision,
      previousPermissionRevision,
      'permission revalidation must run before committing the new identity',
    );
    return nextPermissionRevision;
  },
});
await permissionCoordinator.checkNow();
assert.equal(permissionRevalidations, 1, 'permission changes require a dedicated revalidation callback');
assert.equal(permissionDataRefreshes, 0, 'permission changes must not use the data-only refresh callback');
assert.deepEqual(permissionCoordinator.getState().revision, nextPermissionRevision);

let releaseOldReload;
const newestRouteRevision = {
  dashboardId: 'dash2', publishRevision: '9', dataRevision: '1', permissionRevision: '1',
};
const oldReloadCoordinator = new PortalRevisionSyncCoordinator({
  initialState: {
    revision: { dashboardId: 'dash1', publishRevision: '4', dataRevision: '1', permissionRevision: '1' },
    etag: '"dash1-4"',
  },
  isVisible: () => true,
  setTimer: () => 1,
  clearTimer: () => {},
  fetchRevision: async () => ({
    status: 200,
    etag: '"dash1-5"',
    data: { dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1' },
  }),
  onReload: async () => new Promise((resolve) => {
    releaseOldReload = resolve;
  }),
});
const oldReload = oldReloadCoordinator.checkNow();
await Promise.resolve();
oldReloadCoordinator.commitState({ revision: newestRouteRevision, etag: '"dash2-9"' });
releaseOldReload({ dashboardId: 'dash1', publishRevision: '5', dataRevision: '2', permissionRevision: '1' });
await oldReload;
assert.deepEqual(
  oldReloadCoordinator.getState(),
  { revision: newestRouteRevision, etag: '"dash2-9"' },
  'an old full load must not replace the state committed for a newer route',
);

const viewSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const publishActivationQaSource = await readFile('tools/portalPublishActivationQa.mjs', 'utf8');
const dataRevisionQaSource = await readFile('tools/portalDataRevisionAtomicQa.mjs', 'utf8');
assert.match(publishActivationQaSource, /injectedRevisionMismatchCompletedAt/, 'wrong-identity QA must record completion after the response is fulfilled');
assert.match(publishActivationQaSource, /visibleChartDataSummary/, 'wrong-identity QA must compare every visible chart data summary');
assert.match(publishActivationQaSource, /restorationPublish/, 'publish QA must restore and verify the original analysis before reporting success');
assert.match(publishActivationQaSource, /throw cleanupError/, 'cleanup failure must fail the publish QA instead of being logged and ignored');
assert.match(dataRevisionQaSource, /permissionTriggeredAt/, 'permission QA must measure clearing from the trigger, not from an already hidden title');
assert.match(dataRevisionQaSource, /permissionClearMs/, 'permission QA must bound the protected-content clearing delay');
assert.match(dataRevisionQaSource, /phase-permission-2/, 'permission QA must prove the new permission identity renders new chart data');
assert.match(dataRevisionQaSource, /responseIdentity/, 'permission QA must record and verify the complete data response identity');
assert.ok(
  (viewSource.match(/parsePortalRevisionIdentity\(/g) || []).length >= 3,
  'detail, data, and revision endpoint responses must use the same strict seven-field identity parser',
);
assert.match(viewSource, /onRevalidatePermission\s*:/, 'Portal view must clear and revalidate on permission changes');
assert.doesNotMatch(viewSource, /onReload:\s*\(\)\s*=>\s*\{\s*void loadAll\(\)/, 'reload callback must return the real load promise');
assert.doesNotMatch(viewSource, /onRefreshData:\s*\(\)\s*=>\s*\{[\s\S]*?void fetchComponentData\(/, 'data callback must return the real refresh promise');
assert.match(viewSource, /onRefreshData:\s*async\s*\(revision\)/, 'data refresh must receive the exact poll target identity');
assert.match(viewSource, /expectedRevision:\s*revision/, 'data refresh must validate the response before applying it');
assert.match(viewSource, /clearProtectedPortalState/, 'permission denial must clear protected dashboard state');
assert.match(viewSource, /type PortalDashboardSnapshot\s*=/, 'Portal full loads must stage one complete candidate snapshot');
assert.match(viewSource, /commitPortalSnapshot\(candidate\)/, 'Portal must replace visible content only after the candidate is complete');
const reloadFunction = viewSource.match(/async function reloadProtectedPortalDashboard[\s\S]*?\n}/)?.[0] || '';
assert.doesNotMatch(reloadFunction, /clearProtectedPortalState\(/, 'normal publish reload must keep the previous snapshot visible while staging');
assert.match(reloadFunction, /deferCommit:\s*true/, 'normal publish reload must return a staged snapshot activation to the coordinator');
assert.doesNotMatch(viewSource, /portalRevisionSync\.(?:setCurrentRevision|setEtag)\(/, 'Portal may not update revision and ETag independently');
const loadAllBlock = viewSource.match(/async function loadAll[\s\S]*?\n}/)?.[0] || '';
assert.match(
  loadAllBlock,
  /initialComponentIds\.length\s*===\s*0[\s\S]*components:\s*\[\][\s\S]*apiPost<DashboardData>/,
  'an empty current page must stage an identity-complete empty data snapshot without asking the backend for an unscoped component set',
);
assert.ok(
  (viewSource.match(/hasExactPortalComponentSet\(/g) || []).length >= 1
    && viewSource.includes('resolvePortalDataApplyPlan({'),
  'initial and incremental data paths must both validate the exact component ID set',
);
assert.doesNotMatch(
  viewSource,
  /currentResponseComponents\.length\s*!==\s*initialComponentIds\.length/,
  'candidate completeness must not use count-only validation',
);
assert.match(
  viewSource,
  /samePortalRevisionIdentity\(detailRevision, dataRevision\)/,
  'detail and data snapshots must share the complete revision identity',
);
const routeLoadBlock = viewSource.match(/async function loadCurrentRouteAndResumeRevisionSync[\s\S]*?\n}/)?.[0] || '';
assert.ok(
  routeLoadBlock.indexOf('portalRevisionSync.stop()') >= 0
    && routeLoadBlock.indexOf('portalRevisionSync.stop()') < routeLoadBlock.indexOf('await loadAll()'),
  'route snapshot loading must pause revision polling before the full load begins',
);
assert.match(routeLoadBlock, /routeGeneration\s*===\s*dashboardRouteGeneration|dashboardRouteGeneration\s*===\s*routeGeneration/, 'only the current route generation may resume polling');
assert.match(routeLoadBlock, /String\(route\.params\.id\s*\|\|\s*['"]['"]\)\s*===\s*dashboardId/, 'polling resume must still belong to the captured dashboard');
assert.ok(
  routeLoadBlock.indexOf('portalRevisionSync.start()') > routeLoadBlock.indexOf('await loadAll()'),
  'revision polling must resume only after the current route full snapshot load settles',
);
const mountedBlock = viewSource.match(/onMounted\(\(\) => \{[\s\S]*?\n}\);/)?.[0] || '';
assert.match(mountedBlock, /loadCurrentRouteAndResumeRevisionSync\(\)/, 'initial mount must use the route-owned load lifecycle');
const routeWatchBlock = viewSource.match(/watch\(\(\) => route\.params\.id,[\s\S]*?\n}\);/)?.[0] || '';
assert.ok(
  routeWatchBlock.indexOf('dashboardRouteGeneration += 1') >= 0
    && routeWatchBlock.indexOf('loadCurrentRouteAndResumeRevisionSync()') > routeWatchBlock.indexOf('dashboardRouteGeneration += 1'),
  'route changes must invalidate the old generation before starting the route-owned load lifecycle',
);
assert.match(viewSource, /let suppressCommittedPageRefresh\s*=\s*false/, 'Portal must distinguish snapshot hydration from user page navigation');
const snapshotCommitBlock = viewSource.match(/function commitPortalSnapshot[\s\S]*?\n}/)?.[0] || '';
assert.ok(
  snapshotCommitBlock.indexOf('suppressCommittedPageRefresh') >= 0
    && snapshotCommitBlock.indexOf('suppressCommittedPageRefresh') < snapshotCommitBlock.indexOf('currentPageId.value = candidate.currentPageId'),
  'snapshot commit must suppress the page watcher before assigning the hydrated page',
);
const pageWatchBlock = viewSource.match(/watch\(currentPageId,[\s\S]*?\n}\);/)?.[0] || '';
assert.match(pageWatchBlock, /if \(suppressCommittedPageRefresh\)/, 'page watcher must consume the one hydration suppression before refreshing data');
const partialDataFetchBlock = viewSource.match(/async function fetchComponentData[\s\S]*?\n}/)?.[0] || '';
assert.match(
  partialDataFetchBlock,
  /requestRevision\s*=\s*options\.expectedRevision\s*\?\?\s*portalRevisionSync\.getState\(\)\.revision/,
  'partial requests must capture the complete committed identity when they start',
);
assert.ok(
  partialDataFetchBlock.indexOf('enforcePortalPartialDataGuard') >= 0
    && partialDataFetchBlock.indexOf('enforcePortalPartialDataGuard') < partialDataFetchBlock.indexOf('currentComponentsFromResponse'),
  'partial response identity must be guarded before any component data is merged',
);
assert.match(partialDataFetchBlock, /clearProtectedPortalState\(\)/, 'permission drift in a partial response must clear protected content immediately');
assert.match(partialDataFetchBlock, /portalRevisionSync\.coordinator\.checkNow\(\)/, 'partial revision drift must reconcile through the revision coordinator');
const coordinatedRefreshBlock = viewSource.match(/onRefreshData:\s*async\s*\(revision\)[\s\S]*?\n\s*},\n\s*onRevalidatePermission/)?.[0] || '';
assert.match(coordinatedRefreshBlock, /portalDashboardDataComponentIds\(activeLayoutComponents\.value\)/, 'coordinated data refresh must target every dashboard page');
assert.match(coordinatedRefreshBlock, /buildAllPagesRuntimePayload\(componentIds,\s*["']dataRevision["']\)/, 'coordinated data refresh must build page-isolated filters and interactions for the dashboard scope');
assert.match(coordinatedRefreshBlock, /buildAllPagesRuntimePayload\([^\n]+\),\s*true,\s*\{/, 'coordinated data refresh must replace the complete data snapshot');
assert.match(coordinatedRefreshBlock, /deferApply:\s*true/, 'coordinated data refresh must return a staged data activation to the coordinator');
assert.match(
  partialDataFetchBlock,
  /options\.deferApply[\s\S]*commit:\s*\(\)\s*=>\s*applyComponentData/,
  'coordinated data must remain immutable until the coordinator commits the matching identity',
);
assert.match(viewSource, /buildDashboardRuntimePayloadForAllPages/, 'Portal must use the shared page-isolated dashboard payload builder');
assert.doesNotMatch(viewSource, /currentPageId:\s*pageScope\s*===\s*["']allPages["']\s*\?\s*undefined/, 'dashboard-wide refresh must not disable page isolation');
assert.match(
  partialDataFetchBlock,
  /resolvePortalDataApplyPlan\([\s\S]*coordinatedRevisionTarget[\s\S]*requestStillFullyCurrent/,
  'coordinated and ordinary local responses must use the explicit atomic-versus-partial application decision',
);
const partialApplyBlock = viewSource.match(/function applyComponentData[\s\S]*?\n}/)?.[0] || '';
assert.doesNotMatch(partialApplyBlock, /commitPortalRevisionState\(/, 'partial component merges must never commit a global revision or ETag');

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
