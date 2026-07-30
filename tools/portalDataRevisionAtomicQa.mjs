import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const fixtureDashboardId = process.env.QA_DASHBOARD_ID || '20';
const virtualDashboardId = 'qa-portal-atomic';
const evidencePath = resolve('artifacts/portal-filter-typography-consistency/phase-a-data-revision-atomic.json');

function unwrap(value) {
  return value?.data ?? value;
}

async function requestJson(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = JSON.parse(await response.text());
  if (!response.ok) throw new Error(`${method} ${path} failed: ${response.status}`);
  return unwrap(payload);
}

function componentId(component) {
  return String(component?.id || component?.componentCode || component?.componentId || '').trim();
}

function componentAliases(component) {
  return [component?.id, component?.componentCode, component?.componentId]
    .map((value) => String(value || '').trim())
    .filter(Boolean);
}

function isDataComponent(component) {
  const kind = String(component?.innerType || component?.componentType || '').trim();
  return kind === 'chart' || kind === 'metricCard';
}

async function waitFor(predicate, timeoutMs, message) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const result = await predicate();
    if (result) return result;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
  }
  throw new Error(message);
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

const login = await requestJson('/api/common/auth/login', {
  method: 'POST',
  body: {
    username: process.env.QA_USERNAME || 'admin',
    password: process.env.QA_PASSWORD || 'admin123',
  },
});
assert.ok(login.accessToken, 'login must return an access token');
const token = login.accessToken;
const fixtureDetail = await requestJson(`/api/portal/dashboards/${fixtureDashboardId}`, { token });
const fixtureDataIds = fixtureDetail.components.filter(isDataComponent).map(componentId).filter(Boolean);
assert.ok(fixtureDataIds.length >= 2, 'the fixture dashboard must contain data components on at least two QA pages');
const fixtureData = await requestJson(`/api/portal/dashboards/${fixtureDashboardId}/data`, {
  method: 'POST',
  token,
  body: {
    publishRevision: fixtureDetail.publishRevision,
    componentIds: fixtureDataIds,
    filters: {},
    interactionFilters: {},
    drillStates: {},
    refreshReason: 'atomicQaFixture',
  },
});

const pages = [
  { id: 'page-empty', name: '空白页', order: 1 },
  { id: 'page-data-one', name: '数据页一', order: 2 },
  { id: 'page-data-two', name: '数据页二', order: 3 },
];
const fixtureDataIdSet = new Set(fixtureDataIds);
let dataComponentIndex = 0;
const mappedComponents = fixtureDetail.components.map((component) => {
  const id = componentId(component);
  if (!fixtureDataIdSet.has(id)) return { ...component, pageId: 'page-data-one' };
  const pageId = dataComponentIndex % 2 === 0 ? 'page-data-one' : 'page-data-two';
  dataComponentIndex += 1;
  return { ...component, pageId };
});
const pageOneDataComponentIds = mappedComponents
  .filter((component) => component?.attr?.isShow !== false)
  .filter((component) => component.pageId === 'page-data-one' && isDataComponent(component))
  .map(componentId)
  .filter(Boolean);
const pageTwoDataComponentIds = mappedComponents
  .filter((component) => component?.attr?.isShow !== false)
  .filter((component) => component.pageId === 'page-data-two' && isDataComponent(component))
  .map(componentId)
  .filter(Boolean);
assert.ok(pageOneDataComponentIds.length > 0 && pageTwoDataComponentIds.length > 0, 'both QA data pages must contain data components');
const pageOneFilterId = 'qa-page-one-filter';
const pageOneFilterTargetId = pageOneDataComponentIds[0];
const pageTwoFilterTargetId = pageTwoDataComponentIds[0];
const pageOneFilter = {
  id: pageOneFilterId,
  componentCode: pageOneFilterId,
  componentType: 'filter',
  innerType: 'filter',
  label: '页面隔离筛选',
  title: '页面隔离筛选',
  pageId: 'page-data-one',
  x: 0,
  y: 0,
  sizeX: 4,
  sizeY: 1,
  attr: { isShow: true },
  filterConfig: {
    filterType: 'select',
    title: '页面隔离筛选',
    optionSource: {
      mode: 'static',
      options: [{ label: '已选范围', value: 'selected-scope' }],
    },
    targetMappings: [
      { componentId: pageOneFilterTargetId, field: 'qa_scope', status: 'ok' },
      { componentId: pageTwoFilterTargetId, field: 'qa_scope', status: 'ok' },
    ],
  },
};
const components = [...mappedComponents, pageOneFilter];
const allDataComponentIds = components
  .filter((component) => component?.attr?.isShow !== false)
  .filter(isDataComponent)
  .map(componentId)
  .filter(Boolean);
