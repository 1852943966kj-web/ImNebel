import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

async function login() {
  const data = await requestJson('/api/common/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' }),
  }, 'login');
  if (!data.accessToken) throw new Error('Login did not return accessToken');
  return data.accessToken;
}

async function pickDashboard(token) {
  const list = await requestJson('/api/admin/dashboards?pageNo=1&pageSize=20', {
    headers: { Authorization: `Bearer ${token}` },
  }, 'list dashboards');
  const dashboard = list.list?.find((item) => item.dashboardId);
  if (!dashboard) throw new Error(`No dashboard found: ${JSON.stringify(list)}`);
  return dashboard.dashboardId;
}

function rectCenter(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function main() {
  mkdirSync(screenshotsDir, { recursive: true });
  const token = await login();
  const dashboardId = process.env.DASHBOARD_ID || await pickDashboard(token);
  const browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locationUrl = message.location()?.url || '';
    const text = message.text();
    if (text.includes('Failed to load resource') && locationUrl.includes('/favicon.ico')) return;
    errors.push(locationUrl ? `${text} (${locationUrl})` : text);
  });

  try {
    await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((value) => localStorage.setItem('accessToken', value), token);
    await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.canvas-widget', { timeout: 20000 });
    await page.waitForTimeout(1000);

    const canvas = await page.locator('.canvas-grid').boundingBox();
    const right = await page.locator('.editor-right').boundingBox();
    if (!canvas || !right) throw new Error('Missing editor bounding boxes');

    // Use page.evaluate to trigger interactjs drag directly, bypassing browser mouse events
    const dragWidget = await page.locator('.canvas-widget').first();
    const wBoxBeforeDrag = await dragWidget.boundingBox();
    if (!wBoxBeforeDrag) throw new Error('Missing widget bounding box before drag');
    await page.evaluate(() => {
      const widget = document.querySelector('.canvas-widget');
      const header = widget?.querySelector('.widget-header');
      if (!widget || !header) throw new Error('No widget or header in DOM');
      const headerRect = header.getBoundingClientRect();
      const startX = headerRect.left + headerRect.width * 0.3;
      const startY = headerRect.top + headerRect.height / 2;
      const dx = -160;
      const dy = -40;
      // Dispatch a full pointer event sequence on the header element
      const opts = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      header.dispatchEvent(new PointerEvent('pointerdown', { ...opts, clientX: startX, clientY: startY, button: 0 }));
      header.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: startX, clientY: startY, button: 0 }));
      for (let i = 1; i <= 10; i++) {
        const cx = startX + dx * (i / 10);
        const cy = startY + dy * (i / 10);
        document.dispatchEvent(new PointerEvent('pointermove', { ...opts, clientX: cx, clientY: cy }));
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
      }
      document.dispatchEvent(new PointerEvent('pointerup', { ...opts, clientX: startX + dx, clientY: startY + dy }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: startX + dx, clientY: startY + dy }));
    });
    await page.waitForTimeout(600);
    const wBoxAfterDrag = await dragWidget.boundingBox();
    if (!wBoxAfterDrag) throw new Error('Missing widget after drag');
    let movedPx = Math.hypot(wBoxAfterDrag.x - wBoxBeforeDrag.x, wBoxAfterDrag.y - wBoxBeforeDrag.y);
    // Check if widget actually moved on screen
    if (movedPx < 20) {
      await page.screenshot({ path: join(screenshotsDir, `dashboard-drag-failed-${dashboardId}.png`), fullPage: true });
      throw new Error(`Widget did not move enough: ${JSON.stringify({ before: wBoxBeforeDrag, after: wBoxAfterDrag, canvas, right })}`);
    }

    await page.locator('.save-btn').click();
    await page.waitForTimeout(1200);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('.canvas-widget', { timeout: 20000 });
    await page.waitForTimeout(1000);

    const restored = await page.locator('.canvas-widget').first().boundingBox();
    if (!restored) throw new Error('Missing widget after reload');
    const restoredDelta = Math.hypot(restored.x - wBoxAfterDrag.x, restored.y - wBoxAfterDrag.y);
    if (restoredDelta > 8) {
      await page.screenshot({ path: join(screenshotsDir, `dashboard-drag-restore-failed-${dashboardId}.png`), fullPage: true });
      throw new Error(`Widget position was not restored: ${JSON.stringify({ after: wBoxAfterDrag, restored, restoredDelta })}`);
    }

    const config = await requestJson(`/api/admin/dashboards/${dashboardId}/config`, {
      headers: { Authorization: `Bearer ${token}` },
    }, 'read saved config');
    const layout = config.layout?.[0];
    if (!layout || !Number.isFinite(Number(layout.x)) || !Number.isFinite(Number(layout.y)) || !Number.isFinite(Number(layout.width))) {
      throw new Error(`Saved layout is not free-canvas shape: ${JSON.stringify(config.layout)}`);
    }

    await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/preview`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.preview-widget', { timeout: 20000 });
    await page.waitForTimeout(1200);
    const previewCount = await page.locator('.preview-widget').count();
    if (previewCount < 1) throw new Error('Preview did not render widgets');
    if (errors.length > 0) throw new Error(`Browser errors: ${errors.join(' | ')}`);

    console.log(JSON.stringify({
      ok: true,
      dashboardId,
      movedPx: Math.round(movedPx),
      restoredDelta: Math.round(restoredDelta),
      layoutSample: layout,
      previewCount,
    }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
