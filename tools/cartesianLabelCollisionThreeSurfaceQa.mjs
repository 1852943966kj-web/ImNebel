import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const REQUIRED_SURFACE_ROLES = ['dashboard-editor', 'analysis-editor', 'portal-dashboard'];
const REQUIRED_CATEGORY_COUNTS = [21, 25, 84, 163];
const WINDOW_POSITIONS = ['initial', 'middle', 'tail'];
const REQUIRED_COLLISION_FIXTURES = [
  'separate-labels',
  'local-two-label-collision',
  'guide-required',
  'reference-dense-combo',
];
const NAVIGATOR_ID = 'dashboard-category-navigator';
const ROUTED_GUIDE_PREFIX = 'dashboard-label-guide:';

export function routedGuideLabelId(name) {
  const text = String(name || '');
  return text.startsWith(ROUTED_GUIDE_PREFIX)
    ? text.slice(ROUTED_GUIDE_PREFIX.length) || null
    : null;
}

export function pointToRenderedRectDistance(point, rect) {
  const x = Number(point?.[0]);
  const y = Number(point?.[1]);
  const left = Number(rect?.x);
  const right = left + Number(rect?.width);
  const top = Number(rect?.y);
  const bottom = top + Number(rect?.height);
  const nearestX = Math.max(left, Math.min(right, x));
  const nearestY = Math.max(top, Math.min(bottom, y));
  return Math.hypot(x - nearestX, y - nearestY);
}

function datumHasFiniteLabelValue(datum) {
  const value = datum && typeof datum === 'object' && !Array.isArray(datum)
    ? datum.value
    : datum;
  if (Array.isArray(value)) {
    return value.length > 0 && datumHasFiniteLabelValue(value[value.length - 1]);
  }
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return false;
  return Number.isFinite(Number(value));
}

export function expectedVisibleFiniteLabelCount(input) {
  const startValue = Math.max(0, finiteInteger(input?.window?.startValue) ?? 0);
  const requestedEnd = finiteInteger(input?.window?.endValue);
  return (Array.isArray(input?.series) ? input.series : []).reduce((total, series) => {
    if (!['bar', 'line'].includes(String(series?.type || '')) || series?.label?.show !== true) return total;
    const data = Array.isArray(series?.data) ? series.data : [];
    const endValue = Math.min(data.length - 1, requestedEnd ?? data.length - 1);
    let count = 0;
    for (let index = startValue; index <= endValue; index += 1) {
      if (datumHasFiniteLabelValue(data[index])) count += 1;
    }
    return total + count;
  }, 0);
}
const GEOMETRY_TOLERANCE = 1.5;

const artifactDir = resolve('artifacts/chart-label-collision');
const evidencePath = resolve(artifactDir, 'three-surface-qa.json');
const geometryEvidencePath = resolve('artifacts/chart-geometry-final/visual-evidence.json');
const screenshotPaths = Object.fromEntries(REQUIRED_SURFACE_ROLES.map((role) => [
  role,
  resolve(artifactDir, `${role}.png`),
]));
const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';

function finiteInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function windowSpan(record) {
  const startValue = finiteInteger(record?.categoryWindow?.startValue);
  const endValue = finiteInteger(record?.categoryWindow?.endValue);
  return startValue !== null && endValue !== null && endValue >= startValue
    ? endValue - startValue + 1
    : null;
}

function stableJson(value) {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}

