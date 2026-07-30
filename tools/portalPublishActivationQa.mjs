import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || '20';
const sortComponentId = process.env.QA_SORT_COMPONENT_ID || 'comp_1783911592225_cp459ks';
const username = process.env.QA_USERNAME || 'admin';
const password = process.env.QA_PASSWORD || 'admin123';
const maxDataRequestMs = Number(process.env.QA_MAX_DATA_REQUEST_MS || 15_000);
const maxCommitAfterResponseMs = Number(process.env.QA_MAX_COMMIT_AFTER_RESPONSE_MS || 1_000);
const maxActivationAfterDetectionMs = Number(process.env.QA_MAX_ACTIVATION_AFTER_DETECTION_MS || 17_000);
const artifactDir = resolve('artifacts/portal-filter-typography-consistency');
const evidencePath = resolve(artifactDir, 'phase-a-publish-activation.json');
mkdirSync(artifactDir, { recursive: true });

function unwrap(payload) {
  return payload?.data ?? payload;
}

async function apiJson(path, { method = 'GET', token, body, headers = {} } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${method} ${path} failed: ${response.status} ${text}`);
  return { data: unwrap(payload), headers: response.headers, status: response.status };
}

async function login() {
  const { data } = await apiJson('/api/common/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert.ok(data?.accessToken, 'login must return accessToken');
  return data.accessToken;
}

async function dashboardConfigRevision(token) {
  const { data } = await apiJson(`/api/admin/dashboards/${dashboardId}/revisions?sinceJournalRevision=0`, { token });
  assert.ok(data?.dashboardConfigRevision, 'dashboard revision endpoint must expose dashboardConfigRevision');
  return String(data.dashboardConfigRevision);
}

async function dashboardConfig(token) {
  const { data } = await apiJson(`/api/admin/dashboards/${dashboardId}/config`, { token });
  assert.ok(Array.isArray(data?.components), 'dashboard config must expose components');
  return data;
}

async function analysisDetail(token, analysisTableId) {
  const { data } = await apiJson(`/api/admin/analysis-tables/${analysisTableId}`, { token });
  assert.ok(data?.flowConfig, 'analysis detail must expose flowConfig');
  return data;
}

function analysisSavePayload(detail) {
  return {
    tableName: detail.tableName,
    description: detail.description ?? undefined,
    selectedTable: detail.selectedTable ?? undefined,
    flowConfig: detail.flowConfig,
    chartDefs: Array.isArray(detail.chartDefs) ? detail.chartDefs : undefined,
    tableRelations: Array.isArray(detail.tableRelations) ? detail.tableRelations : undefined,
  };
}

async function saveAnalysisDetail(token, detail) {
  const { data } = await apiJson(`/api/admin/analysis-tables/${detail.id}`, {
    method: 'PUT',
    token,
    body: analysisSavePayload(detail),
  });
  return data;
}

function resolveSortBinding(config) {
  const component = config.components.find((item) => String(item?.id || item?.componentCode || '') === sortComponentId);
  assert.ok(component, `sort target component ${sortComponentId} must exist`);
  const analysisTableId = String(component.viewConfig?.analysisTableId || '').trim();
  const analysisStepId = String(component.viewConfig?.analysisStepId || '').trim();
  assert.ok(analysisTableId && analysisStepId, 'sort target must be bound to an analysis chart');
  return { analysisTableId, analysisStepId, title: String(component.title || '') };
}

function withAnalysisSortDirection(detail, analysisStepId, direction) {
  const next = structuredClone(detail);
  const nodes = Array.isArray(next.flowConfig?.nodes) ? next.flowConfig.nodes : [];
  const chartNode = nodes.find((node) => String(node?.nodeId || '') === analysisStepId && node?.nodeType === 'chart');
  assert.ok(chartNode?.config, `analysis chart node ${analysisStepId} must exist`);
  const sortField = String(chartNode.config.sortField || '').trim();
  assert.ok(sortField, `analysis chart node ${analysisStepId} must define a primary sort field`);
  const previousDirection = String(chartNode.config.sortOrder || '').toLowerCase();
  chartNode.config.sortOrder = direction;
  return { detail: next, sortField, previousDirection };
}

async function portalRevision(token) {
  const { data, headers } = await apiJson(`/api/portal/dashboards/${dashboardId}/revisions`, { token });
  assert.ok(data?.publishRevision, 'Portal revision endpoint must expose publishRevision');
  return { ...data, etag: headers.get('etag') || '' };
}

async function publishCurrentConfig(token, onPublished) {
  const expectedConfigRevision = await dashboardConfigRevision(token);
  const { data: publishResult } = await apiJson(`/api/admin/dashboards/${dashboardId}/publish`, {
    method: 'POST',
    token,
    body: { expectedConfigRevision },
  });
  onPublished?.(String(publishResult?.publishRevision || ''));
  const revision = await portalRevision(token);
  return { expectedConfigRevision, publishResult, revision };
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

async function waitFor(predicate, timeoutMs, message) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function visibleSnapshot(page) {
  return page.evaluate(() => ({
    componentCount: document.querySelectorAll('[data-component-id]').length,
    chartCount: document.querySelectorAll('[data-runtime-chart-option]').length,
    title: document.querySelector('.dashboard-title')?.textContent?.trim() || '',
  }));
}

async function targetChartState(page) {
  return page.evaluate((componentId) => {
    const host = Array.from(document.querySelectorAll('[data-component-id]'))
      .find((node) => node.getAttribute('data-component-id') === componentId);
    const runtime = host?.querySelector('[data-runtime-chart-option]');
    if (!runtime) return null;
    let option = {};
    try {
      option = JSON.parse(runtime.getAttribute('data-runtime-chart-option') || '{}');
    } catch {
      return null;
    }
    const axisData = (axis) => {
      const source = Array.isArray(axis) ? axis[0] : axis;
      return Array.isArray(source?.data) ? source.data : [];
    };
    const x = axisData(option.xAxis);
    const y = axisData(option.yAxis);
    const categories = x.length > 0 ? x : y;
    const firstSeries = Array.isArray(option.series) ? option.series[0] : null;
    const values = Array.isArray(firstSeries?.data)
      ? firstSeries.data.map((item) => item && typeof item === 'object' ? item.value : item)
      : [];
    return { categories, values };
  }, sortComponentId);
}

async function visibleChartDataSummary(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-component-id]'))
    .map((host) => {
      const runtime = host.querySelector('[data-runtime-chart-option]');
      if (!runtime) return null;
      let option = {};
      try {
        option = JSON.parse(runtime.getAttribute('data-runtime-chart-option') || '{}');
      } catch {
        return null;
      }
      const axisData = (axis) => {
        const source = Array.isArray(axis) ? axis[0] : axis;
        return Array.isArray(source?.data) ? source.data : [];
      };
      const normalizeDatum = (item) => {
        if (item && typeof item === 'object' && !Array.isArray(item) && 'value' in item) return item.value;
        return item;
      };
      return {
        componentId: host.getAttribute('data-component-id') || '',
        xAxis: axisData(option.xAxis),
        yAxis: axisData(option.yAxis),
        series: Array.isArray(option.series)
          ? option.series.map((series) => ({
              name: String(series?.name || ''),
              data: Array.isArray(series?.data) ? series.data.map(normalizeDatum) : [],
            }))
          : [],
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.componentId.localeCompare(right.componentId)));
}

const token = process.env.QA_AUTH_TOKEN || await login();
const initialRevision = await portalRevision(token);
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
const page = await context.newPage();
const dataRequests = [];
const dataResponses = [];
const revisionRequests = [];
const revisionResponses = [];
let failureTargetRevision = '';
let injectedFailureCount = 0;
let revisionMismatchTarget = '';
let injectedRevisionMismatchCount = 0;
let injectedRevisionMismatchAt = 0;
let injectedRevisionMismatchCompletedAt = 0;

page.on('request', (request) => {
  if (new RegExp(`/api/portal/dashboards/${dashboardId}/revisions(?:\\?|$)`).test(request.url())) {
    revisionRequests.push({ at: Date.now(), etag: request.headers()['if-none-match'] || '' });
    return;
  }
  if (request.method() !== 'POST' || !new RegExp(`/api/portal/dashboards/${dashboardId}/data(?:\\?|$)`).test(request.url())) return;
  try {
    dataRequests.push({ at: Date.now(), body: JSON.parse(request.postData() || '{}') });
  } catch {
    dataRequests.push({ at: Date.now(), body: null });
  }
});
page.on('response', async (response) => {
  if (new RegExp(`/api/portal/dashboards/${dashboardId}/data(?:\\?|$)`).test(response.url())) {
    let publishRevision = '';
    try {
      publishRevision = String(JSON.parse(response.request().postData() || '{}')?.publishRevision || '');
    } catch {
      publishRevision = '';
    }
    dataResponses.push({ at: Date.now(), status: response.status(), publishRevision });
    return;
  }
  if (!new RegExp(`/api/portal/dashboards/${dashboardId}/revisions(?:\\?|$)`).test(response.url())) return;
  let publishRevision = '';
  try {
    publishRevision = String(unwrap(JSON.parse(await response.text()))?.publishRevision || '');
  } catch {
    publishRevision = '';
  }
  revisionResponses.push({ at: Date.now(), status: response.status(), etag: response.headers().etag || '', publishRevision });
});
await page.route(`**/api/portal/dashboards/${dashboardId}/data`, async (route) => {
  let requestedRevision = '';
  try {
    requestedRevision = String(JSON.parse(route.request().postData() || '{}')?.publishRevision || '');
  } catch {
    requestedRevision = '';
  }
  if (failureTargetRevision && requestedRevision === failureTargetRevision && injectedFailureCount === 0) {
    injectedFailureCount += 1;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ code: 503, message: 'injected first reload failure' }),
    });
    return;
  }
  if (revisionMismatchTarget && requestedRevision === revisionMismatchTarget && injectedRevisionMismatchCount === 0) {
    injectedRevisionMismatchCount += 1;
    injectedRevisionMismatchAt = Date.now();
    const response = await route.fetch();
    const envelope = await response.json();
    const data = envelope?.data ?? envelope;
    data.dataRevision = `injected-wrong-data-${Date.now()}`;
    data.permissionRevision = `injected-wrong-permission-${Date.now()}`;
    await route.fulfill({ response, json: envelope });
    injectedRevisionMismatchCompletedAt = Date.now();
    return;
  }
  await route.continue();
});

let originalAnalysis = null;
let analysisMutated = false;
let originalRepublished = false;
const evidence = {
  initialRevision,
  inputs: { dashboardId, sortComponentId },
  acceptanceContract: {
    revisionDetectionMs: 13_000,
    dataRequestMs: maxDataRequestMs,
    commitAfterResponseMs: maxCommitAfterResponseMs,
    activationAfterDetectionMs: maxActivationAfterDetectionMs,
    rationale: 'Revision polling, backend data execution, and post-response visible commit are measured separately so the runtime cannot hide frontend activation delay behind query variance.',
  },
  scenarios: [],
};

try {
  const config = await dashboardConfig(token);
  const sortBinding = resolveSortBinding(config);
  originalAnalysis = await analysisDetail(token, sortBinding.analysisTableId);
  const originalSort = withAnalysisSortDirection(originalAnalysis, sortBinding.analysisStepId, 'desc');
  const originalDirection = originalSort.previousDirection;
  assert.ok(['asc', 'desc'].includes(originalDirection), 'sort target must use asc or desc');
  const changedDirection = originalDirection === 'asc' ? 'desc' : 'asc';
  evidence.inputs = { ...evidence.inputs, ...sortBinding, originalDirection, changedDirection, sortField: originalSort.sortField };

  await page.goto(`${portalBase}/dashboards/${dashboardId}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('[data-component-id]').first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.locator('[data-runtime-chart-option]').first().waitFor({ state: 'visible', timeout: 60_000 });
  const initialVisible = await visibleSnapshot(page);
  const initialTarget = await waitFor(async () => {
    const state = await targetChartState(page);
    return state?.categories?.length ? state : null;
  }, 60_000, 'sort target chart did not render initial categories');
  assert.ok(initialVisible.componentCount > 0 && initialVisible.chartCount > 0, 'test dashboard must have visible components and charts');

  await page.evaluate(() => {
    const samples = [];
    window.__portalPublishSamples = samples;
    window.__portalPublishSampler = window.setInterval(() => {
      samples.push({
        at: Date.now(),
        componentCount: document.querySelectorAll('[data-component-id]').length,
        chartCount: document.querySelectorAll('[data-runtime-chart-option]').length,
      });
    }, 50);
  });

  const changedAnalysis = withAnalysisSortDirection(originalAnalysis, sortBinding.analysisStepId, changedDirection);
  await saveAnalysisDetail(token, changedAnalysis.detail);
  analysisMutated = true;
  const normalStartedAt = Date.now();
  const normalPublish = await publishCurrentConfig(token);
  assert.notEqual(normalPublish.revision.publishRevision, initialRevision.publishRevision, 'first publish must advance revision');
  const normalResponse = await waitFor(
    () => dataResponses.find((item) => item.publishRevision === normalPublish.revision.publishRevision && item.status >= 200 && item.status < 300),
    30_000,
    'open Portal did not activate the new publish',
  );
  const normalTarget = await waitFor(async () => {
    const state = await targetChartState(page);
    return state && JSON.stringify(state.categories) !== JSON.stringify(initialTarget.categories) ? state : null;
  }, 5_000, 'Portal data response completed but the target category order did not change');
  const normalRenderedAt = Date.now();
  const normalVisible = await visibleSnapshot(page);
  evidence.scenarios.push({
    name: 'changed-sort-publish',
    startedAt: normalStartedAt,
    completedAt: normalResponse.at,
    renderedAt: normalRenderedAt,
    publish: normalPublish,
    target: normalTarget,
    visible: normalVisible,
  });

  await saveAnalysisDetail(token, originalAnalysis);
  const failureStartedAt = Date.now();
  const failedPublish = await publishCurrentConfig(token, (revision) => { failureTargetRevision = revision; });
  failureTargetRevision = failedPublish.revision.publishRevision;
  assert.notEqual(failedPublish.revision.publishRevision, normalPublish.revision.publishRevision, 'second publish must advance revision');
  const injectedFailureResponse = await waitFor(
    () => dataResponses.find((item) => item.publishRevision === failureTargetRevision && item.status === 503),
    30_000,
    'Portal did not execute the injected failed reload',
  );
  const failedVisible = await visibleSnapshot(page);
  const failedTarget = await targetChartState(page);
  assert.deepEqual(failedVisible, normalVisible, 'failed N+1 staging must preserve the complete visible N snapshot');
  assert.deepEqual(failedTarget, normalTarget, 'failed N+1 staging must preserve N category order and values');
  const recoveredResponse = await waitFor(
    () => dataResponses.find((item) => item.publishRevision === failureTargetRevision && item.status >= 200 && item.status < 300),
    35_000,
    'Portal did not recover after the injected first reload failure',
  );
  const recoveredTarget = await waitFor(async () => {
    const state = await targetChartState(page);
    return state && JSON.stringify(state.categories) === JSON.stringify(initialTarget.categories) ? state : null;
  }, 5_000, 'Portal recovered data but did not restore the original category order');
  const recoveredRenderedAt = Date.now();
  const recoveredVisible = await visibleSnapshot(page);
  const recoveredChartSummary = await visibleChartDataSummary(page);
  originalRepublished = true;

  await saveAnalysisDetail(token, changedAnalysis.detail);
  originalRepublished = false;
  const mismatchStartedAt = Date.now();
  const mismatchPublish = await publishCurrentConfig(token, (revision) => { revisionMismatchTarget = revision; });
  revisionMismatchTarget = mismatchPublish.revision.publishRevision;
  assert.notEqual(mismatchPublish.revision.publishRevision, failedPublish.revision.publishRevision, 'third publish must advance revision');
  await waitFor(
    () => injectedRevisionMismatchCompletedAt,
    30_000,
    'Portal did not complete the injected revision-identity mismatch response',
  );
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  }));
  const mismatchVisible = await visibleSnapshot(page);
  const mismatchTarget = await targetChartState(page);
  const mismatchChartSummary = await visibleChartDataSummary(page);
  assert.deepEqual(mismatchVisible, recoveredVisible, 'wrong data/permission revision must preserve the complete committed snapshot');
  assert.deepEqual(mismatchTarget, recoveredTarget, 'wrong data/permission revision must not alter categories or values');
  assert.deepEqual(mismatchChartSummary, recoveredChartSummary, 'wrong revision identity must preserve every visible chart data series');
  const mismatchRecoveredResponse = await waitFor(
    () => dataResponses.filter((item) => (
      item.publishRevision === revisionMismatchTarget
      && item.status >= 200
      && item.status < 300
    )).find((item) => item.at > injectedRevisionMismatchCompletedAt + 100),
    35_000,
    'Portal did not retry after a wrong data/permission revision response',
  );
  const mismatchRecoveredTarget = await waitFor(async () => {
    const state = await targetChartState(page);
    return state && JSON.stringify(state.categories) === JSON.stringify(normalTarget.categories) ? state : null;
  }, 5_000, 'Portal did not activate the observably different candidate after revision mismatch recovery');
  const mismatchRecoveredAt = Date.now();
  const mismatchRecoveredVisible = await visibleSnapshot(page);
  const mismatchRecoveredChartSummary = await visibleChartDataSummary(page);
  const samples = await page.evaluate(() => {
    window.clearInterval(window.__portalPublishSampler);
    return window.__portalPublishSamples || [];
  });
  const blankSamples = samples.filter((sample) => sample.componentCount === 0 || sample.chartCount === 0);

  evidence.scenarios.push({
    name: 'failed-first-reload-then-recover',
    startedAt: failureStartedAt,
    failedAt: injectedFailureResponse.at,
    completedAt: recoveredResponse.at,
    renderedAt: recoveredRenderedAt,
    publish: failedPublish,
    injectedFailureCount,
    preservedTarget: failedTarget,
    target: recoveredTarget,
    visible: recoveredVisible,
  });
  evidence.scenarios.push({
    name: 'wrong-data-permission-revision-then-recover',
    startedAt: mismatchStartedAt,
    injectedAt: injectedRevisionMismatchAt,
    injectedCompletedAt: injectedRevisionMismatchCompletedAt,
    completedAt: mismatchRecoveredResponse.at,
    renderedAt: mismatchRecoveredAt,
    publish: mismatchPublish,
    injectedRevisionMismatchCount,
    preservedTarget: mismatchTarget,
    preservedChartSummary: mismatchChartSummary,
    target: mismatchRecoveredTarget,
    chartSummary: mismatchRecoveredChartSummary,
    visible: mismatchRecoveredVisible,
  });
  evidence.samples = samples;
  evidence.blankSamples = blankSamples;
  evidence.dataRequests = dataRequests;
  evidence.dataResponses = dataResponses;
  evidence.revisionRequests = revisionRequests;
  evidence.revisionResponses = revisionResponses;

  assert.equal(injectedFailureCount, 1, 'exactly one new-revision data request must be failed');
  const normalRevisionDetection = revisionResponses.find((item) => (
    item.publishRevision === normalPublish.revision.publishRevision && item.at >= normalStartedAt
  ));
  const recoveryRevisionDetection = revisionResponses.find((item) => (
    item.publishRevision === failureTargetRevision && item.at > injectedFailureResponse.at
  ));
  const mismatchRetryDetection = revisionResponses.find((item) => (
    item.publishRevision === revisionMismatchTarget && item.at > injectedRevisionMismatchCompletedAt
  ));
  const normalDataRequests = dataRequests.filter((item) => String(item.body?.publishRevision || '') === normalPublish.revision.publishRevision);
  const recoveryDataRequests = dataRequests.filter((item) => String(item.body?.publishRevision || '') === failureTargetRevision);
  const mismatchDataRequests = dataRequests.filter((item) => String(item.body?.publishRevision || '') === revisionMismatchTarget);
  assert.ok(normalRevisionDetection, 'normal publish must be detected by the revision poll');
  assert.ok(recoveryRevisionDetection, 'failed reload must be detected again by the next revision poll');
  assert.ok(mismatchRetryDetection, 'wrong revision identity must be detected again by the next revision poll');
  assert.ok(normalRevisionDetection.at - normalStartedAt <= 13_000, 'normal publish revision detection must occur within one 8-12 second poll window');
  assert.ok(recoveryRevisionDetection.at - injectedFailureResponse.at <= 13_000, 'failed reload must retry revision detection within the next poll window');
  assert.ok(mismatchRetryDetection.at - injectedRevisionMismatchCompletedAt <= 13_000, 'wrong revision identity must retry detection within the next poll window');
  assert.ok(normalResponse.at - normalDataRequests[0].at <= maxDataRequestMs, 'changed-sort data request must complete within the fixture data-stage bound');
  assert.ok(recoveredResponse.at - recoveryDataRequests[1].at <= maxDataRequestMs, 'failed reload recovery data request must complete within the fixture data-stage bound');
  assert.ok(mismatchRecoveredResponse.at - mismatchDataRequests[1].at <= maxDataRequestMs, 'revision mismatch recovery data request must complete within the fixture data-stage bound');
  assert.ok(normalRenderedAt - normalResponse.at <= maxCommitAfterResponseMs, 'changed sort must become visible promptly after the data response');
  assert.ok(recoveredRenderedAt - recoveredResponse.at <= maxCommitAfterResponseMs, 'failed reload recovery must become visible promptly after the data response');
  assert.ok(mismatchRecoveredAt - mismatchRecoveredResponse.at <= maxCommitAfterResponseMs, 'revision mismatch recovery must become visible promptly after the data response');
  assert.ok(normalRenderedAt - normalRevisionDetection.at <= maxActivationAfterDetectionMs, 'changed sort must render within the bounded data activation stage');
  assert.ok(recoveredRenderedAt - recoveryRevisionDetection.at <= maxActivationAfterDetectionMs, 'failed reload must recover within the next bounded data activation stage');
  assert.ok(mismatchRecoveredAt - mismatchRetryDetection.at <= maxActivationAfterDetectionMs, 'revision mismatch must recover within the next bounded data activation stage');
  assert.equal(normalDataRequests.length, 1, 'successful snapshot commit must not trigger a duplicate page-watcher data request');
  assert.equal(recoveryDataRequests.length, 2, 'failed activation must issue exactly one failed request and one scheduled retry');
  assert.equal(mismatchDataRequests.length, 2, 'revision mismatch must issue exactly one rejected request and one scheduled retry');
  assert.deepEqual(blankSamples, [], 'Portal must never clear the previous visible snapshot during publish activation');
  assert.deepEqual(normalVisible, initialVisible, 'changed sort must preserve visible structure');
  assert.deepEqual(recoveredVisible, initialVisible, 'failure recovery must restore the complete visible structure');
  assert.deepEqual(mismatchRecoveredVisible, initialVisible, 'revision mismatch recovery must preserve the complete visible structure');
  evidence.timing = {
    normal: {
      detectionMs: normalRevisionDetection.at - normalStartedAt,
      dataRequestMs: normalResponse.at - normalDataRequests[0].at,
      activationAfterDetectionMs: normalRenderedAt - normalRevisionDetection.at,
      endToEndObservedMs: normalRenderedAt - normalStartedAt,
    },
    recovery: {
      retryDetectionMs: recoveryRevisionDetection.at - injectedFailureResponse.at,
      dataRequestMs: recoveredResponse.at - recoveryDataRequests[1].at,
      activationAfterDetectionMs: recoveredRenderedAt - recoveryRevisionDetection.at,
      endToEndObservedMs: recoveredRenderedAt - failureStartedAt,
    },
    revisionMismatch: {
      retryDetectionMs: mismatchRetryDetection.at - injectedRevisionMismatchCompletedAt,
      dataRequestMs: mismatchRecoveredResponse.at - mismatchDataRequests[1].at,
      activationAfterDetectionMs: mismatchRecoveredAt - mismatchRetryDetection.at,
      endToEndObservedMs: mismatchRecoveredAt - mismatchStartedAt,
    },
  };

  await saveAnalysisDetail(token, originalAnalysis);
  const restorationStartedAt = Date.now();
  const restorationPublish = await publishCurrentConfig(token);
  assert.notEqual(restorationPublish.revision.publishRevision, mismatchPublish.revision.publishRevision, 'restoration publish must advance revision');
  const restoredAnalysis = await analysisDetail(token, sortBinding.analysisTableId);
  const restoredSort = withAnalysisSortDirection(restoredAnalysis, sortBinding.analysisStepId, originalDirection);
  assert.equal(restoredSort.previousDirection, originalDirection, 'saved analysis sort must be restored before QA succeeds');
  const restorationResponse = await waitFor(
    () => dataResponses.find((item) => (
      item.publishRevision === restorationPublish.revision.publishRevision
      && item.status >= 200
      && item.status < 300
    )),
    35_000,
    'Portal did not activate the restoration publish',
  );
  const restoredTarget = await waitFor(async () => {
    const state = await targetChartState(page);
    return state && JSON.stringify(state) === JSON.stringify(initialTarget) ? state : null;
  }, 5_000, 'Portal did not restore the original category order and values');
  originalRepublished = true;
  evidence.restoration = {
    startedAt: restorationStartedAt,
    completedAt: restorationResponse.at,
    publish: restorationPublish,
    target: restoredTarget,
  };
  writeFileSync(evidencePath, JSON.stringify({ ok: true, dashboardId, ...evidence }, null, 2));
  console.log(JSON.stringify({
    ok: true,
    evidencePath,
    scenarios: evidence.scenarios.map((scenario) => scenario.name),
    timing: evidence.timing,
    restorationRevision: evidence.restoration.publish.revision.publishRevision,
  }, null, 2));
} catch (error) {
  writeFileSync(evidencePath, JSON.stringify({ ok: false, dashboardId, ...evidence, dataRequests, dataResponses, revisionRequests, revisionResponses, error: error?.message || String(error) }, null, 2));
  throw error;
} finally {
  let cleanupErrorToThrow = null;
  if (analysisMutated && !originalRepublished && originalAnalysis) {
    try {
      await saveAnalysisDetail(token, originalAnalysis);
      evidence.emergencyRestoration = await publishCurrentConfig(token);
      originalRepublished = true;
    } catch (cleanupError) {
      cleanupErrorToThrow = cleanupError;
      writeFileSync(evidencePath, JSON.stringify({
        ok: false,
        dashboardId,
        ...evidence,
        cleanupError: cleanupError?.message || String(cleanupError),
      }, null, 2));
    }
  }
  await context.close();
  await browser.close();
  if (cleanupErrorToThrow) throw cleanupErrorToThrow;
}
