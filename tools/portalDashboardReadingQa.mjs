import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'portal-dashboard-reading-qa.json');
const viewports = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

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

async function settle(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(120);
}

async function waitForRenderableCharts(page) {
  await page.waitForFunction(() => {
    const canvases = Array.from(document.querySelectorAll('.runtime-chart-echarts canvas'));
    return canvases.some((canvas) => {
      const rect = canvas.getBoundingClientRect();
      return Number(canvas.width) > 0 && Number(canvas.height) > 0 && rect.width > 0 && rect.height > 0;
    });
  }, null, { timeout: 60000 });
  await settle(page);
}

function validateRecord(record) {
  const errors = [];
  if ((record.consoleErrors || []).length) errors.push(`console errors: ${record.consoleErrors.join('; ')}`);
  if ((record.pageErrors || []).length) errors.push(`page errors: ${record.pageErrors.join('; ')}`);
  if ((record.requestFailures || []).length) errors.push(`request failures: ${record.requestFailures.join('; ')}`);
  if ((record.scrollOwners || []).length > 1) errors.push(`too many vertical scroll owners: ${record.scrollOwners.join(', ')}`);
  if ((record.disallowedScrollOwners || []).length) errors.push(`disallowed scroll owners: ${record.disallowedScrollOwners.join(', ')}`);
  if (!record.camera || !Number.isFinite(Number(record.camera.scale))) errors.push('reading camera evidence is missing');
  if (Math.abs(Number(record.camera?.scale) - Number(record.expectedCameraScale)) > 0.01) {
    errors.push(`camera scale ${record.camera?.scale} does not match maximum feasible scale ${record.expectedCameraScale}`);
  }
  if (Math.abs(Number(record.camera?.scaleX) - Number(record.camera?.scaleY)) > 0.0001) {
    errors.push(`camera distorts authored layout: ${record.camera?.scaleX} x ${record.camera?.scaleY}`);
  }
  if ((record.clippedComponentIds || []).length) {
    errors.push(`clipped components: ${record.clippedComponentIds.join(', ')}`);
  }
  if (record.sourceBoundsMatchesIndependent !== true) {
    errors.push(`camera source bounds do not match logical-frame union: ${JSON.stringify(record.independentSourceBounds)}`);
  }
  if (Number(record.panelShellEdgeDelta) > 1) {
    errors.push(`reading shell does not fill canvas panel; edge delta ${record.panelShellEdgeDelta}px`);
  }
  if (Number(record.readingToolbarHeight) > 56.5) {
    errors.push(`reading toolbar height ${record.readingToolbarHeight}px exceeds 56px`);
  }
  if (record.toolbarOverlapsShell === true) errors.push('reading toolbar overlaps dashboard shell');
  if (!(Number(record.backgroundCoverage?.width) >= Number(record.readingShellRect?.width) - 1)
    || !(Number(record.backgroundCoverage?.height) >= Number(record.readingShellRect?.height) - 1)) {
    errors.push(`dashboard background does not cover reading surface: ${JSON.stringify(record.backgroundCoverage)}`);
  }
  if (!(Number(record.echartsPaintedPixels) > 0)) errors.push('ECharts canvas pixels must be non-empty');
  if (Number(record.metricRendererOverflowCount) > 0) errors.push(`metric renderer visual overflow count ${record.metricRendererOverflowCount} must be zero`);
  if (!(Number(record.minimumTextContrast) >= 4.5)) errors.push(`minimum text contrast ${record.minimumTextContrast} is below 4.5`);
  const chipLayout = record.portalFilterChipLayout || {};
  if (Number(chipLayout.wrappedChipCount || 0) > 0) errors.push(`portal filter chip text wrapped in ${chipLayout.wrappedChipCount} chip(s)`);
  if (Number(chipLayout.overflowChipCount || 0) > 0) errors.push(`portal filter chip overflowed in ${chipLayout.overflowChipCount} chip(s)`);
  const headerTextLayout = record.portalHeaderInlineTextLayout || {};
  if (Number(headerTextLayout.wrappedItemCount || 0) > 0) {
    errors.push(`portal header inline text wrapped in ${headerTextLayout.wrappedItemCount} item(s)`);
  }
  if (Number(headerTextLayout.overflowItemCount || 0) > 0) {
    errors.push(`portal header inline text overflowed in ${headerTextLayout.overflowItemCount} item(s)`);
  }
  if (record.filterControlBackground && record.portalFilterControlSurface && record.filterControlBackground !== record.portalFilterControlSurface) {
    errors.push(`filter background ${record.filterControlBackground} does not equal portal token ${record.portalFilterControlSurface}`);
  }
  for (const action of ['pagination', 'filter', 'linkage', 'slider']) {
    if (record.actions?.[action] !== true) errors.push(`${action} action did not complete on the real Portal page`);
  }
  const successfulLinkage = record.actionEvidence?.linkage?.attempts?.find((attempt) => attempt.ok);
  const refreshLayout = successfulLinkage?.refreshIndicatorLayout;
  if (!(Number(refreshLayout?.indicatorCount) > 0)) {
    errors.push('linkage refresh indicator was not observed during the real interaction');
  }
  if (Number(refreshLayout?.refreshIndicatorCollisionCount) > 0) {
    errors.push(`refresh indicator covered metric text: ${JSON.stringify(refreshLayout.collisions)}`);
  }
  if (Number(refreshLayout?.maximumIndicatorWidth) > 20) {
    errors.push(`refresh indicator width ${refreshLayout.maximumIndicatorWidth}px is not compact`);
  }
  return errors;
}

