import assert from 'node:assert/strict';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const permissionDashboardCode = process.env.QA_PERMISSION_DASHBOARD_CODE || 'qa_filter_permission_fixture_v1';
const permissionDashboardName = 'QA - Filter Permission Fixture';
const sourceDashboardId = process.env.QA_PERMISSION_SOURCE_DASHBOARD_ID || '20';
const adminUsername = process.env.QA_USERNAME || 'admin';
const adminPassword = process.env.QA_PASSWORD || 'admin123';
const restrictedUsername = process.env.QA_RESTRICTED_USERNAME || 'tmall_test';
const restrictedPassword = process.env.QA_RESTRICTED_PASSWORD || 'tmall123';
const adminRuleName = 'QA Filter Permission - Admin Baseline';
const restrictedRuleName = 'QA Filter Permission - Restricted User';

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
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
  if (!expected.includes(response.status)) {
    throw new Error(`${method} ${path} failed: ${response.status} ${text}`);
  }
  return payload?.data ?? payload;
}

async function login(username, password) {
  const result = await requestApi('/api/common/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert.ok(result?.accessToken, `login must return a token for ${username}`);
  return result.accessToken;
}

function componentId(component) {
  return String(component?.id || component?.componentCode || '').trim();
}

function availableFields(component) {
  const config = component?.viewConfig || {};
  const fields = new Set(Array.isArray(config.availableFilterFields) ? config.availableFilterFields.map(String) : []);
  for (const field of Array.isArray(config.xField) ? config.xField : []) fields.add(String(field));
  for (const item of [
    ...(Array.isArray(config.yFields) ? config.yFields : []),
    ...(Array.isArray(config.barMeasures) ? config.barMeasures : []),
    ...(Array.isArray(config.lineMeasures) ? config.lineMeasures : []),
  ]) {
    const field = typeof item === 'string' ? item : item?.field;
    if (field) fields.add(String(field));
  }
  return [...fields].filter(Boolean);
}

function sourceIdentity(component) {
  const config = component?.viewConfig || {};
  return {
    sourceType: config.analysisTableId ? 'analysis' : 'dataset',
    sourceId: String(config.analysisTableId || config.datasetId || '').trim(),
    datasetId: String(config.datasetId || '').trim(),
    sourceTableName: String(config.sourceTableName || '').trim(),
    analysisStepId: String(config.analysisStepId || config.sourceRef?.analysisStepId || '').trim(),
    inputNodeId: String(config.inputNodeId || config.chartInputNodeId || '').trim(),
  };
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function dashboardIdOf(dashboard) {
  return String(dashboard?.dashboardId || dashboard?.id || '').trim();
}

async function ensureDashboard(adminToken, datasetId) {
  const result = await requestApi('/api/admin/dashboards?pageNo=1&pageSize=100', { token: adminToken });
  const existing = (result?.list || []).find((dashboard) => dashboard.dashboardCode === permissionDashboardCode);
  if (existing) return dashboardIdOf(existing);
  const created = await requestApi('/api/admin/dashboards', {
    method: 'POST',
    token: adminToken,
    body: {
      dashboardCode: permissionDashboardCode,
      dashboardName: permissionDashboardName,
      description: 'Persistent local QA fixture for published filter row-permission verification.',
      datasetId,
      allowExport: false,
      allowDetailView: false,
    },
  });
  const dashboardId = dashboardIdOf(created);
  assert.ok(dashboardId, 'fixture dashboard creation must return dashboardId');
  return dashboardId;
}

async function currentConfigRevision(adminToken, dashboardId) {
  const revision = await requestApi(
    `/api/admin/dashboards/${encodeURIComponent(dashboardId)}/revisions?sinceJournalRevision=0`,
    { token: adminToken },
  );
  const value = String(revision?.dashboardConfigRevision || revision?.configRevision || '').trim();
  assert.ok(value, `dashboard ${dashboardId} must expose a config revision`);
  return value;
}

function buildFixtureConfig(sourceConfig, baseFilter, sourceTarget, sourceField) {
  const pageId = String(baseFilter.pageId || sourceTarget.pageId || sourceConfig.currentPageId || '').trim();
  const source = sourceIdentity(sourceTarget);
  const filterComponent = {
    ...cloneJson(baseFilter),
    pageId,
    x: 1,
    y: 1,
    sizeX: Math.max(12, Number(baseFilter.sizeX || 12)),
    sizeY: Math.max(3, Number(baseFilter.sizeY || 3)),
    propValue: '',
    filterConfig: {
      title: '店铺名称权限筛选',
      filterType: 'select',
      defaultValue: '',
      optionSource: {
        mode: 'field',
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        ...(source.sourceTableName ? { sourceTableName: source.sourceTableName } : {}),
        ...(source.analysisStepId ? { analysisStepId: source.analysisStepId } : {}),
        ...(source.inputNodeId ? { inputNodeId: source.inputNodeId } : {}),
        field: sourceField,
      },
      targetMappings: [{
        componentId: componentId(sourceTarget),
        field: sourceField,
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        ...(source.sourceTableName ? { sourceTableName: source.sourceTableName } : {}),
        status: 'ok',
      }],
    },
  };
  const targetComponent = {
    ...cloneJson(sourceTarget),
    pageId,
    x: 1,
    y: 6,
  };
  const componentIds = new Set([componentId(filterComponent), componentId(targetComponent)]);
  const pages = (sourceConfig.pages || []).filter((page) => String(page.id || page.pageId || '') === pageId);
  const layout = (sourceConfig.layout || []).filter((item) => componentIds.has(String(
    item.widgetId || item.componentCode || item.componentId || item.id || '',
  )));
  return {
    dashboardName: permissionDashboardName,
    canvasStyle: cloneJson(sourceConfig.canvasStyle || {}),
    pages: cloneJson(pages.length > 0 ? pages : sourceConfig.pages || []),
    currentPageId: pageId,
    layout: cloneJson(layout),
    components: [filterComponent, targetComponent],
    filters: [],
    interactions: [],
    drilldowns: [],
    ...(sourceConfig.templateOrigin ? { templateOrigin: cloneJson(sourceConfig.templateOrigin) } : {}),
  };
}

async function ensureRule(adminToken, existingRules, ruleName, payload) {
  const existing = existingRules.find((rule) => rule.ruleName === ruleName);
  if (existing?.id) {
    return requestApi(`/api/admin/row-permission-rules/${encodeURIComponent(existing.id)}`, {
      method: 'PUT', token: adminToken, body: payload,
    });
  }
  return requestApi('/api/admin/row-permission-rules', {
    method: 'POST', token: adminToken, body: payload,
  });
}

const adminToken = await login(adminUsername, adminPassword);
const restrictedToken = await login(restrictedUsername, restrictedPassword);
const adminMe = await requestApi('/api/common/auth/me', { token: adminToken });
const restrictedMe = await requestApi('/api/common/auth/me', { token: restrictedToken });
const sourceConfig = await requestApi(
  `/api/admin/dashboards/${encodeURIComponent(sourceDashboardId)}/config`,
  { token: adminToken },
);
const adminUserId = String(adminMe?.userId || adminMe?.id || '').trim();
const restrictedUserId = String(restrictedMe?.userId || restrictedMe?.id || '').trim();
assert.ok(adminUserId && restrictedUserId && adminUserId !== restrictedUserId, 'fixture needs distinct admin and restricted users');

const sourceComponents = sourceConfig?.components || [];
const baseFilter = sourceComponents.find((component) => String(component?.innerType || component?.componentType || '') === 'filter');
const sourceTarget = sourceComponents.find((component) => (
  String(component?.innerType || component?.componentType || '') === 'chart'
  && component.pageId === baseFilter?.pageId
  && availableFields(component).some((field) => /店铺名称|store_name/i.test(field))
));
assert.ok(baseFilter && sourceTarget, 'source dashboard must expose a filter and same-page chart with 店铺名称');
const sourceField = availableFields(sourceTarget).find((field) => /店铺名称|store_name/i.test(field));
const source = sourceIdentity(sourceTarget);
assert.ok(sourceField && source.sourceId && source.datasetId && source.inputNodeId, 'source chart must expose a resolvable analysis field plan');

const fixtureDashboardId = await ensureDashboard(adminToken, source.datasetId);
const beforeRevision = await currentConfigRevision(adminToken, fixtureDashboardId);
const fixtureConfig = buildFixtureConfig(sourceConfig, baseFilter, sourceTarget, sourceField);
await requestApi(`/api/admin/dashboards/${encodeURIComponent(fixtureDashboardId)}/config`, {
  method: 'PUT',
  token: adminToken,
  headers: { 'If-Match': `"config:${fixtureDashboardId}:${beforeRevision}"` },
  body: fixtureConfig,
});
const expectedConfigRevision = await currentConfigRevision(adminToken, fixtureDashboardId);
const filterId = componentId(fixtureConfig.components[0]);
const optionsResult = await requestApi(
  `/api/admin/dashboards/${encodeURIComponent(fixtureDashboardId)}/filter-options/${encodeURIComponent(filterId)}`,
  { method: 'POST', token: adminToken },
);
const fullOptions = Array.isArray(optionsResult?.options) ? optionsResult.options : [];
const fullOptionValues = fullOptions
  .map((option) => option?.value)
  .filter((value) => value !== undefined && value !== null && String(value).trim() !== '');
assert.ok(fullOptionValues.length > 1, 'permission fixture needs at least two distinct option values');
const restrictedAllowedValue = fullOptionValues[0];

const existingRules = await requestApi(
  `/api/admin/row-permission-rules?dashboardId=${encodeURIComponent(fixtureDashboardId)}`,
  { token: adminToken },
);
const commonScope = {
  type: 'dashboard',
  datasetId: source.datasetId,
  analysisTableId: source.sourceType === 'analysis' ? source.sourceId : undefined,
  dashboardId: fixtureDashboardId,
};
const adminRule = await ensureRule(adminToken, existingRules || [], adminRuleName, {
  ruleName: adminRuleName,
  enabled: true,
  scope: commonScope,
  subject: { type: 'user', id: adminUserId },
  filter: { valueSource: 'fixed', allowAll: true },
  priority: 100,
});
const restrictedRule = await ensureRule(adminToken, existingRules || [], restrictedRuleName, {
  ruleName: restrictedRuleName,
  enabled: true,
  scope: commonScope,
  subject: { type: 'user', id: restrictedUserId },
  filter: {
    fieldCode: sourceField,
    operator: 'eq',
    valueSource: 'fixed',
    value: restrictedAllowedValue,
  },
  priority: 100,
});

await requestApi(`/api/admin/dashboards/${encodeURIComponent(fixtureDashboardId)}/publish-config`, {
  method: 'PUT',
  token: adminToken,
  body: {
    allowExport: false,
    inheritDataRule: true,
    allowCrossDept: false,
    roleIds: [],
    deptIds: [],
    userIds: [adminUserId, restrictedUserId],
  },
});
const publishResult = await requestApi(`/api/admin/dashboards/${encodeURIComponent(fixtureDashboardId)}/publish`, {
  method: 'POST',
  token: adminToken,
  body: { expectedConfigRevision },
});

console.log(JSON.stringify({
  ok: true,
  dashboardId: fixtureDashboardId,
  dashboardCode: permissionDashboardCode,
  filterId,
  targetId: componentId(sourceTarget),
  datasetId: source.datasetId,
  analysisTableId: source.sourceId,
  sourceField,
  fullOptionCount: fullOptionValues.length,
  restrictedAllowedValue,
  adminRuleId: adminRule?.id,
  restrictedRuleId: restrictedRule?.id,
  configRevision: expectedConfigRevision,
  publishRevision: publishResult?.publishRevision,
}, null, 2));
