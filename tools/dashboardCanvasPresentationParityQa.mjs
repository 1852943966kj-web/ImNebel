import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import {
  buildExpectedChartSource,
  compareDashboardSurfaceParity,
} from './dashboardCanvasPresentationParity.mjs';
import { buildDashboardThreeChainDensityEvidence } from './dashboardThreeChainDensity.mjs';
import { projectCartesianLabelLayoutEvidence } from './chartGeometryLabelEvidence.mjs';

const outdir = resolve('artifacts/chart-runtime-consistency');
mkdirSync(outdir, { recursive: true });
const evidencePath = resolve(outdir, 'dashboard-canvas-presentation-parity-qa.json');
const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';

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

function unwrapApiData(json) {
  return json?.data ?? json;
}

function componentId(component) {
  return String(component?.id || component?.componentId || component?.componentCode || '').trim();
}

function firstText(...values) {
  return values.map((value) => String(value ?? '').trim()).find(Boolean) || '';
}

function objectValue(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function chartComponentDescriptor(component) {
  const viewConfig = component?.viewConfig || {};
  const sourceRef = viewConfig?.sourceRef || {};
  const chartSpec = viewConfig?.chartSpecSnapshot || viewConfig?.chartSpec || {};
  const dataSource = chartSpec?.dataSource || {};
  const canonicalBarOverrides = objectValue(
    objectValue(objectValue(viewConfig?.dashboardOverrides)?.visual)?.bar,
  );
  const legacyBarOverrides = objectValue(objectValue(viewConfig?.dashboardVisualOverrides)?.bar);
  const dashboardBarOverrides = canonicalBarOverrides || legacyBarOverrides;
  return {
    id: componentId(component),
    analysisTableId: firstText(
      viewConfig?.analysisTableId,
      sourceRef?.analysisTableId,
      dataSource?.analysisTableId,
    ),
    analysisStepId: firstText(
      viewConfig?.analysisStepId,
      sourceRef?.analysisStepId,
      sourceRef?.chartAssetId,
    ),
    chartType: firstText(chartSpec?.chartType, viewConfig?.chartType),
    chartTitle: firstText(chartSpec?.title, viewConfig?.title),
    chartSpec,
    dashboardBarOverrides,
    dashboardBarOverrideSource: canonicalBarOverrides
      ? 'dashboardOverrides.visual.bar'
      : legacyBarOverrides
        ? 'dashboardVisualOverrides.bar'
        : null,
  };
}

async function fetchExpectedComponents(token) {
  const { response, json } = await requestJson(`${apiBase}/api/admin/dashboards/${dashboardId}/config`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`dashboard config failed: ${response.status} ${JSON.stringify(json)}`);
  const config = unwrapApiData(json);
  const components = Array.isArray(config?.components) ? config.components : [];
  const currentPageId = String(config?.currentPageId || config?.pages?.[0]?.id || '').trim();
  const visible = components.filter((component) => {
    const pageId = String(component?.pageId || currentPageId).trim();
    return componentId(component) && component?.attr?.isShow !== false && (!currentPageId || pageId === currentPageId);
  });
  const componentIds = visible.map(componentId);
  const chartIds = visible
    .filter((component) => component?.innerType === 'chart')
    .map(componentId);
  const chartComponents = visible
    .filter((component) => component?.innerType === 'chart')
    .map(chartComponentDescriptor);
  assert.ok(componentIds.length > 0, '当前页面必须至少包含一个可见组件');
  assert.ok(chartIds.length > 0, '当前页面必须至少包含一个可见图表');
  return { componentIds, chartIds, chartComponents, currentPageId };
}

function seriesDatumValue(datum) {
  if (datum && typeof datum === 'object' && !Array.isArray(datum)
    && Object.prototype.hasOwnProperty.call(datum, 'value')) {
    return datum.value;
  }
  return datum;
}

function normalizedSeriesData(series) {
  return (Array.isArray(series) ? series : []).map((item) => (
    Array.isArray(item?.data) ? item.data.map(seriesDatumValue) : []
  ));
}

async function fetchExpectedChartSources(token, expected) {
  const { response, json } = await requestJson(`${apiBase}/api/admin/dashboards/${dashboardId}/preview`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filters: {},
      interactionFilters: {},
      drillStates: {},
      componentIds: expected.chartIds,
      refreshReason: 'initialLoad',
    }),
  });
  if (!response.ok) throw new Error(`dashboard preview baseline failed: ${response.status} ${JSON.stringify(json)}`);
  const preview = unwrapApiData(json);
  const components = Array.isArray(preview?.components) ? preview.components : [];
  return Object.fromEntries(expected.chartIds.map((id) => {
    const component = components.find((item) => componentId(item) === id);
    assert.ok(component, `原始后端结果缺少图表 ${id}`);
    const series = Array.isArray(component.series) ? component.series : [];
    const descriptor = expected.chartComponents.find((item) => item.id === id);
    return [id, buildExpectedChartSource({
      categories: component.categories,
      sourceSeries: series,
      chartSpec: descriptor?.chartSpec,
    })];
  }));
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

