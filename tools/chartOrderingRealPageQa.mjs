import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const analysisTableId = process.env.QA_ANALYSIS_TABLE_ID || process.env.ANALYSIS_TABLE_ID || '3';
const analysisChartTitle = process.env.QA_ANALYSIS_CHART_TITLE || '主产品销售额';
const analysisTargetDashboardComponentId = process.env.QA_ANALYSIS_DASHBOARD_COMPONENT_ID || 'comp_1783911592225_cp459ks';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'three-surface-ordering-real-page-qa.json');

const screenshotPaths = {
  analysisEditor: resolve(artifactDir, 'three-surface-ordering-analysis-editor.png'),
  dashboardPreview: resolve(artifactDir, 'three-surface-ordering-dashboard-preview.png'),
  portalPublished: resolve(artifactDir, 'three-surface-ordering-portal-published.png'),
};

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  const json = text ? JSON.parse(text) : {};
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
  return token;
}

async function resetAnalysisCache(token) {
  const { response } = await requestJson(`${apiBase}/api/admin/analysis-tables/cache/metrics/reset`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw new Error(`analysis cache reset failed: ${response.status}`);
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

async function installToken(page, baseUrl, token) {
  void baseUrl;
  await page.addInitScript((value) => {
    window.localStorage.setItem('accessToken', value);
  }, token);
}

function attachPageDiagnostics(page, label) {
  const diagnostics = {
    label,
    consoleErrors: [],
    apiErrors: [],
    pageErrors: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push(error.message);
  });
  page.on('response', (response) => {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    if (!/\/api\//.test(url)) return;
    diagnostics.apiErrors.push({ status, url: sanitizeUrl(url) });
  });
  return diagnostics;
}

function sanitizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.search = parsed.search
      ? parsed.search.replace(/(token|accessToken|authorization)=[^&]+/gi, '$1=***')
      : '';
    return parsed.toString();
  } catch {
    return String(url || '').replace(/(token|accessToken|authorization)=([^&\s]+)/gi, '$1=***');
  }
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(500);
}

async function openDashboardPage(browser, baseUrl, path, token, label, screenshotPath) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const diagnostics = attachPageDiagnostics(page, label);
  await installToken(page, baseUrl, token);
  await page.goto(`${baseUrl}${path}`, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.waitForSelector('[data-runtime-chart-option]', { timeout: 60_000 });
  await settle(page);
  const charts = await page.evaluate(collectRuntimeChartsFromPage);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  return {
    page,
    evidence: {
      url: `${baseUrl}${path}`,
      screenshot: screenshotPath,
      optionCount: charts.length,
      charts,
      ...diagnostics,
    },
  };
}

async function openAnalysisEditor(browser, token) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const diagnostics = attachPageDiagnostics(page, 'analysisEditor');
  const path = `/analysis/tables/${analysisTableId}/editor`;
  await installToken(page, adminBase, token);
  await page.goto(`${adminBase}${path}`, { waitUntil: 'networkidle', timeout: 60_000 });
  await settle(page);
  const optionCountBeforeSelect = await page.locator('[data-runtime-chart-option]').count();
  const chartStep = page.locator('.pipeline-step').filter({ hasText: `图表${analysisChartTitle}` }).first();
  await chartStep.waitFor({ state: 'visible', timeout: 60_000 });
  await chartStep.scrollIntoViewIfNeeded();
  await chartStep.click();
  await page.waitForSelector('[data-runtime-chart-option]', { timeout: 60_000 });
  await page.waitForFunction((title) => {
    return Array.from(document.querySelectorAll('[data-runtime-chart-option]')).some((node) => {
      const text = node.querySelector('.runtime-chart-title')?.textContent || '';
      return text.includes(title);
    });
  }, analysisChartTitle, { timeout: 60_000 });
  await settle(page);
  const charts = await page.evaluate(collectRuntimeChartsFromPage);
  await page.screenshot({ path: screenshotPaths.analysisEditor, fullPage: true });
  const target = charts.find((chart) => chart.title === analysisChartTitle)
    ?? charts.find((chart) => chart.title.includes(analysisChartTitle))
    ?? charts[0];
  return {
    page,
    evidence: {
      url: `${adminBase}${path}`,
      screenshot: screenshotPaths.analysisEditor,
      optionCountBeforeSelect,
      optionCount: charts.length,
      selectedChartTitle: analysisChartTitle,
      target,
      charts,
      ...diagnostics,
    },
  };
}

