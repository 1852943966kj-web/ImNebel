import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const apiBase = process.env.QA_API_BASE || 'http://localhost:3000';
const adminBase = process.env.QA_ADMIN_BASE || 'http://localhost:5173';
const dashboardId = process.env.QA_DASHBOARD_ID || '20';
const range = ['2026-07-01', '2026-07-13'];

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
const token = login.accessToken;
assert.ok(token, '管理员登录必须返回 accessToken');

const config = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token });
const filterComponent = (config.components || []).find((component) => component.innerType === 'filter');
assert.ok(filterComponent?.filterConfig?.linkageTargets?.length, '测试看板必须已配置筛选器目标图表');
const expectedComponentIds = filterComponent.filterConfig.linkageTargets.map((componentId) => String(componentId));

function parseJson(value) {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function isDateRangeFilter(filter) {
  return filter?.field === '统计日期'
    && filter?.operator === 'between'
    && JSON.stringify(filter?.value) === JSON.stringify(range);
}

function hasExpectedFilters(payload) {
  return expectedComponentIds.every((componentId) =>
    (payload?.filters?.[componentId] || []).some(isDateRangeFilter),
  );
}

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const previewRequests = [];
const analysisQueryRequests = [];
let filterActionStarted = false;
let resolveFilteredPreview;
const filteredPreview = new Promise((resolve) => {
  resolveFilteredPreview = resolve;
});
page.on('response', async (response) => {
  const request = response.request();
  if (request.method() !== 'POST' || !new RegExp(`/api/admin/dashboards/${dashboardId}/preview(?:\\?|$)`).test(request.url())) return;
  const payload = parseJson(request.postData() || '');
  const record = {
    url: request.url(),
    status: response.status(),
    payload,
  };
  previewRequests.push(record);
  if (!filterActionStarted || !hasExpectedFilters(payload)) return;
  record.response = unwrap(parseJson(await response.text()));
  resolveFilteredPreview(record);
});
page.on('request', (request) => {
  if (!filterActionStarted || request.method() !== 'POST' || !/\/api\/admin\/analysis-tables\/\d+\/query(?:\?|$)/.test(request.url())) return;
  analysisQueryRequests.push({
    url: request.url(),
    payload: parseJson(request.postData() || ''),
  });
});

try {
  await page.goto(adminBase, { waitUntil: 'domcontentloaded' });
  await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
  await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`, { waitUntil: 'networkidle' });
  const picker = page.locator('.filter-component .ant-picker').first();
  await picker.waitFor({ state: 'visible', timeout: 45_000 });
  await page.waitForTimeout(800);

  filterActionStarted = true;
  await picker.click();
  const dropdown = page.locator('.ant-picker-dropdown:not(.ant-picker-dropdown-hidden)').last();
  await dropdown.waitFor({ state: 'visible', timeout: 10_000 });
  await dropdown.locator(`[title="${range[0]}"]`).first().click();
  await dropdown.locator(`[title="${range[1]}"]`).first().click();

  const selectedRange = await picker.locator('input').evaluateAll((inputs) =>
    inputs.map((input) => (input instanceof HTMLInputElement ? input.value : '')),
  );

  let filteredPreviewTimeout;
  let filteredPreviewRecord;
  try {
    filteredPreviewRecord = await Promise.race([
      filteredPreview,
      new Promise((_, reject) => {
        filteredPreviewTimeout = setTimeout(() => reject(new Error('筛选后未收到包含全部目标图表的预览请求')), 30_000);
      }),
    ]);
  } catch (error) {
    throw new Error(`${error.message}: ${JSON.stringify({
      selectedRange,
      expectedComponentIds,
      previewRequests: previewRequests.map(({ url, status, payload }) => ({
        url,
        status,
        componentIds: payload?.componentIds,
        filterTargets: Object.keys(payload?.filters || {}),
      })),
    })}`);
  } finally {
    if (filteredPreviewTimeout) clearTimeout(filteredPreviewTimeout);
  }

  assert.deepEqual(selectedRange, range, '日期控件必须显示已选范围');
  const requestedComponentIds = (filteredPreviewRecord.payload?.componentIds || []).map(String);
  const missingRequestedIds = expectedComponentIds.filter((componentId) => !requestedComponentIds.includes(componentId));
  assert.deepEqual(missingRequestedIds, [], '预览请求必须只刷新筛选器关联的目标图表');
  const unexpectedRequestedIds = requestedComponentIds.filter((componentId) => !expectedComponentIds.includes(componentId));
  assert.deepEqual(unexpectedRequestedIds, [], '预览请求不能刷新非关联图表');

  const returnedComponentIds = new Set(
    (filteredPreviewRecord.response?.components || [])
      .flatMap((component) => [component?.id, component?.componentCode, component?.componentId, component?.chartId])
      .filter(Boolean)
      .map(String),
  );
  const missingResponseIds = expectedComponentIds.filter((componentId) => !returnedComponentIds.has(componentId));
  assert.deepEqual(missingResponseIds, [], '预览响应必须返回全部关联图表的新数据');
  await page.waitForTimeout(500);
  assert.deepEqual(
    analysisQueryRequests,
    [],
    `编辑端筛选刷新必须由批量预览统一负责，不能重复触发单图分析查询：${JSON.stringify(analysisQueryRequests)}`,
  );

  console.log(JSON.stringify({
    ok: true,
    targetCount: expectedComponentIds.length,
    expectedComponentIds,
    requestedComponentIds,
    returnedComponentIds: [...returnedComponentIds],
    browserAnalysisQueryCount: analysisQueryRequests.length,
  }, null, 2));
} finally {
  await browser.close();
}
