import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'dashboard-linkage-button-contrast-qa.json');
const screenshotPath = resolve(artifactDir, 'dashboard-linkage-button-contrast-qa.png');

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  return { response, json: text ? JSON.parse(text) : {} };
}

async function login() {
  const { response, json } = await requestJson(`${apiBase}/api/common/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const token = json?.data?.accessToken ?? json?.accessToken;
  if (!response.ok || !token) throw new Error(`login failed: ${response.status} ${JSON.stringify(json)}`);
  return token;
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

async function installToken(page, token) {
  await page.addInitScript((value) => localStorage.setItem('accessToken', value), token);
}

function validate(records) {
  const failures = [];
  const requiredStates = ['default', 'hover', 'active', 'focus-visible', 'loading', 'disabled'];
  const seenStates = new Set(records.map((record) => record.state));
  for (const state of requiredStates) {
    if (!seenStates.has(state)) failures.push(`missing ${state} state`);
  }
  for (const record of records) {
    if (!(record.contrast >= 4.5)) {
      failures.push(`${record.state} contrast ${record.contrast} < 4.5 (${record.finalTextColor} on ${record.finalBackgroundColor}; raw ${record.color} on ${record.backgroundColor}; opacity ${record.opacity})`);
    }
    if (record.ghost === true) {
      failures.push(`${record.state} button must not be ghost/transparent`);
    }
    if (!record.text.trim()) {
      failures.push(`${record.state} button text is empty`);
    }
    if (record.state === 'focus-visible' && record.focusVisible !== true) {
      failures.push('focus-visible state must be reached by keyboard focus and match :focus-visible');
    }
  }
  assert.deepEqual(failures, []);
}

await mkdir(artifactDir, { recursive: true });
const token = process.env.QA_AUTH_TOKEN || await login();
const browser = await launchBrowser();
const consoleMessages = [];
let page;

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') consoleMessages.push({ type: message.type(), text: message.text() });
  });
  await installToken(page, token);
  await page.goto(`${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
  await page.waitForSelector('.editor-component[data-component-id]', { timeout: 60_000 });
  const chartComponent = page.locator('.editor-component[data-component-id]').filter({
    has: page.locator('.chart-component, .runtime-chart-renderer, .runtime-chart-echarts, canvas'),
  }).first();
  await chartComponent.click({ position: { x: 24, y: 24 } });
  await page.getByRole('button', { name: '交互' }).click();
  const button = page.locator('.automatic-linkage-button').first();
  await button.waitFor({ state: 'visible', timeout: 30_000 });
  await button.scrollIntoViewIfNeeded();

  const records = [];
  await page.evaluate(() => {
    window.__dashboardLinkageButtonContrastRecord = (element, stateName) => {
      const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : 1));
      const parse = (value) => {
        const text = String(value || '').trim();
        if (!text || text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
        const match = text.match(/rgba?\(([^)]+)\)/);
        if (!match) return { r: 255, g: 255, b: 255, a: 1 };
        const parts = match[1].split(',').map((part) => Number(part.trim().replace('%', '')));
        return {
          r: Math.max(0, Math.min(255, parts[0] || 0)),
          g: Math.max(0, Math.min(255, parts[1] || 0)),
          b: Math.max(0, Math.min(255, parts[2] || 0)),
          a: clamp(parts[3] ?? 1),
        };
      };
      const blend = (fg, bg) => ({
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
        a: 1,
      });
      const css = (color) => `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`;
      const luminance = (color) => {
        const channel = (value) => {
          const normalized = value / 255;
          return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
      };
      const contrast = (a, b) => {
        const l1 = luminance(a);
        const l2 = luminance(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const ancestorBackground = (node) => {
        const chain = [];
        let current = node?.parentElement || null;
        while (current) {
          chain.unshift(current);
          current = current.parentElement;
        }
        return chain.reduce((background, ancestor) => {
          const style = getComputedStyle(ancestor);
          return blend(parse(style.backgroundColor), background);
        }, { r: 255, g: 255, b: 255, a: 1 });
      };
      const style = getComputedStyle(element);
      const parentBg = ancestorBackground(element);
      const opacity = clamp(style.opacity);
      const rawBackground = parse(style.backgroundColor);
      const rawColor = parse(style.color);
      const finalBackground = blend({ ...rawBackground, a: rawBackground.a * opacity }, parentBg);
      const colorLayerPixel = blend(rawColor, rawBackground.a > 0 ? blend(rawBackground, parentBg) : parentBg);
      const finalText = blend({ ...colorLayerPixel, a: opacity }, parentBg);
      const text = element.textContent || '';
      return {
        state: stateName,
        text: text.replace(/\s+/g, ' ').trim(),
        color: style.color,
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        opacity: style.opacity,
        finalTextColor: css(finalText),
        finalBackgroundColor: css(finalBackground),
        contrast: Number(contrast(finalText, finalBackground).toFixed(2)),
        ghost: rawBackground.a < 0.98,
        focusVisible: element.matches(':focus-visible'),
        disabled: element.matches(':disabled, .ant-btn-disabled'),
        loading: element.matches('.ant-btn-loading, [aria-busy="true"]'),
        className: element.className,
      };
    };
  });

  async function capture(state) {
    records.push(await button.evaluate((element, stateName) =>
      window.__dashboardLinkageButtonContrastRecord(element, stateName), state));
  }

  await capture('default');
  const box = await button.boundingBox();
  assert.ok(box, 'automatic linkage button must have a bounding box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(80);
  await capture('hover');
  await page.mouse.down();
  await page.waitForTimeout(80);
  await capture('active');
  await page.mouse.up();
  await page.mouse.move(1, 1);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  let reachedFocusVisible = false;
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press('Tab');
    reachedFocusVisible = await button.evaluate((element) => element.matches(':focus-visible'));
    if (reachedFocusVisible) break;
  }
  assert.equal(reachedFocusVisible, true, 'automatic linkage button must be reachable through keyboard focus-visible');
  await page.waitForTimeout(80);
  await capture('focus-visible');

  const synthetic = await page.evaluate(() => {
    const source = document.querySelector('.automatic-linkage-button');
    if (!(source instanceof HTMLElement)) return [];
    const make = (state, mutate) => {
      const clone = source.cloneNode(true);
      clone.setAttribute('data-contrast-clone', state);
      clone.style.position = 'fixed';
      clone.style.left = '16px';
      clone.style.top = state === 'disabled' ? '16px' : '64px';
      clone.style.zIndex = '99999';
      mutate(clone);
      source.parentElement?.appendChild(clone);
      const result = window.__dashboardLinkageButtonContrastRecord(clone, state);
      clone.remove();
      return result;
    };
    return [
      make('disabled', (clone) => {
        clone.disabled = true;
        clone.setAttribute('disabled', '');
        clone.classList.add('ant-btn-disabled');
      }),
      make('loading', (clone) => {
        clone.classList.add('ant-btn-loading');
        clone.setAttribute('aria-busy', 'true');
      }),
    ];
  });
  records.push(...synthetic);

  validate(records);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  const evidence = {
    ok: true,
    dashboardId,
    url: page.url(),
    selector: '.automatic-linkage-button',
    records,
    consoleMessages,
    screenshot: screenshotPath,
  };
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ ok: true, evidencePath, screenshot: screenshotPath, records }, null, 2));
} catch (error) {
  const evidence = {
    ok: false,
    dashboardId,
    url: page?.url?.() || '',
    error: String(error?.stack || error?.message || error),
    consoleMessages,
  };
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  throw error;
} finally {
  await browser.close();
}
