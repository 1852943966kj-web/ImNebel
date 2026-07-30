import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || '20';

const loginResponse = await fetch(`${apiBase}/api/common/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: process.env.QA_USERNAME || 'admin',
    password: process.env.QA_PASSWORD || 'admin123',
  }),
});
const loginPayload = await loginResponse.json();
const token = loginPayload?.data?.accessToken ?? loginPayload?.accessToken;
assert.ok(loginResponse.ok && token, 'login must succeed');

let browser;
try {
  browser = await chromium.launch({ headless: true });
} catch (error) {
  if (process.platform !== 'win32') throw error;
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  });
}

const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
const page = await context.newPage();
const dataRequests = [];
const dataResponses = [];
const revisionRequests = [];
const portalRequests = [];
page.on('request', (request) => {
  if (new RegExp(`/api/portal/dashboards/${dashboardId}(?:/|\\?|$)`).test(request.url())) {
    portalRequests.push({ at: Date.now(), method: request.method(), url: new URL(request.url()).pathname });
  }
  if (new RegExp(`/api/portal/dashboards/${dashboardId}/revisions(?:\\?|$)`).test(request.url())) {
    revisionRequests.push({ at: Date.now(), etag: request.headers()['if-none-match'] || '' });
    return;
  }
  if (request.method() !== 'POST' || !new RegExp(`/api/portal/dashboards/${dashboardId}/data(?:\\?|$)`).test(request.url())) return;
  dataRequests.push({ at: Date.now(), body: JSON.parse(request.postData() || '{}') });
});
page.on('response', (response) => {
  if (!new RegExp(`/api/portal/dashboards/${dashboardId}/data(?:\\?|$)`).test(response.url())) return;
  dataResponses.push({ at: Date.now(), status: response.status() });
});

try {
  await page.goto(`${portalBase}/dashboards/${dashboardId}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(13_000);
  const revisionGroups = Object.groupBy(dataRequests, (item) => String(item.body?.publishRevision || ''));
  const duplicated = Object.entries(revisionGroups)
    .filter(([, requests]) => requests.length > 1)
    .map(([revision, requests]) => ({ revision, count: requests.length }));
  assert.deepEqual(duplicated, [], `stable initial load must issue one data request per revision: ${JSON.stringify({ dataRequests, dataResponses, revisionRequests, portalRequests })}`);
  console.log(JSON.stringify({ ok: true, dataRequests, revisionRequests }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
