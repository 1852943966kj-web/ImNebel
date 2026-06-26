import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as XLSX from 'xlsx';
import { chromium } from 'playwright';

const rootDir = resolve('.');
const apiBase = process.env.API_BASE || 'http://localhost:3000';
const adminBase = process.env.ADMIN_BASE || 'http://127.0.0.1:5173';
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const screenshotsDir = join(rootDir, 'screenshots');

function unwrap(json, label) {
  if (!json || json.code !== 0) {
    throw new Error(`${label} failed: ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function requestJson(path, options = {}, label = path) {
  const response = await fetch(`${apiBase}${path}`, options);
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${label} returned non-JSON (${response.status}): ${text.slice(0, 300)}`);
  }
  if (!response.ok) {
    throw new Error(`${label} HTTP ${response.status}: ${JSON.stringify(json)}`);
  }
  return unwrap(json, label);
}

async function waitForHttp(url, timeoutMs = 30000) {
  const startedAt = Date.now();
  let lastError;
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message || 'no response'}`);
}

async function ensureAdminServer() {
  try {
    await waitForHttp(adminBase, 2500);
    return null;
  } catch {
    const child = spawn('cmd.exe', ['/d', '/s', '/c', 'npm.cmd --workspace @sanqingqi/admin run dev -- --host 127.0.0.1 --port 5173'], {
      cwd: rootDir,
      env: { ...process.env, BROWSER: 'none' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    try {
      await waitForHttp(adminBase, 45000);
      return child;
    } catch (error) {
      child.kill();
      throw new Error(`${error.message}\nVite output:\n${output.slice(-3000)}`);
    }
  }
}

function makeWorkbookFile(runId) {
  const tempDir = join(rootDir, 'screenshots', 'verification-data');
  mkdirSync(tempDir, { recursive: true });
  const filePath = join(tempDir, `dashboard_editor_${runId}.xlsx`);
  const rows = [
    { region: '华东', sales: 1280, orders: 18, order_date: '2026-06-01' },
    { region: '华南', sales: 960, orders: 12, order_date: '2026-06-02' },
    { region: '华东', sales: 720, orders: 9, order_date: '2026-06-03' },
    { region: '华北', sales: 1350, orders: 16, order_date: '2026-06-04' },
  ];
  const inventoryRows = [
    { product: 'A100', stock: 36, warehouse: '上海' },
    { product: 'B200', stock: 52, warehouse: '广州' },
  ];
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const inventoryWorksheet = XLSX.utils.json_to_sheet(inventoryRows);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sales');
  XLSX.utils.book_append_sheet(workbook, inventoryWorksheet, 'Inventory');
  writeFileSync(filePath, XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  return filePath;
}

async function createApiFixture() {
  await requestJson('/health', {}, 'health');

  const login = await requestJson('/api/common/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  }, 'login');
  const token = login.accessToken;
  if (!token) throw new Error('Login did not return accessToken');

  const runId = Date.now();
  const filePath = makeWorkbookFile(runId);
  const formData = new FormData();
  formData.set('sourceCode', `dashboard_editor_${runId}`);
  formData.set('sourceName', `Dashboard Editor Verification ${runId}`);
  formData.set('sourceType', 'excel');
  formData.set('connectionMode', 'upload');
  formData.set('syncMode', 'manual');
  formData.set('file', new Blob([await (await import('node:fs/promises')).readFile(filePath)]), `dashboard_editor_${runId}.xlsx`);

  const source = await requestJson('/api/admin/data-sources/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  }, 'upload Excel data source');

  if (!source?.id) throw new Error('Upload did not return source id');
  if (source.configJson?.parseStatus !== 'success') {
    throw new Error(`Excel parseStatus was not success: ${JSON.stringify(source.configJson)}`);
  }
  if (!source.configJson?.sheets?.[0]?.rows?.length) {
    throw new Error('Uploaded Excel source did not preserve parsed rows in configJson.sheets[0].rows');
  }

  const datasets = await requestJson(`/api/admin/datasets?status=active&sourceId=${source.id}&pageNo=1&pageSize=20`, {
    headers: { Authorization: `Bearer ${token}` },
  }, 'list active datasets for uploaded source');
  const dataset = datasets.list?.[0];
  if (!dataset?.id) throw new Error(`No active dataset was auto-created for uploaded source: ${JSON.stringify(datasets)}`);

  const fields = await requestJson(`/api/admin/datasets/${dataset.id}/fields`, {
    headers: { Authorization: `Bearer ${token}` },
  }, 'list dataset fields');
  const fieldCodes = fields.map((field) => field.businessFieldCode || field.physicalFieldName);
  for (const expected of ['region', 'sales', 'orders', 'order_date', 'product', 'stock', 'warehouse']) {
    if (!fieldCodes.includes(expected)) throw new Error(`Dataset field ${expected} missing. Fields: ${fieldCodes.join(', ')}`);
  }
  if (!fields.some((field) => field.sourceTableName === 'Sales')) {
    throw new Error(`Dataset fields do not include sourceTableName=Sales: ${JSON.stringify(fields)}`);
  }
  if (!fields.some((field) => field.sourceTableName === 'Inventory')) {
    throw new Error(`Dataset fields do not include sourceTableName=Inventory: ${JSON.stringify(fields)}`);
  }

  const aggregation = await requestJson(`/api/admin/datasets/${dataset.id}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tableName: 'Sales',
      dimensions: ['region'],
      measures: [{ field: 'sales', aggregation: 'SUM', alias: 'sales' }],
      limit: 100,
    }),
  }, 'query uploaded dataset aggregation');
  const east = aggregation.rows?.find((row) => row.region === '华东');
  if (!east || Number(east.sales) !== 2000) {
    throw new Error(`Aggregation did not return 华东 sales=2000: ${JSON.stringify(aggregation.rows)}`);
  }

  const dashboardCode = `dashboard_editor_${runId}`;
  const created = await requestJson('/api/admin/dashboards', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dashboardCode,
      dashboardName: `Excel 数据看板验收 ${runId}`,
      description: 'Created by dashboard editor integration verification.',
      datasetId: dataset.id,
      allowExport: true,
      allowDetailView: true,
    }),
  }, 'create dashboard');
  const dashboardId = created.dashboardId;
  if (!dashboardId) throw new Error(`Create dashboard did not return dashboardId: ${JSON.stringify(created)}`);

  const config = {
    layout: [
      { widgetId: 'sales-by-region', componentCode: 'sales-by-region', x: 80, y: 80, width: 760, height: 320, zIndex: 1 },
      { widgetId: 'sales-detail', componentCode: 'sales-detail', x: 900, y: 80, width: 760, height: 320, zIndex: 2 },
    ],
    components: [
      {
        componentCode: 'sales-by-region',
        componentType: 'chart',
        chartType: 'bar',
        title: '区域销售额',
        showTitle: true,
        followDashboardStyle: true,
        sourceType: 'dataset',
        sourceTableName: 'Sales',
        datasetId: dataset.id,
        fields: {
          xField: 'region',
          yFields: ['sales'],
          legendField: '',
          tableFields: [],
          aggregation: 'SUM',
        },
        displayFormat: { unit: 'none', decimalPlaces: 0, prefix: '', suffix: '' },
        appearance: { backgroundColor: '#ffffff', opacity: 100, borderColor: '#d9e3ea', borderRadius: 2 },
        interaction: { enableLinkage: true, linkageTargets: ['sales-detail'], drillFields: ['order_date'], jumpUrl: '' },
        filters: [],
      },
      {
        componentCode: 'sales-detail',
        componentType: 'table',
        chartType: 'table',
        title: '销售明细',
        showTitle: true,
        followDashboardStyle: true,
        sourceType: 'dataset',
        sourceTableName: 'Sales',
        datasetId: dataset.id,
        fields: {
          xField: '',
          yFields: [],
          legendField: '',
          tableFields: ['region', 'sales', 'orders', 'order_date'],
          aggregation: 'SUM',
        },
        displayFormat: { unit: 'none', decimalPlaces: 0, prefix: '', suffix: '' },
        appearance: { backgroundColor: '#ffffff', opacity: 100, borderColor: '#d9e3ea', borderRadius: 2 },
        interaction: { enableLinkage: false, linkageTargets: [], drillFields: [], jumpUrl: '' },
        filters: [],
      },
    ],
    filters: [],
    interactions: [],
    drilldowns: [],
  };

  await requestJson(`/api/admin/dashboards/${dashboardId}/config`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  }, 'save dashboard config');

  const savedConfig = await requestJson(`/api/admin/dashboards/${dashboardId}/config`, {
    headers: { Authorization: `Bearer ${token}` },
  }, 'read dashboard config');
  if (savedConfig.components?.length !== 2) {
    throw new Error(`Saved dashboard config did not keep two components: ${JSON.stringify(savedConfig)}`);
  }

  return { token, source, dataset, fields, aggregation, dashboardId, dashboardName: `Excel 数据看板验收 ${runId}` };
}

