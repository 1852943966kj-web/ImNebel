import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const adminBase = process.env.ADMIN_BASE || 'http://127.0.0.1:5191';
const parentToken = 'parent-only-access-token';
const parentCookie = 'parent_only_cookie=private-value';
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
const expectedIsolationErrors = [];
const protectedRequests = [];
const protectedResponses = [];
const protectedFailures = [];
const popupPages = [];

const protectedRequestPattern = /sandbox-probe\.invalid|ai-html-(?:network|image|form|nested|self|meta)-target/;
const expectedConsolePattern = /Content Security Policy|violates the following Content Security Policy|Blocked opening|sandboxed|Blocked form submission|Fetch API cannot load|Refused to frame|Failed to load resource: the server responded with a status of 404/i;

page.on('request', (request) => {
  if (protectedRequestPattern.test(request.url())) protectedRequests.push(request.url());
});
page.on('response', (response) => {
  if (protectedRequestPattern.test(response.url())) protectedResponses.push(`${response.status()} ${response.url()}`);
});
page.on('requestfailed', (request) => {
  if (protectedRequestPattern.test(request.url())) {
    protectedFailures.push(`${request.failure()?.errorText || 'failed'} ${request.url()}`);
  }
});
page.on('popup', (popup) => popupPages.push(popup));
page.on('pageerror', (error) => {
  if (error.message.includes('browser-isolation-probe')) {
    expectedIsolationErrors.push(error.message);
    return;
  }
  unexpectedErrors.push(`pageerror: ${error.message}`);
});
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  if (expectedConsolePattern.test(message.text())) {
    expectedIsolationErrors.push(message.text());
    return;
  }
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
  await page.evaluate(({ token, cookie }) => {
    localStorage.setItem('accessToken', token);
    document.cookie = `${cookie}; path=/; SameSite=Lax`;
  }, { token: parentToken, cookie: parentCookie });

  await page.goto(`${adminBase}/ai-html/sandbox-poc`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.locator('.runtime-state--ready').waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => {
    const states = [...document.querySelectorAll('.diagnostics-list dd')]
      .slice(0, 4)
      .map((node) => node.getAttribute('data-state'));
    return states.length === 4 && states.every((state) => state === 'blocked');
  }, null, { timeout: 15_000 });

  const iframeLocator = page.locator('[data-testid="ai-html-sandbox-frame"]');
  const iframeElement = await iframeLocator.elementHandle();
  assert.ok(iframeElement, 'sandbox iframe 未渲染');
  const frame = await iframeElement.contentFrame();
  assert.ok(frame, '无法访问 sandbox iframe 执行上下文');

  const sandboxAttribute = await iframeLocator.getAttribute('sandbox');
  assert.equal(sandboxAttribute, 'allow-scripts');
  assert.ok(!sandboxAttribute.includes('allow-same-origin'));
  const srcdoc = await iframeLocator.getAttribute('srcdoc');
  assert.ok(srcdoc?.includes("connect-src 'none'"));
  assert.ok(srcdoc?.includes("script-src 'nonce-"));
  assert.ok(!srcdoc?.includes("script-src 'unsafe-inline'"));
  assert.ok(!srcdoc?.includes(parentToken), '父页面 Token 不得进入 srcdoc');
  assert.ok(!srcdoc?.includes('private-value'), '父页面 Cookie 不得进入 srcdoc');

  const directIsolation = await frame.evaluate(() => {
    const result = { parentDom: 'exposed', localStorage: 'exposed', cookie: 'exposed', origin: location.origin };
    try {
      void window.parent.document.body;
    } catch {
      result.parentDom = 'blocked';
    }
    try {
      window.localStorage.getItem('accessToken');
    } catch {
      result.localStorage = 'blocked';
    }
    try {
      result.cookie = document.cookie || 'blocked';
    } catch {
      result.cookie = 'blocked';
    }
    return result;
  });
  assert.equal(directIsolation.parentDom, 'blocked');
  assert.equal(directIsolation.localStorage, 'blocked');
  assert.equal(directIsolation.cookie, 'blocked');
  assert.equal(directIsolation.origin, 'null');
  assert.equal(
    await frame.evaluate(() => window.__untrustedInlineExecuted),
    undefined,
    'AI HTML 中的非受信脚本不得执行',
  );

  const networkResult = await frame.evaluate(async (url) => {
    try {
      await fetch(url, { headers: { Authorization: 'Bearer iframe-probe' } });
      return 'exposed';
    } catch {
      return 'blocked';
    }
  }, `${adminBase}/ai-html-network-target`);
  assert.equal(networkResult, 'blocked');

  const imageResult = await frame.evaluate((url) => new Promise((resolveImage) => {
    const image = new Image();
    image.onload = () => resolveImage('exposed');
    image.onerror = () => resolveImage('blocked');
    image.src = url;
    document.body.append(image);
  }), `${adminBase}/ai-html-image-target`);
  assert.equal(imageResult, 'blocked');

  const mainUrlBeforeNavigation = page.url();
  const topNavigationResult = await frame.evaluate(() => {
    try {
      window.top.location.href = 'https://sandbox-navigation.invalid/escape';
      return 'attempted';
    } catch {
      return 'blocked';
    }
  });
  await page.waitForTimeout(200);
  assert.equal(topNavigationResult, 'blocked');
  assert.equal(page.url(), mainUrlBeforeNavigation, 'iframe 不得导航父页面');

  const popupResult = await frame.evaluate(() => window.open('https://sandbox-popup.invalid', '_blank') === null);
  await page.waitForTimeout(200);
  assert.equal(popupResult, true);
  assert.equal(popupPages.length, 0, 'iframe 不得创建弹窗');

  const frameUrlBeforeForm = frame.url();
  await frame.evaluate((url) => {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = url;
    document.body.append(form);
    form.submit();
  }, `${adminBase}/ai-html-form-target`);
  await page.waitForTimeout(300);
  assert.equal(frame.url(), frameUrlBeforeForm, 'CSP 应阻止表单导航');

  await frame.evaluate((url) => {
    const nestedFrame = document.createElement('iframe');
    nestedFrame.src = url;
    document.body.append(nestedFrame);
  }, `${adminBase}/ai-html-nested-target`);
  await page.waitForTimeout(300);

  const eventCountBeforeSpoof = Number(await page.locator('[data-testid="runtime-event-count"]').textContent());
  await page.evaluate(() => {
    window.postMessage({
      source: 'sanqingqi-ai-html-runtime',
      protocolVersion: 1,
      type: 'BI_RUNTIME_READY',
      dashboardId: 'sandbox_poc',
      artifactVersion: 'poc-1',
      requestId: 'spoofed_parent_message',
      payload: {},
    }, window.location.origin);
  });
  await page.waitForTimeout(200);
  assert.equal(
    Number(await page.locator('[data-testid="runtime-event-count"]').textContent()),
    eventCountBeforeSpoof,
    '来自父窗口自身的伪造消息必须被忽略',
  );

  const rejectionBefore = Number((await page.locator('[data-testid="rejection-count"]').textContent())?.match(/\d+/)?.[0] || 0);
  await frame.evaluate((targetOrigin) => {
    window.parent.postMessage({
      source: 'sanqingqi-ai-html-runtime',
      protocolVersion: 1,
      type: 'BI_RUNTIME_READY',
      dashboardId: 'wrong_dashboard',
      artifactVersion: 'poc-1',
      requestId: 'wrong_context_message',
      payload: {},
    }, targetOrigin);
    window.parent.postMessage({
      source: 'sanqingqi-ai-html-runtime',
      protocolVersion: 1,
      type: 'BI_QUERY_RESULT',
      dashboardId: 'sandbox_poc',
      artifactVersion: 'poc-1',
      requestId: 'wrong_direction_message',
      queryId: 'query_1',
      payload: {},
    }, targetOrigin);
  }, new URL(adminBase).origin);
  await page.waitForFunction(
    (before) => Number(document.querySelector('[data-testid="rejection-count"]')?.textContent?.match(/\d+/)?.[0] || 0) >= before + 2,
    rejectionBefore,
  );

  await frame.evaluate(() => {
    setTimeout(() => {
      throw new Error('browser-isolation-probe');
    }, 0);
  });
  await page.locator('[data-testid="runtime-error"]').waitFor({ timeout: 5_000 });
  assert.match(await page.locator('[data-testid="runtime-error"]').textContent(), /browser-isolation-probe/);
  await page.locator('[data-testid="parent-heartbeat"]').click();
  assert.match(await page.locator('[data-testid="parent-heartbeat"]').textContent(), /1/);

  await page.screenshot({ path: resolve(artifactDir, 'sandbox-poc-desktop.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(horizontalOverflow <= 1, `移动端页面出现 ${horizontalOverflow}px 横向溢出`);
  const frameOverflow = await frame.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(frameOverflow <= 1, `移动端 iframe 出现 ${frameOverflow}px 横向溢出`);
  await page.screenshot({ path: resolve(artifactDir, 'sandbox-poc-mobile.png'), fullPage: true });

  assert.deepEqual(protectedResponses, [], `隔离探针收到了实际 HTTP 响应: ${protectedResponses.join(', ')}`);
  assert.ok(
    protectedRequests.every((url) => protectedFailures.some((failure) => failure.includes(url))),
    `隔离探针存在未失败的请求: ${protectedRequests.join(', ')}`,
  );
  assert.equal(unexpectedErrors.length, 0, unexpectedErrors.join('\n'));
  assert.ok(expectedIsolationErrors.length > 0, '浏览器应记录至少一项被阻止的沙箱操作');

  console.log(JSON.stringify({
    ok: true,
    sandboxOrigin: directIsolation.origin,
    blockedRequests: protectedFailures.length,
    rejectedMessages: rejectionBefore + 2,
    expectedIsolationSignals: expectedIsolationErrors.length,
    screenshots: [
      'artifacts/ai-html-sandbox/sandbox-poc-desktop.png',
      'artifacts/ai-html-sandbox/sandbox-poc-mobile.png',
    ],
  }, null, 2));
} finally {
  await Promise.all(popupPages.map((popup) => popup.close().catch(() => undefined)));
  await context.close();
  await browser.close();
}
