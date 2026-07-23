import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prototypeDir = path.join(root, 'artifacts', 'product-ui-prototype');
const evidenceDir = path.join(root, 'artifacts', 'product-ui-remediation', 'prototype');
const requiredFiles = ['index.html', 'prototype.css', 'prototype.js', 'decision-record.md'];
const pages = ['workspace', 'data-center', 'editor', 'portal'];
const viewports = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1024x640', width: 1024, height: 640 },
];

for (const file of requiredFiles) {
  await stat(path.join(prototypeDir, file));
}

const [html, css, js, decision] = await Promise.all(
  requiredFiles.map((file) => readFile(path.join(prototypeDir, file), 'utf8')),
);

for (const label of ['分析工作台', '数据门户', '管理控制台']) {
  assert.ok(html.includes(label), `统一场景切换缺少“${label}”`);
}
for (const page of pages) {
  assert.match(html, new RegExp(`data-page="${page}"`), `${page} 原型缺失`);
}
for (const state of ['ready', 'empty', 'error']) {
  assert.ok(html.includes(`data-state-value="${state}"`), `${state} 状态控制缺失`);
}
assert.match(html, /dashboard-templates\/thumbnails\/.+\.png/, '必须复用真实模板缩略图');
assert.doesNotMatch(html, /<svg\b/i, '不得在原型中手写 SVG');
assert.match(css, /:focus-visible/, '必须提供可见键盘焦点');
assert.match(css, /prefers-reduced-motion/, '必须尊重减少动态效果偏好');
assert.match(js, /data-action="continue-work"|continue-work/, '工作台继续任务交互缺失');
assert.match(js, /data-open-dashboard|open-dashboard/, '门户进入看板交互缺失');
assert.match(decision, /Status:\s*APPROVED/, 'decision record 必须为 APPROVED');

await mkdir(evidenceDir, { recursive: true });