const stateDefinitions = {
  base: { dataRevision: 'atomic-data-1', permissionRevision: 'atomic-permission-1', etag: '"atomic-base"', marker: 'phase-base' },
  data: { dataRevision: 'atomic-data-2', permissionRevision: 'atomic-permission-1', etag: '"atomic-data-2"', marker: 'phase-data-2' },
  permission: { dataRevision: 'atomic-data-2', permissionRevision: 'atomic-permission-2', etag: '"atomic-permission-2"', marker: 'phase-permission-2' },
};
let activeState = 'base';
let permissionDetailDelayUsed = false;
const requests = { revisions: [], data: [], details: [] };

function identityFor(stateName = activeState) {
  const state = stateDefinitions[stateName];
  return {
    dashboardId: virtualDashboardId,
    publishRevision: String(fixtureDetail.publishRevision),
    dashboardConfigRevision: String(fixtureDetail.dashboardConfigRevision || fixtureDetail.publishRevision),
    dataRevision: state.dataRevision,
    permissionRevision: state.permissionRevision,
    presentationPolicyVersion: fixtureDetail.presentationPolicyVersion,
    presentationPolicyFingerprint: fixtureDetail.presentationPolicyFingerprint,
  };
}

function detailFor(stateName = activeState) {
  return {
    ...structuredClone(fixtureDetail),
    ...identityFor(stateName),
    dashboardId: virtualDashboardId,
    dashboardName: 'Portal Atomic QA',
    pages,
    currentPageId: 'page-empty',
    components,
    canvasStyle: { ...(fixtureDetail.canvasStyle || {}), layoutMode: 'business' },
  };
}

function markedComponent(component, marker) {
  const next = structuredClone(component);
  if (Array.isArray(next.categories)) {
    next.categories = next.categories.map((value) => `${marker}:${String(value)}`);
  }
  if (Array.isArray(next.rows)) {
    next.rows = next.rows.map((row, index) => Object.fromEntries([
      ...Object.entries(row).map(([key, value]) => [key, typeof value === 'string' ? `${marker}:${value}` : value]),
      ['__atomicQaMarker', `${marker}:${index}`],
    ]));
  }
  next.dataUpdatedAt = marker;
  return next;
}

function dataFor(requestedIds, stateName = activeState) {
  const requested = new Set(requestedIds);
  const marker = stateDefinitions[stateName].marker;
  return {
    ...structuredClone(fixtureData),
    ...identityFor(stateName),
    dashboardId: virtualDashboardId,
    pages,
    currentPageId: 'page-empty',
    components: fixtureData.components
      .filter((component) => componentAliases(component).some((alias) => requested.has(alias)))
      .map((component) => markedComponent(component, marker)),
  };
}

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
const page = await context.newPage();

await page.route(`**/api/portal/dashboards/${virtualDashboardId}`, async (route) => {
  if (route.request().method() !== 'GET') return route.fallback();
  requests.details.push({ at: Date.now(), state: activeState });
  if (activeState === 'permission' && !permissionDetailDelayUsed) {
    permissionDetailDelayUsed = true;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 0, data: detailFor() }) });
});

await page.route(`**/api/portal/dashboards/${virtualDashboardId}/data`, async (route) => {
  const body = JSON.parse(route.request().postData() || '{}');
  const componentIds = Array.isArray(body.componentIds) ? body.componentIds.map(String) : [];
  const requestState = activeState;
  const responseData = dataFor(componentIds, requestState);
  const requestRecord = {
    at: Date.now(),
    state: requestState,
    body,
    responseIdentity: identityFor(requestState),
    responseComponentIds: responseData.components.map(componentId).filter(Boolean),
    completedAt: 0,
  };
  requests.data.push(requestRecord);
  await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ code: 0, data: responseData }) });
  requestRecord.completedAt = Date.now();
});

await page.route(`**/api/portal/dashboards/${virtualDashboardId}/revisions`, async (route) => {
  const requestEtag = route.request().headers()['if-none-match'] || '';
  const definition = stateDefinitions[activeState];
  requests.revisions.push({ at: Date.now(), state: activeState, etag: requestEtag });
  if (requestEtag === definition.etag) {
    await route.fulfill({ status: 304, headers: { etag: definition.etag }, body: '' });
    return;
  }
  await route.fulfill({
    status: 200,
    headers: { etag: definition.etag },
    contentType: 'application/json',
    body: JSON.stringify({ code: 0, data: identityFor() }),
  });
});

