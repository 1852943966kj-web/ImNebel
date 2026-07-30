import assert from 'node:assert/strict';

import { buildTypographyFixtureConfig } from './dashboardTypographyFixtureModel.mjs';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const typographyDashboardCode = process.env.QA_TYPOGRAPHY_DASHBOARD_CODE || 'qa_typography_matrix_fixture_v1';
const typographyDashboardName = 'QA - Typography Matrix';
const sourceDashboardId = process.env.QA_TYPOGRAPHY_SOURCE_DASHBOARD_ID || '20';
const username = process.env.QA_USERNAME || 'admin';
const password = process.env.QA_PASSWORD || 'admin123';

function apiHeaders(token, extra = {}) {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

async function requestApi(path, { method = 'GET', body, token, headers, expected = [200, 201] } = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: apiHeaders(token, headers),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const responseText = await response.text();
  let payload = null;
  try { payload = responseText ? JSON.parse(responseText) : null; } catch { payload = responseText; }
  if (!expected.includes(response.status)) {
    throw new Error(`${method} ${path} failed: ${response.status} ${responseText}`);
  }
  return payload?.data ?? payload;
}

async function login() {
  const result = await requestApi('/api/common/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert.ok(result?.accessToken, 'fixture login must return an access token');
  return result.accessToken;
}

function dashboardIdOf(dashboard) {
  return String(dashboard?.dashboardId || dashboard?.id || '').trim();
}

function componentType(component) {
  return String(component?.innerType || component?.componentType || component?.viewConfig?.chartType || '').trim();
}

function hasFrozenRuntime(component) {
  const viewConfig = component?.viewConfig || {};
  return Boolean(viewConfig.chartSpecSnapshot && viewConfig.queryPlanSnapshot);
}

function hasMatrixSourceShape(component) {
  const spec = component?.viewConfig?.chartSpecSnapshot || {};
  return Array.isArray(spec.dimensions)
    && spec.dimensions.length > 0
    && Array.isArray(spec.measures)
    && spec.measures.length >= 2;
}

async function ensureDashboard(token, datasetId) {
  const result = await requestApi('/api/admin/dashboards?pageNo=1&pageSize=100', { token });
  const existing = (result?.list || []).find((dashboard) => dashboard.dashboardCode === typographyDashboardCode);
  if (existing) return dashboardIdOf(existing);
  const created = await requestApi('/api/admin/dashboards', {
    method: 'POST',
    token,
    body: {
      dashboardCode: typographyDashboardCode,
      dashboardName: typographyDashboardName,
      description: 'Persistent local QA fixture for the three-surface typography matrix.',
      datasetId,
      allowExport: false,
      allowDetailView: false,
    },
  });
  const dashboardId = dashboardIdOf(created);
  assert.ok(dashboardId, 'fixture dashboard creation must return dashboardId');
  return dashboardId;
}

async function currentConfigRevision(token, dashboardId) {
  const revision = await requestApi(
    `/api/admin/dashboards/${encodeURIComponent(dashboardId)}/revisions?sinceJournalRevision=0`,
    { token },
  );
  const value = String(revision?.dashboardConfigRevision || revision?.configRevision || '').trim();
  assert.ok(value, `dashboard ${dashboardId} must expose a config revision`);
  return value;
}

const token = await login();
const me = await requestApi('/api/common/auth/me', { token });
const adminUserId = String(me?.userId || me?.id || '').trim();
assert.ok(adminUserId, 'fixture publisher must resolve the current admin user id');

const sourceConfig = await requestApi(
  `/api/admin/dashboards/${encodeURIComponent(sourceDashboardId)}/config`,
  { token },
);
const sourceComponents = Array.isArray(sourceConfig?.components) ? sourceConfig.components : [];
const baseChart = sourceComponents.find((component) => (
  componentType(component) === 'chart'
  && component?.viewConfig?.chartType === 'combo'
  && hasFrozenRuntime(component)
  && hasMatrixSourceShape(component)
)) || sourceComponents.find((component) => (
  componentType(component) === 'chart'
  && hasFrozenRuntime(component)
  && hasMatrixSourceShape(component)
));
const baseMetric = sourceComponents.find((component) => (
  componentType(component) === 'metricCard'
  && hasFrozenRuntime(component)
  && Array.isArray(component?.viewConfig?.chartSpecSnapshot?.measures)
  && component.viewConfig.chartSpecSnapshot.measures.length >= 2
));
assert.ok(baseChart && baseMetric, 'source dashboard must expose one matrix chart and one metric card with frozen runtime plans');

const datasetId = String(baseChart.viewConfig?.datasetId || baseChart.viewConfig?.chartSpecSnapshot?.dataSource?.datasetId || '').trim();
assert.ok(datasetId, 'source chart must expose a dataset id');
const dashboardId = await ensureDashboard(token, datasetId);
const beforeRevision = await currentConfigRevision(token, dashboardId);
const fixtureConfig = buildTypographyFixtureConfig({
  sourceConfig,
  baseChart,
  baseMetric,
  dashboardName: typographyDashboardName,
});

await requestApi(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}/config`, {
  method: 'PUT',
  token,
  headers: { 'If-Match': `"config:${dashboardId}:${beforeRevision}"` },
  body: fixtureConfig,
});
const expectedConfigRevision = await currentConfigRevision(token, dashboardId);

await requestApi(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}/publish-config`, {
  method: 'PUT',
  token,
  body: {
    allowExport: false,
    inheritDataRule: false,
    allowCrossDept: false,
    roleIds: [],
    deptIds: [],
    userIds: [adminUserId],
  },
});
const publishResult = await requestApi(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}/publish`, {
  method: 'POST',
  token,
  body: { expectedConfigRevision },
});

console.log(JSON.stringify({
  ok: true,
  dashboardId,
  dashboardCode: typographyDashboardCode,
  sourceDashboardId,
  componentCount: fixtureConfig.components.length,
  pageCount: fixtureConfig.pages.length,
  configRevision: expectedConfigRevision,
  publishRevision: publishResult?.publishRevision,
}, null, 2));