function validateEvidence(evidence) {
  const errors = [];
  if (!Array.isArray(evidence.records) || evidence.records.length !== viewports.length) {
    errors.push(`expected ${viewports.length} viewport records`);
  }
  for (const record of evidence.records || []) {
    errors.push(...validateRecord(record).map((message) => `${record.viewport?.width}x${record.viewport?.height}: ${message}`));
  }
  return errors;
}

async function discoverRealChartPoints(page) {
  return page.evaluate(async () => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) return { ok: false, reason: 'ECharts runtime module not found', points: [] };
    const { getInstanceByDom } = await import(resourceUrl);
    const hosts = Array.from(document.querySelectorAll('.runtime-chart-echarts'));
    const points = [];
    for (const host of hosts) {
      const instance = getInstanceByDom(host);
      const rect = host.getBoundingClientRect();
      const scaleX = rect.width / Math.max(1, Number(host.clientWidth || rect.width));
      const scaleY = rect.height / Math.max(1, Number(host.clientHeight || rect.height));
      const component = host.closest('[data-component-id]');
      const displayList = instance?.getZr?.()?.storage?.getDisplayList?.() || [];
      for (const element of displayList) {
        if (String(element?.type || '').toLowerCase().includes('text')) continue;
        if (element?.style && Object.hasOwn(element.style, 'text')) continue;
        const keys = Object.keys(element || {}).filter((key) => key.startsWith('__ec'));
        const ecData = keys.map((key) => element[key]).find((value) => (
          Number.isFinite(Number(value?.dataIndex ?? value?.dataIndexInside ?? value?.rawIndex))
          && Number.isFinite(Number(value?.seriesIndex ?? value?.componentIndex))
        ));
        if (!ecData || typeof element.getBoundingRect !== 'function') continue;
        const localRect = element.getBoundingRect();
        const box = typeof localRect.clone === 'function' ? localRect.clone() : localRect;
        if (box && element.transform && typeof box.applyTransform === 'function') box.applyTransform(element.transform);
        if (!(Number(box.width) > 2) || !(Number(box.height) > 2)) continue;
        const x = rect.left + (Number(box.x || 0) + Number(box.width || 0) / 2) * scaleX;
        const y = rect.top + (Number(box.y || 0) + Number(box.height || 0) / 2) * scaleY;
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
        points.push({
          ok: true,
          x,
          y,
          componentId: component?.getAttribute('data-component-id') || '',
          title: component?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || '',
          seriesIndex: Number(ecData.seriesIndex ?? ecData.componentIndex),
          dataIndex: Number(ecData.dataIndex ?? ecData.dataIndexInside ?? ecData.rawIndex),
        });
        if (points.length >= 40) return { ok: true, points };
      }
    }
    return points.length ? { ok: true, points } : { ok: false, reason: 'no clickable ECharts series element found', points: [] };
  });
}

async function readPortalActionState(page) {
  return page.evaluate(() => ({
    filterInputs: Array.from(document.querySelectorAll('.filter-component input'))
      .map((input) => input.value || input.getAttribute('value') || '')
      .filter((value) => String(value).trim()),
    chipText: document.querySelector('.portal-filter-chip-bar')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    chipCount: document.querySelectorAll('.portal-filter-chip').length,
    interactionTagText: Array.from(document.querySelectorAll('.header-actions .ant-tag'))
      .map((node) => node.textContent?.replace(/\s+/g, ' ').trim() || '')
      .filter(Boolean)
      .join(' | '),
    dataRequestCount: performance.getEntriesByType('resource')
      .filter((entry) => /\/api\/portal\/dashboards\/[^/]+\/data(?:\?|$)/.test(entry.name)).length,
  }));
}