function validateRecord(record, errors) {
  const prefix = `${record?.surfaceRole || 'unknown'} ${record?.sourceCategoryCount || 0} ${record?.windowPosition || 'unknown'}`;
  const categoryCount = finiteInteger(record?.sourceCategoryCount);
  if (!categoryCount || categoryCount <= 0) errors.push(`${prefix}: sourceCategoryCount invalid`);
  if (!Array.isArray(record?.seriesLengths)
    || record.seriesLengths.length === 0
    || record.seriesLengths.some((length) => Number(length) !== categoryCount)) {
    errors.push(`${prefix}: seriesLengths must preserve all ${categoryCount || 0} source categories`);
  }
  const span = windowSpan(record);
  if (!span) errors.push(`${prefix}: categoryWindow invalid`);
  if (span && categoryCount && span > categoryCount) errors.push(`${prefix}: categoryWindow exceeds source data`);
  const needsNavigator = Boolean(span && categoryCount && span < categoryCount);
  if (needsNavigator && Number(record?.navigatorCount) !== 1) {
    errors.push(`${prefix}: dense categories require exactly one navigator`);
  }
  if (!needsNavigator && Number(record?.navigatorCount) > 1) {
    errors.push(`${prefix}: navigatorCount must not exceed one`);
  }
  const expectedOrient = record?.chartType === 'horizontalBar' ? 'vertical' : 'horizontal';
  if (needsNavigator && record?.categoryWindow?.orient !== expectedOrient) {
    errors.push(`${prefix}: navigator orient must be ${expectedOrient}`);
  }
  if (record?.windowMaximal !== true) errors.push(`${prefix}: windowMaximal must be true`);
  if (Number(record?.maximumVisibleCount) !== span) {
    errors.push(`${prefix}: maximumVisibleCount must equal current window span ${span}`);
  }
  const geometryMaximumVisibleCount = finiteInteger(record?.geometryMaximumVisibleCount);
  if (!geometryMaximumVisibleCount || geometryMaximumVisibleCount < span) {
    errors.push(`${prefix}: geometryMaximumVisibleCount must independently bound the current span`);
  }
  const capacityLimitReason = String(record?.capacityLimitReason || '');
  const capacityLimitSource = String(record?.capacityLimitSource || '');
  if (capacityLimitReason === 'all-data') {
    if (span !== categoryCount || capacityLimitSource !== 'sourceCategoryCount') {
      errors.push(`${prefix}: all-data limit must come from sourceCategoryCount`);
    }
  } else if (capacityLimitReason === 'viewport') {
    if (geometryMaximumVisibleCount !== span
      || capacityLimitSource !== 'chartViewport.navigator.capacity.visibleCount') {
      errors.push(`${prefix}: viewport geometry maximum must equal the selected span and cite the shared viewport`);
    }
  } else if (capacityLimitReason === 'collision') {
    if (geometryMaximumVisibleCount <= span
      || record?.nextLargerWindowComplete !== false
      || capacityLimitSource !== 'cartesianLabelCollisionSolver') {
      errors.push(`${prefix}: collision limit requires a larger viewport allowance and a failed next window`);
    }
  } else {
    errors.push(`${prefix}: capacityLimitReason invalid`);
  }
  if (record?.labelLayoutApplicable === true) {
    if (record?.labelLayoutComplete !== true) errors.push(`${prefix}: labelLayoutComplete must be true`);
    if (!String(record?.labelLayoutSignature || '').trim()) errors.push(`${prefix}: labelLayoutSignature missing`);
    if (Number(record?.labelCount) !== Number(record?.expectedVisibleFiniteLabelCount)) {
      errors.push(`${prefix}: labelCount must equal expectedVisibleFiniteLabelCount`);
    }
    if (Number(record?.renderedLabelCount) !== Number(record?.labelCount)) {
      errors.push(`${prefix}: renderedLabelCount must equal shared labelCount`);
    }
    if (Number(record?.labelOverlapCount) !== 0) errors.push(`${prefix}: labelOverlapCount must be zero`);
    if (Number(record?.guideCrossingLabelCount) !== 0) errors.push(`${prefix}: guideCrossingLabelCount must be zero`);
    if (Number(record?.unanchoredGuideCount) !== 0) errors.push(`${prefix}: unanchoredGuideCount must be zero`);
    if (Array.isArray(record?.unexpectedMovedLabelIds) && record.unexpectedMovedLabelIds.length > 0) {
      errors.push(`${prefix}: unexpectedMovedLabelIds must be empty`);
    }
    if (Number(record?.labelArtifactCount) !== 0) errors.push(`${prefix}: labelArtifactCount must be zero`);
    if (Number(record?.fontMismatchCount) !== 0) errors.push(`${prefix}: fontMismatchCount must be zero`);
    for (const field of [
      'routedGuideIds',
      'expectedRoutedGuideIds',
      'orphanRoutedGuideIds',
      'duplicateRoutedGuideIds',
      'missingRoutedGuideIds',
      'nativeAndRoutedGuideIds',
    ]) {
      if (!Array.isArray(record?.[field])) errors.push(`${prefix}: ${field} must be recorded`);
    }
    const routedGuideIds = Array.isArray(record?.routedGuideIds) ? record.routedGuideIds : [];
    const expectedRoutedGuideIds = Array.isArray(record?.expectedRoutedGuideIds) ? record.expectedRoutedGuideIds : [];
    const routedGuideIdSet = new Set(routedGuideIds);
    const expectedRoutedGuideIdSet = new Set(expectedRoutedGuideIds);
    const sharedGuideIdSet = new Set(
      Object.entries(record?.guideByLabelId || {})
        .filter(([, guided]) => guided === true)
        .map(([id]) => id),
    );
    const unclassifiedSharedGuideIds = [...sharedGuideIdSet]
      .filter((id) => !expectedRoutedGuideIdSet.has(id));
    const expectedWithoutSharedGuideIds = [...expectedRoutedGuideIdSet]
      .filter((id) => !sharedGuideIdSet.has(id));
    if (unclassifiedSharedGuideIds.length > 0 || expectedWithoutSharedGuideIds.length > 0) {
      errors.push(`${prefix}: expectedRoutedGuideIds must match shared guide placements`);
    }
    const duplicateRoutedGuideIds = [...new Set(routedGuideIds.filter((id, index) => routedGuideIds.indexOf(id) !== index))];
    const orphanRoutedGuideIds = [...routedGuideIdSet].filter((id) => !expectedRoutedGuideIdSet.has(id));
    const missingRoutedGuideIds = [...expectedRoutedGuideIdSet].filter((id) => !routedGuideIdSet.has(id));
    if (duplicateRoutedGuideIds.length > 0 || (record?.duplicateRoutedGuideIds || []).length > 0) {
      errors.push(`${prefix}: duplicateRoutedGuideIds must be empty`);
    }
    if (orphanRoutedGuideIds.length > 0 || (record?.orphanRoutedGuideIds || []).length > 0) {
      errors.push(`${prefix}: orphanRoutedGuideIds must be empty`);
    }
    if (missingRoutedGuideIds.length > 0 || (record?.missingRoutedGuideIds || []).length > 0) {
      errors.push(`${prefix}: missingRoutedGuideIds must be empty`);
    }
    if ((record?.nativeAndRoutedGuideIds || []).length > 0) {
      errors.push(`${prefix}: nativeAndRoutedGuideIds must be empty`);
    }
    for (const guide of Array.isArray(record?.guides) ? record.guides : []) {
      if (!(Number(guide?.anchorDistance) <= GEOMETRY_TOLERANCE)
        || !(Number(guide?.labelEdgeDistance) <= GEOMETRY_TOLERANCE)
        || guide?.crossesOtherLabel === true) {
        errors.push(`${prefix}: guide ${guide?.id || 'unknown'} is not anchored to its datum and label edge`);
      }
    }
  } else if (record?.chartType === 'horizontalBar') {
    if (!(Number(record?.horizontalDomLabelCount) > 0)) {
      errors.push(`${prefix}: horizontal bar must render visible DOM data labels`);
    }
    if (Number(record?.labelOverlapCount) !== 0) errors.push(`${prefix}: horizontal labels must not overlap`);
  }
  if (Array.isArray(record?.consoleErrors) && record.consoleErrors.length > 0) {
    errors.push(`${prefix}: consoleErrors must be empty`);
  }
  if (Array.isArray(record?.pageErrors) && record.pageErrors.length > 0) {
    errors.push(`${prefix}: pageErrors must be empty`);
  }
  if (Number(record?.http429Count) > 0) errors.push(`${prefix}: HTTP 429 count must be zero`);
}

