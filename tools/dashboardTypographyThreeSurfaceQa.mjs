import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

import { TYPOGRAPHY_CHART_TYPES, TYPOGRAPHY_SIZES } from './dashboardTypographyFixtureModel.mjs';
import { collectRenderedTextBoundsViolations } from './dashboardTypographyRenderedText.mjs';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const typographyDashboardCode = process.env.QA_TYPOGRAPHY_DASHBOARD_CODE || 'qa_typography_matrix_fixture_v1';
const outdir = resolve('artifacts/portal-filter-typography-consistency');
const evidencePath = resolve(outdir, 'typography-three-surface.json');
const REQUIRED_PAGE_NAMES = ['Small 200x150', 'Medium 360x240', 'Large A 720x360', 'Large B 720x360'];
const EDITOR_ZOOMS = [50, 65, 75, 100];
const DESKTOP_VIEWPORT = { width: 1280, height: 720 };
mkdirSync(outdir, { recursive: true });

async function requestApi(path, token) {
  const response = await fetch(`${apiBase}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const responseText = await response.text();
  let payload = null;
  try { payload = responseText ? JSON.parse(responseText) : null; } catch { payload = responseText; }
  if (!response.ok) throw new Error(`GET ${path} failed: ${response.status} ${responseText}`);
  return payload?.data ?? payload;
}

async function login() {
  const response = await fetch(`${apiBase}/api/common/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: process.env.QA_USERNAME || 'admin',
      password: process.env.QA_PASSWORD || 'admin123',
    }),
  });
  const json = await response.json();
  const token = json?.data?.accessToken ?? json?.accessToken;
  if (!response.ok || !token) throw new Error(`login failed: ${response.status}`);
  return token;
}

function analysisSourceFromConfig(config) {
  const components = Array.isArray(config?.components) ? config.components : [];
  const component = components.find((item) => {
    const viewConfig = item?.viewConfig || {};
    const sourceRef = viewConfig.sourceRef || {};
    return Boolean(viewConfig.analysisTableId || sourceRef.analysisTableId);
  });
  const viewConfig = component?.viewConfig || {};
  const sourceRef = viewConfig.sourceRef || {};
  return {
    analysisTableId: String(viewConfig.analysisTableId || sourceRef.analysisTableId || '').trim(),
    analysisStepId: String(viewConfig.analysisStepId || sourceRef.analysisStepId || '').trim(),
  };
}

