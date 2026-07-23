import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const apiBase = process.env.QA_API_BASE || 'http://localhost:3000';
const adminBase = process.env.QA_ADMIN_BASE || 'http://localhost:5173';
const dashboardId = process.env.QA_DASHBOARD_ID || '20';

function unwrap(payload) {
  return payload?.data ?? payload;
}

async function apiJson(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${method} ${path} failed: ${response.status}`);
  return unwrap(await response.json());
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

const login = await apiJson('/api/common/auth/login', {
  method: 'POST',
  body: { username: 'admin', password: 'admin123' },
});
assert.ok(login.accessToken, '管理员登录必须返回 accessToken');

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
const dataRequests = [];
let monitorThemeTrial = false;
page.on('request', (request) => {
  if (!monitorThemeTrial) return;
  const url = request.url();
  if (
    /\/api\/admin\/dashboards\/[^/]+\/preview(?:\?|$)/.test(url)
    || /\/api\/admin\/analysis-tables\/[^/]+\/query(?:\?|$)/.test(url)
    || /\/api\/portal\/dashboards\/[^/]+\/data(?:\?|$)/.test(url)
  ) {
    dataRequests.push({ method: request.method(), url });
  }
});

try {
  await page.goto(adminBase, { waitUntil: 'domcontentloaded' });
  await page.evaluate((token) => localStorage.setItem('accessToken', token), login.accessToken);
  await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '业务布局' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '主题设置' }).click();
  const drawer = page.locator('.ant-drawer').filter({ hasText: '仪表板样式' });
  await drawer.waitFor({ state: 'visible', timeout: 15_000 });
  const alternativeTheme = drawer.locator('.theme-card:not(.selected)').first();
  await alternativeTheme.waitFor({ state: 'visible', timeout: 15_000 });
  const selectedThemeName = (await alternativeTheme.locator('.theme-name strong').textContent())?.trim() || '';

  monitorThemeTrial = true;
  await alternativeTheme.click();
  await page.waitForTimeout(1_200);
  monitorThemeTrial = false;

  assert.deepEqual(dataRequests, [], `主题试用不能触发数据请求：${JSON.stringify(dataRequests)}`);

  console.log(JSON.stringify({
    ok: true,
    dashboardId,
    selectedThemeName,
    dataRequestCount: dataRequests.length,
  }, null, 2));
} finally {
  await browser.close();
}