export function validateThreeSurfaceLabelEvidence(evidence) {
  const errors = [];
  const records = Array.isArray(evidence?.records) ? evidence.records : [];
  const collisionFixtures = Array.isArray(evidence?.collisionFixtures) ? evidence.collisionFixtures : [];
  if (Number(evidence?.http429Count) > 0) errors.push(`HTTP 429 count must be zero, received ${evidence.http429Count}`);
  if (Array.isArray(evidence?.consoleErrors) && evidence.consoleErrors.length > 0) {
    errors.push(`browser console errors must be empty: ${JSON.stringify(evidence.consoleErrors)}`);
  }
  if (Array.isArray(evidence?.pageErrors) && evidence.pageErrors.length > 0) {
    errors.push(`browser page errors must be empty: ${JSON.stringify(evidence.pageErrors)}`);
  }
  records.forEach((record) => validateRecord(record, errors));

  for (const role of REQUIRED_SURFACE_ROLES) {
    for (const categoryCount of REQUIRED_CATEGORY_COUNTS) {
      const matching = records.filter((record) => (
        record?.surfaceRole === role && Number(record?.sourceCategoryCount) === categoryCount
      ));
      if (matching.length === 0) {
        errors.push(`${role}: missing ${categoryCount}-category real chart record`);
        continue;
      }
      const navigated = matching.some((record) => (
        Number(windowSpan(record)) < Number(record?.sourceCategoryCount)
      ));
      if (navigated) {
        const positions = new Set(matching.map((record) => record.windowPosition));
        for (const position of WINDOW_POSITIONS) {
          if (!positions.has(position)) errors.push(`${role} ${categoryCount}: missing ${position} navigator window`);
        }
        const spans = new Set(matching.map(windowSpan));
        if (spans.size !== 1) errors.push(`${role} ${categoryCount}: navigator window span must stay stable`);
        const initial = matching.find((record) => record.windowPosition === 'initial');
        const middle = matching.find((record) => record.windowPosition === 'middle');
        const tail = matching.find((record) => record.windowPosition === 'tail');
        if (Number(initial?.categoryWindow?.startValue) !== 0) errors.push(`${role} ${categoryCount}: initial window must start at zero`);
        if (Number(tail?.categoryWindow?.endValue) !== categoryCount - 1) errors.push(`${role} ${categoryCount}: tail window must end at source tail`);
        if (middle && (
          Number(middle.categoryWindow.startValue) < 0
          || Number(middle.categoryWindow.endValue) >= categoryCount
        )) errors.push(`${role} ${categoryCount}: middle window is out of range`);
      }
    }
  }

  const comparable = new Map();
  for (const record of records.filter((item) => item?.labelLayoutApplicable === true)) {
    const key = [
      record.componentId,
      record.sourceCategoryCount,
      record.windowPosition,
      record.categoryWindow?.startValue,
      record.categoryWindow?.endValue,
      record.logicalWidth,
      record.logicalHeight,
    ].join('|');
    const group = comparable.get(key) || [];
    group.push(record);
    comparable.set(key, group);
  }
  for (const group of comparable.values()) {
    if (new Set(group.map((record) => record.surfaceRole)).size < 2) continue;
    const reference = group[0];
    for (const candidate of group.slice(1)) {
      if (candidate.labelLayoutSignature !== reference.labelLayoutSignature
        || stableJson(candidate.guideByLabelId || {}) !== stableJson(reference.guideByLabelId || {})) {
        errors.push(`${reference.componentId} ${reference.sourceCategoryCount}: 同逻辑尺寸三端标签布局或引导线不一致`);
      }
    }
  }

  for (const fixtureName of REQUIRED_COLLISION_FIXTURES) {
    const matching = collisionFixtures.filter((record) => record?.fixtureName === fixtureName);
    for (const surfaceRole of REQUIRED_SURFACE_ROLES) {
      const record = matching.find((item) => item?.surfaceRole === surfaceRole);
      const prefix = `${fixtureName} ${surfaceRole}`;
      if (!record) {
        errors.push(`${prefix}: missing real rendered collision fixture`);
        continue;
      }
      if (!String(record.labelLayoutSignature || '').trim()) errors.push(`${prefix}: label layout signature missing`);
      const expectedScreenshot = `collision-${fixtureName}-${surfaceRole}.png`;
      if (record.screenshot !== expectedScreenshot) errors.push(`${prefix}: fixture screenshot must be ${expectedScreenshot}`);
      if (Number(record.labelCount) !== Number(record.renderedLabelCount)) errors.push(`${prefix}: rendered label count mismatch`);
      if (Number(record.labelOverlapCount) !== 0) errors.push(`${prefix}: rendered labels must not overlap`);
      if (Number(record.guideCrossingLabelCount) !== 0) errors.push(`${prefix}: guide must not cross another label`);
      if (Number(record.unanchoredGuideCount) !== 0) errors.push(`${prefix}: guide must remain anchored`);
      if ((record.missingRenderedLabelIds || []).length > 0) errors.push(`${prefix}: rendered labels are missing`);
      for (const field of [
        'unexpectedMovedLabelIds',
        'orphanRoutedGuideIds',
        'duplicateRoutedGuideIds',
        'missingRoutedGuideIds',
        'nativeAndRoutedGuideIds',
      ]) {
        if ((record?.[field] || []).length > 0) errors.push(`${prefix}: ${field} must be empty`);
      }
      const allowedMoved = new Set(Array.isArray(record.allowedMovedLabelIds) ? record.allowedMovedLabelIds : []);
      const displaced = Array.isArray(record.displacedLabelIds) ? record.displacedLabelIds : [];
      const movedOutsideCluster = displaced.filter((id) => !allowedMoved.has(id));
      if (movedOutsideCluster.length > 0) {
        errors.push(`${prefix}: labels outside the allowed collision cluster moved: ${movedOutsideCluster.join(',')}`);
      }
      if (fixtureName === 'separate-labels' && (displaced.length !== 0 || Number(record.guideCount) !== 0)) {
        errors.push(`${prefix}: separate labels must stay preferred without guides`);
      }
      if (fixtureName === 'local-two-label-collision' && displaced.length !== 1) {
        errors.push(`${prefix}: local collision must displace exactly one label`);
      }
      if (fixtureName === 'guide-required' && (!(Number(record.guideCount) > 0) || (record.guidedLabelIds || []).length === 0)) {
        errors.push(`${prefix}: guide-required must render an associated guide`);
      }
      if (fixtureName === 'reference-dense-combo' && (
        displaced.length === 0
        || !(Number(record.guideCount) < Number(record.labelCount))
      )) {
        errors.push(`${prefix}: dense combo must move only local collisions and avoid all-label guides`);
      }
    }
    const comparableFixtures = matching.filter((item) => (
      Number(item.logicalWidth) === Number(matching[0]?.logicalWidth)
      && Number(item.logicalHeight) === Number(matching[0]?.logicalHeight)
    ));
    if (new Set(comparableFixtures.map((item) => item.surfaceRole)).size === REQUIRED_SURFACE_ROLES.length) {
      const signatures = new Set(comparableFixtures.map((item) => item.labelLayoutSignature));
      const guides = new Set(comparableFixtures.map((item) => stableJson(item.guidedLabelIds || [])));
      if (signatures.size !== 1 || guides.size !== 1) {
        errors.push(`${fixtureName}: fixture parity must match across three surfaces`);
      }
    }
  }
  return errors;
}