async function resolveFixture(token) {
  if (process.env.QA_DASHBOARD_ID) {
    const dashboardId = String(process.env.QA_DASHBOARD_ID).trim();
    const config = await requestApi(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}/config`, token);
    return { dashboardId, pages: config?.pages || [], ...analysisSourceFromConfig(config) };
  }
  const result = await requestApi('/api/admin/dashboards?pageNo=1&pageSize=100', token);
  const dashboard = (result?.list || []).find((item) => item.dashboardCode === typographyDashboardCode);
  const dashboardId = String(dashboard?.dashboardId || dashboard?.id || '').trim();
  assert.ok(dashboardId, `Typography fixture ${typographyDashboardCode} is missing; run tools/dashboardTypographyFixture.mjs first.`);
  const config = await requestApi(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}/config`, token);
  return { dashboardId, pages: config?.pages || [], ...analysisSourceFromConfig(config) };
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

function typographyStyles(option) {
  const styles = [];
  visit(option, 'option');
  return styles;

  function visit(value, path) {
    if (!value || typeof value !== 'object') return;
    if (Number.isFinite(Number(value.fontSize)) || typeof value.fontFamily === 'string') {
      styles.push({
        source: 'option',
        path,
        fontSize: Number(value.fontSize) || 0,
        fontFamily: String(value.fontFamily || ''),
      });
    }
    for (const [key, nested] of Object.entries(value)) visit(nested, `${path}.${key}`);
  }
}

function pageSlug(pageName) {
  return String(pageName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function setEditorZoom(page, percent) {
  const input = page.locator('input[aria-label="画布缩放百分比"]');
  await input.fill(String(percent));
  await input.press('Enter');
  await page.waitForFunction((expected) => (
    document.querySelector('input[aria-label="画布缩放百分比"]')?.value === String(expected)
  ), percent);
  await page.waitForTimeout(150);
}

async function switchSurfacePage(page, surfaceName, pageName) {
  const selectors = {
    editor: '.page-tab-btn',
    'admin-preview': '.preview-page-bar .ant-btn',
    'admin-preview-actual': '.preview-page-bar .ant-btn',
    'portal-adaptive': '.page-switcher__tabs .ant-btn',
    'portal-authored': '.page-switcher__tabs .ant-btn',
  };
  const selector = selectors[surfaceName];
  assert.ok(selector, `missing page selector for ${surfaceName}`);
  const button = page.locator(selector).filter({ hasText: pageName }).first();
  await button.waitFor({ state: 'visible', timeout: 15_000 });
  await button.click();
  await page.waitForFunction(({ selector: activeSelector, expected }) => {
    const buttons = [...document.querySelectorAll(activeSelector)];
    return buttons.some((candidate) => (
      candidate.textContent?.trim() === expected
      && candidate.classList.contains('ant-btn-primary')
    ));
  }, { selector, expected: pageName });
  await page.locator('[data-runtime-chart-option], .metric-card-renderer').first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(250);
}

async function collectCurrentSurface(page, surface, zoom, pageName) {
  return page.locator('[data-component-id]').evaluateAll((hosts, input) => hosts.flatMap((host) => {
    host.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const chart = host.querySelector('[data-runtime-chart-option]');
    const metric = host.querySelector('.metric-card-renderer');
    const renderer = chart || metric;
    if (!(renderer instanceof HTMLElement)) return [];
    const runtimeHost = renderer.closest('.runtime-chart-renderer-shell');
    const horizontalBarLayer = renderer.querySelector('.horizontal-bar-label-layer');
    const parseAttribute = (element, name) => {
      if (!(element instanceof HTMLElement)) return null;
      try { return JSON.parse(element.getAttribute(name) || 'null'); } catch { return null; }
    };
    const hostRect = host.getBoundingClientRect();
    const rectSnapshot = (rect) => ({
      x: rect.left,
      y: rect.top,
      width: Math.max(0, rect.width),
      height: Math.max(0, rect.height),
      right: rect.right,
      bottom: rect.bottom,
    });
    const intersectForClipping = (current, clip, clipX, clipY) => {
      const left = clipX ? Math.max(current.x, clip.x) : current.x;
      const top = clipY ? Math.max(current.y, clip.y) : current.y;
      const right = clipX ? Math.min(current.right, clip.right) : current.right;
      const bottom = clipY ? Math.min(current.bottom, clip.bottom) : current.bottom;
      return {
        x: left,
        y: top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
        right: Math.max(left, right),
        bottom: Math.max(top, bottom),
      };
    };
    const clippingValue = (value) => ['auto', 'scroll', 'hidden', 'clip'].includes(value);
    const elementIdentity = (element) => {
      const id = element.id ? `#${element.id}` : '';
      const classes = [...element.classList].slice(0, 3).map((name) => `.${name}`).join('');
      return `${element.tagName.toLowerCase()}${id}${classes}`;
    };
    const measureDomTypography = (element, path) => {
      const style = getComputedStyle(element);
      const rail = element.closest('.horizontal-bar-label-layer__rail');
      let accessibilityScroll = null;
      if (rail instanceof HTMLElement) {
        const before = rail.scrollTop;
        const maximum = Math.max(0, rail.scrollHeight - rail.clientHeight);
        const elementTop = element.offsetTop;
        const elementBottom = elementTop + element.offsetHeight;
        const target = element.offsetHeight >= rail.clientHeight
          ? elementTop
          : elementTop < before
            ? elementTop
            : elementBottom > before + rail.clientHeight
              ? elementBottom - rail.clientHeight
              : before;
        rail.scrollTop = Math.max(0, Math.min(maximum, target));
        accessibilityScroll = {
          before,
          target: rail.scrollTop,
          after: rail.scrollTop,
          maximum,
          moved: Math.abs(rail.scrollTop - before) > 0.5,
          restored: null,
        };
      }
      const elementRect = rectSnapshot(element.getBoundingClientRect());
      let visibleIntersection = { ...elementRect };
      let componentVisibleIntersection = null;
      const clippingAncestors = [];
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const ancestorStyle = getComputedStyle(ancestor);
        const clipX = clippingValue(ancestorStyle.overflowX);
        const clipY = clippingValue(ancestorStyle.overflowY);
        if (!clipX && !clipY) {
          if (ancestor === host) componentVisibleIntersection = { ...visibleIntersection };
          continue;
        }
        const ancestorRect = rectSnapshot(ancestor.getBoundingClientRect());
        clippingAncestors.push({
          element: elementIdentity(ancestor),
          overflowX: ancestorStyle.overflowX,
          overflowY: ancestorStyle.overflowY,
          rect: ancestorRect,
        });
        visibleIntersection = intersectForClipping(visibleIntersection, ancestorRect, clipX, clipY);
        if (ancestor === host) componentVisibleIntersection = { ...visibleIntersection };
      }
      if (!componentVisibleIntersection) componentVisibleIntersection = { ...visibleIntersection };
      const viewportRect = {
        x: 0,
        y: 0,
        width: window.innerWidth,
        height: window.innerHeight,
        right: window.innerWidth,
        bottom: window.innerHeight,
      };
      visibleIntersection = intersectForClipping(visibleIntersection, viewportRect, true, true);
      const plot = element.closest('.runtime-chart-plot');
      const railStyle = rail instanceof HTMLElement ? getComputedStyle(rail) : null;
      let scrollTest = null;
      if (rail instanceof HTMLElement) {
        const before = rail.scrollLeft;
        const maximum = Math.max(0, rail.scrollWidth - rail.clientWidth);
        const target = before < maximum / 2 ? maximum : 0;
        rail.scrollLeft = target;
        const after = rail.scrollLeft;
        rail.scrollLeft = before;
        scrollTest = {
          before,
          target,
          after,
          restored: rail.scrollLeft,
          maximum,
          moved: maximum > 0 && Math.abs(after - before) > 0.5,
        };
        rail.scrollTop = Number(accessibilityScroll?.before) || 0;
        if (accessibilityScroll) accessibilityScroll.restored = rail.scrollTop;
      }
      return {
        source: 'dom',
        path,
        fontSize: Number.parseFloat(style.fontSize) || 0,
        fontFamily: style.fontFamily || '',
        clipped: element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1,
        elementRect,
        clippingAncestors,
        componentVisibleIntersection,
        visibleIntersection,
        safeRail: rail instanceof HTMLElement,
        plotRect: plot instanceof HTMLElement ? rectSnapshot(plot.getBoundingClientRect()) : null,
        railViewport: rail instanceof HTMLElement ? {
          rect: rectSnapshot(rail.getBoundingClientRect()),
          clientWidth: rail.clientWidth,
          clientHeight: rail.clientHeight,
          scrollWidth: rail.scrollWidth,
          scrollHeight: rail.scrollHeight,
          overflowX: railStyle?.overflowX || '',
          overflowY: railStyle?.overflowY || '',
          pointerEvents: railStyle?.pointerEvents || '',
          scrollableX: rail.scrollWidth > rail.clientWidth + 1,
          scrollableY: rail.scrollHeight > rail.clientHeight + 1,
          scrollTest,
          accessibilityScroll,
        } : null,
      };
    };
    const domTypography = [
      ['title', host.querySelector('.runtime-chart-title')],
      ['metricLabel', host.querySelector('.metric-label')],
      ['metricValue', host.querySelector('.metric-value-text')],
      ['metricUnit', host.querySelector('.metric-value-unit')],
      ['metricStatus', host.querySelector('.metric-status')],
    ].flatMap(([role, element]) => {
      if (!(element instanceof HTMLElement)) return [];
      return [measureDomTypography(element, String(role))];
    }).concat([...host.querySelectorAll('[data-horizontal-bar-label]')].map((element) => {
      return measureDomTypography(
        element,
        `horizontalBarLabel.${element.getAttribute('data-horizontal-bar-label') || ''}`,
      );
    }));
    return [{
      surface: input.surface,
      zoom: input.zoom,
      pageName: input.pageName,
      componentId: host.getAttribute('data-component-id') || '',
      chartType: chart?.getAttribute('data-chart-type') || 'metricCard',
      logicalFrame: JSON.parse(
        host.getAttribute('data-dashboard-logical-frame')
          || host.querySelector('[data-dashboard-logical-frame]')?.getAttribute('data-dashboard-logical-frame')
          || 'null',
      ),
      screenSize: { width: hostRect.width, height: hostRect.height },
      option: chart ? JSON.parse(chart.getAttribute('data-runtime-chart-option') || '{}') : {},
      runtimeContainer: parseAttribute(runtimeHost, 'data-runtime-chart-container'),
      runtimeTypography: parseAttribute(runtimeHost, 'data-runtime-chart-typography'),
      renderedGeometry: parseAttribute(chart, 'data-geometry-signature'),
      renderedAxisTextBounds: parseAttribute(chart, 'data-runtime-axis-text-bounds'),
      renderedTextBounds: parseAttribute(chart, 'data-runtime-text-bounds'),
      horizontalBarTypography: parseAttribute(horizontalBarLayer, 'data-horizontal-bar-typography'),
      domTypography,
      rendererOverflow: {
        x: renderer.scrollWidth > renderer.clientWidth + 1,
        y: renderer.scrollHeight > renderer.clientHeight + 1,
      },
    }];
  }), { surface, zoom, pageName });
}

async function collectLoadedSurfacePages(page, surfaceName, pages, zoom = 100) {
  const records = [];
  for (const pageInfo of pages) {
    await switchSurfacePage(page, surfaceName, pageInfo.name);
    if (surfaceName === 'editor') await setEditorZoom(page, zoom);
    const pageRecords = await collectCurrentSurface(page, surfaceName, zoom, pageInfo.name);
    const screenshotPath = resolve(outdir, `typography-${surfaceName}-${pageSlug(pageInfo.name)}-${zoom}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: false });
    records.push(...pageRecords.map((record) => ({ ...record, screenshotPath })));
  }
  return records;
}

async function collectSurfaceMatrix(page, surface, pages, zooms = [100]) {
  await page.goto(surface.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('[data-runtime-chart-option], .metric-card-renderer').first().waitFor({ state: 'visible', timeout: 60_000 });
  const records = [];
  for (const zoom of zooms) {
    records.push(...await collectLoadedSurfacePages(page, surface.name, pages, zoom));
  }
  return records;
}

async function setPortalReadingMode(page, mode) {
  const expected = mode === 'authored' ? '原始布局' : '适应阅读';
  const item = page.locator('[data-portal-reading-mode-control] .ant-segmented-item').filter({ hasText: expected }).first();
  await item.waitFor({ state: 'visible', timeout: 15_000 });
  await item.click();
  await page.waitForFunction((value) => (
    document.querySelector('[data-portal-reading-mode]')?.getAttribute('data-portal-reading-mode') === value
  ), mode);
  await page.locator('[data-runtime-chart-option], .metric-card-renderer').first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(250);
}

async function collectPortalMode(page, dashboardId, pages, mode) {
  const surfaceName = `portal-${mode}`;
  await page.goto(`${portalBase}/dashboards/${dashboardId}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await setPortalReadingMode(page, mode);
  return collectLoadedSurfacePages(page, surfaceName, pages);
}

async function collectAnalysisEditor(page, analysisTableId, analysisStepId) {
  assert.ok(analysisTableId, 'Typography fixture must expose an analysis table source for real analysis-editor QA');
  await page.goto(`${adminBase}/analysis/tables/${encodeURIComponent(analysisTableId)}/editor`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  const stepSelector = analysisStepId
    ? `[data-step-id="${analysisStepId.replaceAll('"', '\\"')}"]`
    : '[data-step-type="chart"]';
  const step = page.locator(stepSelector).first();
  await step.waitFor({ state: 'visible', timeout: 60_000 });
  await step.click();
  const host = page.locator('.chart-canvas-host').filter({ has: page.locator('[data-runtime-chart-option]') }).first();
  await host.waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(300);
  const record = await host.evaluate((element, input) => {
    const chart = element.querySelector('[data-runtime-chart-option]');
    if (!(chart instanceof HTMLElement)) throw new Error('analysis editor chart runtime evidence is missing');
    const runtimeHost = chart.closest('.runtime-chart-renderer-shell');
    if (!(runtimeHost instanceof HTMLElement)) throw new Error('analysis editor runtime host is missing');
    const parseAttribute = (target, name) => {
      if (!(target instanceof HTMLElement)) return null;
      try { return JSON.parse(target.getAttribute(name) || 'null'); } catch { return null; }
    };
    const runtimeRect = runtimeHost.getBoundingClientRect();
    const title = element.querySelector('.runtime-chart-title');
    const domTypography = title instanceof HTMLElement
      ? [{
          source: 'dom',
          path: 'title',
          fontSize: Number.parseFloat(getComputedStyle(title).fontSize) || 0,
          fontFamily: getComputedStyle(title).fontFamily || '',
          clipped: title.scrollWidth > title.clientWidth + 1 || title.scrollHeight > title.clientHeight + 1,
        }]
      : [];
    return {
      surface: 'analysis-editor',
      zoom: 100,
      pageName: 'analysis-editor',
      componentId: `analysis:${input.analysisTableId}:${input.analysisStepId || 'chart'}`,
      chartType: chart.getAttribute('data-chart-type') || 'unknown',
      logicalFrame: { left: 0, top: 0, width: runtimeRect.width, height: runtimeRect.height },
      screenSize: { width: runtimeRect.width, height: runtimeRect.height },
      runtimeHostSize: { width: runtimeRect.width, height: runtimeRect.height },
      option: JSON.parse(chart.getAttribute('data-runtime-chart-option') || '{}'),
      runtimeContainer: parseAttribute(runtimeHost, 'data-runtime-chart-container'),
      runtimeTypography: parseAttribute(runtimeHost, 'data-runtime-chart-typography'),
      renderedGeometry: parseAttribute(chart, 'data-geometry-signature'),
      renderedAxisTextBounds: parseAttribute(chart, 'data-runtime-axis-text-bounds'),
      renderedTextBounds: parseAttribute(chart, 'data-runtime-text-bounds'),
      horizontalBarTypography: parseAttribute(element.querySelector('.horizontal-bar-label-layer'), 'data-horizontal-bar-typography'),
      domTypography,
      rendererOverflow: {
        x: chart.scrollWidth > chart.clientWidth + 1,
        y: chart.scrollHeight > chart.clientHeight + 1,
      },
    };
  }, { analysisTableId, analysisStepId });
  const screenshotPath = resolve(outdir, 'typography-analysis-editor-1280x720.png');
  await page.screenshot({ path: screenshotPath, fullPage: false });
  return { ...record, screenshotPath };
}

function normalizedTypography(record) {
  const logicalFrame = record.logicalFrame || {};
  const projectionScale = record.surface === 'analysis-editor' || record.surface === 'portal-adaptive'
    ? 1
    : Math.min(
        Number(record.screenSize?.width || 0) / Math.max(1, Number(logicalFrame.width || 0)),
        Number(record.screenSize?.height || 0) / Math.max(1, Number(logicalFrame.height || 0)),
      );
  const typography = [...typographyStyles(record.option), ...(record.domTypography || [])];
  return {
    ...record,
    projectionScale,
    typography,
    screenTypography: typography.map((style) => ({
      ...style,
      screenFontSize: Number((style.fontSize * projectionScale).toFixed(2)),
    })),
  };
}

function firstOptionTitleFontSize(option) {
  const titles = Array.isArray(option?.title) ? option.title : option?.title ? [option.title] : [];
  const fontSize = Number(titles[0]?.textStyle?.fontSize);
  return Number.isFinite(fontSize) ? fontSize : 0;
}

function typographyTierForSize(size) {
  const width = Number(size?.width) || 0;
  const height = Number(size?.height) || 0;
  if (width < 240 || height < 150) return 'compact';
  if (width >= 560 && height >= 300) return 'roomy';
  return 'normal';
}

function logicalTypographySignature(record) {
  const optionFonts = typographyStyles(record.option)
    .filter((style) => style.fontSize)
    .map((style) => ({ path: style.path, fontSize: style.fontSize }))
    .sort((left, right) => left.path.localeCompare(right.path));
  const domFonts = (record.domTypography || [])
    .filter((style) => style.fontSize)
    .map((style) => ({ path: style.path, fontSize: style.fontSize }))
    .sort((left, right) => left.path.localeCompare(right.path));
  return {
    runtimeTypography: record.runtimeTypography,
    optionFonts,
    domFonts,
  };
}

function collectCrossSurfaceSemanticViolations(records) {
  const expectedSurfaces = ['editor', 'admin-preview', 'admin-preview-actual', 'portal-authored'];
  const comparable = records.filter((record) => (
    (record.surface !== 'editor' || record.zoom === 100)
    && expectedSurfaces.includes(record.surface)
  ));
  const byComponent = new Map();
  for (const record of comparable) {
    if (!byComponent.has(record.componentId)) byComponent.set(record.componentId, new Map());
    byComponent.get(record.componentId).set(record.surface, record);
  }
  const violations = [];
  for (const [componentId, surfaces] of byComponent) {
    const baseline = surfaces.get('editor');
    if (!baseline) continue;
    const baselineSignature = logicalTypographySignature(baseline);
    for (const surface of expectedSurfaces) {
      const candidate = surfaces.get(surface);
      if (!candidate) {
        violations.push({ componentId, surface, reason: 'missing-surface-record' });
        continue;
      }
      const sameFrame = Number(candidate.logicalFrame?.width) === Number(baseline.logicalFrame?.width)
        && Number(candidate.logicalFrame?.height) === Number(baseline.logicalFrame?.height);
      const candidateSignature = logicalTypographySignature(candidate);
      if (!sameFrame || JSON.stringify(candidateSignature) !== JSON.stringify(baselineSignature)) {
        violations.push({
          componentId,
          chartType: baseline.chartType,
          surface,
          reason: sameFrame ? 'semantic-font-mismatch' : 'logical-frame-mismatch',
          baselineFrame: baseline.logicalFrame,
          candidateFrame: candidate.logicalFrame,
          baseline: baselineSignature,
          candidate: candidateSignature,
        });
      }
    }
  }
  const editorRecords = records.filter((record) => record.surface === 'editor' && record.zoom === 100);
  for (const analysisRecord of records.filter((record) => record.surface === 'analysis-editor')) {
    const analysisTier = typographyTierForSize(analysisRecord.logicalFrame);
    const baseline = editorRecords.find((record) => (
      record.chartType === analysisRecord.chartType
      && typographyTierForSize(record.logicalFrame) === analysisTier
    ));
    if (!baseline) {
      violations.push({
        componentId: analysisRecord.componentId,
        surface: analysisRecord.surface,
        reason: 'missing-analysis-tier-baseline',
        analysisTier,
      });
      continue;
    }
    if (JSON.stringify(analysisRecord.runtimeTypography) !== JSON.stringify(baseline.runtimeTypography)) {
      violations.push({
        componentId: analysisRecord.componentId,
        chartType: analysisRecord.chartType,
        surface: analysisRecord.surface,
        reason: 'analysis-tier-typography-mismatch',
        analysisTier,
        baselineComponentId: baseline.componentId,
        baseline: baseline.runtimeTypography,
        candidate: analysisRecord.runtimeTypography,
      });
    }
  }
  return violations;
}

function collectHorizontalBarTypographyViolations(records) {
  return records
    .filter((record) => record.chartType === 'horizontalBar')
    .flatMap((record) => {
      const expected = Number(record.runtimeTypography?.dataLabel) || 0;
      const optionSizes = (record.option?.series || [])
        .map((series) => Number(series?.__dashboardHorizontalBarLabelFontSize) || 0)
        .filter(Boolean);
      const domSizes = (record.domTypography || [])
        .filter((style) => style.path.startsWith('horizontalBarLabel.'))
        .map((style) => Number(style.fontSize) || 0);
      const layerSize = Number(record.horizontalBarTypography?.dataLabel) || 0;
      const geometrySize = Number(record.renderedGeometry?.normalizedInput?.typography?.dataLabel) || 0;
      const values = [...optionSizes, ...domSizes, layerSize, geometrySize];
      if (expected && optionSizes.length > 0 && domSizes.length > 0 && values.every((value) => value === expected)) return [];
      return [{
        surface: record.surface,
        pageName: record.pageName,
        componentId: record.componentId,
        expected,
        optionSizes,
        domSizes,
        layerSize,
        geometrySize,
      }];
    });
}

function collectHorizontalBarVisibilityViolations(records) {
  return records
    .filter((record) => record.chartType === 'horizontalBar')
    .flatMap((record) => (record.domTypography || [])
      .filter((style) => style.path.startsWith('horizontalBarLabel.'))
      .filter((style) => {
        const visible = style.componentVisibleIntersection;
        const rect = style.elementRect;
        if (!visible || !rect || !Array.isArray(style.clippingAncestors)) return true;
        if (visible.width <= 0 || visible.height <= 0) return true;
        if (style.safeRail) return false;
        return visible.width + 0.5 < rect.width || visible.height + 0.5 < rect.height;
      })
      .map((style) => ({
        surface: record.surface,
        pageName: record.pageName,
        componentId: record.componentId,
        path: style.path,
        elementRect: style.elementRect,
        componentVisibleIntersection: style.componentVisibleIntersection,
        visibleIntersection: style.visibleIntersection,
        clippingAncestors: style.clippingAncestors,
        safeRail: style.safeRail,
      })));
}

function collectSafeRailReadabilityViolations(records) {
  return records
    .filter((record) => record.chartType === 'horizontalBar')
    .flatMap((record) => (record.domTypography || [])
      .filter((style) => style.path.startsWith('horizontalBarLabel.') && style.safeRail)
      .filter((style) => {
        const rail = style.railViewport;
        const rect = style.elementRect;
        const visible = style.visibleIntersection;
        const plotWidth = Number(style.plotRect?.width) || 0;
        const railScreenWidth = Number(rail?.rect?.width) || 0;
        const railLogicalWidth = Number(rail?.clientWidth) || 0;
        const screenScale = railLogicalWidth > 0 ? railScreenWidth / railLogicalWidth : 1;
        const minimumReadableWidth = Math.min(
          44 * screenScale,
          plotWidth,
          Number(rect?.width) || 0,
        );
        if (!rail || !rect || !visible || !Array.isArray(style.clippingAncestors)) return true;
        if (railScreenWidth + 0.5 < minimumReadableWidth) return true;
        if (visible.width + 0.5 < minimumReadableWidth || visible.height <= 0) return true;
        if (rail.pointerEvents === 'none') return true;
        if (!rail.scrollableX) return false;
        const scrollTest = rail.scrollTest;
        return !['auto', 'scroll'].includes(rail.overflowX)
          || scrollTest?.moved !== true
          || Math.abs(Number(scrollTest?.restored) - Number(scrollTest?.before)) > 0.5;
      })
      .map((style) => ({
        surface: record.surface,
        pageName: record.pageName,
        componentId: record.componentId,
        path: style.path,
        elementRect: style.elementRect,
        componentVisibleIntersection: style.componentVisibleIntersection,
        visibleIntersection: style.visibleIntersection,
        clippingAncestors: style.clippingAncestors,
        plotRect: style.plotRect,
        railViewport: style.railViewport,
      })));
}

function collectSafeRailScrollCoverageViolations(records) {
  const requiredSurfaces = [
    'editor',
    'admin-preview',
    'admin-preview-actual',
    'portal-authored',
    'portal-adaptive',
  ];
  return requiredSurfaces.flatMap((surface) => {
    const samples = records
      .filter((record) => record.surface === surface && record.chartType === 'horizontalBar')
      .flatMap((record) => (record.domTypography || [])
        .filter((style) => style.path.startsWith('horizontalBarLabel.') && style.safeRail)
        .map((style) => ({ record, style })))
      .filter(({ style }) => style.railViewport?.scrollableX === true);
    const usable = samples.find(({ style }) => {
      const rail = style.railViewport;
      const scrollTest = rail?.scrollTest;
      return rail?.scrollableX === true
        && ['auto', 'scroll'].includes(rail?.overflowX)
        && scrollTest?.moved === true
        && Math.abs(Number(scrollTest?.restored) - Number(scrollTest?.before)) <= 0.5;
    });
    if (usable) return [];
    return [{
      surface,
      reason: samples.length ? 'scroll-test-failed' : 'missing-overflow-sample',
      sampleCount: samples.length,
      samples: samples.slice(0, 3).map(({ record, style }) => ({
        pageName: record.pageName,
        componentId: record.componentId,
        path: style.path,
        elementWidth: style.elementRect?.width,
        railViewport: style.railViewport,
      })),
    }];
  });
}

function collectAxisTextBoundsViolations(records) {
  const cartesianTypes = new Set(['bar', 'horizontalBar', 'line', 'combo', 'area', 'scatter', 'bubble']);
  const tolerance = 1.5;
  return records
    .filter((record) => cartesianTypes.has(record.chartType))
    .flatMap((record) => {
      const measurement = record.renderedAxisTextBounds;
      const canvas = measurement?.canvasRect;
      const items = Array.isArray(measurement?.items) ? measurement.items : [];
      const canvasValues = [canvas?.x, canvas?.y, canvas?.width, canvas?.height].map(Number);
      if (!canvas || !canvasValues.every(Number.isFinite) || canvasValues[2] <= 0 || canvasValues[3] <= 0) {
        return [{
          surface: record.surface,
          zoom: record.zoom,
          pageName: record.pageName,
          componentId: record.componentId,
          chartType: record.chartType,
          reason: 'missing-canvas-measurement',
          measurement: measurement || null,
        }];
      }
      if (items.length === 0) {
        return [{
          surface: record.surface,
          zoom: record.zoom,
          pageName: record.pageName,
          componentId: record.componentId,
          chartType: record.chartType,
          reason: 'missing-axis-text-measurement',
          canvas,
        }];
      }
      const canvasRight = Number(canvas.x) + Number(canvas.width);
      const canvasBottom = Number(canvas.y) + Number(canvas.height);
      return items.flatMap((item) => {
        const rect = item?.rect;
        const values = [rect?.x, rect?.y, rect?.width, rect?.height].map(Number);
        const invalid = !rect || !values.every(Number.isFinite) || values[2] < 0 || values[3] < 0;
        const right = Number(rect?.x) + Number(rect?.width);
        const bottom = Number(rect?.y) + Number(rect?.height);
        const outside = !invalid && (
          Number(rect.x) < Number(canvas.x) - tolerance
          || Number(rect.y) < Number(canvas.y) - tolerance
          || right > canvasRight + tolerance
          || bottom > canvasBottom + tolerance
        );
        if (!invalid && !outside) return [];
        return [{
          surface: record.surface,
          zoom: record.zoom,
          pageName: record.pageName,
          componentId: record.componentId,
          chartType: record.chartType,
          reason: invalid ? 'invalid-axis-text-rect' : 'axis-text-outside-canvas',
          canvas,
          item,
        }];
      });
    });
}

function expectedFixturePage(chartType, sizeKey) {
  if (sizeKey === 'small') return REQUIRED_PAGE_NAMES[0];
  if (sizeKey === 'medium') return REQUIRED_PAGE_NAMES[1];
  return TYPOGRAPHY_CHART_TYPES.indexOf(chartType) < 6
    ? REQUIRED_PAGE_NAMES[2]
    : REQUIRED_PAGE_NAMES[3];
}

function collectSurfaceMatrixCompletenessViolations(records, surface, zooms = [100]) {
  const violations = [];
  for (const zoom of zooms) {
    const actual = records.filter((record) => record.surface === surface && record.zoom === zoom);
    const expectedIds = new Set();
    for (const size of TYPOGRAPHY_SIZES) {
      for (const chartType of TYPOGRAPHY_CHART_TYPES) {
        const componentId = `qa_typography_${chartType}_${size.key}`;
        const pageName = expectedFixturePage(chartType, size.key);
        expectedIds.add(componentId);
        const matches = actual.filter((record) => record.componentId === componentId);
        if (matches.length !== 1) {
          violations.push({ surface, zoom, componentId, pageName, reason: 'member-count', actualCount: matches.length });
          continue;
        }
        const [match] = matches;
        if (match.pageName !== pageName || match.chartType !== chartType) {
          violations.push({
            surface,
            zoom,
            componentId,
            reason: 'member-identity',
            expected: { pageName, chartType },
            actual: { pageName: match.pageName, chartType: match.chartType },
          });
        }
      }
    }
    for (const record of actual) {
      if (!expectedIds.has(record.componentId)) {
        violations.push({ surface, zoom, componentId: record.componentId, pageName: record.pageName, reason: 'unexpected-member' });
      }
    }
  }
  return violations;
}

function collectCartesianLabelLayoutViolations(records) {
  const requiredTypes = new Set(['bar', 'line', 'combo', 'area']);
  return records
    .filter((record) => requiredTypes.has(record.chartType))
    .filter((record) => (
      record.option?.__dashboardCartesianLabelLayout?.complete !== true
      || Number(record.option?.__dashboardCartesianLabelLayout?.overlapCount) !== 0
    ))
    .map((record) => ({
      surface: record.surface,
      zoom: record.zoom,
      pageName: record.pageName,
      componentId: record.componentId,
      chartType: record.chartType,
      layout: record.option?.__dashboardCartesianLabelLayout || null,
    }));
}

async function captureFirstChart(page, surface, zoom, pageName) {
  const records = await collectCurrentSurface(page, surface, zoom, pageName);
  const chart = records.find((record) => record.chartType !== 'metricCard');
  assert.ok(chart, `${surface} must expose one chart for actual-size evidence`);
  return normalizedTypography(chart);
}

async function verifyEditorActualSize(page, editor, firstPage) {
  const evidence = [];
  await page.goto(editor.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  for (const zoom of [50, 65, 75]) {
    await switchSurfacePage(page, 'editor', firstPage.name);
    await setEditorZoom(page, zoom);
    const firstChartHost = page.locator('[data-component-id]').filter({ has: page.locator('[data-runtime-chart-option]') }).first();
    await firstChartHost.click({ position: { x: 4, y: 4 } });
    const before = await captureFirstChart(page, 'editor-focus-before', zoom, firstPage.name);
    const requiresActualSize = before.screenTypography.some((style) => style.fontSize && style.screenFontSize < 9);
    if (!requiresActualSize) {
      assert.ok(before.screenTypography.every((style) => !style.fontSize || style.screenFontSize >= 9), `${zoom}% must remain readable when 1:1 inspection is not required`);
      evidence.push({ zoom, before, after: null, usedActualSize: false });
      continue;
    }
    const button = page.locator('button[aria-label="1:1检查当前图表"]');
    await button.waitFor({ state: 'visible', timeout: 10_000 });
    await button.click();
    await page.waitForFunction(() => document.querySelector('input[aria-label="画布缩放百分比"]')?.value === '100');
    const after = await captureFirstChart(page, 'editor-focus-after', 100, firstPage.name);
    assert.ok(after.screenTypography.every((style) => !style.fontSize || style.screenFontSize >= 11), `${zoom}% focus must restore logical readability`);
    evidence.push({ zoom, before, after, usedActualSize: true });
  }
  return evidence;
}

async function verifyPreviewActualSize(page, preview, pages) {
  const fit = (await collectSurfaceMatrix(page, preview, pages)).map(normalizedTypography);
  const needsActualSize = fit.some((record) => record.screenTypography.some((style) => style.fontSize && style.screenFontSize < 11));
  const button = page.locator('button[aria-label="1:1检查"]');
  await button.waitFor({ state: 'visible', timeout: 10_000 });
  await button.click();
  await page.waitForFunction(() => (
    document.querySelector('[data-dashboard-canvas-renderer]')?.getAttribute('data-dashboard-framing') === 'authored'
  ));
  const actual = (await collectLoadedSurfacePages(page, 'admin-preview-actual', pages)).map(normalizedTypography);
  const previewActualSizeViolations = actual.flatMap((record) => record.screenTypography
    .filter((style) => style.fontSize && style.screenFontSize < 11)
    .map((style) => ({
      pageName: record.pageName,
      componentId: record.componentId,
      chartType: record.chartType,
      path: style.path,
      fontSize: style.fontSize,
      projectionScale: record.projectionScale,
      screenFontSize: style.screenFontSize,
    })));
  assert.deepEqual(previewActualSizeViolations, [], `Admin preview 1:1 path has low typography: ${JSON.stringify(previewActualSizeViolations.slice(0, 20))}`);
  return { fit, actual, usedActualSize: true, needsActualSize };
}

const token = process.env.QA_AUTH_TOKEN || await login();
const fixture = await resolveFixture(token);
const dashboardId = fixture.dashboardId;
const pages = fixture.pages
  .map((page, index) => ({ id: String(page.id || page.pageId), name: String(page.name || `Page ${index + 1}`), order: Number(page.order || index + 1) }))
  .sort((left, right) => left.order - right.order);
assert.deepEqual(pages.map((page) => page.name), REQUIRED_PAGE_NAMES, 'Typography fixture pages do not match the required matrix');

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
const page = await context.newPage();
const records = [];

try {
  const editor = { name: 'editor', url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/editor` };
  records.push(...await collectSurfaceMatrix(page, editor, pages, EDITOR_ZOOMS));
  const editorActualSize = await verifyEditorActualSize(page, editor, pages[0]);
  const adminPreview = { name: 'admin-preview', url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/preview` };
  const adminPreviewActualSize = await verifyPreviewActualSize(page, adminPreview, pages);
  records.push(...adminPreviewActualSize.fit, ...adminPreviewActualSize.actual);
  records.push(await collectAnalysisEditor(page, fixture.analysisTableId, fixture.analysisStepId));
  records.push(...await collectPortalMode(page, dashboardId, pages, 'adaptive'));
  records.push(...await collectPortalMode(page, dashboardId, pages, 'authored'));

  const normalized = records.map(normalizedTypography);
  for (const record of normalized) {
    assert.ok(record.typography.length > 0, `${record.surface}/${record.pageName}/${record.componentId} must expose typography evidence`);
    assert.ok(record.typography.every((style) => !style.fontFamily || /SimSun|宋体|STSong/.test(style.fontFamily)), `${record.surface}/${record.pageName}/${record.componentId} has a font fallback`);
    assert.ok(record.domTypography.every((style) => !style.clipped), `${record.surface}/${record.pageName}/${record.componentId} has clipped DOM typography`);
    assert.deepEqual(record.rendererOverflow, { x: false, y: false }, `${record.surface}/${record.pageName}/${record.componentId} overflows its renderer`);
    if ((record.surface === 'editor' && record.zoom === 100)
      || record.surface === 'analysis-editor'
      || record.surface.startsWith('portal-')
      || record.surface === 'admin-preview-actual') {
      assert.ok(record.screenTypography.every((style) => !style.fontSize || style.screenFontSize >= 11), `${record.surface}/${record.pageName}/${record.componentId} has reading text below 11px`);
    }
  }

  const titleSemanticViolations = normalized.flatMap((record) => {
    const domTitle = record.domTypography.find((style) => style.path === 'title');
    const optionTitleFontSize = firstOptionTitleFontSize(record.option);
    if (!domTitle || !optionTitleFontSize || domTitle.fontSize === optionTitleFontSize) return [];
    return [{
      surface: record.surface,
      pageName: record.pageName,
      componentId: record.componentId,
      chartType: record.chartType,
      domTitleFontSize: domTitle.fontSize,
      optionTitleFontSize,
    }];
  });
  assert.deepEqual(titleSemanticViolations, [], `DOM/option title semantic mismatches: ${JSON.stringify(titleSemanticViolations.slice(0, 20))}`);

  const crossSurfaceSemanticViolations = collectCrossSurfaceSemanticViolations(normalized);
  assert.deepEqual(
    crossSurfaceSemanticViolations,
    [],
    `Equal logical containers diverge across Admin and Portal authored surfaces: ${JSON.stringify(crossSurfaceSemanticViolations.slice(0, 20))}`,
  );

  const horizontalBarTypographyViolations = collectHorizontalBarTypographyViolations(normalized);
  assert.deepEqual(
    horizontalBarTypographyViolations,
    [],
    `Horizontal-bar DOM/option/geometry typography diverges: ${JSON.stringify(horizontalBarTypographyViolations.slice(0, 20))}`,
  );

  const horizontalBarVisibilityViolations = collectHorizontalBarVisibilityViolations(normalized);
  assert.deepEqual(
    horizontalBarVisibilityViolations,
    [],
    `Horizontal-bar labels are clipped by their plot or ancestor chain: ${JSON.stringify(horizontalBarVisibilityViolations.slice(0, 20))}`,
  );

  const safeRailReadabilityViolations = collectSafeRailReadabilityViolations(normalized);
  assert.deepEqual(
    safeRailReadabilityViolations,
    [],
    `Horizontal-bar safe rails are not readable or operable: ${JSON.stringify(safeRailReadabilityViolations.slice(0, 20))}`,
  );

  const safeRailScrollCoverageViolations = collectSafeRailScrollCoverageViolations(normalized);
  assert.deepEqual(
    safeRailScrollCoverageViolations,
    [],
    `Every runtime surface must exercise a real scrollable safe rail: ${JSON.stringify(safeRailScrollCoverageViolations.slice(0, 20))}`,
  );

  const axisTextBoundsViolations = collectAxisTextBoundsViolations(normalized);
  assert.deepEqual(
    axisTextBoundsViolations,
    [],
    `Rendered axis text must remain inside the ECharts canvas: ${JSON.stringify(axisTextBoundsViolations.slice(0, 20))}`,
  );

  const renderedTextBoundsViolations = collectRenderedTextBoundsViolations(
    normalized.filter((record) => record.chartType !== 'metricCard' && record.chartType !== 'table'),
  );
  assert.deepEqual(
    renderedTextBoundsViolations,
    [],
    `Rendered ECharts text must not overlap or cross the chart canvas: ${JSON.stringify(renderedTextBoundsViolations.slice(0, 20))}`,
  );

  const requiredSurfaceMatrices = [
    { surface: 'editor', zooms: EDITOR_ZOOMS },
    { surface: 'admin-preview', zooms: [100] },
    { surface: 'admin-preview-actual', zooms: [100] },
    { surface: 'portal-authored', zooms: [100] },
    { surface: 'portal-adaptive', zooms: [100] },
  ];
  const surfaceMatrixCompletenessViolations = requiredSurfaceMatrices.flatMap(({ surface, zooms }) => (
    collectSurfaceMatrixCompletenessViolations(normalized, surface, zooms)
  ));
  assert.deepEqual(
    surfaceMatrixCompletenessViolations,
    [],
    `Required typography surfaces do not contain the complete fixture matrix: ${JSON.stringify(surfaceMatrixCompletenessViolations.slice(0, 30))}`,
  );

  const portalAdaptiveCompletenessViolations = collectSurfaceMatrixCompletenessViolations(
    normalized,
    'portal-adaptive',
    [100],
  );
  assert.deepEqual(
    portalAdaptiveCompletenessViolations,
    [],
    `Portal adaptive matrix is incomplete: ${JSON.stringify(portalAdaptiveCompletenessViolations.slice(0, 30))}`,
  );

  const cartesianLabelLayoutViolations = collectCartesianLabelLayoutViolations(normalized);
  assert.deepEqual(
    cartesianLabelLayoutViolations,
    [],
    `Shared Cartesian label layouts must be complete and collision-free: ${JSON.stringify(cartesianLabelLayoutViolations.slice(0, 20))}`,
  );

  const adaptiveRuntimeContainerViolations = normalized
    .filter((record) => record.surface === 'portal-adaptive')
    .filter((record) => (
      !record.runtimeContainer
      || Math.abs(Number(record.runtimeContainer.width) - Number(record.logicalFrame?.width)) > 1
      || Math.abs(Number(record.runtimeContainer.height) - Number(record.logicalFrame?.height)) > 1
    ))
    .map((record) => ({
      componentId: record.componentId,
      chartType: record.chartType,
      logicalFrame: record.logicalFrame,
      runtimeContainer: record.runtimeContainer,
    }));
  assert.deepEqual(
    adaptiveRuntimeContainerViolations,
    [],
    `Portal adaptive typography must use the actual shared-grid runtime container: ${JSON.stringify(adaptiveRuntimeContainerViolations.slice(0, 20))}`,
  );

  const analysisRuntimeContainerViolations = normalized
    .filter((record) => record.surface === 'analysis-editor')
    .filter((record) => (
      !record.runtimeContainer
      || !record.runtimeHostSize
      || Math.abs(Number(record.runtimeContainer.width) - Number(record.runtimeHostSize.width)) > 1
      || Math.abs(Number(record.runtimeContainer.height) - Number(record.runtimeHostSize.height)) > 1
    ))
    .map((record) => ({
      componentId: record.componentId,
      chartType: record.chartType,
      runtimeHostSize: record.runtimeHostSize,
      runtimeContainer: record.runtimeContainer,
    }));
  assert.deepEqual(
    analysisRuntimeContainerViolations,
    [],
    `Analysis typography must use the rendered runtime host size: ${JSON.stringify(analysisRuntimeContainerViolations.slice(0, 20))}`,
  );

  const matrixRecords = normalized.filter((record) => record.surface === 'editor' && record.zoom === 100);
  for (const chartType of TYPOGRAPHY_CHART_TYPES) {
    const typeRecords = matrixRecords.filter((record) => record.chartType === chartType);
    assert.ok(typeRecords.length > 0, `Phase C matrix missing chart type ${chartType}`);
    for (const size of TYPOGRAPHY_SIZES) {
      assert.ok(typeRecords.some((record) => (
        Number(record.logicalFrame?.width) === size.width
        && Number(record.logicalFrame?.height) === size.height
      )), `Phase C matrix missing ${chartType} at ${size.width}x${size.height}`);
    }
  }

  const screenshots = [...new Set(normalized.map((record) => record.screenshotPath).filter(Boolean))];
  writeFileSync(evidencePath, JSON.stringify({
    ok: true,
    dashboardId,
    dashboardCode: typographyDashboardCode,
    requiredChartTypes: TYPOGRAPHY_CHART_TYPES,
    requiredSizes: TYPOGRAPHY_SIZES,
    pages,
    viewport: DESKTOP_VIEWPORT,
    analysisSource: {
      analysisTableId: fixture.analysisTableId,
      analysisStepId: fixture.analysisStepId,
    },
    titleSemanticViolations,
    crossSurfaceSemanticViolations,
    horizontalBarTypographyViolations,
    horizontalBarVisibilityViolations,
    safeRailReadabilityViolations,
    safeRailScrollCoverageViolations,
    axisTextBoundsViolations,
    renderedTextBoundsViolations,
    surfaceMatrixCompletenessViolations,
    portalAdaptiveCompletenessViolations,
    cartesianLabelLayoutViolations,
    adaptiveRuntimeContainerViolations,
    analysisRuntimeContainerViolations,
    editorActualSize,
    adminPreviewActualSize: {
      usedActualSize: adminPreviewActualSize.usedActualSize,
      needsActualSize: adminPreviewActualSize.needsActualSize,
      fitMinimumScreenFontSize: Math.min(...adminPreviewActualSize.fit.flatMap((record) => record.screenTypography.map((style) => style.screenFontSize).filter(Boolean))),
      actualMinimumScreenFontSize: adminPreviewActualSize.actual.length
        ? Math.min(...adminPreviewActualSize.actual.flatMap((record) => record.screenTypography.map((style) => style.screenFontSize).filter(Boolean)))
        : null,
    },
    screenshots,
    records: normalized,
  }, null, 2));
  console.log(JSON.stringify({ ok: true, dashboardId, evidencePath, recordCount: normalized.length }, null, 2));
} catch (error) {
  writeFileSync(evidencePath, JSON.stringify({
    ok: false,
    dashboardId,
    dashboardCode: typographyDashboardCode,
    records,
    error: error?.message || String(error),
  }, null, 2));
  throw error;
} finally {
  await context.close();
  await browser.close();
}