const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
    const relative = pathname.replace(/^[/\\]+/, '');
    const target = path.resolve(root, relative || 'artifacts/product-ui-prototype/index.html');
    if (!target.startsWith(root)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    const body = await readFile(target);
    response.writeHead(200, {
      'Content-Type': mime.get(path.extname(target)) || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    response.end(body);
  } catch {
    response.writeHead(404).end('Not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
assert.ok(address && typeof address === 'object');
const baseUrl = `http://127.0.0.1:${address.port}/artifacts/product-ui-prototype/index.html`;
const browser = await chromium.launch({ headless: true });
const report = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  viewports: [],
  interactions: [],
  consoleErrors: [],
  failedResponses: [],
  findings: [],
};

function pageUrl(page, state = 'ready') {
  return `${baseUrl}?page=${encodeURIComponent(page)}&state=${encodeURIComponent(state)}`;
}

async function inspectLayout(page, pageId, viewport) {
  return page.evaluate(({ pageId, viewport }) => {
    function parseColor(value) {
      const match = value.match(/rgba?\(([^)]+)\)/i);
      if (!match) return null;
      const parts = match[1].split(',').map((item) => Number.parseFloat(item.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    }
    function luminance(color) {
      const channels = [color.r, color.g, color.b].map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.03928
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    }
    function backgroundFor(element) {
      let current = element;
      while (current) {
        const color = parseColor(getComputedStyle(current).backgroundColor);
        if (color && color.a > 0.98) return color;
        current = current.parentElement;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    }
    function contrastFor(element) {
      const foreground = parseColor(getComputedStyle(element).color);
      const background = backgroundFor(element);
      if (!foreground) return 0;
      const lighter = Math.max(luminance(foreground), luminance(background));
      const darker = Math.min(luminance(foreground), luminance(background));
      return (lighter + 0.05) / (darker + 0.05);
    }

    const root = document.querySelector(`[data-page-root][data-page="${pageId}"]`);
    const overflow = [...document.querySelectorAll('[data-overflow-check]')]
      .filter((element) => element.offsetParent !== null)
      .map((element) => ({
        text: element.textContent?.trim().slice(0, 80),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
      }))
      .filter((item) => item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1);
    const contrast = [...document.querySelectorAll('[data-contrast]')]
      .filter((element) => element.offsetParent !== null)
      .map((element) => ({ text: element.textContent?.trim().slice(0, 60), ratio: contrastFor(element) }));
    const images = [...document.images]
      .filter((image) => image.offsetParent !== null)
      .map((image) => ({ src: image.currentSrc, loaded: image.complete && image.naturalWidth > 0 }));
    const documentElement = document.documentElement;
    return {
      viewport,
      rootVisible: Boolean(root && root.getBoundingClientRect().width > 0),
      documentOverflowX: documentElement.scrollWidth - documentElement.clientWidth,
      documentOverflowY: documentElement.scrollHeight - documentElement.clientHeight,
      bodyOverflow: getComputedStyle(document.body).overflow,
      overflow,
      contrast,
      images,
      topbarVisible: Boolean(document.querySelector('.global-topbar')?.offsetParent),
      sidebarVisible: Boolean(document.querySelector('.scene-sidebar')?.offsetParent),
    };
  }, { pageId, viewport });
}

try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) report.consoleErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) report.failedResponses.push({ url: response.url(), status: response.status() });
  });

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const pageId of pages) {
      await page.goto(pageUrl(pageId), { waitUntil: 'networkidle' });
      await page.locator(`[data-page-root][data-page="${pageId}"]`).waitFor({ state: 'visible' });
      const layout = await inspectLayout(page, pageId, viewport);
      assert.equal(layout.rootVisible, true, `${pageId} 在 ${viewport.name} 未渲染`);
      assert.ok(layout.documentOverflowX <= 1, `${pageId} 在 ${viewport.name} 存在页面横向溢出 ${layout.documentOverflowX}px`);
      assert.ok(layout.documentOverflowY <= 1, `${pageId} 在 ${viewport.name} 存在双重纵向滚动 ${layout.documentOverflowY}px`);
      assert.equal(layout.overflow.length, 0, `${pageId} 在 ${viewport.name} 存在文字溢出: ${JSON.stringify(layout.overflow)}`);
      assert.ok(layout.contrast.length > 0, `${pageId} 缺少对比度样本`);
      assert.ok(layout.contrast.every((item) => item.ratio >= 4.5), `${pageId} 在 ${viewport.name} 存在低对比度文字`);
      const unloadedImages = layout.images.filter((image) => !image.loaded);
      assert.equal(
        unloadedImages.length,
        0,
        `${pageId} 在 ${viewport.name} 存在未加载图片: ${JSON.stringify(unloadedImages)}；失败响应: ${JSON.stringify(report.failedResponses)}`,
      );
      if (pageId === 'editor') {
        assert.equal(layout.topbarVisible, false, '编辑器专注模式不得显示统一顶栏');
        assert.equal(layout.sidebarVisible, false, '编辑器专注模式不得显示常规侧栏');
      } else {
        assert.equal(layout.topbarVisible, true, `${pageId} 必须显示统一顶栏`);
      }
      const screenshot = path.join(evidenceDir, `${pageId}-${viewport.name}.png`);
      await page.screenshot({ path: screenshot, fullPage: false });
      report.viewports.push({ page: pageId, viewport: viewport.name, screenshot, layout });
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(pageUrl('workspace'), { waitUntil: 'networkidle' });
  const workspaceStateControls = page.locator(
    '[data-page-root][data-page="workspace"] [data-stable-region="state-controls"]',
  );
  const workspaceToolbarBefore = await workspaceStateControls.boundingBox();
  await workspaceStateControls.locator('[data-state-value="empty"]').click();
  await page.locator('[data-page="workspace"] [data-state-panel="empty"]').waitFor({ state: 'visible' });
  await workspaceStateControls.locator('[data-state-value="error"]').click();
  await page.locator('[data-page="workspace"] [data-state-panel="error"]').waitFor({ state: 'visible' });
  const workspaceToolbarAfter = await workspaceStateControls.boundingBox();
  assert.deepEqual(workspaceToolbarAfter, workspaceToolbarBefore, '状态切换不得改变状态工具栏尺寸');
  await workspaceStateControls.locator('[data-state-value="ready"]').click();
  await page.locator('[data-page="workspace"] .continue-panel [data-action="continue-work"]').click();
  await page.locator('[data-page-root][data-page="editor"]').waitFor({ state: 'visible' });
  report.interactions.push({ flow: 'workspace -> continue work -> editor', result: 'passed' });

  await page.goto(pageUrl('data-center'), { waitUntil: 'networkidle' });
  await page.locator('[data-step="analysis"]').click();
  assert.equal(await page.locator('[data-step="analysis"]').getAttribute('aria-current'), 'step');
  report.interactions.push({ flow: 'data center -> analysis step', result: 'passed' });

  await page.goto(pageUrl('editor'), { waitUntil: 'networkidle' });
  await page.locator('[data-tool="chart"]').hover();
  await page.locator('[role="tooltip"]').filter({ hasText: '添加图表' }).waitFor({ state: 'visible' });
  await page.locator('[data-page="editor"] [data-state-value="empty"]').click();
  await page.locator('[data-page="editor"] [data-editor-state="empty"]').waitFor({ state: 'visible' });
  report.interactions.push({ flow: 'editor -> tool tooltip -> empty state', result: 'passed' });

  await page.goto(pageUrl('portal'), { waitUntil: 'networkidle' });
  await page.locator('[data-page="portal"] .portal-feature-copy [data-open-dashboard]').click();
  await page.locator('[data-page="portal"] [data-reader-panel]').waitFor({ state: 'visible' });
  await page.locator('[data-page="portal"] [data-close-reader]').click();
  await page.locator('[data-page="portal"] [data-reader-panel]').waitFor({ state: 'hidden' });
  await page.locator('[data-scene="management"]').click();
  await page.locator('[data-management-menu]').waitFor({ state: 'visible' });
  report.interactions.push({ flow: 'portal -> dashboard reader -> management scene menu', result: 'passed' });

  assert.deepEqual(report.consoleErrors, [], `控制台错误/警告: ${report.consoleErrors.join(' | ')}`);
  assert.deepEqual(report.failedResponses, [], `失败 HTTP: ${JSON.stringify(report.failedResponses)}`);
  assert.equal(report.viewports.length, 12, '必须生成 12 张视口截图');
  await writeFile(path.join(evidenceDir, 'prototype-contract.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`product UI prototype check passed: ${report.viewports.length} screenshots, ${report.interactions.length} interactions`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