function axisList(axis) {
  return Array.isArray(axis) ? axis : axis ? [axis] : [];
}

function structuralOptionSignature(chartType, categories, seriesNames, seriesIds, seriesTypes, seriesLengths) {
  return JSON.stringify({ chartType, categories, seriesNames, seriesIds, seriesTypes, seriesLengths });
}

function optionSignature(option, renderedSignature = '', runtimeChartType = '') {
  const series = Array.isArray(option.series) ? option.series : option.series ? [option.series] : [];
  const axes = [...axisList(option.xAxis), ...axisList(option.yAxis)];
  const categoryAxis = axes.find((axis) => (
    axis?.type === 'category'
    || (Array.isArray(axis?.data) && axis.data.length > 0)
  ));
  const dataZoomItems = Array.isArray(option.dataZoom) ? option.dataZoom : option.dataZoom ? [option.dataZoom] : [];
  const dataZoom = dataZoomItems.find((item) => item?.id === 'dashboard-category-navigator')
    || dataZoomItems.find((item) => item?.type === 'slider')
    || null;
  const firstBarSeries = series.find((item) => item?.type === 'bar');
  const chartType = String(runtimeChartType || option.__dashboardChartType || series[0]?.type || '');
  const categories = Array.isArray(categoryAxis?.data) ? categoryAxis.data.map(String) : [];
  const seriesNames = series.map((item) => String(item?.name || ''));
  const seriesIds = series.map((item) => String(item?.id || ''));
  const seriesTypes = series.map((item) => String(item?.type || ''));
  const seriesLengths = series.map((item) => Array.isArray(item?.data) ? item.data.length : 0);
  const seriesData = normalizedSeriesData(series);
  const firstGaugeSeries = series.find((item) => item?.type === 'gauge');
  const labelLayoutEvidence = projectCartesianLabelLayoutEvidence(option);
  return {
    signature: firstText(renderedSignature, option.__dashboardGeometrySignature)
      || structuralOptionSignature(chartType, categories, seriesNames, seriesIds, seriesTypes, seriesLengths),
    chartType,
    categories,
    seriesNames,
    seriesIds,
    seriesTypes,
    seriesLengths,
    seriesData,
    gaugeProjection: firstGaugeSeries?.__dashboardGaugeProjection ?? null,
    categoryWindow: dataZoom ? {
      present: true,
      startValue: dataZoom.startValue ?? null,
      endValue: dataZoom.endValue ?? null,
      orient: dataZoom.orient ?? null,
      handleSize: dataZoom.handleSize ?? null,
    } : null,
    axisLabelRotation: Number(categoryAxis?.axisLabel?.rotate || 0),
    barGap: firstBarSeries?.barGap ?? null,
    barCategoryGap: firstBarSeries?.barCategoryGap ?? null,
    ...(labelLayoutEvidence || {}),
  };
}