function collectRuntimeChartsFromPage() {
  const normalizeDatum = (datum) => {
    if (datum && typeof datum === 'object' && !Array.isArray(datum)) return datum.value ?? null;
    if (datum === undefined) return null;
    return datum;
  };
  const axisData = (axis) => {
    const source = Array.isArray(axis) ? axis[0] : axis;
    return Array.isArray(source?.data) ? source.data : [];
  };
  return Array.from(document.querySelectorAll('[data-runtime-chart-option]')).map((node) => {
    let option = {};
    try {
      option = JSON.parse(node.getAttribute('data-runtime-chart-option') || '{}');
    } catch {
      option = {};
    }
    const host = node.closest('[data-component-id]');
    const x = axisData(option.xAxis);
    const y = axisData(option.yAxis);
    const categories = x.length > 0 ? x : y;
    return {
      componentId: host?.getAttribute('data-component-id') || null,
      chartType: node.getAttribute('data-chart-type') || null,
      title: (node.querySelector('.runtime-chart-title')?.textContent || option.title?.text || '').trim(),
      categories,
      series: Array.isArray(option.series)
        ? option.series.map((series) => ({
            name: series?.name || '',
            data: Array.isArray(series?.data) ? series.data.map(normalizeDatum) : [],
          }))
        : [],
    };
  });
}

function chartKey(chart) {
  return chart?.componentId || chart?.title || '';
}

function compareCharts(label, left, right) {
  const categoriesEqual = JSON.stringify(left?.categories || []) === JSON.stringify(right?.categories || []);
  const seriesEqual = JSON.stringify(left?.series || []) === JSON.stringify(right?.series || []);
  const firstCategoryDiffIndex = firstDiffIndex(left?.categories || [], right?.categories || []);
  const firstSeriesDiff = firstSeriesDiffOf(left?.series || [], right?.series || []);
  return {
    label,
    left: {
      key: chartKey(left),
      title: left?.title || '',
      chartType: left?.chartType || '',
      categoryCount: (left?.categories || []).length,
      categoryHead: (left?.categories || []).slice(0, 8),
    },
    right: {
      key: chartKey(right),
      title: right?.title || '',
      chartType: right?.chartType || '',
      categoryCount: (right?.categories || []).length,
      categoryHead: (right?.categories || []).slice(0, 8),
    },
    categoriesEqual,
    seriesEqual,
    firstCategoryDiffIndex,
    firstSeriesDiff,
    orderComparable: Boolean(left && right),
    ok: Boolean(left && right && categoriesEqual && seriesEqual),
  };
}

function firstDiffIndex(left, right) {
  const limit = Math.max(left.length, right.length);
  for (let index = 0; index < limit; index += 1) {
    if (left[index] !== right[index]) return index;
  }
  return -1;
}

function firstSeriesDiffOf(left, right) {
  const limit = Math.max(left.length, right.length);
  for (let seriesIndex = 0; seriesIndex < limit; seriesIndex += 1) {
    const a = left[seriesIndex];
    const b = right[seriesIndex];
    if (!a || !b || a.name !== b.name) return { seriesIndex, leftName: a?.name, rightName: b?.name };
    const dataDiffIndex = firstDiffIndex(a.data || [], b.data || []);
    if (dataDiffIndex >= 0) {
      return {
        seriesIndex,
        seriesName: a.name,
        dataDiffIndex,
        leftValue: a.data?.[dataDiffIndex],
        rightValue: b.data?.[dataDiffIndex],
      };
    }
  }
  return null;
}

function collectDashboardPortalComparisons(dashboardCharts, portalCharts) {
  const portalByComponentId = new Map(
    portalCharts
      .filter((chart) => chart.componentId)
      .map((chart) => [chart.componentId, chart]),
  );
  return dashboardCharts
    .filter((chart) => chart.componentId)
    .map((dashboardChart) => compareCharts(
      `dashboardPreview:${dashboardChart.componentId} -> portalPublished:${dashboardChart.componentId}`,
      dashboardChart,
      portalByComponentId.get(dashboardChart.componentId),
    ));
}