function stateChanged(before, after) {
  return JSON.stringify(before) !== JSON.stringify(after);
}

async function readRefreshIndicatorLayout(page) {
  return page.evaluate(() => {
    const overlap = (left, right) => (
      Math.min(left.right, right.right) - Math.max(left.left, right.left) > 0.5
      && Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > 0.5
    );
    const indicators = Array.from(document.querySelectorAll('[data-dashboard-refresh-indicator="compact"]'));
    const collisions = [];
    for (const indicator of indicators) {
      const component = indicator.closest('[data-component-id]');
      if (!component) continue;
      const indicatorRect = indicator.getBoundingClientRect();
      for (const content of component.querySelectorAll('.metric-value-text, .metric-label')) {
        const contentRect = content.getBoundingClientRect();
        if (!overlap(indicatorRect, contentRect)) continue;
        collisions.push({
          componentId: component.getAttribute('data-component-id') || '',
          contentClass: content.className || '',
          contentText: content.textContent?.replace(/\s+/g, ' ').trim() || '',
        });
      }
    }
    return {
      indicatorCount: indicators.length,
      refreshIndicatorCollisionCount: collisions.length,
      maximumIndicatorWidth: Math.max(0, ...indicators.map((indicator) => indicator.getBoundingClientRect().width)),
      collisions,
    };
  });
}

async function readDataZoomState(page) {
  return page.evaluate(async () => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) return [];
    const { getInstanceByDom } = await import(resourceUrl);
    const hosts = Array.from(document.querySelectorAll('.runtime-chart-echarts'));
    return hosts.flatMap((host) => {
      const instance = getInstanceByDom(host);
      const option = instance?.getOption?.();
      const dataZooms = Array.isArray(option?.dataZoom) ? option.dataZoom : option?.dataZoom ? [option.dataZoom] : [];
      const component = host.closest('[data-component-id]');
      return dataZooms
        .filter((item) => item?.type === 'slider')
        .map((item, index) => ({
          componentId: component?.getAttribute('data-component-id') || '',
          index,
          id: item.id || '',
          orient: item.orient || 'horizontal',
          startValue: Number(item.startValue ?? item.start ?? 0),
          endValue: Number(item.endValue ?? item.end ?? 0),
        }));
    });
  });
}

async function findSliderDragTargets(page) {
  return page.evaluate(async () => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) return { ok: false, reason: 'ECharts runtime module not found', targets: [] };
    const { getInstanceByDom } = await import(resourceUrl);
    const hosts = Array.from(document.querySelectorAll('.runtime-chart-echarts'));
    const targets = [];
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    for (const host of hosts) {
      const instance = getInstanceByDom(host);
      const option = instance?.getOption?.();
      const dataZooms = Array.isArray(option?.dataZoom) ? option.dataZoom : option?.dataZoom ? [option.dataZoom] : [];
      const dataZoom = dataZooms.find((item) => item?.type === 'slider');
      if (!dataZoom) continue;
      const rect = host.getBoundingClientRect();
      const logicalWidth = Math.max(1, Number(host.clientWidth || rect.width));
      const logicalHeight = Math.max(1, Number(host.clientHeight || rect.height));
      const scaleX = rect.width / logicalWidth;
      const scaleY = rect.height / logicalHeight;
      const orient = dataZoom.orient || 'horizontal';
      const left = Number(dataZoom.left ?? 0);
      const right = Number(dataZoom.right ?? 0);
      const top = Number(dataZoom.top ?? 0);
      const bottom = Number(dataZoom.bottom ?? 0);
      const width = Number(dataZoom.width ?? Math.max(1, logicalWidth - left - right));
      const height = Number(dataZoom.height ?? Math.max(1, logicalHeight - top - bottom));
      const startPercent = Number.isFinite(Number(dataZoom.start)) ? Number(dataZoom.start) : 0;
      const endPercent = Number.isFinite(Number(dataZoom.end)) ? Number(dataZoom.end) : Math.min(100, startPercent + 10);
      const centerRatio = clamp(((startPercent + endPercent) / 2) / 100, 0.02, 0.98);
      const targetRatio = clamp(centerRatio + 0.36, 0.04, 0.96);
      if (orient === 'vertical') {
        const trackHeight = Math.max(20, logicalHeight - top - bottom);
        const x = rect.left + (logicalWidth - right - width / 2) * scaleX;
        const y1 = rect.top + (top + trackHeight * centerRatio) * scaleY;
        const y2 = rect.top + (top + trackHeight * targetRatio) * scaleY;
        targets.push({ ok: true, orient, x1: x, y1, x2: x, y2, before: { startValue: Number(dataZoom.startValue ?? 0), endValue: Number(dataZoom.endValue ?? 0) } });
        continue;
      }
      const trackWidth = Math.max(20, logicalWidth - left - right);
      const x1 = rect.left + (left + trackWidth * centerRatio) * scaleX;
      const x2 = rect.left + (left + trackWidth * targetRatio) * scaleX;
      const y = rect.top + (logicalHeight - bottom - height / 2) * scaleY;
      targets.push({ ok: true, orient, x1, y1: y, x2, y2: y, before: { startValue: Number(dataZoom.startValue ?? 0), endValue: Number(dataZoom.endValue ?? 0) } });
    }
    return targets.length ? { ok: true, targets } : { ok: false, reason: 'no real ECharts dataZoom found', targets: [] };
  });
}