await page.route(`**/api/portal/dashboards/${virtualDashboardId}/recent-view`, async (route) => {
  await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ code: 0, data: {} }) });
});

const evidence = { ok: false, fixtureDashboardId, virtualDashboardId, allDataComponentIds, requests };
try {
  await page.goto(`${portalBase}/dashboards/${virtualDashboardId}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('.dashboard-title').filter({ hasText: 'Portal Atomic QA' }).waitFor({ state: 'visible', timeout: 30_000 });
  assert.equal(requests.data.length, 0, 'an empty initial page must not issue an unscoped data request');

  await page.evaluate(() => {
    window.__atomicQaTitleSamples = [];
    window.__atomicQaSampler = window.setInterval(() => {
      window.__atomicQaTitleSamples.push({ at: Date.now(), titlePresent: Boolean(document.querySelector('.dashboard-title')) });
    }, 10);
  });

  await page.locator('.page-switcher__tabs button').filter({ hasText: '数据页一' }).click();
  const filterRenderer = page.locator(`[data-dashboard-filter-id="${pageOneFilterId}"]`);
  await filterRenderer.waitFor({ state: 'visible', timeout: 15_000 });
  assert.equal(await filterRenderer.getAttribute('data-filter-option-source-mode'), 'static');
  assert.equal(await filterRenderer.getAttribute('data-filter-option-count'), '1');
  const filterControl = filterRenderer.locator('.ant-select-selector');
  await filterControl.waitFor({ state: 'visible', timeout: 15_000 });
  await filterControl.click();
  const selectedScopeOption = page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: '已选范围' });
  await selectedScopeOption.waitFor({ state: 'visible', timeout: 5_000 });
  await selectedScopeOption.click();
  const activeFilterRequest = await waitFor(
    () => requests.data.find((request) => (
      request.state === 'base'
      && request.body?.filters?.[pageOneFilterTargetId]?.some((filter) => filter.value === 'selected-scope')
    )),
    10_000,
    'the page-one filter did not produce an active runtime request',
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(activeFilterRequest.body.filters || {}, pageTwoFilterTargetId),
    false,
    'the ordinary page-one filter request must not target page two',
  );
  await page.locator('.page-switcher__tabs button').filter({ hasText: '空白页' }).click();
  await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'hidden', timeout: 10_000 });

  activeState = 'data';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const coordinatedRequest = await waitFor(
    () => requests.data.find((request) => request.body?.refreshReason === 'dataRevision'),
    10_000,
    'data revision focus check did not start a coordinated refresh',
  );
  assert.deepEqual(
    [...coordinatedRequest.body.componentIds].sort(),
    [...allDataComponentIds].sort(),
    'the coordinated data refresh must request every chart across all pages',
  );
  assert.deepEqual(
    Object.keys(coordinatedRequest.body.filters || {}).sort(),
    [pageOneFilterTargetId],
    'dashboard-wide refresh must preserve page isolation for active filters',
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(coordinatedRequest.body.filters || {}, pageTwoFilterTargetId),
    false,
    'a page-one filter must not leak into the page-two payload during coordinated refresh',
  );
  await waitFor(() => coordinatedRequest.completedAt, 5_000, 'the coordinated data response did not complete');
  await page.evaluate(() => new Promise((resolvePromise) => {
    requestAnimationFrame(() => requestAnimationFrame(resolvePromise));
  }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await waitFor(
    () => requests.revisions.find((request) => request.etag === stateDefinitions.data.etag),
    13_000,
    'the data revision ETag was not committed after the complete cross-page snapshot',
  );
  const dataTitleSamples = await page.evaluate(() => {
    window.clearInterval(window.__atomicQaSampler);
    return window.__atomicQaTitleSamples;
  });
  assert.equal(dataTitleSamples.some((sample) => !sample.titlePresent), false, 'data-only activation must keep the committed dashboard visible');

  const pageStateBeforeSwitch = await page.evaluate(() => ({
    layoutClass: document.querySelector('.dashboard-layout')?.className || '',
    pageButtons: Array.from(document.querySelectorAll('.page-switcher__tabs button')).map((button) => button.textContent?.trim() || ''),
    bodyText: document.body.innerText.slice(0, 500),
  }));
  evidence.pageStateBeforeSwitch = pageStateBeforeSwitch;
  assert.ok(pageStateBeforeSwitch.pageButtons.includes('数据页二'), `business page switcher must expose the second data page: ${JSON.stringify(pageStateBeforeSwitch)}`);
  await page.locator('.page-switcher__tabs button').filter({ hasText: '数据页二' }).click();
  await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'visible', timeout: 15_000 });
  const renderedDataOption = await page.locator('[data-runtime-chart-option]').first().getAttribute('data-runtime-chart-option');
  assert.match(renderedDataOption || '', /phase-data-2/, 'switching pages after activation must render the cross-page N+1 cache, not an N cache');
  await page.locator('.page-switcher__tabs button').filter({ hasText: '空白页' }).click();
  await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'hidden', timeout: 10_000 });

  await page.evaluate(() => {
    window.__atomicQaPermissionOptionSamples = [];
    window.__atomicQaPermissionSampler = window.setInterval(() => {
      window.__atomicQaPermissionOptionSamples.push({
        at: Date.now(),
        options: Array.from(document.querySelectorAll('[data-runtime-chart-option]'))
          .map((node) => node.getAttribute('data-runtime-chart-option') || ''),
      });
    }, 10);
  });
  activeState = 'permission';
  const permissionTriggeredAt = Date.now();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('.dashboard-title').waitFor({ state: 'hidden', timeout: 10_000 });
  const permissionClearedAt = Date.now();
  const permissionClearMs = permissionClearedAt - permissionTriggeredAt;
  assert.ok(permissionClearMs <= 1_500, `permission change must clear protected content promptly; observed ${permissionClearMs}ms`);
  await page.locator('.dashboard-title').filter({ hasText: 'Portal Atomic QA' }).waitFor({ state: 'visible', timeout: 15_000 });
  const permissionRecoveredAt = Date.now();
  await page.locator('.page-switcher__tabs button').filter({ hasText: '数据页二' }).click();
  const permissionDataRequest = await waitFor(
    () => requests.data.find((request) => request.state === 'permission'),
    10_000,
    'permission recovery did not request the complete current data page',
  );
  await waitFor(() => permissionDataRequest.completedAt, 5_000, 'permission data response did not complete');
  assert.deepEqual(
    [...permissionDataRequest.body.componentIds].sort(),
    [...pageTwoDataComponentIds].sort(),
    'permission recovery must request the exact complete component set for the selected page',
  );
  assert.deepEqual(
    [...permissionDataRequest.responseComponentIds].sort(),
    [...pageTwoDataComponentIds].sort(),
    'permission response must return the exact requested component set',
  );
  assert.deepEqual(
    permissionDataRequest.responseIdentity,
    identityFor('permission'),
    'permission data response must carry the complete seven-field identity',
  );
  await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'visible', timeout: 15_000 });
  const renderedPermissionOption = await page.locator('[data-runtime-chart-option]').first().getAttribute('data-runtime-chart-option');
  assert.match(renderedPermissionOption || '', /phase-permission-2/, 'permission recovery must render data from the new permission identity');
  const permissionOptionSamples = await page.evaluate(() => {
    window.clearInterval(window.__atomicQaPermissionSampler);
    return window.__atomicQaPermissionOptionSamples || [];
  });
  assert.equal(
    permissionOptionSamples.some((sample) => sample.options.some((option) => option.includes('phase-data-2'))),
    false,
    'old-permission chart data must not flash while the protected snapshot is revalidated',
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await waitFor(
    () => requests.revisions.find((request) => request.etag === stateDefinitions.permission.etag),
    10_000,
    'the permission revision ETag was not committed after protected content recovered',
  );

  evidence.ok = true;
  evidence.dataTitleSamples = dataTitleSamples;
  evidence.coordinatedRequest = coordinatedRequest;
  evidence.activeFilterRequest = activeFilterRequest;
  evidence.permission = {
    permissionTriggeredAt,
    permissionClearedAt,
    permissionRecoveredAt,
    permissionClearMs,
    recoveryMs: permissionRecoveredAt - permissionTriggeredAt,
    dataRequest: permissionDataRequest,
    optionSamples: permissionOptionSamples,
  };
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, evidencePath, coordinatedComponentCount: allDataComponentIds.length, permissionRecoveryMs: evidence.permission.recoveryMs }));
} catch (error) {
  evidence.error = error?.message || String(error);
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
  throw error;
} finally {
  await context.close();
  await browser.close();
}
