import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const fixtureDashboardId = process.env.QA_DASHBOARD_ID || '20';

function unwrap(payload) {
  return payload?.data ?? payload;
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

function componentId(component) {
  return String(component?.id || component?.componentCode || component?.componentId || '');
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
const allComponentIds = fixtureDetail.components.map(componentId).filter(Boolean);
const fixtureData = await requestJson(`/api/portal/dashboards/${fixtureDashboardId}/data`, {
  method: 'POST',
  token,
  body: {
    publishRevision: fixtureDetail.publishRevision,
    componentIds: allComponentIds,
    filters: {},
    interactionFilters: {},
    drillStates: {},
    refreshReason: 'routeRaceFixture',
  },
});

function revisionFor(dashboardId, publishRevision) {
  return {
    dashboardId,
    publishRevision,
    dashboardConfigRevision: publishRevision,
    dataRevision: '1',
    permissionRevision: '1',
    presentationPolicyVersion: fixtureDetail.presentationPolicyVersion,
    presentationPolicyFingerprint: fixtureDetail.presentationPolicyFingerprint,
  };
}

function detailFor(dashboardId, publishRevision, dashboardName) {
  return { ...fixtureDetail, ...revisionFor(dashboardId, publishRevision), dashboardName };
}

function dataFor(dashboardId, publishRevision, requestedIds) {
  const requested = new Set(requestedIds);
  return {
    ...fixtureData,
    ...revisionFor(dashboardId, publishRevision),
    components: fixtureData.components.filter((component) => requested.has(componentId(component))),
  };
}

const oldDetail = detailFor('qa-old', '1', '延迟旧看板');
const newDetail = detailFor('qa-new', '2', '当前新看板');
const slowDataDelayMs = Number(process.env.QA_ROUTE_RACE_DATA_DELAY_MS || 15_000);

const browser = await launchBrowser();

async function runRouteScenario({ name, switchWhileOldLoadPending }) {
  let releaseOldDetail;
  const oldDetailGate = new Promise((resolve) => { releaseOldDetail = resolve; });
  let oldDetailRequested = false;
  let oldDataRequests = 0;
  let newDataRequests = 0;
  let newRevisionRequests = 0;
  let newDataCompletedAt = 0;
  let firstNewRevisionRequestedAt = 0;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
  const page = await context.newPage();

  await page.route('**/api/portal/dashboards/qa-old', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    oldDetailRequested = true;
    if (switchWhileOldLoadPending) await oldDetailGate;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 0, data: oldDetail }) }).catch(() => {});
  });
  await page.route('**/api/portal/dashboards/qa-new', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 0, data: newDetail }) });
  });
  await page.route('**/api/portal/dashboards/qa-old/data', async (route) => {
    oldDataRequests += 1;
    const body = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ code: 0, data: dataFor('qa-old', '1', body.componentIds || []) }) });
  });
  await page.route('**/api/portal/dashboards/qa-new/data', async (route) => {
    newDataRequests += 1;
    const body = JSON.parse(route.request().postData() || '{}');
    await new Promise((resolve) => setTimeout(resolve, slowDataDelayMs));
    if (!newDataCompletedAt) newDataCompletedAt = Date.now();
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ code: 0, data: dataFor('qa-new', '2', body.componentIds || []) }) }).catch(() => {});
  });
  await page.route(/\/api\/portal\/dashboards\/qa-(?:old|new)\/revisions(?:\?|$)/, async (route) => {
    const isNewDashboard = new URL(route.request().url()).pathname.includes('/qa-new/');
    if (!isNewDashboard) {
      await route.fulfill({ status: 304, headers: { etag: '"route-old"' }, body: '' });
      return;
    }
    newRevisionRequests += 1;
    if (!firstNewRevisionRequestedAt) firstNewRevisionRequestedAt = Date.now();
    await route.fulfill({
      status: 200,
      headers: { etag: '"route-new-2"' },
      contentType: 'application/json',
      body: JSON.stringify({ code: 0, data: revisionFor('qa-new', '2') }),
    });
  });
  await page.route(/\/api\/portal\/dashboards\/qa-(?:old|new)\/recent-view(?:\?|$)/, async (route) => {
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ code: 0, data: {} }) });
  });

  try {
    await page.goto(`${portalBase}/dashboards/qa-old`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(() => window.location.pathname === '/dashboards/qa-old');
    await page.waitForFunction(() => Boolean(document.querySelector('.dashboard-view')));

    if (switchWhileOldLoadPending) {
      const startedAt = Date.now();
      while (!oldDetailRequested && Date.now() - startedAt < 5_000) await page.waitForTimeout(25);
      assert.equal(oldDetailRequested, true, `${name}: old route detail request must be in flight`);
    } else {
      await page.locator('.dashboard-title').filter({ hasText: '延迟旧看板' }).waitFor({ state: 'visible', timeout: 60_000 });
      await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'visible', timeout: 60_000 });
    }

    await page.evaluate(() => {
      window.history.pushState({}, '', '/dashboards/qa-new');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    if (switchWhileOldLoadPending) {
      await page.waitForTimeout(100);
      releaseOldDetail();
    }

    await page.locator('.dashboard-title').filter({ hasText: '当前新看板' }).waitFor({ state: 'visible', timeout: 60_000 });
    await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'visible', timeout: 60_000 });
    const revisionWaitStartedAt = Date.now();
    while (!newRevisionRequests && Date.now() - revisionWaitStartedAt < 13_000) await page.waitForTimeout(50);

    assert.equal(new URL(page.url()).pathname, '/dashboards/qa-new');
    assert.equal((await page.locator('.dashboard-title').textContent())?.trim(), '当前新看板');
    assert.equal(oldDataRequests, switchWhileOldLoadPending ? 0 : 1, `${name}: stale old load must not issue unexpected data requests`);
    assert.ok(newRevisionRequests >= 1, `${name}: revision polling must resume after the route snapshot commits`);
    assert.ok(
      firstNewRevisionRequestedAt >= newDataCompletedAt,
      `${name}: revision polling must stay paused until the slow route snapshot finishes`,
    );
    assert.equal(newDataRequests, 1, `${name}: new route must complete with exactly one initial data request`);
    return {
      name,
      oldDetailRequested,
      oldDataRequests,
      newDataRequests,
      newRevisionRequests,
      pollingResumedAfterDataMs: firstNewRevisionRequestedAt - newDataCompletedAt,
    };
  } finally {
    releaseOldDetail?.();
    await context.close();
  }
}

try {
  const results = [];
  results.push(await runRouteScenario({ name: 'polling-already-started', switchWhileOldLoadPending: false }));
  results.push(await runRouteScenario({ name: 'old-initial-load-pending', switchWhileOldLoadPending: true }));
  console.log(JSON.stringify({ ok: true, results, title: '当前新看板' }));
} finally {
  await browser.close();
}