async function hasReadableCanvas(page) {
  return await page.locator('[data-dashboard-canvas-presentation="true"] .runtime-chart-echarts canvas').count() > 0;
}

async function goToFirstPageWithComponents(page) {
  if (await hasReadableCanvas(page)) return true;
  const tabs = page.locator('.page-switcher__tabs button');
  const count = await tabs.count();
  for (let index = 0; index < count; index += 1) {
    await tabs.nth(index).click({ force: true });
    await settle(page);
    if (await hasReadableCanvas(page)) return true;
  }
  return await hasReadableCanvas(page);
}

async function goToPageWithFilterControl(page) {
  if (await page.locator('.filter-component .ant-picker, .filter-component .ant-select-selector, .filter-component .ant-input').count()) return true;
  const tabs = page.locator('.page-switcher__tabs button');
  const count = await tabs.count();
  for (let index = 0; index < count; index += 1) {
    await tabs.nth(index).click({ force: true });
    await waitForRenderableCharts(page);
    if (await page.locator('.filter-component .ant-picker, .filter-component .ant-select-selector, .filter-component .ant-input').count()) return true;
  }
  return false;
}

async function verifyPagination(page) {
  const tabs = page.locator('.page-switcher__tabs button');
  const tabCount = await tabs.count();
  if (tabCount > 1) {
    const activeIndex = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('.page-switcher__tabs button'));
      return buttons.findIndex((button) => button.getAttribute('aria-selected') === 'true' || button.classList.contains('ant-btn-primary'));
    });
    const pages = [];
    for (let index = 0; index < tabCount; index += 1) {
      await tabs.nth(index).click({ force: true });
      await waitForRenderableCharts(page);
      pages.push(await page.evaluate((pageIndex) => {
        const buttons = Array.from(document.querySelectorAll('.page-switcher__tabs button'));
        const active = buttons.findIndex((button) => button.getAttribute('aria-selected') === 'true' || button.classList.contains('ant-btn-primary'));
        return {
          index: pageIndex,
          active,
          label: buttons[pageIndex]?.textContent?.replace(/\s+/g, ' ').trim() || '',
          componentCount: document.querySelectorAll('[data-component-id]').length,
          canvasCount: document.querySelectorAll('.runtime-chart-echarts canvas').length,
        };
      }, index));
    }
    const targetIndex = Math.max(0, activeIndex);
    await tabs.nth(targetIndex).click({ force: true });
    await waitForRenderableCharts(page);
    const changed = pages.some((item) => item.active !== activeIndex)
      && pages.every((item) => item.active === item.index && item.componentCount > 0 && item.canvasCount > 0);
    await goToFirstPageWithComponents(page);
    return { ok: changed, pages };
  }
  const nextButton = page.locator('.page-switcher__status button:not([disabled])').first();
  if (await nextButton.count()) {
    await nextButton.click({ force: true });
    await waitForRenderableCharts(page);
    await goToFirstPageWithComponents(page);
    return { ok: true, pages: [] };
  }
  return { ok: false, pages: [] };
}

async function performFilterAction(page) {
  const before = await readPortalActionState(page);
  const datePicker = page.locator('.filter-component .ant-picker').first();
  if (await datePicker.count()) {
    await datePicker.click({ force: true });
    await settle(page);
    const cells = page.locator('.ant-picker-dropdown:not(.ant-picker-dropdown-hidden) .ant-picker-cell:not(.ant-picker-cell-disabled) .ant-picker-cell-inner:visible');
    const count = await cells.count();
    if (count >= 2) {
      await cells.nth(0).click({ force: true });
      await cells.nth(Math.min(count - 1, 10)).click({ force: true });
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(500);
    }
  } else {
    const control = page.locator('.filter-component .ant-select-selector, .filter-component .ant-input').first();
    if (await control.count()) {
      await control.click({ force: true });
      await page.waitForTimeout(300);
    }
  }
  const after = await readPortalActionState(page);
  return {
    ok: stateChanged(before, after) && (after.filterInputs.length > before.filterInputs.length || after.chipCount > before.chipCount || after.dataRequestCount > before.dataRequestCount),
    before,
    after,
  };
}