async function verifyEditorInBrowser(fixture) {
  const adminProcess = await ensureAdminServer();
  mkdirSync(screenshotsDir, { recursive: true });
  const screenshotPath = join(screenshotsDir, `dashboard-editor-integration-${fixture.dashboardId}.png`);
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const consoleErrors = [];
  const badResponses = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locationUrl = message.location()?.url || '';
    const text = message.text();
    if (text.includes('Failed to load resource') && locationUrl.includes('/favicon.ico')) return;
    consoleErrors.push(locationUrl ? `${text} (${locationUrl})` : text);
  });
  page.on('response', (response) => {
    const url = response.url();
    if (response.status() >= 400 && !url.includes('/favicon.ico')) {
      badResponses.push(`${response.status()} ${url}`);
    }
  });
  page.on('pageerror', (error) => {
    consoleErrors.push(error.message);
  });

  try {
    await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((token) => localStorage.setItem('accessToken', token), fixture.token);
    await page.goto(`${adminBase}/dashboard-center/dashboards/${fixture.dashboardId}/editor`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.dashboard-editor', { timeout: 20000 });
    await page.waitForSelector('.canvas-widget', { timeout: 20000 });
    await page.waitForTimeout(1500);

    const checks = await page.evaluate(() => {
      const text = document.body.innerText;
      const chartCanvas = document.querySelector('.chart-container-inner canvas, .chart-container-inner svg');
      const chartContainer = document.querySelector('.chart-container-inner');
      const tableRows = document.querySelectorAll('.ant-table-row').length;
      const widgetCount = document.querySelectorAll('.canvas-widget').length;
      return {
        hasDataTab: text.includes('数据'),
        hasPropertyTab: text.includes('属性'),
        hasAppearanceTab: text.includes('外观'),
        hasInteractionTab: text.includes('交互'),
        hasCanvasSize: text.includes('画布尺寸'),
        hasChartTitle: text.includes('区域销售额'),
        hasTableTitle: text.includes('销售明细'),
        hasDatasetName: text.includes('Dashboard Editor Verification'),
        widgetCount,
        tableRows,
        chartRendered: Boolean(chartCanvas),
        chartText: chartContainer?.textContent?.trim() || '',
      };
    });

    await page.screenshot({ path: screenshotPath, fullPage: true });

    const fieldLinkage = await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('.editor-right .ant-select'));
      const readSelectText = (index) => selects[index]?.innerText || '';
      return {
        salesDimensionText: readSelectText(3),
        salesMeasureText: readSelectText(4),
      };
    });
    if (fieldLinkage.salesDimensionText.includes('product') || fieldLinkage.salesMeasureText.includes('stock')) {
      throw new Error(`Sales table field selectors included Inventory fields before table switch: ${JSON.stringify(fieldLinkage)}`);
    }
    await page.locator('.editor-right .ant-select').nth(2).click();
    const tableOptions = await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content').allTextContents();
    if (!tableOptions.includes('Inventory')) {
      throw new Error(`Data table dropdown did not include Inventory. Options: ${JSON.stringify(tableOptions)}`);
    }
    await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content', { hasText: 'Inventory' }).click();
    await page.waitForTimeout(800);
    const inventoryFieldLinkage = await page.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('.editor-right .ant-select'));
      const readSelectText = (index) => selects[index]?.innerText || '';
      return {
        inventoryDimensionText: readSelectText(3),
        inventoryMeasureText: readSelectText(4),
      };
    });
    if (!inventoryFieldLinkage.inventoryDimensionText.includes('product') || !inventoryFieldLinkage.inventoryMeasureText.includes('stock')) {
      throw new Error(`Inventory table field selectors did not switch to Inventory fields: ${JSON.stringify(inventoryFieldLinkage)}`);
    }
    if (inventoryFieldLinkage.inventoryDimensionText.includes('region') || inventoryFieldLinkage.inventoryMeasureText.includes('sales')) {
      throw new Error(`Inventory table field selectors still included Sales fields after table switch: ${JSON.stringify(inventoryFieldLinkage)}`);
    }

    const failures = [];
    for (const [key, value] of Object.entries(checks)) {
      if (key === 'widgetCount') {
        if (Number(value) < 2) failures.push(`${key} expected >= 2, got ${value}`);
      } else if (key === 'tableRows') {
        if (Number(value) < 1) failures.push(`${key} expected >= 1, got ${value}`);
      } else if (key === 'chartText') {
        if (String(value).includes('暂无可渲染数据') || String(value).includes('图表渲染失败')) {
          failures.push(`chart displayed fallback/error text: ${value}`);
        }
      } else if (!value) {
        failures.push(`${key} was false`);
      }
    }
    if (consoleErrors.length > 0) {
      failures.push(`console/page errors: ${consoleErrors.join(' | ')}`);
    }
    if (badResponses.length > 0) {
      failures.push(`HTTP errors: ${badResponses.join(' | ')}`);
    }
    if (failures.length > 0) {
      throw new Error(`Browser editor verification failed:\n- ${failures.join('\n- ')}\nScreenshot: ${screenshotPath}`);
    }

    return { screenshotPath, checks };
  } finally {
    await browser.close();
    if (adminProcess) {
      adminProcess.kill();
    }
  }
}

const fixture = await createApiFixture();
const browserResult = await verifyEditorInBrowser(fixture);
console.log(JSON.stringify({
  ok: true,
  api: {
    sourceId: fixture.source.id,
    datasetId: fixture.dataset.id,
    dashboardId: fixture.dashboardId,
    rows: fixture.aggregation.rows,
  },
  browser: browserResult,
}, null, 2));
process.exit(0);