function diagnosticsFailures(surface) {
  return [
    ...surface.consoleErrors.map((message) => `${surface.label} console error: ${message}`),
    ...surface.pageErrors.map((message) => `${surface.label} page error: ${message}`),
    ...surface.apiErrors.map((item) => `${surface.label} api ${item.status}: ${item.url}`),
  ];
}

async function main() {
  await mkdir(artifactDir, { recursive: true });
  const token = process.env.QA_AUTH_TOKEN || await login();
  await resetAnalysisCache(token);
  const browser = await launchBrowser();
  try {
    const analysis = await openAnalysisEditor(browser, token);
    const dashboard = await openDashboardPage(
      browser,
      adminBase,
      `/dashboard-center/dashboards/${dashboardId}/preview`,
      token,
      'dashboardPreview',
      screenshotPaths.dashboardPreview,
    );
    const portal = await openDashboardPage(
      browser,
      portalBase,
      `/dashboards/${dashboardId}`,
      token,
      'portalPublished',
      screenshotPaths.portalPublished,
    );

    const dashboardByComponentId = new Map(
      dashboard.evidence.charts
        .filter((chart) => chart.componentId)
        .map((chart) => [chart.componentId, chart]),
    );
    const portalByComponentId = new Map(
      portal.evidence.charts
        .filter((chart) => chart.componentId)
        .map((chart) => [chart.componentId, chart]),
    );
    const dashboardTarget = dashboardByComponentId.get(analysisTargetDashboardComponentId);
    const portalTarget = portalByComponentId.get(analysisTargetDashboardComponentId);
    const comparisons = {
      analysisTargetToDashboard: compareCharts(
        `analysisEditor:${analysisChartTitle} -> dashboardPreview:${analysisTargetDashboardComponentId}`,
        analysis.evidence.target,
        dashboardTarget,
      ),
      analysisTargetToPortal: compareCharts(
        `analysisEditor:${analysisChartTitle} -> portalPublished:${analysisTargetDashboardComponentId}`,
        analysis.evidence.target,
        portalTarget,
      ),
      dashboardPreviewToPortal: collectDashboardPortalComparisons(dashboard.evidence.charts, portal.evidence.charts),
    };

    const dashboardPortalComparable = comparisons.dashboardPreviewToPortal
      .filter((item) => item.orderComparable !== false);
    const dashboardPortalMissing = comparisons.dashboardPreviewToPortal
      .filter((item) => item.orderComparable === false)
      .map((item) => item.left.key || item.left.title)
      .filter(Boolean);
    const coverageFailures = [];
    if (!dashboardPortalComparable.some((item) => item.ok && Number(item.left.categoryCount) >= 80)) {
      coverageFailures.push('dashboardPreview -> portalPublished must include at least one comparable large-category chart');
    }
    const comparisonFailures = [
      comparisons.analysisTargetToDashboard,
      comparisons.analysisTargetToPortal,
      ...dashboardPortalComparable,
    ].filter((item) => !item.ok);
    const runtimeFailures = [
      ...diagnosticsFailures(analysis.evidence),
      ...diagnosticsFailures(dashboard.evidence),
      ...diagnosticsFailures(portal.evidence),
    ];
    const failures = [
      ...comparisonFailures.map((item) => `${item.label} categories/series mismatch`),
      ...coverageFailures,
      ...runtimeFailures,
    ];
    const evidence = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      ok: failures.length === 0,
      inputs: {
        dashboardId,
        analysisTableId,
        analysisChartTitle,
        analysisTargetDashboardComponentId,
      },
      surfaces: {
        analysisEditor: analysis.evidence,
        dashboardPreview: dashboard.evidence,
        portalPublished: portal.evidence,
      },
      comparisons,
      comparisonScope: {
        dashboardPortalComparableCount: dashboardPortalComparable.length,
        dashboardPortalMissingComponentIds: dashboardPortalMissing,
      },
      failures,
    };
    await writeFile(evidencePath, JSON.stringify(evidence, null, 2), 'utf8');
    assert.deepEqual(failures, [], `real page ordering QA failed:\n${failures.join('\n')}`);
    console.log(JSON.stringify({
      ok: true,
      evidencePath,
      screenshots: screenshotPaths,
      dashboardPortalComparable: dashboardPortalComparable.length,
      dashboardPortalMissing: dashboardPortalMissing.length,
      analysisTargetCategoryCount: analysis.evidence.target?.categories?.length || 0,
    }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