async function performLinkageAction(page) {
  const tabs = page.locator('.page-switcher__tabs button');
  const tabCount = Math.max(1, await tabs.count());
  const attempts = [];
  for (let pageIndex = 0; pageIndex < tabCount; pageIndex += 1) {
    if (await tabs.count()) {
      await tabs.nth(pageIndex).click({ force: true });
      await waitForRenderableCharts(page);
    }
    const discovered = await discoverRealChartPoints(page);
    for (const point of discovered.points || []) {
      const before = await readPortalActionState(page);
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(50);
      const refreshIndicatorLayout = await readRefreshIndicatorLayout(page);
      await page.waitForTimeout(600);
      const after = await readPortalActionState(page);
      const ok = stateChanged(before, after)
        && (after.chipCount > before.chipCount || /联动/.test(after.interactionTagText) || after.dataRequestCount > before.dataRequestCount);
      attempts.push({ pageIndex, point, before, after, refreshIndicatorLayout, ok });
      if (ok) return { ok: true, attempts };
    }
  }
  return { ok: false, attempts };
}

async function performSliderAction(page) {
  const before = await readDataZoomState(page);
  const discovered = await findSliderDragTargets(page);
  if (!discovered.ok) return { ok: false, before, after: before, target: discovered };
  const attempts = [];
  for (const target of discovered.targets) {
    const attemptBefore = await readDataZoomState(page);
    await page.mouse.move(target.x1, target.y1);
    await page.mouse.down();
    await page.mouse.move(target.x2, target.y2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    const attemptAfter = await readDataZoomState(page);
    const ok = attemptAfter.some((item, index) => {
      const previous = attemptBefore[index];
      return previous && (
        Number(item.startValue) !== Number(previous.startValue)
        || Number(item.endValue) !== Number(previous.endValue)
      );
    });
    attempts.push({ target, before: attemptBefore, after: attemptAfter, ok });
    if (ok) return { ok: true, before, after: attemptAfter, attempts };
  }
  const after = await readDataZoomState(page);
  return { ok: false, before, after, attempts };
}

async function performActions(page) {
  const actions = { pagination: false, filter: false, linkage: false, slider: false };
  await goToFirstPageWithComponents(page);
  await waitForRenderableCharts(page);
  const filter = await performFilterAction(page);
  actions.filter = filter.ok;
  const slider = await performSliderAction(page);
  actions.slider = slider.ok;
  const pagination = await verifyPagination(page);
  actions.pagination = pagination.ok;
  const linkage = await performLinkageAction(page);
  actions.linkage = linkage.ok;
  await goToFirstPageWithComponents(page);
  await waitForRenderableCharts(page);
  return { actions, filter, pagination, linkage, slider };
}

async function collectRecord(page, viewport, screenshotPath) {
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];
  let collectingFailures = true;
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error?.message || error)));
  page.on('requestfailed', (request) => {
    if (!collectingFailures) return;
    const url = request.url();
    if (/sockjs|hmr|hot-update|__vite_ping/.test(url)) return;
    const failureText = request.failure()?.errorText || '';
    if (
      request.method() === 'GET'
      && /\/api\/portal\/dashboards\/[^/]+\/revisions(?:\?|$)/.test(url)
      && /ERR_ABORTED/i.test(failureText)
    ) return;
    if (
      request.method() === 'POST'
      && /\/api\/portal\/dashboards\/[^/]+\/data(?:\?|$)/.test(url)
      && /ERR_ABORTED/i.test(failureText)
    ) return;
    requestFailures.push(`${request.method()} ${url} ${failureText}`.trim());
  });
  await page.goto(`${portalBase}/dashboards/${dashboardId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.portal-reading-shell', { timeout: 30000 });
  await settle(page);
  await goToFirstPageWithComponents(page);
  await waitForRenderableCharts(page);
  const actionEvidence = await performActions(page);
  await page.waitForSelector('.portal-reading-shell', { timeout: 30000 });
  if (!await goToPageWithFilterControl(page)) await goToFirstPageWithComponents(page);
  await waitForRenderableCharts(page);
  await page.screenshot({ path: screenshotPath, fullPage: false });
  const metrics = await page.evaluate((viewportInput) => {
    function selectorFor(element) {
      if (element === document.scrollingElement) return 'document';
      const id = element.getAttribute?.('data-component-id');
      if (id) return `[data-component-id="${id}"]`;
      const className = String(element.className || '').split(/\s+/).filter(Boolean)[0];
      return className ? `.${className}` : element.tagName.toLowerCase();
    }
    function rectOf(selector) {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    }
    function intersectionRatio(inner, outer) {
      if (!inner) return 0;
      const width = Math.max(0, Math.min(inner.right, outer.right) - Math.max(inner.left, outer.left));
      const height = Math.max(0, Math.min(inner.bottom, outer.bottom) - Math.max(inner.top, outer.top));
      return width * height / Math.max(1, inner.width * inner.height);
    }
    function parseRgb(value) {
      const match = String(value).match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const [r, g, b] = match[1].split(',').slice(0, 3).map((item) => Number(item.trim()));
      return { r: r / 255, g: g / 255, b: b / 255 };
    }
    function linear(value) {
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }
    function contrast(foreground, background) {
      const first = 0.2126 * linear(foreground.r) + 0.7152 * linear(foreground.g) + 0.0722 * linear(foreground.b);
      const second = 0.2126 * linear(background.r) + 0.7152 * linear(background.g) + 0.0722 * linear(background.b);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    }
    const scrollOwners = [...new Set([document.scrollingElement, ...document.querySelectorAll('*')])]
      .filter(Boolean)
      .filter((element) => {
        const style = getComputedStyle(element);
        const canScroll = /(auto|scroll|overlay)/.test(style.overflowY) || element === document.scrollingElement;
        return canScroll && element.scrollHeight - element.clientHeight > 2;
      })
      .map(selectorFor);
    const disallowedScrollOwners = scrollOwners.filter((owner) => (
      owner.includes('metric-card-renderer')
      || owner.includes('dashboard-canvas-panel')
      || owner.includes('portal-reading-shell')
      || owner.includes('portal-presentation-stage')
      || owner.includes('portal-widget-card')
      || owner.includes('dashboard-canvas-presentation')
    ));
    let echartsPaintedPixels = 0;
    for (const canvas of document.querySelectorAll('.runtime-chart-echarts canvas')) {
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) continue;
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let index = 3; index < data.length; index += 16) {
        if (data[index] > 0) echartsPaintedPixels += 1;
      }
    }
    const layout = document.querySelector('.portal-layout');
    const shell = document.querySelector('.portal-reading-shell');
    const presentation = document.querySelector('[data-dashboard-canvas-presentation="true"]');
    const background = document.querySelector('.dashboard-canvas-presentation__surface-background');
    let camera = null;
    try {
      camera = JSON.parse(presentation?.getAttribute('data-dashboard-camera') || 'null');
    } catch {
      camera = null;
    }
    const shellRect = shell?.getBoundingClientRect() || null;
    const panelRect = document.querySelector('.dashboard-canvas-panel')?.getBoundingClientRect() || null;
    const toolbarRect = document.querySelector('.dashboard-toolbar')?.getBoundingClientRect() || null;
    const backgroundRect = background?.getBoundingClientRect() || null;
    const logicalFrames = Array.from(document.querySelectorAll('[data-dashboard-canvas-presentation="true"] [data-dashboard-logical-frame]'))
      .map((element) => {
        try {
          return JSON.parse(element.getAttribute('data-dashboard-logical-frame') || 'null');
        } catch {
          return null;
        }
      })
      .filter((frame) => frame && Number(frame.width) > 0 && Number(frame.height) > 0);
    const logicalCanvas = document.querySelector('[data-dashboard-canvas="true"]');
    const logicalPadding = Math.max(0, Number(camera?.logicalPadding) || 0);
    const independentSourceBounds = logicalFrames.length
      ? (() => {
          const left = Math.max(0, Math.min(...logicalFrames.map((frame) => Number(frame.left))) - logicalPadding);
          const top = Math.max(0, Math.min(...logicalFrames.map((frame) => Number(frame.top))) - logicalPadding);
          const right = Math.max(...logicalFrames.map((frame) => Number(frame.left) + Number(frame.width))) + logicalPadding;
          const bottom = Math.max(...logicalFrames.map((frame) => Number(frame.top) + Number(frame.height))) + logicalPadding;
          return { x: left, y: top, width: right - left, height: bottom - top };
        })()
      : {
          x: 0,
          y: 0,
          width: Math.max(1, Number(logicalCanvas?.clientWidth) || 1),
          height: Math.max(1, Number(logicalCanvas?.clientHeight) || 1),
        };
    const expectedCameraScale = shellRect
      ? Math.min(
          shellRect.width / Math.max(1, Number(independentSourceBounds.width)),
          shellRect.height / Math.max(1, Number(independentSourceBounds.height)),
        )
      : 0;
    const sourceBoundsMatchesIndependent = camera?.sourceBounds
      ? ['x', 'y', 'width', 'height'].every((key) => (
          Math.abs(Number(camera.sourceBounds[key]) - Number(independentSourceBounds[key])) <= 0.01
        ))
      : false;
    const clippedComponentIds = shellRect
      ? Array.from(document.querySelectorAll('[data-dashboard-canvas-presentation="true"] [data-component-id]'))
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.left < shellRect.left - 1
              || rect.right > shellRect.right + 1
              || rect.top < shellRect.top - 1
              || rect.bottom > shellRect.bottom + 1;
          })
          .map((element) => element.getAttribute('data-component-id') || '')
          .filter(Boolean)
      : [];
    const backgroundCoverage = shellRect && backgroundRect
      ? {
          width: Math.max(0, Math.min(shellRect.right, backgroundRect.right) - Math.max(shellRect.left, backgroundRect.left)),
          height: Math.max(0, Math.min(shellRect.bottom, backgroundRect.bottom) - Math.max(shellRect.top, backgroundRect.top)),
        }
      : { width: 0, height: 0 };
    const filterControl = document.querySelector('.filter-component .ant-select-selector, .filter-component .ant-picker, .filter-component .ant-input, .filter-component .ant-input-affix-wrapper');
    const filterStyle = filterControl ? getComputedStyle(filterControl) : null;
    const shellStyle = shell ? getComputedStyle(shell) : null;
    const backgroundStyle = background ? getComputedStyle(background) : shellStyle;
    const textBackground = parseRgb(backgroundStyle?.backgroundColor || 'rgb(255,255,255)') || { r: 1, g: 1, b: 1 };
    const textContrasts = Array.from(document.querySelectorAll('.dashboard-title,.dashboard-meta,.portal-filter-chip,.metric-value-text,.metric-label,.filter-label,.filter-component'))
      .map((element) => {
        const foreground = parseRgb(getComputedStyle(element).color);
        return foreground ? contrast(foreground, textBackground) : 999;
      });
    const portalFilterChips = Array.from(document.querySelectorAll('.portal-filter-chip'));
    const portalFilterChipLayout = {
      chipCount: portalFilterChips.length,
      wrappedChipCount: portalFilterChips.filter((chip) => {
        const chipRect = chip.getBoundingClientRect();
        const childRects = Array.from(chip.querySelectorAll('span,strong,i'))
          .map((node) => node.getBoundingClientRect())
          .filter((rect) => rect.width > 0 && rect.height > 0);
        if (childRects.length < 2) return false;
        const firstTop = childRects[0].top;
        return childRects.some((rect) => Math.abs(rect.top - firstTop) > 1.5)
          || chipRect.height > 32;
      }).length,
      overflowChipCount: portalFilterChips.filter((chip) => {
        const chipRect = chip.getBoundingClientRect();
        return Array.from(chip.querySelectorAll('span,strong,i')).some((node) => {
          const rect = node.getBoundingClientRect();
          return rect.left < chipRect.left - 1 || rect.right > chipRect.right + 1;
        });
      }).length,
    };
    const inlineHeaderItems = Array.from(document.querySelectorAll([
      '.portal-inline-directory',
      '.dashboard-kicker',
      '.dashboard-title',
      '.dashboard-meta',
      '.portal-filter-chip-bar__label',
      '.page-switcher .ant-btn',
      '.page-count',
    ].join(','))).map((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const fontSize = Number.parseFloat(style.fontSize) || 12;
      const parsedLineHeight = Number.parseFloat(style.lineHeight);
      const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.35;
      const text = element.textContent?.replace(/\s+/g, ' ').trim() || '';
      const allowsEllipsis = style.textOverflow === 'ellipsis' && style.overflow === 'hidden';
      const wrapped = text
        ? rect.height > Math.max(32, lineHeight * 1.65)
        : false;
      const overflowed = text && !allowsEllipsis
        ? element.scrollWidth - element.clientWidth > 2 || element.scrollHeight - element.clientHeight > 2
        : false;
      return {
        selector: selectorFor(element),
        text,
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        lineHeight: Number(lineHeight.toFixed(2)),
        wrapped,
        overflowed,
      };
    }).filter((item) => item.text);
    const portalHeaderInlineTextLayout = {
      itemCount: inlineHeaderItems.length,
      wrappedItemCount: inlineHeaderItems.filter((item) => item.wrapped).length,
      overflowItemCount: inlineHeaderItems.filter((item) => item.overflowed).length,
      items: inlineHeaderItems,
    };
    const viewportRect = { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight };
    return {
      viewport: viewportInput,
      dashboardTitle: document.querySelector('.dashboard-title')?.textContent?.trim() || '',
      scrollOwners,
      disallowedScrollOwners,
      documentOverflow: Math.max(0, document.documentElement.scrollHeight - document.documentElement.clientHeight),
      readingBarHeight: Number(((rectOf('.portal-header')?.height || 0) + (rectOf('.dashboard-toolbar')?.height || 0)).toFixed(2)),
      toolbarTop: rectOf('.dashboard-toolbar')?.top ?? null,
      canvasVisibleRatio: Number(intersectionRatio(rectOf('[data-dashboard-canvas-presentation="true"]'), viewportRect).toFixed(4)),
      camera,
      expectedCameraScale: Number(expectedCameraScale.toFixed(6)),
      independentSourceBounds,
      sourceBoundsMatchesIndependent,
      clippedComponentIds,
      readingShellRect: shellRect ? {
        left: shellRect.left,
        top: shellRect.top,
        right: shellRect.right,
        bottom: shellRect.bottom,
        width: shellRect.width,
        height: shellRect.height,
      } : null,
      panelShellEdgeDelta: shellRect && panelRect
        ? Math.max(
            Math.abs(shellRect.left - panelRect.left),
            Math.abs(shellRect.top - panelRect.top),
            Math.abs(shellRect.right - panelRect.right),
            Math.abs(shellRect.bottom - panelRect.bottom),
          )
        : 1_000_000,
      readingToolbarHeight: toolbarRect?.height || 0,
      toolbarOverlapsShell: Boolean(toolbarRect && shellRect && toolbarRect.bottom > shellRect.top + 1),
      backgroundCoverage,
      outerBackground: getComputedStyle(layout).backgroundColor,
      canvasBackground: backgroundStyle?.backgroundColor || '',
      filterControlBackground: filterStyle?.backgroundColor || '',
      portalFilterControlSurface: shellStyle?.getPropertyValue('--portal-filter-control-surface').trim() || '',
      portalFilterChipLayout,
      portalHeaderInlineTextLayout,
      minimumTextContrast: Number(Math.min(...textContrasts).toFixed(2)),
      echartsCanvasCount: document.querySelectorAll('.runtime-chart-echarts canvas').length,
      echartsPaintedPixels,
      metricRendererOverflowCount: Array.from(document.querySelectorAll('.metric-card-renderer'))
        .filter((element) => {
          const rootRect = element.getBoundingClientRect();
          const contentRects = Array.from(element.querySelectorAll('.metric-item, .metric-value-line, .metric-label'))
            .map((node) => node.getBoundingClientRect())
            .filter((rect) => rect.width > 0 && rect.height > 0);
          return contentRects.some((rect) => (
            rect.left < rootRect.left - 1
            || rect.right > rootRect.right + 1
            || rect.top < rootRect.top - 1
            || rect.bottom > rootRect.bottom + 1
          ));
        }).length,
    };
  }, viewport);
  collectingFailures = false;
  return {
    ...metrics,
    actions: actionEvidence.actions,
    actionEvidence,
    consoleErrors,
    pageErrors,
    requestFailures,
    screenshot: screenshotPath,
  };
}

await mkdir(artifactDir, { recursive: true });
const token = process.env.QA_AUTH_TOKEN || await login();
const browser = await launchBrowser();
const records = [];
try {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport });
    await installToken(page, token);
    const screenshotPath = resolve(artifactDir, `portal-dashboard-reading-${viewport.width}x${viewport.height}.png`);
    records.push(await collectRecord(page, viewport, screenshotPath));
    await page.close();
  }
} finally {
  await browser.close();
}

const evidence = { ok: true, generatedAt: new Date().toISOString(), portalBase, dashboardId, records };
const errors = validateEvidence(evidence);
if (errors.length) {
  evidence.ok = false;
  evidence.errors = errors;
}
await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
assert.deepEqual(errors, [], `portal dashboard reading QA failed: ${JSON.stringify(errors, null, 2)}`);
console.log(JSON.stringify({
  ok: true,
  evidencePath,
  records: records.map((record) => ({
    viewport: record.viewport,
    dashboardTitle: record.dashboardTitle,
    scrollOwners: record.scrollOwners,
    readingBarHeight: record.readingBarHeight,
    canvasVisibleRatio: record.canvasVisibleRatio,
    echartsPaintedPixels: record.echartsPaintedPixels,
    minimumTextContrast: record.minimumTextContrast,
  })),
}, null, 2));