async function collectSurface(page, surface, expected) {
  await page.goto(surface.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction((componentIds) => componentIds.every((id) => (
    [...document.querySelectorAll('[data-component-id]')]
      .some((element) => element.getAttribute('data-component-id') === id
        && (element.hasAttribute('data-dashboard-logical-frame')
          || element.querySelector('[data-dashboard-logical-frame]')))
  )), expected.componentIds, { timeout: 60_000 });
  await page.waitForFunction((chartIds) => chartIds.every((id) => (
    [...document.querySelectorAll('[data-component-id]')]
      .some((element) => element.getAttribute('data-component-id') === id
        && element.querySelector('[data-runtime-chart-option]'))
  )), expected.chartIds, { timeout: 60_000 });
  await page.waitForFunction((chartIds) => chartIds.every((id) => {
    const host = [...document.querySelectorAll('[data-component-id]')]
      .find((element) => element.getAttribute('data-component-id') === id);
    const chart = host?.querySelector('[data-runtime-chart-option]');
    if (!chart || chart.getAttribute('data-chart-type') !== 'horizontalBar') return true;
    try {
      const geometry = JSON.parse(chart.getAttribute('data-geometry-signature') || 'null');
      return geometry?.phase === 'final';
    } catch {
      return false;
    }
  }), expected.chartIds, { timeout: 60_000 });

  return page.evaluate(({ surfaceName, expectedIds }) => {
    const expectedSet = new Set(expectedIds);
    return [...document.querySelectorAll('[data-component-id]')]
      .filter((host) => expectedSet.has(host.getAttribute('data-component-id') || ''))
      .map((host) => {
        const logicalFrameHost = host.hasAttribute('data-dashboard-logical-frame')
          ? host
          : host.querySelector('[data-dashboard-logical-frame]');
        const chart = host.querySelector('[data-runtime-chart-option]');
        const rect = host.getBoundingClientRect();
        return {
          surface: surfaceName,
          componentId: host.getAttribute('data-component-id') || '',
          layoutMode: host.closest('[data-dashboard-canvas-presentation]')?.getAttribute('data-layout-mode') || 'canvas',
          logicalFrame: parse(logicalFrameHost, 'data-dashboard-logical-frame'),
          screenRect: {
            x: Number(rect.x.toFixed(2)),
            y: Number(rect.y.toFixed(2)),
            width: Number(rect.width.toFixed(2)),
            height: Number(rect.height.toFixed(2)),
          },
          option: chart ? parse(chart, 'data-runtime-chart-option') : null,
          renderedSignature: chart?.getAttribute('data-geometry-signature') || '',
          runtimeChartType: chart?.getAttribute('data-chart-type') || '',
        };
      });

    function parse(element, attribute) {
      try {
        return JSON.parse(element.getAttribute(attribute) || 'null');
      } catch {
        return null;
      }
    }
  }, { surfaceName: surface.name, expectedIds: expected.componentIds });
}

function categoryCountFromOption(option) {
  const axes = [...axisList(option?.xAxis), ...axisList(option?.yAxis)];
  const categoryAxis = axes.find((axis) => (
    axis?.type === 'category'
    || (Array.isArray(axis?.data) && axis.data.length > 0)
  ));
  return Array.isArray(categoryAxis?.data) ? categoryAxis.data.length : 0;
}

async function collectAnalysisChartSignatures(page, chartComponents, expectedChartSources) {
  const targets = chartComponents
    .map((component) => ({
      ...component,
      expectedCategoryCount: expectedChartSources[component.id]?.categories?.length || 0,
    }))
    .filter((component) => component.analysisTableId && component.expectedCategoryCount > 0);
  const targetsByTable = Map.groupBy(targets, (component) => component.analysisTableId);
  const records = [];

  for (const [analysisTableId, tableTargets] of targetsByTable) {
    await page.goto(`${adminBase}/analysis/tables/${analysisTableId}/editor`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await page.waitForSelector('[data-step-type="chart"]', { timeout: 60_000 });

    for (const target of tableTargets) {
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
          if ((!target.chartType || target.chartType === type)
            && (!target.chartTitle || target.chartTitle === title)) {
            step = candidate;
            break;
          }
        }
      }
      assert.ok(step && await step.count() > 0, `分析表 ${analysisTableId} 缺少来源步骤 ${target.analysisStepId || target.id}`);
      const stepIndex = Number(await step.getAttribute('data-step-index'));
      const stepId = String(await step.getAttribute('data-step-id') || '');
      await step.click();
      await page.waitForFunction(({ expectedStepIndex, expectedCategoryCount }) => {
        const active = document.querySelector(`[data-step-type="chart"][data-step-index="${expectedStepIndex}"]`);
        if (!active?.classList.contains('pipeline-step-active')) return false;
        const chart = document.querySelector('[data-runtime-chart-option]');
        if (!chart) return false;
        try {
          const option = JSON.parse(chart.getAttribute('data-runtime-chart-option') || 'null');
          const axes = [option?.xAxis, option?.yAxis].flatMap((axis) => Array.isArray(axis) ? axis : axis ? [axis] : []);
          const categoryAxis = axes.find((axis) => axis?.type === 'category' || (Array.isArray(axis?.data) && axis.data.length > 0));
          if (!Array.isArray(categoryAxis?.data) || categoryAxis.data.length !== expectedCategoryCount) return false;
          if (chart.getAttribute('data-chart-type') !== 'horizontalBar') return true;
          const geometry = JSON.parse(chart.getAttribute('data-geometry-signature') || 'null');
          return geometry?.phase === 'final';
        } catch {
          return false;
        }
      }, {
        expectedStepIndex: stepIndex,
        expectedCategoryCount: target.expectedCategoryCount,
      }, { timeout: 60_000 });

      const chartEvidence = await page.locator('[data-runtime-chart-option]').first().evaluate((chart) => ({
        option: JSON.parse(chart.getAttribute('data-runtime-chart-option') || 'null'),
        renderedSignature: chart.getAttribute('data-geometry-signature') || '',
        runtimeChartType: chart.getAttribute('data-chart-type') || '',
      }));
      assert.equal(
        categoryCountFromOption(chartEvidence.option),
        target.expectedCategoryCount,
        `分析表 ${analysisTableId} 来源步骤 ${stepId} 类目不完整`,
      );
      records.push({
        analysisTableId,
        analysisStepId: stepId,
        stepIndex,
        componentId: target.id,
        chart: optionSignature(
          chartEvidence.option,
          chartEvidence.renderedSignature,
          chartEvidence.runtimeChartType,
        ),
      });
    }
  }

  return records;
}

