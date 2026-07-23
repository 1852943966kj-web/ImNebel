import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const adminBase = process.env.ADMIN_BASE || 'http://127.0.0.1:5191';
const artifactDir = resolve('artifacts/ai-html-sandbox');
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));

mkdirSync(artifactDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const page = await context.newPage();
const unexpectedErrors = [];

page.on('pageerror', (error) => unexpectedErrors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  if (/Content Security Policy|Fetch API cannot load|Failed to load resource: the server responded with a status of 404/i.test(message.text())) return;
  unexpectedErrors.push(`console: ${message.text()}`);
});

await page.route('**/api/common/auth/me', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      code: 0,
      message: 'success',
      data: {
        userId: '1',
        userCode: 'm0_browser_gate',
        username: 'M0 浏览器门禁',
        deptId: null,
        deptName: null,
        adminLevel: 'system',
        roles: [],
      },
      requestId: 'm0-browser-gate',
    }),
  }),
);

try {
  await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.evaluate(() => localStorage.setItem('accessToken', 'query-bridge-poc-token'));
  await page.goto(`${adminBase}/ai-html/sandbox-poc`, { waitUntil: 'domcontentloaded', timeout: 30_000 });

  const iframeLocator = page.locator('[data-testid="ai-html-sandbox-frame"]');
  const iframeElement = await iframeLocator.elementHandle();
  assert.ok(iframeElement, 'sandbox iframe 未渲染');
  const frame = await iframeElement.contentFrame();
  assert.ok(frame, 'sandbox iframe 上下文不可用');

  await frame.waitForFunction(() => document.querySelector('.executive-dashboard')?.dataset.queryState === 'ready');
  const initialState = await frame.evaluate(() => ({
    frameUrl: location.href,
    instanceId: window.__queryBridgePoc.runtimeInstanceId,
    renderVersion: document.querySelector('.executive-dashboard').dataset.renderVersion,
    revenue: document.querySelector('#metric-revenue').textContent,
  }));
  assert.match(initialState.revenue, /8,426,190/);

  await frame.click('[data-range="year"]');
  await frame.waitForFunction(
    (previous) => {
      const dashboard = document.querySelector('.executive-dashboard');
      return dashboard?.dataset.queryState === 'ready'
        && dashboard.dataset.renderVersion
        && dashboard.dataset.renderVersion !== previous;
    },
    initialState.renderVersion,
  );
  const refreshedState = await frame.evaluate(() => ({
    frameUrl: location.href,
    instanceId: window.__queryBridgePoc.runtimeInstanceId,
    renderVersion: document.querySelector('.executive-dashboard').dataset.renderVersion,
    revenue: document.querySelector('#metric-revenue').textContent,
    activeRange: document.querySelector('[data-range].active')?.dataset.range,
  }));
  assert.match(refreshedState.revenue, /10,284,600/);
  assert.equal(refreshedState.activeRange, 'year');
  assert.equal(refreshedState.frameUrl, initialState.frameUrl, '刷新数据不应导航或重载 iframe');
  assert.equal(refreshedState.instanceId, initialState.instanceId, '刷新数据必须复用同一 runtime 实例');

  const correlatedResults = await frame.evaluate(async () => {
    const [slow, fast] = await Promise.all([
      window.SanqingqiBI.query('weekly_revenue', { range: 'quarter', delayMs: 180 }),
      window.SanqingqiBI.query('weekly_revenue', { range: 'year', delayMs: 20 }),
    ]);
    return {
      slowRange: slow.range,
      fastRange: fast.range,
      sameRevision: slow.dataRevision === fast.dataRevision,
    };
  });
  assert.deepEqual(correlatedResults, {
    slowRange: 'quarter',
    fastRange: 'year',
    sameRevision: false,
  });

  const unknownQueryCode = await frame.evaluate(async () => {
    try {
      await window.SanqingqiBI.query('private_query', {});
      return 'NOT_REJECTED';
    } catch (error) {
      return error.code;
    }
  });
  assert.equal(unknownQueryCode, 'QUERY_NOT_BOUND');

  const forbiddenPayloadCode = await frame.evaluate(async () => {
    try {
      await window.SanqingqiBI.query('weekly_revenue', { userId: 'forged_admin' });
      return 'NOT_REJECTED';
    } catch (error) {
      return error.code;
    }
  });
  assert.equal(forbiddenPayloadCode, 'QUERY_PAYLOAD_FORBIDDEN');

  const nestedForbiddenPayloadCode = await frame.evaluate(async () => {
    try {
      await window.SanqingqiBI.query('weekly_revenue', {
        filters: [{ parameters: { userId: 'forged_admin' } }],
      });
      return 'NOT_REJECTED';
    } catch (error) {
      return error.code;
    }
  });
  assert.equal(nestedForbiddenPayloadCode, 'QUERY_PAYLOAD_FORBIDDEN');

  const timeoutCode = await frame.evaluate(async () => {
    try {
      await window.SanqingqiBI.query('weekly_revenue', { range: 'quarter', delayMs: 1_200 }, { timeoutMs: 2_000 });
      return 'NOT_REJECTED';
    } catch (error) {
      return error.code;
    }
  });
  assert.equal(timeoutCode, 'QUERY_TIMEOUT');

  const cancellation = await frame.evaluate(async () => {
    const controller = new AbortController();
    const request = window.SanqingqiBI.query(
      'weekly_revenue',
      { range: 'quarter', delayMs: 500 },
      { signal: controller.signal, timeoutMs: 2_000 },
    );
    window.setTimeout(() => controller.abort(), 20);
    try {
      await request;
      return 'NOT_CANCELLED';
    } catch (error) {
      return error.code;
    }
  });
  assert.equal(cancellation, 'QUERY_CANCELLED');
  await page.waitForTimeout(700);

  const rejectionBefore = Number((await page.locator('[data-testid="rejection-count"]').textContent())?.match(/\d+/)?.[0] || 0);
  await frame.evaluate((targetOrigin) => {
    window.parent.postMessage({
      source: 'sanqingqi-ai-html-runtime',
      protocolVersion: 1,
      type: 'BI_QUERY_REQUEST',
      dashboardId: 'sandbox_poc',
      artifactVersion: 'forged-version',
      requestId: 'forged_version_request',
      queryId: 'weekly_revenue',
      payload: {},
    }, targetOrigin);
  }, new URL(adminBase).origin);
  await page.waitForFunction(
    (before) => Number(document.querySelector('[data-testid="rejection-count"]')?.textContent?.match(/\d+/)?.[0] || 0) === before + 1,
    rejectionBefore,
  );

  const finalInstanceId = await frame.evaluate(() => window.__queryBridgePoc.runtimeInstanceId);
  assert.equal(finalInstanceId, initialState.instanceId, '超时、取消和拒绝均不得重载 iframe');
  assert.equal(unexpectedErrors.length, 0, unexpectedErrors.join('\n'));

  await page.screenshot({ path: resolve(artifactDir, 'sandbox-query-refresh.png'), fullPage: true });
  console.log(JSON.stringify({
    ok: true,
    initialRenderVersion: initialState.renderVersion,
    refreshedRenderVersion: refreshedState.renderVersion,
    runtimeInstancePreserved: finalInstanceId === initialState.instanceId,
    unknownQueryCode,
    forbiddenPayloadCode,
    nestedForbiddenPayloadCode,
    timeoutCode,
    cancellation,
    screenshot: 'artifacts/ai-html-sandbox/sandbox-query-refresh.png',
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
