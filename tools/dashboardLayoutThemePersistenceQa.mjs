import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = process.env.QA_API_BASE || 'http://localhost:3000';
const adminBase = process.env.QA_ADMIN_BASE || 'http://localhost:5173';
const dashboardId = process.env.QA_DASHBOARD_ID || '20';
const outputDir = resolve(process.env.QA_OUTPUT_DIR || '.tmp/dashboard-layout-theme-roundtrip');

function unwrap(payload) {
  return payload?.data ?? payload;
}

async function apiJson(path, { method = 'GET', token, body, headers = {} } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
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

async function openThemeDrawer(page) {
  await page.getByRole('button', { name: '主题设置' }).click();
  const drawer = page.locator('.ant-drawer.ant-drawer-open').filter({ hasText: '仪表板样式' });
  await drawer.waitFor({ state: 'visible', timeout: 15_000 });
  return drawer;
}

async function readVisualState(page) {
  const drawer = await openThemeDrawer(page);
  await drawer.getByRole('tab', { name: '主题样式' }).click();
  const mistCard = drawer.locator('.theme-card').filter({ hasText: '轻雾业务' });
  await mistCard.waitFor({ state: 'visible', timeout: 15_000 });
  const selected = await mistCard.evaluate((element) => element.classList.contains('selected'));
  await drawer.getByRole('tab', { name: '配置分区' }).click();
  const borderControl = drawer.locator('.token-control').filter({ hasText: '焦点边框' });
  const borderWidth = Number(await borderControl.getByRole('spinbutton').inputValue());
  const backgroundImage = await page.locator('.dashboard-canvas-background__image').getAttribute('src');
  const componentBorderWidth = await page.locator('.editor-component').first().evaluate((element) => (
    getComputedStyle(element).borderTopWidth
  ));
  await page.getByRole('button', { name: /取\s*消/ }).click();
  await drawer.waitFor({ state: 'hidden', timeout: 15_000 });
  return { selected, borderWidth, backgroundImage, componentBorderWidth };
}

function assertVisualState(state, checkpoint) {
  assert.equal(state.selected, true, `${checkpoint}: 轻雾业务主题必须处于选中状态`);
  assert.equal(state.borderWidth, 3, `${checkpoint}: 页面级组件边框覆盖必须为 3px`);
  assert.match(
    String(state.backgroundImage || ''),
    /\/dashboard-templates\/backgrounds\/business-mist-light\.webp(?:\?|$)/,
    `${checkpoint}: 业务布局背景资源必须恢复`,
  );
  assert.equal(state.componentBorderWidth, '3px', `${checkpoint}: 组件实际计算边框必须为 3px`);
}

const login = await apiJson('/api/common/auth/login', {
  method: 'POST',
  body: { username: 'admin', password: 'admin123' },
});
assert.ok(login.accessToken, '管理员登录必须返回 accessToken');

await mkdir(outputDir, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
const failedApiResponses = [];
const consoleErrors = [];
page.on('response', (response) => {
  if (response.status() >= 400 && /\/api\//.test(response.url())) {
    failedApiResponses.push({ status: response.status(), url: response.url() });
  }
});
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

try {
  await page.goto(adminBase, { waitUntil: 'domcontentloaded' });
  await page.evaluate((token) => localStorage.setItem('accessToken', token), login.accessToken);
  await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '业务布局' }).click();
  await page.waitForTimeout(500);

  const drawer = await openThemeDrawer(page);
  const mistCard = drawer.locator('.theme-card').filter({ hasText: '轻雾业务' });
  await mistCard.waitFor({ state: 'visible', timeout: 15_000 });
  await mistCard.click();
  await drawer.getByRole('tab', { name: '配置分区' }).click();
  const borderControl = drawer.locator('.token-control').filter({ hasText: '焦点边框' });
  const borderInput = borderControl.getByRole('spinbutton');
  await borderInput.fill('3');
  await borderInput.press('Enter');
  await page.getByRole('button', { name: /应\s*用/ }).click();
  await drawer.waitFor({ state: 'hidden', timeout: 15_000 });

  const saveResponsePromise = page.waitForResponse((response) => (
    response.request().method() === 'PUT'
    && new RegExp(`/api/admin/dashboards/${dashboardId}/config(?:\\?|$)`).test(response.url())
  ), { timeout: 30_000 });
  await page.getByRole('button', { name: /保\s*存/ }).click();
  const saveResponse = await saveResponsePromise;
  assert.equal(saveResponse.ok(), true, `保存配置必须成功，实际状态 ${saveResponse.status()}`);
  await page.getByText('保存成功', { exact: true }).waitFor({ state: 'visible', timeout: 15_000 });

  const persisted = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token: login.accessToken });
  const canvasStyle = persisted.canvasStyle || {};
  const businessState = canvasStyle.layoutVisualStates?.business || {};
  assert.equal(canvasStyle.layoutMode, 'business', '服务端当前布局必须保存为业务布局');
  assert.equal(canvasStyle.themeId, 'business-mist-light', '服务端当前主题必须保存为轻雾业务');
  assert.equal(canvasStyle.backgroundImage, '/dashboard-templates/backgrounds/business-mist-light.webp');
  assert.equal(canvasStyle.dashboardVisualOverrides?.component?.borderWidth, 3);
  assert.equal(businessState.themeId, 'business-mist-light', '业务布局视觉快照必须保存独立主题');
  assert.equal(businessState.backgroundImage, '/dashboard-templates/backgrounds/business-mist-light.webp');
  assert.equal(businessState.dashboardVisualOverrides?.component?.borderWidth, 3);

  await page.getByRole('button', { name: '大屏布局' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '业务布局' }).click();
  await page.waitForTimeout(700);
  const afterLayoutRoundtrip = await readVisualState(page);
  assertVisualState(afterLayoutRoundtrip, '布局往返后');

  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '业务布局' }).waitFor({ state: 'visible', timeout: 30_000 });
  assert.equal(
    await page.getByRole('button', { name: '业务布局' }).getAttribute('aria-pressed'),
    'true',
    '刷新后必须从服务端恢复业务布局',
  );
  await page.getByRole('button', { name: '大屏布局' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '业务布局' }).click();
  await page.waitForTimeout(700);
  const afterReloadRoundtrip = await readVisualState(page);
  assertVisualState(afterReloadRoundtrip, '刷新并再次布局往返后');

  const screenshot = resolve(outputDir, 'layout-theme-roundtrip.png');
  await page.screenshot({ path: screenshot, fullPage: true });
  assert.deepEqual(failedApiResponses, [], `布局主题往返不得出现失败 API：${JSON.stringify(failedApiResponses)}`);
  assert.deepEqual(consoleErrors, [], `布局主题往返不得出现控制台错误：${JSON.stringify(consoleErrors)}`);

  console.log(JSON.stringify({
    ok: true,
    dashboardId,
    persisted: {
      layoutMode: canvasStyle.layoutMode,
      themeId: canvasStyle.themeId,
      themeVersion: canvasStyle.themeVersion,
      backgroundImage: canvasStyle.backgroundImage,
      borderWidth: canvasStyle.dashboardVisualOverrides?.component?.borderWidth,
      businessStateThemeId: businessState.themeId,
      businessStateBorderWidth: businessState.dashboardVisualOverrides?.component?.borderWidth,
    },
    afterLayoutRoundtrip,
    afterReloadRoundtrip,
    screenshot,
  }, null, 2));
} finally {
  await browser.close();
}
