import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactRoot = join(projectRoot, 'artifacts', 'dashboard-template-market');
const adminBaseUrl = process.env.ADMIN_BASE_URL || 'http://localhost:5173';
const apiBaseUrl = process.env.API_BASE_URL || 'http://localhost:3000';
const username = process.env.BI_VISUAL_USERNAME;
const password = process.env.BI_VISUAL_PASSWORD;

assert.ok(username, 'BI_VISUAL_USERNAME is required');
assert.ok(password, 'BI_VISUAL_PASSWORD is required');

const reportPages = [
  { id: 'overview', name: '运营总览' },
  { id: 'platform-sales', name: '平台销售' },
  { id: 'refund-analysis', name: '退款分析' },
  { id: 'product-sales', name: '商品销售' },
];

async function fetchJson(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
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

async function waitForMarket(page) {
  await page.locator('[data-template-market-grid="true"]').waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.template-card')];
    if (cards.length !== 8) return false;
    return cards.every((card) => {
      const image = card.querySelector('.template-card__thumbnail');
      return !image || (image.complete && image.naturalWidth > 0);
    });
  }, undefined, { timeout: 30_000 });
}

async function inspectMarket(page, label) {
  return page.evaluate((viewportLabel) => {
    const findings = [];
    const viewportWidth = document.documentElement.clientWidth;
    const parseColor = (value) => {
      const channels = value.match(/[\d.]+/g)?.map(Number) || [];
      return {
        red: channels[0] ?? 0,
        green: channels[1] ?? 0,
        blue: channels[2] ?? 0,
        alpha: channels[3] ?? 1,
      };
    };
    const backgroundColor = (element) => {
      let current = element;
      while (current) {
        const color = parseColor(getComputedStyle(current).backgroundColor);
        if (color.alpha >= 0.99) return color;
        current = current.parentElement;
      }
      return { red: 255, green: 255, blue: 255, alpha: 1 };
    };
    const relativeLuminance = ({ red, green, blue }) => {
      const linear = [red, green, blue].map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const contrastRatio = (foreground, background) => {
      const foregroundLuminance = relativeLuminance(foreground);
      const backgroundLuminance = relativeLuminance(background);
      return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
        / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
    };
    const appLayout = document.querySelector('.app-layout');
    const sider = document.querySelector('.app-sider');
    const contentLayout = appLayout?.querySelector(':scope > .ant-layout');
    const appContent = document.querySelector('.app-content');
    const layout = Object.fromEntries([
      ['appLayout', appLayout],
      ['sider', sider],
      ['contentLayout', contentLayout],
      ['appContent', appContent],
    ].map(([key, node]) => {
      const rect = node?.getBoundingClientRect();
      const style = node ? getComputedStyle(node) : null;
      return [key, rect ? {
        x: rect.x,
        width: rect.width,
        display: style.display,
        position: style.position,
        marginLeft: style.marginLeft,
        transform: style.transform,
      } : null];
    }));
    if (document.documentElement.scrollWidth > viewportWidth + 1) {
      findings.push(`${viewportLabel}: document horizontal overflow ${document.documentElement.scrollWidth} > ${viewportWidth}`);
    }
    const cards = [...document.querySelectorAll('.template-card')];
    const cardRects = cards.map((card) => ({ id: card.dataset.templateId, rect: card.getBoundingClientRect() }));
    const columnLefts = [];
    for (const { rect } of cardRects) {
      if (!columnLefts.some((left) => Math.abs(left - rect.left) <= 2)) columnLefts.push(rect.left);
    }
    const columnCount = columnLefts.length;
    if (viewportWidth >= 1361 && columnCount > 3) {
      findings.push(`${viewportLabel}: template market uses ${columnCount} columns; expected at most 3`);
    }
    if (viewportWidth <= 720 && columnCount > 1) {
      findings.push(`${viewportLabel}: template market uses ${columnCount} columns; expected 1 on mobile`);
    }
    for (let index = 0; index < cardRects.length; index += 1) {
      for (let compare = index + 1; compare < cardRects.length; compare += 1) {
        const left = Math.max(cardRects[index].rect.left, cardRects[compare].rect.left);
        const right = Math.min(cardRects[index].rect.right, cardRects[compare].rect.right);
        const top = Math.max(cardRects[index].rect.top, cardRects[compare].rect.top);
        const bottom = Math.min(cardRects[index].rect.bottom, cardRects[compare].rect.bottom);
        if (right - left > 1 && bottom - top > 1) findings.push(`${viewportLabel}: cards overlap ${cardRects[index].id}/${cardRects[compare].id}`);
      }
    }
    for (const card of cards) {
      const cardRect = card.getBoundingClientRect();
      const footer = card.querySelector('.template-card__actions');
      const footerRect = footer?.getBoundingClientRect();
      if (!footerRect || footerRect.left < cardRect.left - 1 || footerRect.right > cardRect.right + 1 || footerRect.bottom > cardRect.bottom + 1) {
        findings.push(`${viewportLabel}: action footer escapes ${card.dataset.templateId} card=${JSON.stringify({ left: cardRect.left, right: cardRect.right, bottom: cardRect.bottom })} footer=${JSON.stringify(footerRect && { left: footerRect.left, right: footerRect.right, bottom: footerRect.bottom })}`);
      }
      for (const button of card.querySelectorAll('.template-card__action')) {
        const rect = button.getBoundingClientRect();
        if (rect.left < cardRect.left - 1 || rect.right > cardRect.right + 1 || rect.bottom > cardRect.bottom + 1) {
          findings.push(`${viewportLabel}: action button escapes ${card.dataset.templateId} button=${JSON.stringify({ left: rect.left, right: rect.right, bottom: rect.bottom })}`);
        }
      }
      for (const element of card.querySelectorAll('h3, p, dt, dd, .template-card__actions button')) {
        if (element.scrollWidth > element.clientWidth + 1) {
          findings.push(`${viewportLabel}: text overflows ${card.dataset.templateId}:${element.textContent?.trim()}`);
        }
      }
    }
    const typographyRules = [
      { selector: '.template-card__heading h3', label: 'title', minFontSize: 16 },
      { selector: '.template-card__body > p', label: 'description', minFontSize: 14 },
      { selector: '.template-card__metadata dt', label: 'metadata-label', minFontSize: 12 },
      { selector: '.template-card__metadata dd', label: 'metadata-value', minFontSize: 12 },
    ];
    const typography = typographyRules.map((rule) => {
      const elements = [...document.querySelectorAll(rule.selector)];
      const samples = elements.map((element) => {
        const style = getComputedStyle(element);
        const fontSize = Number.parseFloat(style.fontSize);
        const foreground = parseColor(style.color);
        const background = backgroundColor(element);
        const contrast = contrastRatio(foreground, background);
        if (fontSize < rule.minFontSize) {
          findings.push(`${viewportLabel}: ${rule.label} font size ${fontSize}px < ${rule.minFontSize}px`);
        }
        if (contrast < 4.5) {
          findings.push(`${viewportLabel}: ${rule.label} contrast ${contrast.toFixed(2)} < 4.5`);
        }
        return { fontSize, contrast };
      });
      return { ...rule, samples };
    });
    return { viewport: viewportLabel, cards: cards.length, columnCount, typography, layout, findings };
  }, label);
}

async function openTemplate(page, templateId) {
  const url = `${adminBaseUrl}/dashboard-center/dashboards?view=market&template=${encodeURIComponent(templateId)}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  try {
    await waitForTemplate(page, templateId);
  } catch (error) {
    const diagnostics = await page.evaluate((selector) => {
      const root = document.querySelector(selector);
      return {
        url: location.href,
        pageId: root?.getAttribute('data-template-page-id'),
        backgroundImages: [...(root?.querySelectorAll('.dashboard-canvas-background__image') || [])]
          .map((image) => ({ complete: image.complete, naturalWidth: image.naturalWidth })),
        runtimeStates: [...(root?.querySelectorAll('[data-runtime-state]') || [])]
          .map((state) => state.getAttribute('data-runtime-state')),
        chartCanvases: [...(root?.querySelectorAll('.echarts-instance canvas') || [])]
          .map((canvas) => ({ width: canvas.width, height: canvas.height })),
        text: document.body.innerText.slice(-1_000),
      };
    }, previewSelector(templateId));
    console.error(`Template readiness diagnostics: ${JSON.stringify(diagnostics)}`);
    throw error;
  }
}

async function waitForTemplate(page, templateId, pageId) {
  const selector = previewSelector(templateId);
  await page.locator(selector).waitFor({ state: 'visible', timeout: 30_000 });
  if (pageId) await page.waitForFunction(
    ({ selector: value, pageId: expected }) => document.querySelector(value)?.getAttribute('data-template-page-id') === expected,
    { selector, pageId },
    { timeout: 15_000 },
  );
  await page.waitForFunction((value) => {
    const root = document.querySelector(value);
    if (!root || root.querySelector('.dashboard-canvas-background__failure')) return false;
    const images = [...root.querySelectorAll('.dashboard-canvas-background__image')];
    if (!images.length || images.some((image) => !image.complete || image.naturalWidth <= 0)) return false;
    const states = [...root.querySelectorAll('[data-runtime-state]')];
    if (!states.length || states.some((node) => node.getAttribute('data-runtime-state') === 'loading')) return false;
    return [...root.querySelectorAll('.echarts-instance canvas')].every((canvas) => canvas.width > 0 && canvas.height > 0);
  }, selector, { timeout: 30_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)));
  });
}

async function settlePreviewLayout(page) {
  await page.evaluate(() => new Promise((resolveFrame) => (
    requestAnimationFrame(() => requestAnimationFrame(resolveFrame))
  )));
}

async function inspectPreviewModes(page, templateId) {
  const viewport = page.locator('.template-preview__viewport');
  const readMode = () => viewport.evaluate((node) => {
    const preview = node.querySelector('[data-template-preview-ready="true"]');
    const renderer = node.querySelector('[data-dashboard-canvas-renderer="true"]');
    const viewportRect = node.getBoundingClientRect();
    const rendererRect = renderer?.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      mode: node.getAttribute('data-scale-mode'),
      pageId: preview?.getAttribute('data-template-page-id'),
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      clientWidth: node.clientWidth,
      clientHeight: node.clientHeight,
      scrollWidth: node.scrollWidth,
      scrollHeight: node.scrollHeight,
      rendererWidth: rendererRect?.width || 0,
      rendererHeight: rendererRect?.height || 0,
      viewportWidth: viewportRect.width,
      viewportHeight: viewportRect.height,
    };
  });
  const waitForMode = (mode) => page.waitForFunction(
    (expectedMode) => document.querySelector('.template-preview__viewport')?.getAttribute('data-scale-mode') === expectedMode,
    mode,
  );
  const findings = [];
  const fit = await readMode();
  if (fit.mode !== 'fit') findings.push(`preview default mode is ${fit.mode}, expected fit`);
  if (fit.overflowX !== 'hidden' || fit.overflowY !== 'hidden') {
    findings.push(`fit preview overflow is ${fit.overflowX}/${fit.overflowY}, expected hidden/hidden`);
  }
  if (fit.rendererWidth > fit.clientWidth - 31 || fit.rendererHeight > fit.clientHeight - 31) {
    findings.push('fit preview canvas does not fit within the local viewport');
  }
  const fitScreenshot = join(artifactRoot, `${templateId}-fit.png`);
  await page.screenshot({ path: fitScreenshot, fullPage: false, animations: 'disabled' });

  await page.locator('.ant-segmented-item').filter({ hasText: '原始比例' }).click();
  await waitForMode('original');
  await settlePreviewLayout(page);
  const original = await readMode();
  if (original.pageId !== fit.pageId) findings.push('switching to original scale changed the current page');
  if (!['auto', 'scroll'].includes(original.overflowX) || !['auto', 'scroll'].includes(original.overflowY)) {
    findings.push(`original preview overflow is ${original.overflowX}/${original.overflowY}, expected local scrolling`);
  }
  if (original.scrollWidth <= original.clientWidth && original.scrollHeight <= original.clientHeight) {
    findings.push('original preview is not locally scrollable');
  }
  const scrollProof = await viewport.evaluate((node) => {
    const documentBefore = { x: window.scrollX, y: window.scrollY };
    node.scrollTo({ left: 160, top: 120, behavior: 'auto' });
    return {
      localLeft: node.scrollLeft,
      localTop: node.scrollTop,
      documentBefore,
      documentAfter: { x: window.scrollX, y: window.scrollY },
    };
  });
  if (scrollProof.localLeft === 0 && scrollProof.localTop === 0) findings.push('original preview local scroll did not move');
  if (scrollProof.documentBefore.x !== scrollProof.documentAfter.x || scrollProof.documentBefore.y !== scrollProof.documentAfter.y) {
    findings.push('original preview scroll moved the document instead of only the local viewport');
  }
  const originalScreenshot = join(artifactRoot, `${templateId}-original.png`);
  await page.screenshot({ path: originalScreenshot, fullPage: false, animations: 'disabled' });

  await page.locator('.ant-segmented-item').filter({ hasText: '适应' }).click();
  await waitForMode('fit');
  await settlePreviewLayout(page);
  const restored = await readMode();
  if (restored.pageId !== fit.pageId) findings.push('switching back to fit changed the current page');
  if (restored.overflowX !== 'hidden' || restored.overflowY !== 'hidden') {
    findings.push(`restored fit preview overflow is ${restored.overflowX}/${restored.overflowY}`);
  }
  return {
    templateId,
    fit,
    original,
    scrollProof,
    restored,
    screenshots: { fit: fitScreenshot, original: originalScreenshot },
    findings,
  };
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
    node.style.width = '960px';
    node.style.height = '540px';
    node.style.overflow = 'hidden';
    if (canvas) {
      canvas.style.width = '1920px';
      canvas.style.height = '1080px';
      canvas.style.transform = 'scale(0.5)';
      canvas.style.transformOrigin = 'top left';
    }
  });
  return renderer;
}

async function sampleScreenshot(page, buffer) {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 36;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    let opaque = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] > 16) opaque += 1;
      colors.add(`${pixels[index] >> 4}:${pixels[index + 1] >> 4}:${pixels[index + 2] >> 4}:${pixels[index + 3] >> 4}`);
    }
    return { opaque, colorBuckets: colors.size };
  }, buffer.toString('base64'));
}

async function inspectCanvas(page, templateId, pageId, screenshotName) {
  await waitForTemplate(page, templateId, pageId);
  const renderer = await projectCanvas(page, templateId);
  const screenshotPath = join(artifactRoot, screenshotName);
  const screenshot = await renderer.screenshot({ path: screenshotPath, type: 'png', animations: 'disabled' });
  const pixels = await sampleScreenshot(page, screenshot);
  const layout = await renderer.evaluate((node) => {
    const findings = [];
    const rootRect = node.getBoundingClientRect();
    const widgets = [...node.querySelectorAll('[data-component-id]')];
    const widgetRects = widgets.map((widget) => ({ id: widget.dataset.componentId, rect: widget.getBoundingClientRect() }));
    if (rootRect.width <= 0 || rootRect.height <= 0) findings.push('canvas projection is blank');
    for (const widget of widgetRects) {
      if (widget.rect.left < rootRect.left - 1 || widget.rect.top < rootRect.top - 1 || widget.rect.right > rootRect.right + 1 || widget.rect.bottom > rootRect.bottom + 1) {
        findings.push(`component outside canvas: ${widget.id}`);
      }
    }
    for (let index = 0; index < widgetRects.length; index += 1) {
      for (let compare = index + 1; compare < widgetRects.length; compare += 1) {
        const left = Math.max(widgetRects[index].rect.left, widgetRects[compare].rect.left);
        const right = Math.min(widgetRects[index].rect.right, widgetRects[compare].rect.right);
        const top = Math.max(widgetRects[index].rect.top, widgetRects[compare].rect.top);
        const bottom = Math.min(widgetRects[index].rect.bottom, widgetRects[compare].rect.bottom);
        if (right - left > 1 && bottom - top > 1) findings.push(`components overlap: ${widgetRects[index].id}/${widgetRects[compare].id}`);
      }
    }
    for (const text of node.querySelectorAll('h1, h2, h3, .filter-label, .metric-label, .metric-value-line, .ant-table-cell')) {
      const owner = text.closest('[data-component-id]');
      if (!owner) continue;
      const textRect = text.getBoundingClientRect();
      const ownerRect = owner.getBoundingClientRect();
      const ownerClipsOverflow = ['hidden', 'clip', 'auto', 'scroll'].includes(getComputedStyle(owner).overflow);
      if (!ownerClipsOverflow && (textRect.left < ownerRect.left - 1 || textRect.top < ownerRect.top - 1 || textRect.right > ownerRect.right + 1 || textRect.bottom > ownerRect.bottom + 1)) {
        findings.push(`text escapes component: ${owner.dataset.componentId}`);
      }
    }
    const backgroundImages = [...node.querySelectorAll('.dashboard-canvas-background__image')];
    const runtimeStates = [...node.querySelectorAll('[data-runtime-state]')].map((state) => state.getAttribute('data-runtime-state'));
    const tableHeaders = [...node.querySelectorAll('.ant-table-thead th')]
      .map((header) => header.textContent?.trim() || '')
      .filter(Boolean);
    for (const header of tableHeaders) {
      if (header.includes('_') || /[a-z][A-Z]/.test(header)) findings.push(`table header uses a technical field name: ${header}`);
    }
    const chartPixels = [...node.querySelectorAll('.echarts-instance canvas')].map((canvas) => {
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const width = canvas.width;
      const height = canvas.height;
      const stepX = Math.max(1, Math.floor(width / 80));
      const stepY = Math.max(1, Math.floor(height / 50));
      let nonTransparent = 0;
      const colors = new Set();
      for (let y = 0; y < height; y += stepY) {
        for (let x = 0; x < width; x += stepX) {
          const pixel = context.getImageData(x, y, 1, 1).data;
          if (pixel[3] > 8) nonTransparent += 1;
          colors.add(`${pixel[0] >> 4}:${pixel[1] >> 4}:${pixel[2] >> 4}:${pixel[3] >> 4}`);
        }
      }
      return { nonTransparent, colorBuckets: colors.size };
    });
    return {
      width: rootRect.width,
      height: rootRect.height,
      componentCount: widgets.length,
      backgroundLoaded: backgroundImages.length > 0 && backgroundImages.every((image) => image.complete && image.naturalWidth > 0),
      runtimeStates,
      tableHeaders,
      chartPixels,
      findings,
    };
  });
  if (pixels.opaque < 100 || pixels.colorBuckets < 4) layout.findings.push('canvas screenshot has insufficient pixel variation');
  if (!layout.backgroundLoaded) layout.findings.push('background image is not loaded');
  if (layout.runtimeStates.some((state) => !['ready', 'empty', 'invalid-config', 'query-error', 'stale-data'].includes(state))) {
    layout.findings.push(`runtime state is not explicit: ${layout.runtimeStates.join(',')}`);
  }
  layout.chartPixels.forEach((sample, index) => {
    if (sample.nonTransparent < 5 || sample.colorBuckets < 2) layout.findings.push(`ECharts canvas ${index} is blank`);
  });
  return { templateId, pageId, screenshot: screenshotPath, screenshotPixels: pixels, ...layout };
}

await mkdir(artifactRoot, { recursive: true });
const accessToken = await getAccessToken();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ deviceScaleFactor: 1, reducedMotion: 'reduce' });
await context.addInitScript((token) => localStorage.setItem('accessToken', token), accessToken);
const page = await context.newPage();
const consoleErrors = [];
const failedResponses = [];
const formalWrites = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('response', (response) => {
  if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
});
page.on('request', (request) => {
  const method = request.method().toUpperCase();
  if (/\/api\/admin\/dashboards(?:\/|$|\?)/.test(request.url()) && method !== 'GET') formalWrites.push(`${method} ${request.url()}`);
});

const report = {
  generatedAt: new Date().toISOString(),
  market: [],
  previewModes: [],
  canvases: [],
  consoleErrors,
  failedResponses,
  formalWrites,
};

try {
  for (const viewport of [
    { label: 'desktop-1440x900', width: 1440, height: 900 },
    { label: 'mobile-390x844', width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(`${adminBaseUrl}/dashboard-center/dashboards?view=market`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await waitForMarket(page);
    const result = await inspectMarket(page, viewport.label);
    const screenshot = join(artifactRoot, `market-${viewport.label}.png`);
    await page.screenshot({ path: screenshot, fullPage: false, animations: 'disabled' });
    report.market.push({ ...result, screenshot });
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await openTemplate(page, 'ecommerce-operations-command');
  report.previewModes.push(await inspectPreviewModes(page, 'ecommerce-operations-command'));
  report.canvases.push(await inspectCanvas(page, 'ecommerce-operations-command', 'overview', 'ecommerce-operations-command.png'));

  await openTemplate(page, 'platform-operations-overview');
  for (const reportPage of reportPages) {
    if (reportPage.id !== 'overview') await page.getByRole('tab', { name: reportPage.name, exact: true }).click();
    report.canvases.push(await inspectCanvas(
      page,
      'platform-operations-overview',
      reportPage.id,
      `platform-operations-overview-${reportPage.id}.png`,
    ));
  }
} finally {
  await browser.close();
  await writeFile(join(artifactRoot, 'visual-contract.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

const findings = [
  ...report.market.flatMap((entry) => entry.findings),
  ...report.previewModes.flatMap((entry) => entry.findings.map((finding) => `${entry.templateId}: ${finding}`)),
  ...report.canvases.flatMap((entry) => entry.findings.map((finding) => `${entry.templateId}/${entry.pageId}: ${finding}`)),
  ...consoleErrors.map((error) => `console: ${error}`),
  ...failedResponses.map((failure) => `response: ${failure}`),
  ...formalWrites.map((write) => `formal write: ${write}`),
];
assert.deepEqual(findings, [], `Dashboard template visual QA failed:\n${findings.join('\n')}`);
assert.equal(report.market.length, 2, 'Visual report must cover both market viewports');
assert.equal(report.previewModes.length, 1, 'Visual report must cover fit/original preview interaction');
assert.equal(report.canvases.length, 5, 'Visual report must cover template 7 and all four template 8 pages');
console.log('Dashboard template market visual QA passed.');