function loadCollisionFixtureEvidence() {
  if (!existsSync(geometryEvidencePath)) return [];
  try {
    const evidence = JSON.parse(readFileSync(geometryEvidencePath, 'utf8'));
    return (Array.isArray(evidence?.records) ? evidence.records : [])
      .filter((record) => REQUIRED_COLLISION_FIXTURES.includes(record?.fixtureName));
  } catch {
    return [];
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 500) };
  }
  return { response, json };
}

async function login() {
  const { response, json } = await requestJson(`${apiBase}/api/common/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const token = json?.data?.accessToken ?? json?.accessToken;
  if (!response.ok || !token) throw new Error(`login failed: ${response.status}`);
  return { token, status: response.status };
}

function unwrapApiData(json) {
  return json?.data ?? json;
}

function firstText(...values) {
  return values.map((value) => String(value ?? '').trim()).find(Boolean) || '';
}

function componentId(component) {
  return firstText(component?.id, component?.componentId, component?.componentCode);
}

async function fetchDashboardDescriptors(token) {
  const { response, json } = await requestJson(`${apiBase}/api/admin/dashboards/${dashboardId}/config`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`dashboard config failed: ${response.status}`);
  const config = unwrapApiData(json);
  const currentPageId = firstText(config?.currentPageId, config?.pages?.[0]?.id);
  const components = (Array.isArray(config?.components) ? config.components : [])
    .filter((component) => component?.innerType === 'chart'
      && component?.attr?.isShow !== false
      && (!currentPageId || firstText(component?.pageId, currentPageId) === currentPageId));
  return {
    status: response.status,
    descriptors: components.map((component) => {
      const viewConfig = component?.viewConfig || {};
      const sourceRef = viewConfig?.sourceRef || {};
      const chartSpec = viewConfig?.chartSpecSnapshot || viewConfig?.chartSpec || {};
      return {
        componentId: componentId(component),
        analysisTableId: firstText(viewConfig?.analysisTableId, sourceRef?.analysisTableId, chartSpec?.dataSource?.analysisTableId),
        analysisStepId: firstText(viewConfig?.analysisStepId, sourceRef?.analysisStepId, sourceRef?.chartAssetId),
        chartType: firstText(chartSpec?.chartType, viewConfig?.chartType),
        chartTitle: firstText(chartSpec?.title, viewConfig?.title),
      };
    }).filter((item) => item.componentId),
  };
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

function optionSummary(option) {
  const axisItems = [option?.xAxis, option?.yAxis].flatMap((axis) => Array.isArray(axis) ? axis : axis ? [axis] : []);
  const categoryAxis = axisItems.find((axis) => axis?.type === 'category' || Array.isArray(axis?.data));
  const series = Array.isArray(option?.series) ? option.series : option?.series ? [option.series] : [];
  const dataZoomItems = Array.isArray(option?.dataZoom) ? option.dataZoom : option?.dataZoom ? [option.dataZoom] : [];
  const navigator = dataZoomItems.find((item) => item?.id === NAVIGATOR_ID) || null;
  return {
    sourceCategoryCount: Array.isArray(categoryAxis?.data) ? categoryAxis.data.length : 0,
    seriesLengths: series.map((item) => Array.isArray(item?.data) ? item.data.length : 0),
    navigator,
    navigatorCount: dataZoomItems.filter((item) => item?.id === NAVIGATOR_ID).length,
  };
}

async function serializedOption(locator) {
  return locator.evaluate((root) => {
    try {
      return JSON.parse(root.getAttribute('data-runtime-chart-option') || '{}');
    } catch {
      return {};
    }
  });
}

async function waitForRenderedWindow(page, locator, startValue, endValue) {
  let lastWindow = null;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const option = await serializedOption(locator);
    const layoutWindow = option?.__dashboardCartesianLabelLayout?.window;
    const zoomItems = Array.isArray(option?.dataZoom) ? option.dataZoom : option?.dataZoom ? [option.dataZoom] : [];
    const navigator = zoomItems.find((item) => item?.id === NAVIGATOR_ID);
    const currentStart = Number(layoutWindow?.startValue ?? navigator?.startValue);
    const currentEnd = Number(layoutWindow?.endValue ?? navigator?.endValue);
    lastWindow = { startValue: currentStart, endValue: currentEnd };
    if (currentStart === startValue && currentEnd === endValue) {
      await locator.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      return;
    }
    await page.waitForTimeout(50);
  }
  throw new Error(`window ${startValue}-${endValue} did not settle; last actual window ${JSON.stringify(lastWindow)}`);
}

async function moveToWindow(page, locator, startValue, endValue) {
  await locator.evaluate((root, windowValue) => {
    let component = root.__vueParentComponent;
    while (component && (component.type?.name || component.type?.__name) !== 'RuntimeChartRenderer') component = component.parent;
    const chartRef = component?.setupState?.chartRef;
    const chart = chartRef?.chart || chartRef?.value?.chart;
    if (!chart?.dispatchAction) throw new Error('RuntimeChartRenderer ECharts instance is unavailable');
    chart.dispatchAction({
      type: 'dataZoom',
      dataZoomId: 'dashboard-category-navigator',
      startValue: windowValue.startValue,
      endValue: windowValue.endValue,
    });
  }, { startValue, endValue });
  await waitForRenderedWindow(page, locator, startValue, endValue);
}

async function collectRenderedRecord(locator, metadata) {
  const record = await locator.evaluate((root, meta) => {
    function axisItems(value) {
      return Array.isArray(value) ? value : value ? [value] : [];
    }
    function parseJson(value, fallback = {}) {
      try {
        return JSON.parse(String(value || ''));
      } catch {
        return fallback;
      }
    }
    function runtimeChartInstance() {
      let component = root.__vueParentComponent;
      while (component && (component.type?.name || component.type?.__name) !== 'RuntimeChartRenderer') component = component.parent;
      const chartRef = component?.setupState?.chartRef;
      return chartRef?.chart || chartRef?.value?.chart || null;
    }
    function transformPoint(point, transform) {
      if (!Array.isArray(transform) || transform.length < 6) return [Number(point[0]), Number(point[1])];
      return [
        transform[0] * Number(point[0]) + transform[2] * Number(point[1]) + transform[4],
        transform[1] * Number(point[0]) + transform[3] * Number(point[1]) + transform[5],
      ];
    }
    function transformedRect(element) {
      if (!element || typeof element.getBoundingRect !== 'function') return null;
      const source = element.getBoundingRect();
      const rect = typeof source?.clone === 'function' ? source.clone() : source;
      const transform = element.getComputedTransform?.() || element.transform;
      if (rect && transform && typeof rect.applyTransform === 'function') rect.applyTransform(transform);
      const width = Number(rect?.width || 0);
      const height = Number(rect?.height || 0);
      if (!(width > 0) || !(height > 0)) return null;
      return { x: Number(rect.x || 0), y: Number(rect.y || 0), width, height };
    }
    function rectCenter(rect) {
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    }
    function distance(first, second) {
      return Math.hypot(Number(first?.[0]) - Number(second?.[0]), Number(first?.[1]) - Number(second?.[1]));
    }
    function pointToRectDistance(point, rect) {
      const x = Number(point?.[0]);
      const y = Number(point?.[1]);
      const left = rect.x;
      const right = rect.x + rect.width;
      const top = rect.y;
      const bottom = rect.y + rect.height;
      const nearestX = Math.max(left, Math.min(right, x));
      const nearestY = Math.max(top, Math.min(bottom, y));
      return Math.hypot(x - nearestX, y - nearestY);
    }
    function rectOverlap(first, second, tolerance = 1) {
      return Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x) > tolerance
        && Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y) > tolerance;
    }
    function orientation(a, b, c) {
      return (Number(b[1]) - Number(a[1])) * (Number(c[0]) - Number(b[0]))
        - (Number(b[0]) - Number(a[0])) * (Number(c[1]) - Number(b[1]));
    }
    function segmentsIntersect(a, b, c, d) {
      const o1 = orientation(a, b, c);
      const o2 = orientation(a, b, d);
      const o3 = orientation(c, d, a);
      const o4 = orientation(c, d, b);
      return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0))
        && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
    }
    function segmentCrossesRect(start, end, rect) {
      const corners = [
        [rect.x, rect.y],
        [rect.x + rect.width, rect.y],
        [rect.x + rect.width, rect.y + rect.height],
        [rect.x, rect.y + rect.height],
      ];
      return corners.some((corner, index) => segmentsIntersect(start, end, corner, corners[(index + 1) % corners.length]));
    }
    function findTextOwner(mark) {
      if (!mark) return null;
      if (mark.getTextContent?.()) return mark;
      const children = mark.childrenRef?.() || mark.children?.() || [];
      return children.find((child) => child?.getTextContent?.()) || null;
    }
    function findGuideOwner(mark) {
      if (!mark) return null;
      if (mark.getTextGuideLine?.()) return mark;
      const children = mark.childrenRef?.() || mark.children?.() || [];
      return children.find((child) => child?.getTextGuideLine?.()) || null;
    }
    function processedIndexForRaw(data, rawIndex) {
      const count = Math.max(0, Number(data?.count?.()) || 0);
      for (let index = 0; index < count; index += 1) {
        const candidate = Number(data?.getRawIndex?.(index));
        if (candidate === rawIndex) return index;
      }
      return rawIndex >= 0 && rawIndex < count ? rawIndex : -1;
    }
    function guidePoints(element) {
      if (!element || element.ignore || element.invisible || Number(element?.style?.opacity) === 0) return [];
      let points = Array.isArray(element?.shape?.points) ? element.shape.points : [];
      if (points.length < 2 && Number.isFinite(Number(element?.shape?.x1))) {
        points = [[element.shape.x1, element.shape.y1], [element.shape.x2, element.shape.y2]];
      }
      const transform = element.getComputedTransform?.() || element.transform;
      return points.map((point) => transformPoint(point, transform));
    }
    function normalizedWindow(option, sourceCategoryCount) {
      const zoomItems = axisItems(option?.dataZoom);
      const navigator = zoomItems.find((item) => item?.id === 'dashboard-category-navigator') || null;
      const layoutWindow = option?.__dashboardCartesianLabelLayout?.window;
      return {
        present: Boolean(navigator),
        startValue: Number(layoutWindow?.startValue ?? navigator?.startValue ?? 0),
        endValue: Number(layoutWindow?.endValue ?? navigator?.endValue ?? Math.max(0, sourceCategoryCount - 1)),
        orient: navigator?.orient ?? null,
      };
    }

    const option = parseJson(root.getAttribute('data-runtime-chart-option'), {});
    const instance = runtimeChartInstance();
    if (!instance?.getModel) throw new Error('real ECharts model is unavailable');
    const axes = [...axisItems(option.xAxis), ...axisItems(option.yAxis)];
    const categoryAxis = axes.find((axis) => axis?.type === 'category' || Array.isArray(axis?.data));
    const sourceCategoryCount = Array.isArray(categoryAxis?.data) ? categoryAxis.data.length : 0;
    const series = axisItems(option.series);
    const layout = option?.__dashboardCartesianLabelLayout;
    const capacity = option?.__dashboardCategoryWindowCapacity;
    const placements = Array.isArray(layout?.placements) ? layout.placements : [];
    const seriesModels = instance.getModel().getSeries?.() || [];
    const renderedLabels = [];
    const missingRenderedLabelIds = [];
    const unexpectedMovedLabelIds = [];
    let labelArtifactCount = 0;
    let fontMismatchCount = 0;
    const guideCandidates = [];
    const routedGuideEntries = (instance.getZr?.()?.storage?.getDisplayList?.() || [])
      .map((element) => {
        const prefix = 'dashboard-label-guide:';
        const name = String(element?.name || '');
        if (!name.startsWith(prefix)) return null;
        return [name.slice(prefix.length), guidePoints(element)];
      })
      .filter(Boolean);
    const routedGuidePointsById = new Map(routedGuideEntries);
    const routedGuideIds = routedGuideEntries.map(([id]) => id);
    const expectedRoutedGuideIds = placements
      .filter((placement) => Array.isArray(placement?.guide?.points) && placement.guide.points.length >= 2)
      .map((placement) => placement.id);
    const routedGuideIdSet = new Set(routedGuideIds);
    const expectedRoutedGuideIdSet = new Set(expectedRoutedGuideIds);
    const duplicateRoutedGuideIds = [...new Set(routedGuideIds.filter((id, index) => routedGuideIds.indexOf(id) !== index))];
    const orphanRoutedGuideIds = [...routedGuideIdSet].filter((id) => !expectedRoutedGuideIdSet.has(id));
    const missingRoutedGuideIds = [...expectedRoutedGuideIdSet].filter((id) => !routedGuideIdSet.has(id));
    const nativeGuideIds = new Set();

    for (const placement of placements) {
      const match = /^s(\d+):d(\d+)$/.exec(String(placement?.id || ''));
      if (!match) continue;
      const seriesIndex = Number(match[1]);
      const sourceDataIndex = Number(match[2]);
      const model = seriesModels[seriesIndex];
      const data = model?.getData?.();
      const processedIndex = processedIndexForRaw(data, sourceDataIndex);
      const mark = processedIndex >= 0 ? data?.getItemGraphicEl?.(processedIndex) : null;
      const textOwner = findTextOwner(mark);
      const textElement = textOwner?.getTextContent?.();
      const rect = transformedRect(textElement);
      if (!rect || textElement?.ignore || textElement?.invisible) {
        missingRenderedLabelIds.push(placement.id);
        continue;
      }
      const style = textElement?.style || {};
      const expectedCenter = rectCenter(placement.bounds);
      const actualCenter = rectCenter(rect);
      const centerDistance = distance(expectedCenter, actualCenter);
      if (centerDistance > 2.5) unexpectedMovedLabelIds.push(placement.id);
      const backgroundText = String(style.backgroundColor || '').toLowerCase();
      const hasOpaqueBackground = backgroundText && backgroundText !== 'transparent' && backgroundText !== 'rgba(0,0,0,0)';
      const hasTextStroke = Number(style.lineWidth || 0) > 0 && String(style.stroke || '').toLowerCase() !== 'transparent';
      if (hasOpaqueBackground || hasTextStroke || Number(style.shadowBlur || 0) > 0) labelArtifactCount += 1;
      const font = String(style.font || style.fontFamily || '').toLowerCase();
      if (!/(simsun|宋体|stsong|serif)/i.test(font)) fontMismatchCount += 1;
      renderedLabels.push({
        id: placement.id,
        seriesIndex,
        sourceDataIndex,
        text: String(style.text ?? '').trim(),
        rect,
        expectedBounds: placement.bounds,
        centerDistance: Number(centerDistance.toFixed(3)),
        candidate: placement.candidate,
        displacedByCollision: placement.displacedByCollision === true,
      });
      const guideOwner = findGuideOwner(mark);
      const nativeGuidePoints = guidePoints(guideOwner?.getTextGuideLine?.());
      if (nativeGuidePoints.length >= 2) nativeGuideIds.add(placement.id);
      const routedGuidePoints = routedGuidePointsById.get(placement.id) || [];
      const actualGuidePoints = nativeGuidePoints.length >= 2 ? nativeGuidePoints : routedGuidePoints;
      guideCandidates.push({
        placement,
        rect,
        markRect: transformedRect(mark),
        actualGuidePoints,
        renderKind: nativeGuidePoints.length >= 2 ? 'native' : routedGuidePoints.length >= 2 ? 'routed' : 'none',
      });
    }

    const overlaps = [];
    for (let leftIndex = 0; leftIndex < renderedLabels.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < renderedLabels.length; rightIndex += 1) {
        const left = renderedLabels[leftIndex];
        const right = renderedLabels[rightIndex];
        if (rectOverlap(left.rect, right.rect)) overlaps.push({ left: left.id, right: right.id });
      }
    }

    const guides = [];
    let unanchoredGuideCount = 0;
    let guideCrossingLabelCount = 0;
    for (const candidate of guideCandidates) {
      const expected = candidate.placement?.guide;
      const actualPoints = candidate.actualGuidePoints;
      if (!expected && actualPoints.length === 0) continue;
      if (!expected || actualPoints.length < 2) {
        unanchoredGuideCount += 1;
        guides.push({ id: candidate.placement.id, renderKind: candidate.renderKind, anchorDistance: null, labelEdgeDistance: null, crossesOtherLabel: false, actualPoints });
        continue;
      }
      const expectedAnchor = expected.points?.[0] || [0, 0];
      const firstAnchorDistance = distance(actualPoints[0], expectedAnchor);
      const lastAnchorDistance = distance(actualPoints[actualPoints.length - 1], expectedAnchor);
      const anchorAtStart = firstAnchorDistance <= lastAnchorDistance;
      const anchorPoint = anchorAtStart ? actualPoints[0] : actualPoints[actualPoints.length - 1];
      const labelPoint = anchorAtStart ? actualPoints[actualPoints.length - 1] : actualPoints[0];
      const anchorDistance = candidate.markRect
        ? pointToRectDistance(anchorPoint, candidate.markRect)
        : distance(anchorPoint, expectedAnchor);
      const labelEdgeDistance = pointToRectDistance(labelPoint, candidate.rect);
      let crossesOtherLabel = false;
      for (let index = 0; index < actualPoints.length - 1 && !crossesOtherLabel; index += 1) {
        for (const label of renderedLabels) {
          if (label.id === candidate.placement.id) continue;
          if (segmentCrossesRect(actualPoints[index], actualPoints[index + 1], label.rect)) {
            crossesOtherLabel = true;
            break;
          }
        }
      }
      if (anchorDistance > 1.5 || labelEdgeDistance > 1.5) unanchoredGuideCount += 1;
      if (crossesOtherLabel) guideCrossingLabelCount += 1;
      guides.push({
        id: candidate.placement.id,
        renderKind: candidate.renderKind,
        anchorDistance: Number(anchorDistance.toFixed(3)),
        labelEdgeDistance: Number(labelEdgeDistance.toFixed(3)),
        crossesOtherLabel,
        actualPoints,
        expectedPoints: expected.points,
        markRect: candidate.markRect,
      });
    }

    const horizontalLabels = [...root.querySelectorAll('[data-horizontal-bar-label]')]
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((node, index) => {
        const rect = node.getBoundingClientRect();
        return { id: node.getAttribute('data-label-key') || `horizontal-${index}`, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
      });
    const horizontalOverlaps = [];
    for (let leftIndex = 0; leftIndex < horizontalLabels.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < horizontalLabels.length; rightIndex += 1) {
        if (rectOverlap(horizontalLabels[leftIndex].rect, horizontalLabels[rightIndex].rect)) {
          horizontalOverlaps.push({ left: horizontalLabels[leftIndex].id, right: horizontalLabels[rightIndex].id });
        }
      }
    }
    const navigatorItems = axisItems(option.dataZoom).filter((item) => item?.id === 'dashboard-category-navigator');
    const geometry = parseJson(root.getAttribute('data-geometry-signature'), {});
    const logicalSize = layout
      ? { width: layout.logicalWidth, height: layout.logicalHeight }
      : geometry?.normalizedInput?.logicalSize || { width: root.clientWidth, height: root.clientHeight };
    return {
      ...meta,
      chartType: root.getAttribute('data-chart-type') || '',
      sourceCategoryCount,
      seriesLengths: series.map((item) => Array.isArray(item?.data) ? item.data.length : 0),
      logicalWidth: Number(logicalSize?.width || 0),
      logicalHeight: Number(logicalSize?.height || 0),
      categoryWindow: normalizedWindow(option, sourceCategoryCount),
      navigatorCount: navigatorItems.length,
      labelLayoutApplicable: Boolean(layout),
      labelLayoutSignature: layout?.signature || null,
      labelLayoutComplete: layout ? layout.complete === true : null,
      labelCount: layout ? placements.length : null,
      expectedLabelOracle: layout ? { window: layout.window, series } : null,
      expectedVisibleFiniteLabelCount: null,
      renderedLabelCount: layout ? renderedLabels.length : null,
      labelOverlapCount: layout ? overlaps.length : horizontalOverlaps.length,
      maximumVisibleCount: Number(capacity?.visibleCount),
      geometryMaximumVisibleCount: Number(capacity?.geometryMaximumVisibleCount),
      nextLargerWindowComplete: capacity?.nextLargerWindowComplete ?? null,
      capacityLimitReason: capacity?.limitReason ?? null,
      capacityLimitSource: capacity?.limitSource ?? null,
      windowMaximal: capacity?.maximal === true,
      guideByLabelId: Object.fromEntries(placements.map((placement) => [placement.id, Boolean(placement.guide)])),
      guides,
      routedGuideIds,
      expectedRoutedGuideIds,
      orphanRoutedGuideIds,
      duplicateRoutedGuideIds,
      missingRoutedGuideIds,
      nativeAndRoutedGuideIds: [...nativeGuideIds].filter((id) => routedGuideIdSet.has(id)),
      guideCrossingLabelCount,
      unanchoredGuideCount,
      unexpectedMovedLabelIds,
      missingRenderedLabelIds,
      labelArtifactCount,
      fontMismatchCount,
      horizontalDomLabelCount: horizontalLabels.length,
      renderedLabels,
      overlaps: layout ? overlaps : horizontalOverlaps,
    };
  }, metadata);
  const expectedCount = record.expectedLabelOracle
    ? expectedVisibleFiniteLabelCount(record.expectedLabelOracle)
    : null;
  const { expectedLabelOracle, ...evidenceRecord } = record;
  return { ...evidenceRecord, expectedVisibleFiniteLabelCount: expectedCount };
}

async function collectChartWindows(page, locator, metadata) {
  const initialOption = await serializedOption(locator);
  const summary = optionSummary(initialOption);
  const navigator = summary.navigator;
  const startValue = Number(initialOption?.__dashboardCartesianLabelLayout?.window?.startValue ?? navigator?.startValue ?? 0);
  const endValue = Number(initialOption?.__dashboardCartesianLabelLayout?.window?.endValue
    ?? navigator?.endValue
    ?? Math.max(0, summary.sourceCategoryCount - 1));
  const visibleCount = Math.max(1, endValue - startValue + 1);
  if (!navigator || visibleCount >= summary.sourceCategoryCount) {
    return [await collectRenderedRecord(locator, { ...metadata, windowPosition: 'initial' })];
  }
  const maximumStart = Math.max(0, summary.sourceCategoryCount - visibleCount);
  const windows = [
    { windowPosition: 'initial', startValue: 0 },
    { windowPosition: 'middle', startValue: Math.floor(maximumStart / 2) },
    { windowPosition: 'tail', startValue: maximumStart },
  ];
  const records = [];
  for (const windowValue of windows) {
    const targetEnd = windowValue.startValue + visibleCount - 1;
    await moveToWindow(page, locator, windowValue.startValue, targetEnd);
    records.push(await collectRenderedRecord(locator, {
      ...metadata,
      windowPosition: windowValue.windowPosition,
    }));
  }
  return records;
}

async function waitForDashboardCharts(page) {
  await page.waitForFunction((requiredCounts) => {
    const counts = [...document.querySelectorAll('[data-component-id] [data-runtime-chart-option]')].map((root) => {
      try {
        const option = JSON.parse(root.getAttribute('data-runtime-chart-option') || '{}');
        const axes = [option?.xAxis, option?.yAxis].flatMap((axis) => Array.isArray(axis) ? axis : axis ? [axis] : []);
        const categoryAxis = axes.find((axis) => axis?.type === 'category' || Array.isArray(axis?.data));
        return Array.isArray(categoryAxis?.data) ? categoryAxis.data.length : 0;
      } catch {
        return 0;
      }
    });
    return requiredCounts.every((count) => counts.includes(count));
  }, REQUIRED_CATEGORY_COUNTS, { timeout: 60_000 });
}

async function dashboardTargets(page, descriptors) {
  const targets = [];
  for (const descriptor of descriptors) {
    const locator = page.locator(`[data-component-id="${descriptor.componentId}"] [data-runtime-chart-option]`).first();
    if (await locator.count() === 0) continue;
    const summary = optionSummary(await serializedOption(locator));
    if (REQUIRED_CATEGORY_COUNTS.includes(summary.sourceCategoryCount)) {
      targets.push({ ...descriptor, sourceCategoryCount: summary.sourceCategoryCount, locator });
    }
  }
  for (const count of REQUIRED_CATEGORY_COUNTS) {
    assert.ok(targets.some((target) => target.sourceCategoryCount === count), `dashboard missing ${count}-category chart`);
  }
  return targets.sort((left, right) => left.sourceCategoryCount - right.sourceCategoryCount);
}

async function collectDashboardSurface(page, role, url, descriptors) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForDashboardCharts(page);
  const targets = await dashboardTargets(page, descriptors);
  const records = [];
  for (const target of targets) {
    records.push(...await collectChartWindows(page, target.locator, {
      surfaceRole: role,
      componentId: target.componentId,
      analysisTableId: target.analysisTableId || null,
      analysisStepId: target.analysisStepId || null,
    }));
  }
  await page.screenshot({ path: screenshotPaths[role], fullPage: true });
  return { records, targets: targets.map(({ locator, ...target }) => target) };
}

async function selectAnalysisStep(page, target) {
  let step = target.analysisStepId
    ? page.locator(`[data-step-type="chart"][data-step-id="${target.analysisStepId}"]`).first()
    : null;
  if (!step || await step.count() === 0) {
    const candidates = page.locator('[data-step-type="chart"]');
    const count = await candidates.count();
    step = null;
    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      const type = String(await candidate.getAttribute('data-chart-type') || '');
      const title = String(await candidate.getAttribute('data-chart-title') || '');
      if ((!target.chartType || target.chartType === type) && (!target.chartTitle || target.chartTitle === title)) {
        step = candidate;
        break;
      }
    }
  }
  assert.ok(step && await step.count() > 0, `analysis step missing for ${target.componentId}`);
  const stepIndex = Number(await step.getAttribute('data-step-index'));
  const stepId = String(await step.getAttribute('data-step-id') || target.analysisStepId || '');
  await step.click();
  await page.waitForFunction(({ expectedStepIndex, expectedCategoryCount }) => {
    const active = document.querySelector(`[data-step-type="chart"][data-step-index="${expectedStepIndex}"]`);
    if (!active?.classList.contains('pipeline-step-active')) return false;
    const root = document.querySelector('[data-runtime-chart-option]');
    if (!root) return false;
    try {
      const option = JSON.parse(root.getAttribute('data-runtime-chart-option') || '{}');
      const axes = [option?.xAxis, option?.yAxis].flatMap((axis) => Array.isArray(axis) ? axis : axis ? [axis] : []);
      const categoryAxis = axes.find((axis) => axis?.type === 'category' || Array.isArray(axis?.data));
      return Array.isArray(categoryAxis?.data) && categoryAxis.data.length === expectedCategoryCount;
    } catch {
      return false;
    }
  }, { expectedStepIndex: stepIndex, expectedCategoryCount: target.sourceCategoryCount }, { timeout: 60_000 });
  return { stepId, stepIndex };
}

async function collectAnalysisSurface(page, dashboardTargetsValue) {
  const records = [];
  const groups = Map.groupBy(dashboardTargetsValue, (target) => target.analysisTableId);
  for (const [analysisTableId, targets] of groups) {
    assert.ok(analysisTableId, 'analysisTableId is required for three-surface evidence');
    await page.goto(`${adminBase}/analysis/tables/${analysisTableId}/editor`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await page.waitForSelector('[data-step-type="chart"]', { timeout: 60_000 });
    for (const target of targets.sort((left, right) => left.sourceCategoryCount - right.sourceCategoryCount)) {
      const selected = await selectAnalysisStep(page, target);
      const locator = page.locator('[data-runtime-chart-option]').first();
      records.push(...await collectChartWindows(page, locator, {
        surfaceRole: 'analysis-editor',
        componentId: target.componentId,
        analysisTableId,
        analysisStepId: selected.stepId,
        analysisStepIndex: selected.stepIndex,
      }));
    }
  }
  await page.screenshot({ path: screenshotPaths['analysis-editor'], fullPage: true });
  return records;
}

function addSurfaceDiagnostics(records, role, diagnostics) {
  const consoleErrors = diagnostics.consoleErrors.filter((item) => item.surfaceRole === role);
  const pageErrors = diagnostics.pageErrors.filter((item) => item.surfaceRole === role);
  const http429Count = diagnostics.http429s.filter((item) => item.surfaceRole === role).length;
  return records.map((record) => ({ ...record, consoleErrors, pageErrors, http429Count }));
}

async function runBrowserQa() {
  mkdirSync(artifactDir, { recursive: true });
  const diagnostics = { currentSurfaceRole: 'setup', consoleErrors: [], pageErrors: [], http429s: [] };
  let browser;
  let context;
  let evidence = {
    ok: false,
    generatedAt: new Date().toISOString(),
    dashboardId,
    records: [],
    consoleErrors: [],
    pageErrors: [],
    http429Count: 0,
    http429s: [],
    collisionFixtures: [],
    screenshots: screenshotPaths,
  };
  try {
    const auth = process.env.QA_AUTH_TOKEN
      ? { token: process.env.QA_AUTH_TOKEN, status: null }
      : await login();
    const expected = await fetchDashboardDescriptors(auth.token);
    browser = await launchBrowser();
    context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    await context.addInitScript((token) => localStorage.setItem('accessToken', token), auth.token);
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') diagnostics.consoleErrors.push({ surfaceRole: diagnostics.currentSurfaceRole, message: message.text() });
    });
    page.on('pageerror', (error) => diagnostics.pageErrors.push({
      surfaceRole: diagnostics.currentSurfaceRole,
      message: error.stack || error.message,
    }));
    page.on('response', (response) => {
      if (response.status() === 429) diagnostics.http429s.push({
        surfaceRole: diagnostics.currentSurfaceRole,
        url: response.url(),
      });
    });

    diagnostics.currentSurfaceRole = 'dashboard-editor';
    const dashboard = await collectDashboardSurface(
      page,
      'dashboard-editor',
      `${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`,
      expected.descriptors,
    );
    evidence.records.push(...addSurfaceDiagnostics(dashboard.records, 'dashboard-editor', diagnostics));

    diagnostics.currentSurfaceRole = 'analysis-editor';
    const analysisRecords = await collectAnalysisSurface(page, dashboard.targets);
    evidence.records.push(...addSurfaceDiagnostics(analysisRecords, 'analysis-editor', diagnostics));

    diagnostics.currentSurfaceRole = 'portal-dashboard';
    const portal = await collectDashboardSurface(
      page,
      'portal-dashboard',
      `${portalBase}/dashboards/${dashboardId}`,
      expected.descriptors,
    );
    evidence.records.push(...addSurfaceDiagnostics(portal.records, 'portal-dashboard', diagnostics));

    evidence = {
      ...evidence,
      generatedAt: new Date().toISOString(),
      commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
      expected: { descriptors: expected.descriptors, requiredCategoryCounts: REQUIRED_CATEGORY_COUNTS },
      consoleErrors: diagnostics.consoleErrors,
      pageErrors: diagnostics.pageErrors,
      http429Count: diagnostics.http429s.length,
      http429s: diagnostics.http429s,
      collisionFixtures: loadCollisionFixtureEvidence(),
    };
    const failures = validateThreeSurfaceLabelEvidence(evidence);
    evidence.failures = failures;
    evidence.ok = failures.length === 0;
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
    assert.deepEqual(failures, [], `three-surface label QA failed:\n${failures.join('\n')}`);
    console.log(JSON.stringify({
      ok: true,
      evidencePath,
      screenshots: screenshotPaths,
      recordCount: evidence.records.length,
      http429Count: evidence.http429Count,
    }, null, 2));
  } catch (error) {
    evidence.error = error?.stack || error?.message || String(error);
    evidence.consoleErrors = diagnostics.consoleErrors;
    evidence.pageErrors = diagnostics.pageErrors;
    evidence.http429Count = diagnostics.http429s.length;
    evidence.http429s = diagnostics.http429s;
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
    throw error;
  } finally {
    await context?.close();
    await browser?.close();
  }
}

const isMain = Boolean(process.argv[1])
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) await runBrowserQa();