const token = process.env.QA_AUTH_TOKEN || await login();
const expected = await fetchExpectedComponents(token);
const expectedChartSources = await fetchExpectedChartSources(token, expected);
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
const page = await context.newPage();
const surfaces = [
  { name: 'editor', url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/editor` },
  { name: 'admin-preview', url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/preview` },
  { name: 'portal', url: `${portalBase}/dashboards/${dashboardId}` },
];
const collected = {};
let activeSurface = null;

try {
  for (const surface of surfaces) {
    activeSurface = surface;
    const records = await collectSurface(page, surface, expected);
    collected[surface.name] = records.map((record) => ({
      componentId: record.componentId,
      layoutMode: record.layoutMode,
      logicalFrame: record.logicalFrame,
      screenRect: record.screenRect,
      chart: record.option
        ? optionSignature(record.option, record.renderedSignature, record.runtimeChartType)
        : null,
    }));
  }
  const { comparisons, failures } = compareDashboardSurfaceParity(collected, {
    expectedChartIds: expected.chartIds,
    expectedChartSources,
  });
  assert.equal(comparisons.length, expected.componentIds.length, '必须比较当前页面的全部可见组件');
  assert.deepEqual(failures, [], JSON.stringify({ failures, comparisons }, null, 2));
  const analysisRecords = await collectAnalysisChartSignatures(
    page,
    expected.chartComponents,
    expectedChartSources,
  );
  const threeChainDensity = buildDashboardThreeChainDensityEvidence({
    dashboardRecords: collected.editor,
    portalRecords: collected.portal,
    analysisRecords,
    chartComponents: expected.chartComponents,
  });
  assert.deepEqual(
    threeChainDensity.failures,
    [],
    JSON.stringify({ failures: threeChainDensity.failures, records: threeChainDensity.records }, null, 2),
  );
  writeFileSync(evidencePath, JSON.stringify({
    ok: true,
    generatedAt: new Date().toISOString(),
    dashboardId,
    expected,
    expectedChartSources,
    surfaces: collected,
    analysisRecords,
    threeChainDensity,
    comparisons,
    failures,
  }, null, 2));
  console.log(JSON.stringify({
    ok: true,
    evidencePath,
    surfaceCount: surfaces.length,
    componentCount: comparisons.length,
    chartCount: expected.chartIds.length,
    threeChainDensityRecordCount: threeChainDensity.records.length,
  }, null, 2));
} catch (error) {
  const pageDiagnostic = await page.evaluate(() => ({
    url: window.location.href,
    title: document.title,
    bodyText: (document.body?.innerText || '').slice(0, 1_000),
    componentIds: [...document.querySelectorAll('[data-component-id]')]
      .map((element) => element.getAttribute('data-component-id'))
      .filter(Boolean),
    logicalFrameIds: [...document.querySelectorAll('[data-component-id]')]
      .filter((element) => element.hasAttribute('data-dashboard-logical-frame')
        || element.querySelector('[data-dashboard-logical-frame]'))
      .map((element) => element.getAttribute('data-component-id'))
      .filter(Boolean),
    chartIds: [...document.querySelectorAll('[data-component-id]')]
      .filter((element) => element.querySelector('[data-runtime-chart-option]'))
      .map((element) => element.getAttribute('data-component-id'))
      .filter(Boolean),
    storageKeys: Object.keys(localStorage),
  })).catch((diagnosticError) => ({ diagnosticError: diagnosticError?.message || String(diagnosticError) }));
  writeFileSync(evidencePath, JSON.stringify({
    ok: false,
    generatedAt: new Date().toISOString(),
    dashboardId,
    expected,
    surfaces: collected,
    activeSurface,
    pageDiagnostic,
    error: error?.message || String(error),
  }, null, 2));
  throw error;
} finally {
  await context.close();
  await browser.close();
}
