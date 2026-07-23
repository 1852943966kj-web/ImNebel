import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = join(projectRoot, 'apps', 'shared', 'public');
const thumbnailRoot = join(publicRoot, 'dashboard-templates', 'thumbnails');
const manifestPath = join(publicRoot, 'dashboard-templates', 'asset-manifest.json');
const adminBaseUrl = process.env.ADMIN_BASE_URL || 'http://localhost:5173';
const apiBaseUrl = process.env.API_BASE_URL || 'http://localhost:3000';
const username = process.env.BI_VISUAL_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || 'admin123';

const templates = [
  { id: 'product-operations-overview' },
  { id: 'omnichannel-business-monitor' },
  { id: 'management-overview' },
  { id: 'organization-talent-landscape' },
  { id: 'content-growth-analysis' },
  { id: 'media-command-center' },
  { id: 'ecommerce-operations-command' },
  {
    id: 'platform-operations-overview',
    pages: [
      { id: 'overview', name: '运营总览' },
      { id: 'platform-sales', name: '平台销售' },
      { id: 'refund-analysis', name: '退款分析' },
      { id: 'product-sales', name: '商品销售' },
    ],
  },
];

async function fetchJson(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`${url} returned non-JSON content (${response.status})`);
  }
  if (!response.ok) throw new Error(`${url} failed (${response.status}): ${text}`);
  return payload;
}

async function getAccessToken() {
  await fetchJson(`${apiBaseUrl}/health`);
  const payload = await fetchJson(`${apiBaseUrl}/api/common/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const token = payload?.data?.accessToken || payload?.accessToken;
  assert.ok(token, 'Login response did not include accessToken');
  return token;
}

function previewSelector(templateId) {
  return `[data-template-preview-ready="true"][data-template-id="${templateId}"]`;
}

async function waitForPreview(page, templateId, pageId) {
  const selector = previewSelector(templateId);
  const stage = page.locator(selector);
  await stage.waitFor({ state: 'visible', timeout: 30_000 });
  if (pageId) await page.waitForFunction(
    ({ selector: value, pageId: expectedPageId }) => document.querySelector(value)?.getAttribute('data-template-page-id') === expectedPageId,
    { selector, pageId },
    { timeout: 15_000 },
  );
  await page.waitForFunction((value) => {
    const root = document.querySelector(value);
    if (!root || root.querySelector('.dashboard-canvas-background__failure')) return false;
    const images = [...root.querySelectorAll('.dashboard-canvas-background__image')];
    if (images.some((image) => !image.complete || image.naturalWidth <= 0)) return false;
    const states = [...root.querySelectorAll('[data-runtime-state]')];
    if (!states.length || states.some((node) => node.getAttribute('data-runtime-state') !== 'ready')) return false;
    const chartCanvases = [...root.querySelectorAll('.echarts-instance canvas')];
    return chartCanvases.length > 0 && chartCanvases.every((canvas) => canvas.width > 0 && canvas.height > 0);
  }, selector, { timeout: 30_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)));
  });
}

async function projectCanvas(page, templateId) {
  const rendererSelector = `${previewSelector(templateId)} [data-dashboard-canvas-renderer="true"]`;
  await page.waitForFunction((selector) => {
    const node = document.querySelector(selector);
    const modal = node?.closest('.ant-modal');
    if (!modal) return false;
    const style = getComputedStyle(modal);
    const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform);
    return Number(style.opacity) >= 0.999
      && Math.abs(matrix.a - 1) < 0.001
      && Math.abs(matrix.d - 1) < 0.001;
  }, rendererSelector, { timeout: 10_000 });
  const renderer = page.locator(rendererSelector).first();
  await renderer.evaluate((node) => {
    const canvas = node.querySelector('[data-dashboard-canvas="true"]');
    node.style.width = '640px';
    node.style.height = '360px';
    node.style.overflow = 'hidden';
    if (canvas) {
      canvas.style.width = '1920px';
      canvas.style.height = '1080px';
      canvas.style.transform = 'scale(0.3333333333333333)';
      canvas.style.transformOrigin = 'top left';
    }
  });
  await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
  const box = await renderer.boundingBox();
  assert.ok(box, `Template ${templateId} renderer has no bounding box`);
  assert.ok(
    Math.abs(box.width - 640) < 0.5 && Math.abs(box.height - 360) < 0.5,
    `Template ${templateId} projection is not 640x360: ${JSON.stringify(box)}`,
  );
  return renderer;
}

async function capture(page, templateId, filename, pageId) {
  await waitForPreview(page, templateId, pageId);
  const renderer = await projectCanvas(page, templateId);
  const outputPath = join(thumbnailRoot, filename);
  await renderer.screenshot({ path: outputPath, type: 'png', animations: 'disabled' });
  const buffer = await readFile(outputPath);
  return {
    path: `/dashboard-templates/thumbnails/${filename}`,
    kind: 'thumbnail',
    width: 640,
    height: 360,
    origin: 'generated',
    license: 'project-original',
    sha256: createHash('sha256').update(buffer).digest('hex'),
  };
}

async function openTemplate(page, templateId) {
  const url = `${adminBaseUrl}/dashboard-center/dashboards?view=market&template=${encodeURIComponent(templateId)}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  try {
    await waitForPreview(page, templateId);
  } catch (error) {
    console.error(`Capture diagnostics URL: ${page.url()}`);
    console.error((await page.locator('body').innerText()).slice(0, 2_000));
    throw error;
  }
}

await mkdir(thumbnailRoot, { recursive: true });
const accessToken = await getAccessToken();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
});
await context.addInitScript((token) => localStorage.setItem('accessToken', token), accessToken);
const page = await context.newPage();
const prohibitedWrites = [];
page.on('console', (message) => {
  if (message.type() === 'error') console.error(`Browser console: ${message.text()}`);
});
page.on('pageerror', (error) => console.error(`Browser page error: ${error.message}`));
page.on('request', (request) => {
  const method = request.method().toUpperCase();
  if (/\/api\/admin\/dashboards(?:\/|$|\?)/.test(request.url()) && method !== 'GET') {
    prohibitedWrites.push(`${method} ${request.url()}`);
  }
});

const thumbnailEntries = [];
try {
  for (const template of templates) {
    await openTemplate(page, template.id);
    thumbnailEntries.push(await capture(page, template.id, `${template.id}.png`));
    if (!template.pages) continue;
    for (const reportPage of template.pages) {
      if (reportPage.id !== 'overview') {
        await page.getByRole('tab', { name: reportPage.name, exact: true }).click();
      }
      thumbnailEntries.push(await capture(
        page,
        template.id,
        `${template.id}-${reportPage.id}.png`,
        reportPage.id,
      ));
    }
  }
  assert.deepEqual(prohibitedWrites, [], `Template capture triggered formal dashboard writes:\n${prohibitedWrites.join('\n')}`);
} finally {
  await browser.close();
}

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const mainThumbnailHashes = thumbnailEntries
  .filter((entry) => templates.some((template) => entry.path.endsWith(`/${template.id}.png`)))
  .map((entry) => entry.sha256);
assert.equal(new Set(mainThumbnailHashes).size, templates.length, 'Main template thumbnails must render distinct canvases');
const preservedEntries = manifest.entries.filter((entry) => !String(entry.path).startsWith('/dashboard-templates/thumbnails/'));
manifest.entries = [...preservedEntries, ...thumbnailEntries];
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

for (const entry of thumbnailEntries) console.log(`${entry.sha256}  ${entry.path}`);
console.log(`Captured ${thumbnailEntries.length} dashboard template thumbnails.`);
