import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { summarizeDashboardFilterResult } from './dashboardFilterResultEvidence.mjs';

const apiBase = (process.env.QA_API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const sourceDashboardId = process.env.QA_FILTER_SOURCE_DASHBOARD_ID || process.env.QA_DASHBOARD_ID || '20';
const filterMatrixDashboardCode = process.env.QA_FILTER_MATRIX_DASHBOARD_CODE || 'qa_filter_matrix_fixture_v2';
const filterMatrixDashboardName = 'QA - Filter Three Surface Matrix';
let dashboardId = '';
const requestedFilterId = process.env.QA_FILTER_ID || '';
const requestedScenario = process.env.QA_SCENARIO || '';
const requestedSurface = process.env.QA_SURFACE || '';
const username = process.env.QA_USERNAME || 'admin';
const password = process.env.QA_PASSWORD || 'admin123';
const permissionDashboardCode = process.env.QA_PERMISSION_DASHBOARD_CODE || 'qa_filter_permission_fixture_v1';
const outdir = resolve('artifacts/portal-filter-typography-consistency');
const evidencePath = resolve(outdir, 'filter-three-surface.json');
mkdirSync(outdir, { recursive: true });

const scenarioNames = [
  'dynamic-select',
  'static-select',
  'dynamic-checkbox',
  'static-checkbox',
  'input',
  'date-range',
  'single-target',
  'same-source-multi-target',
  'cross-source-targets',
  'null-and-empty-values',
  '500-plus-domain',
  'permission-restricted',
  'deleted-last-target',
  'request-failure-retry',
];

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
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!expected.includes(response.status)) {
    throw new Error(`${method} ${path} failed: ${response.status} ${text}`);
  }
  return { status: response.status, data: payload?.data ?? payload, payload };
}

async function login(loginUsername = username, loginPassword = password) {
  const result = await requestApi('/api/common/auth/login', {
    method: 'POST',
    body: { username: loginUsername, password: loginPassword },
  });
  assert.ok(result.data?.accessToken, 'login must return accessToken');
  return result.data.accessToken;
}

function runContract(name, command) {
  if (process.env.QA_SKIP_CONTRACTS === '1') return { name, status: 'skipped' };
  const result = spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-Command', command], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (result.status !== 0) {
    throw new Error(`${name} failed\n${result.stdout}\n${result.stderr}`);
  }
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  return { name, status: 'passed', output: output.split(/\r?\n/).slice(-12) };
}

function collectContractEvidence() {
  return [
    runContract(
      'shared-filter-payload',
      'node tools/dashboardFilterLinkage.test.mjs; node tools/dashboardFilterControlValue.test.mjs',
    ),
    runContract(
      'draft-permission-and-domain-cap',
      'npm --workspace @sanqingqi/backend test -- --runInBand modules/dashboard/dashboard.controller.filter-options.spec.ts modules/dashboard/dashboard.service.row-permission.spec.ts',
    ),
    runContract(
      'publish-filter-contract',
      'npm --workspace @sanqingqi/backend test -- --runInBand modules/publish/dashboard-publish-bundle.service.spec.ts',
    ),
  ];
}

function componentId(component) {
  return String(component?.id || component?.componentCode || '').trim();
}

function isDataComponent(component) {
  const type = String(component?.innerType || component?.componentType || '').trim();
  return type === 'chart' || type === 'metricCard';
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
    sourceTableName: String(config.sourceTableName || '').trim(),
    analysisStepId: String(config.analysisStepId || config.sourceRef?.analysisStepId || '').trim(),
    inputNodeId: String(config.inputNodeId || config.chartInputNodeId || '').trim(),
  };
}

function sourceBaseKey(component) {
  const source = sourceIdentity(component);
  return [
    source.sourceType,
    source.sourceId,
    source.sourceTableName,
    source.inputNodeId,
  ].join(':');
}

function sourceQueryKey(component) {
  const source = sourceIdentity(component);
  return [sourceBaseKey(component), source.analysisStepId].join(':');
}

function chooseSourceField(component) {
  const fields = availableFields(component);
  return fields.find((field) => /店铺名称|store_name/i.test(field)) || fields[0] || '';
}

function draftFilter(filterId, filterType, source, field, targets) {
  return {
    id: filterId,
    componentCode: filterId,
    innerType: 'filter',
    pageId: targets[0]?.pageId || 'page_1',
    filterConfig: {
      title: filterType === 'checkbox' ? '草稿复选筛选' : '草稿下拉筛选',
      filterType,
      optionSource: {
        mode: 'field',
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        ...(source.sourceTableName ? { sourceTableName: source.sourceTableName } : {}),
        ...(source.analysisStepId ? { analysisStepId: source.analysisStepId } : {}),
        ...(source.inputNodeId ? { inputNodeId: source.inputNodeId } : {}),
        field,
      },
      targetMappings: targets.map((target) => ({
        componentId: componentId(target),
        field: availableFields(target).includes(field) ? field : availableFields(target)[0] || '',
        ...sourceIdentity(target),
        status: 'ok',
      })),
    },
  };
}

async function collectDraftApiEvidence(token, config, sourceId = sourceDashboardId) {
  const dataComponents = (config.components || [])
    .filter((component) => isDataComponent(component) && component?.attr?.isShow !== false);
  const sourceComponent = dataComponents.find((component) => {
    const source = sourceIdentity(component);
    return source.sourceId && source.inputNodeId && chooseSourceField(component);
  });
  assert.ok(sourceComponent, 'dashboard must expose one resolvable data component for draft option QA');
  const source = sourceIdentity(sourceComponent);
  const field = chooseSourceField(sourceComponent);
  const sameSourceTargets = dataComponents.filter((component) => (
    sourceBaseKey(component) === sourceBaseKey(sourceComponent)
  ));
  if (sameSourceTargets.length < 2) {
    sameSourceTargets.push({ ...sourceComponent, id: 'qa-same-source-target', componentCode: 'qa-same-source-target' });
  }
  const crossSourceTarget = dataComponents.find((component) => (
    sourceQueryKey(component) !== sourceQueryKey(sourceComponent)
  )) || {
    ...sourceComponent,
    id: 'qa-cross-source-target',
    componentCode: 'qa-cross-source-target',
    viewConfig: {
      ...(sourceComponent.viewConfig || {}),
      analysisTableId: 'qa-cross-source-analysis',
      datasetId: '',
    },
  };
  const cases = [
    { name: 'single-target', type: 'select', targets: [sourceComponent] },
    { name: 'same-source-multi-target', type: 'checkbox', targets: sameSourceTargets.slice(0, 2) },
    {
      name: 'cross-source-targets',
      type: 'select',
      targets: [sourceComponent, crossSourceTarget],
    },
  ];
  const evidence = [];
  for (const fixture of cases) {
    const filterId = `qa-${fixture.name}`;
    const filterComponent = draftFilter(filterId, fixture.type, source, field, fixture.targets);
    const result = await requestApi(`/api/admin/dashboards/${sourceId}/filter-options/${filterId}/draft`, {
      method: 'POST',
      token,
      body: { filterComponent, targetComponents: fixture.targets },
    });
    assert.ok(Array.isArray(result.data?.options), `${fixture.name} must return an option list`);
    assert.ok(result.data.options.length <= 500, `${fixture.name} must enforce the 500 option cap`);
    evidence.push({
      name: fixture.name,
      filterType: fixture.type,
      source,
      sourceField: field,
      targetIds: fixture.targets.map(componentId),
      optionCount: result.data.options.length,
      options: result.data.options.slice(0, 20),
      truncated: result.data.truncated,
      totalKnown: result.data.totalKnown,
    });
  }
  return evidence;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH
        || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

async function mountIsolatedRendererFixture(page) {
  await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.evaluate(async ({ adminBaseUrl }) => {
    document.body.innerHTML = '<main id="qa-filter-fixture"></main>';
    const [{ createApp, h, ref }, antModule, rendererModule] = await Promise.all([
      import(`${adminBaseUrl}/node_modules/.vite/deps/vue.js`),
      import(`${adminBaseUrl}/node_modules/.vite/deps/ant-design-vue.js`),
      import(`${adminBaseUrl}/@fs/D:/AI/BI/apps/shared/components/DashboardFilterRenderer.vue`),
    ]);
    const Antd = antModule.default || antModule;
    const DashboardFilterRenderer = rendererModule.default;
    const largeOptions = Array.from({ length: 501 }, (_, index) => ({
      label: `类目 ${String(index + 1).padStart(3, '0')}`,
      value: `category-${index + 1}`,
    }));
    const fixtures = [
      { id: 'qa-dynamic-select', type: 'select', mode: 'field', value: undefined, options: largeOptions },
      { id: 'qa-static-select', type: 'select', mode: 'static', value: null, options: largeOptions.slice(0, 3) },
      { id: 'qa-dynamic-checkbox', type: 'checkbox', mode: 'field', value: [], options: largeOptions.slice(0, 3) },
      { id: 'qa-static-checkbox', type: 'checkbox', mode: 'static', value: ['category-2'], options: largeOptions.slice(0, 3) },
      { id: 'qa-input', type: 'input', mode: 'static', value: '', options: [] },
      { id: 'qa-date-range', type: 'dateRange', mode: 'static', value: ['2026-07-01', '2026-07-29'], options: [] },
      { id: 'qa-empty-select', type: 'select', mode: 'static', value: null, options: [] },
      { id: 'qa-request-failure-retry', type: 'select', mode: 'field', value: undefined, options: [], error: '模拟请求失败' },
    ];
    const values = ref(Object.fromEntries(fixtures.map((fixture) => [fixture.id, fixture.value])));
    const retryCount = ref(0);
    const App = {
      setup() {
        return () => h('section', { style: 'display:grid;gap:12px;width:900px;padding:24px' }, fixtures.map((fixture) => h(
          'div',
          { style: 'height:64px;border:1px solid #d9d9d9' },
          [h(DashboardFilterRenderer, {
            component: {
              id: fixture.id,
              label: fixture.id,
              filterConfig: {
                title: fixture.id,
                filterType: fixture.type,
                optionSource: fixture.mode === 'field'
                  ? { mode: 'field', sourceType: 'analysis', sourceId: 'qa-source', field: 'category' }
                  : { mode: 'static', options: fixture.options },
              },
            },
            value: values.value[fixture.id],
            options: fixture.options,
            error: fixture.error || '',
            onChange: (value) => { values.value = { ...values.value, [fixture.id]: value }; },
            onRetry: () => { retryCount.value += 1; },
          })],
        )));
      },
    };
    const app = createApp(App);
    app.use(Antd);
    app.mount('#qa-filter-fixture');
    window.__dashboardFilterQa = { values, retryCount };
  }, { adminBaseUrl: adminBase });

  const roots = page.locator('[data-dashboard-filter-id^="qa-"]');
  await assert.doesNotReject(() => roots.first().waitFor({ state: 'visible', timeout: 30_000 }));
  assert.equal(await roots.count(), 8, 'isolated renderer fixture must mount all control states');

  const dynamicSelect = page.locator('[data-dashboard-filter-id="qa-dynamic-select"]');
  assert.equal(await dynamicSelect.getAttribute('data-filter-option-count'), '501');
  await dynamicSelect.locator('.ant-select').click();
  const firstOption = page.locator('.ant-select-dropdown [data-filter-option]').first();
  await firstOption.waitFor({ state: 'visible', timeout: 10_000 });
  const selectedOption = {
    label: (await firstOption.textContent())?.trim() || '',
    value: await firstOption.getAttribute('data-filter-option-value'),
  };
  await firstOption.click();

  const input = page.locator('[data-dashboard-filter-id="qa-input"] input').first();
  await input.fill('旗舰店');
  const checkbox = page.locator('[data-dashboard-filter-id="qa-dynamic-checkbox"] [data-filter-option]').first();
  await checkbox.click();
  await page.locator('[data-dashboard-filter-id="qa-request-failure-retry"] button', { hasText: '重试' }).click();

  const rootEvidence = await roots.evaluateAll((nodes) => nodes.map((node) => ({
    id: node.getAttribute('data-dashboard-filter-id'),
    type: node.getAttribute('data-filter-control-type'),
    sourceMode: node.getAttribute('data-filter-option-source-mode'),
    optionCount: Number(node.getAttribute('data-filter-option-count') || 0),
    value: node.getAttribute('data-filter-value'),
    state: node.getAttribute('data-filter-state'),
    controlCount: node.querySelectorAll('[data-filter-control]').length,
    optionHookCount: node.querySelectorAll('[data-filter-option]').length,
  })));
  const retryCount = await page.evaluate(() => window.__dashboardFilterQa.retryCount.value);
  assert.equal(retryCount, 1, 'error state retry must emit exactly once');
  assert.equal(rootEvidence.find((item) => item.id === 'qa-empty-select')?.state, 'empty');
  assert.equal(rootEvidence.find((item) => item.id === 'qa-input')?.value, '"旗舰店"');
  return { roots: rootEvidence, selectedOption, retryCount };
}

function realSurfaceDefinitions() {
  assert.ok(dashboardId, 'filter matrix fixture dashboardId must be resolved before browser QA');
  return [
    { name: 'admin-editor', url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/editor` },
    { name: 'admin-preview', url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/preview` },
    { name: 'portal', url: `${portalBase}/dashboards/${dashboardId}` },
  ];
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function envelopeData(payload) {
  return payload && typeof payload === 'object' && payload.data && typeof payload.data === 'object'
    ? payload.data
    : payload;
}

function apiEnvelope(data, message = 'success') {
  return { code: message === 'success' ? 0 : 500, message, data, requestId: 'qa-filter-three-surface' };
}

function targetMappingFor(target, preferredField) {
  const fields = availableFields(target);
  const field = fields.includes(preferredField) ? preferredField : fields[0] || preferredField;
  const identity = sourceIdentity(target);
  return {
    componentId: componentId(target),
    field,
    sourceType: identity.sourceType,
    sourceId: identity.sourceId,
    ...(identity.sourceTableName ? { sourceTableName: identity.sourceTableName } : {}),
    status: 'ok',
  };
}

function buildRealSurfaceScenarios(baseFilter, sourceTarget, components, optionSeed, sourceProbe) {
  const source = sourceIdentity(sourceTarget);
  const sourceRevisionEvidence = {
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    analysisStepId: source.analysisStepId || null,
    inputNodeId: source.inputNodeId || null,
    sourceRevision: sourceTarget?.viewConfig?.sourceRevision
      ?? sourceTarget?.viewConfig?.sourceRef?.sourceRevision
      ?? null,
    sourceFingerprint: sourceTarget?.viewConfig?.sourceFingerprint
      ?? sourceTarget?.viewConfig?.sourceRef?.sourceFingerprint
      ?? null,
  };
  const sourceField = chooseSourceField(sourceTarget);
  const sourceTargetId = componentId(sourceTarget);
  const dateField = availableFields(sourceTarget)
    .find((field) => /统计日期|date|time/i.test(field));
  const pageTargets = components.filter((component) => (
    isDataComponent(component)
    && component?.attr?.isShow !== false
    && component.pageId === baseFilter.pageId
    && componentId(component) !== sourceTargetId
  ));
  const existingSameSourceTarget = pageTargets.find((component) => (
    sourceBaseKey(component) === sourceBaseKey(sourceTarget)
  ));
  assert.ok(existingSameSourceTarget, 'real-surface QA requires a visible same-source target');
  const sameSourceTarget = existingSameSourceTarget;
  const existingCrossSourceTarget = pageTargets.find((component) => (
    sourceQueryKey(component) !== sourceQueryKey(sourceTarget)
    && availableFields(component).includes(sourceField)
  ));
  assert.ok(existingCrossSourceTarget, 'real-surface QA requires a visible cross-query target');
  const crossSourceTarget = existingCrossSourceTarget;
  const shortOptions = optionSeed.length >= 3
    ? optionSeed.slice(0, 3)
    : [
        { label: '华东', value: 'east' },
        { label: '华南', value: 'south' },
        { label: '华北', value: 'north' },
      ];
  assert.ok(
    sourceProbe?.truncated === true && sourceProbe?.options?.length === 500,
    '500-plus-domain requires a real 501-row distinct source probe',
  );
  const largeOptions = sourceProbe.options;
  const targetMappings = [targetMappingFor(sourceTarget, sourceField)];
  const fieldSource = {
    mode: 'field',
    sourceType: source.sourceType,
    sourceId: source.sourceId,
    ...(source.sourceTableName ? { sourceTableName: source.sourceTableName } : {}),
    ...(source.analysisStepId ? { analysisStepId: source.analysisStepId } : {}),
    ...(source.inputNodeId ? { inputNodeId: source.inputNodeId } : {}),
    field: sourceField,
  };
  const largeSource = sourceIdentity(sourceProbe.target);
  const largeFieldSource = {
    mode: 'field',
    sourceType: largeSource.sourceType,
    sourceId: largeSource.sourceId,
    ...(largeSource.sourceTableName ? { sourceTableName: largeSource.sourceTableName } : {}),
    ...(largeSource.analysisStepId ? { analysisStepId: largeSource.analysisStepId } : {}),
    ...(largeSource.inputNodeId ? { inputNodeId: largeSource.inputNodeId } : {}),
    field: sourceProbe.field,
  };
  const make = (name, filterType, optionSource, options, extra = {}) => ({
    name,
    filterType,
    optionSource,
    options,
    targetMappings: extra.targetMappings ?? targetMappings,
    failFirstOptionRequest: extra.failFirstOptionRequest === true,
    expectedOptionCount: extra.expectedOptionCount ?? options.length,
    selectedValue: extra.selectedValue ?? options[0]?.value,
    operator: extra.operator,
    action: extra.action || filterType,
    totalKnown: extra.totalKnown ?? options.length,
    injectedComponents: extra.injectedComponents || [],
    sourceRevisionEvidence,
    optionSourceIdentity: extra.optionSourceIdentity || null,
  });
  return [
    make('dynamic-select', 'select', fieldSource, shortOptions, { operator: 'eq' }),
    make('static-select', 'select', { mode: 'static', options: shortOptions }, shortOptions, { operator: 'eq' }),
    make('dynamic-checkbox', 'checkbox', fieldSource, shortOptions, { operator: 'in', selectedValue: [shortOptions[0].value] }),
    make('static-checkbox', 'checkbox', { mode: 'static', options: shortOptions }, shortOptions, { operator: 'in', selectedValue: [shortOptions[0].value] }),
    make('input', 'input', { mode: 'static', options: [] }, [], { operator: 'contains', selectedValue: '旗舰 店' }),
    make('date-range', 'dateRange', { mode: 'static', options: [] }, [], {
      operator: 'between',
      selectedValue: ['2026-07-01', '2026-07-29'],
      targetMappings: dateField ? [targetMappingFor(sourceTarget, dateField)] : targetMappings,
    }),
    make('single-target', 'select', fieldSource, shortOptions, {
      operator: 'eq',
      targetMappings: [targetMappingFor(sourceTarget, sourceField)],
    }),
    make('same-source-multi-target', 'select', fieldSource, shortOptions, {
      operator: 'eq',
      targetMappings: [sourceTarget, sameSourceTarget]
        .map((target) => targetMappingFor(target, sourceField)),
    }),
    make('cross-source-targets', 'select', fieldSource, shortOptions, {
      operator: 'eq',
      targetMappings: [sourceTarget, crossSourceTarget]
        .map((target) => targetMappingFor(target, sourceField)),
    }),
    make('null-and-empty-values', 'select', {
      mode: 'static',
      options: [{ label: '空值', value: null }, shortOptions[0]],
    }, [{ label: '空值', value: null }, shortOptions[0]], {
      action: 'select-and-clear',
      operator: 'eq',
      selectedValue: null,
    }),
    make('500-plus-domain', 'select', largeFieldSource, largeOptions, {
      operator: 'eq',
      expectedOptionCount: 500,
      totalKnown: null,
      selectedValue: largeOptions[0].value,
      targetMappings: [targetMappingFor(sourceProbe.target, sourceProbe.field)],
      optionSourceIdentity: {
        sourceRevision: sourceProbe.sourceRevision,
        sourceFingerprint: sourceProbe.sourceFingerprint,
      },
    }),
    make('deleted-last-target', 'select', { mode: 'static', options: shortOptions }, shortOptions, {
      operator: 'eq',
      targetMappings: [],
    }),
    make('request-failure-retry', 'select', fieldSource, shortOptions, {
      operator: 'eq',
      failFirstOptionRequest: true,
    }),
  ].map((scenario) => ({
    ...scenario,
    filterComponent: {
      ...cloneJson(baseFilter),
      id: `qa-filter-${scenario.name}`,
      componentId: `qa-filter-${scenario.name}`,
      componentCode: `qa-filter-${scenario.name}`,
      propValue: '',
      filterConfig: {
        title: `QA ${scenario.name}`,
        filterType: scenario.filterType,
        defaultValue: '',
        optionSource: cloneJson(scenario.optionSource),
        targetMappings: cloneJson(scenario.targetMappings),
      },
    },
  }));
}

function dashboardIdOf(value) {
  return String(value?.dashboardId || value?.id || '').trim();
}

async function currentConfigRevision(token, id) {
  const result = await requestApi(
    `/api/admin/dashboards/${encodeURIComponent(id)}/revisions?sinceJournalRevision=0`,
    { token },
  );
  const revision = String(
    result.data?.dashboardConfigRevision || result.data?.configRevision || '',
  ).trim();
  assert.ok(revision, `dashboard ${id} must expose dashboardConfigRevision`);
  return revision;
}

async function ensureFilterMatrixDashboard(token, datasetId) {
  const list = await requestApi('/api/admin/dashboards?pageNo=1&pageSize=100', { token });
  const existing = (list.data?.list || []).find((dashboard) => (
    dashboard.dashboardCode === filterMatrixDashboardCode
  ));
  if (existing) return dashboardIdOf(existing);
  const created = await requestApi('/api/admin/dashboards', {
    method: 'POST',
    token,
    body: {
      dashboardCode: filterMatrixDashboardCode,
      dashboardName: filterMatrixDashboardName,
      description: 'Persistent isolated QA fixture for saved and published filter behavior.',
      datasetId,
      allowExport: false,
      allowDetailView: false,
    },
  });
  const id = dashboardIdOf(created.data);
  assert.ok(id, 'filter matrix dashboard creation must return an id');
  return id;
}

async function probeLargeOptionSource(token, config, sourceTarget) {
  const preferredFields = ['实际销售额', '支付金额', '总花费_含短视频'];
  const candidateFields = [...new Set([
    ...preferredFields.filter((field) => availableFields(sourceTarget).includes(field)),
    ...availableFields(sourceTarget),
  ])];
  const source = sourceIdentity(sourceTarget);
  for (const field of candidateFields) {
    const filterId = `qa-source-probe-${candidateFields.indexOf(field)}`;
    const filterComponent = draftFilter(filterId, 'select', source, field, [sourceTarget]);
    const result = await requestApi(
      `/api/admin/dashboards/${sourceDashboardId}/filter-options/${filterId}/draft`,
      {
        method: 'POST',
        token,
        body: { filterComponent, targetComponents: [sourceTarget] },
      },
    );
    const options = Array.isArray(result.data?.options) ? result.data.options : [];
    if (result.data?.truncated === true && options.length === 500) {
      assert.ok(result.data.sourceRevision, '501 source probe must expose sourceRevision');
      assert.ok(result.data.sourceFingerprint, '501 source probe must expose sourceFingerprint');
      return {
        field,
        target: sourceTarget,
        options,
        truncated: true,
        totalKnown: result.data.totalKnown,
        sourceRevision: result.data.sourceRevision,
        sourceFingerprint: result.data.sourceFingerprint,
      };
    }
  }
  assert.fail(`no real 501+ distinct field found in source dashboard ${sourceDashboardId}`);
}

async function ensureFilterMatrixFixture(token, sourceConfig) {
  const components = Array.isArray(sourceConfig?.components) ? sourceConfig.components : [];
  const filters = components.filter((component) => (
    String(component?.innerType || component?.componentType || '') === 'filter'
  ));
  const baseFilter = filters[0];
  const sourceTarget = components.find((component) => {
    if (!isDataComponent(component) || component?.attr?.isShow === false) return false;
    const source = sourceIdentity(component);
    return component.pageId === baseFilter?.pageId
      && Boolean(source.sourceId && source.inputNodeId && chooseSourceField(component));
  });
  assert.ok(baseFilter && sourceTarget, 'source dashboard must expose one filter and one source-backed target');

  const draftApiEvidence = await collectDraftApiEvidence(token, sourceConfig, sourceDashboardId);
  const sourceProbe = await probeLargeOptionSource(token, sourceConfig, sourceTarget);
  const scenarios = buildRealSurfaceScenarios(
    baseFilter,
    sourceTarget,
    components,
    draftApiEvidence[0]?.options || [],
    sourceProbe,
  );
  scenarios.forEach((scenario, index) => {
    Object.assign(scenario.filterComponent, {
      pageId: baseFilter.pageId,
      x: 1 + (index % 2) * 22,
      y: 1 + Math.floor(index / 2) * 4,
      sizeX: 20,
      sizeY: 3,
      zIndex: 1000 + index,
    });
  });

  const datasetId = String(
    sourceTarget?.viewConfig?.datasetId
      || sourceTarget?.viewConfig?.chartSpecSnapshot?.dataSource?.datasetId
      || '',
  ).trim();
  assert.ok(datasetId, 'filter matrix source target must expose datasetId');
  const fixtureDashboardId = await ensureFilterMatrixDashboard(token, datasetId);
  const beforeRevision = await currentConfigRevision(token, fixtureDashboardId);
  const sourceFilterIds = new Set(filters.map(componentId));
  const fixtureConfig = {
    dashboardName: filterMatrixDashboardName,
    canvasStyle: cloneJson(sourceConfig.canvasStyle || {}),
    pages: cloneJson(sourceConfig.pages || []),
    currentPageId: String(baseFilter.pageId || sourceConfig.currentPageId || 'page_1'),
    layout: cloneJson((sourceConfig.layout || []).filter((item) => !sourceFilterIds.has(String(
      item?.widgetId || item?.componentCode || item?.componentId || item?.id || '',
    )))),
    components: [
      ...cloneJson(components.filter((component) => !sourceFilterIds.has(componentId(component)))),
      ...scenarios.map((scenario) => cloneJson(scenario.filterComponent)),
    ],
    filters: [],
    interactions: cloneJson(sourceConfig.interactions || []),
    drilldowns: cloneJson(sourceConfig.drilldowns || []),
    ...(sourceConfig.templateOrigin ? { templateOrigin: cloneJson(sourceConfig.templateOrigin) } : {}),
  };
  await requestApi(`/api/admin/dashboards/${fixtureDashboardId}/config`, {
    method: 'PUT',
    token,
    headers: { 'If-Match': `"config:${fixtureDashboardId}:${beforeRevision}"` },
    body: fixtureConfig,
  });
  const expectedConfigRevision = await currentConfigRevision(token, fixtureDashboardId);
  const me = await requestApi('/api/common/auth/me', { token });
  const adminUserId = String(me.data?.userId || me.data?.id || '').trim();
  assert.ok(adminUserId, 'filter matrix publisher must resolve admin userId');
  await requestApi(`/api/admin/dashboards/${fixtureDashboardId}/publish-config`, {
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
  const publishResult = await requestApi(`/api/admin/dashboards/${fixtureDashboardId}/publish`, {
    method: 'POST',
    token,
    body: { expectedConfigRevision },
  });
  const publishRevision = String(publishResult.data?.publishRevision || '').trim();
  assert.ok(publishRevision, 'filter matrix publish must return publishRevision');

  const persistedResult = await requestApi(`/api/admin/dashboards/${fixtureDashboardId}/config`, { token });
  const portalResult = await requestApi(`/api/portal/dashboards/${fixtureDashboardId}`, { token });
  const persistedConfig = persistedResult.data;
  const portalDetail = portalResult.data;
  const expectedFilterIds = scenarios.map((scenario) => componentId(scenario.filterComponent)).sort();
  const persistedFilterIds = (persistedConfig.components || [])
    .filter((component) => String(component?.innerType || component?.componentType || '') === 'filter')
    .map(componentId)
    .sort();
  const publishedFilterIds = (portalDetail.components || [])
    .filter((component) => String(component?.innerType || component?.componentType || '') === 'filter')
    .map(componentId)
    .sort();
  assert.deepEqual(persistedFilterIds, expectedFilterIds, 'saved Admin config must contain the complete scenario matrix');
  assert.deepEqual(publishedFilterIds, expectedFilterIds, 'published Portal detail must contain the complete scenario matrix');
  assert.equal(String(portalDetail.publishRevision), publishRevision);
  assert.equal(String(portalDetail.dashboardConfigRevision), expectedConfigRevision);

  const largeScenario = scenarios.find((scenario) => scenario.name === '500-plus-domain');
  const largeFilterId = componentId(largeScenario.filterComponent);
  const adminOptionsResult = await requestApi(
    `/api/admin/dashboards/${fixtureDashboardId}/filter-options/${largeFilterId}`,
    { method: 'POST', token },
  );
  const portalOptionsResult = await requestApi(
    `/api/portal/dashboards/${fixtureDashboardId}/filter-options/${largeFilterId}`,
    { method: 'POST', token, body: { publishRevision } },
  );
  const adminOptions = adminOptionsResult.data;
  const portalOptions = portalOptionsResult.data;
  assert.equal(adminOptions.truncated, true);
  assert.equal(portalOptions.truncated, true);
  assert.equal(adminOptions.options.length, 500);
  assert.equal(portalOptions.options.length, 500);
  assert.deepEqual(portalOptions.options, adminOptions.options, 'saved Admin and frozen Portal must share the 500-value ordered domain');
  assert.equal(portalOptions.sourceRevision, adminOptions.sourceRevision);
  assert.equal(portalOptions.sourceFingerprint, adminOptions.sourceFingerprint);

  const identity = {
    dashboardId: fixtureDashboardId,
    dashboardConfigRevision: expectedConfigRevision,
    publishRevision,
    dataRevision: String(portalDetail.dataRevision || ''),
    permissionRevision: String(portalDetail.permissionRevision || ''),
  };
  for (const scenario of scenarios) scenario.fixtureIdentity = identity;
  return {
    dashboardId: fixtureDashboardId,
    dashboardCode: filterMatrixDashboardCode,
    config: persistedConfig,
    scenarios,
    draftApiEvidence,
    sourceProbe: {
      ...sourceProbe,
      target: componentId(sourceProbe.target),
      options: sourceProbe.options.slice(0, 20),
      optionCount: sourceProbe.options.length,
    },
    identity,
    adminOptions: {
      optionCount: adminOptions.options.length,
      truncated: adminOptions.truncated,
      sourceRevision: adminOptions.sourceRevision,
      sourceFingerprint: adminOptions.sourceFingerprint,
      sample: adminOptions.options.slice(0, 20),
    },
    portalOptions: {
      optionCount: portalOptions.options.length,
      truncated: portalOptions.truncated,
      sourceRevision: portalOptions.sourceRevision,
      sourceFingerprint: portalOptions.sourceFingerprint,
      sample: portalOptions.options.slice(0, 20),
    },
  };
}

function parseRequestBody(request) {
  const raw = request.postData();
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function hasActiveFilterPayload(filters) {
  return Object.values(filters || {}).some((conditions) => Array.isArray(conditions) && conditions.length > 0);
}

async function waitForCapturedPayload(requests, expected, afterCount = 0) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const match = requests.slice(afterCount).find((request) => sameJson(request.body?.filters || {}, expected));
    if (match) return match;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
  assert.fail(`expected filter payload was not sent: ${JSON.stringify(expected)}; captured=${JSON.stringify(requests)}`);
}

async function waitForClass(locator, className, present) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const classes = String(await locator.getAttribute('class') || '').split(/\s+/);
    if (classes.includes(className) === present) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 50));
  }
  assert.fail(`expected class ${className} present=${present}`);
}

const expectClassAbsent = (locator, className) => waitForClass(locator, className, false);
const expectClassPresent = (locator, className) => waitForClass(locator, className, true);

async function installScenarioRoutes(page, scenario) {
  const dataRequests = [];
  let optionAttempts = 0;
  let portalRevision = null;
  const diagnostics = {
    persistedSurfaceLoads: [],
    optionResponses: [],
    consoleErrors: [],
    pageErrors: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => diagnostics.pageErrors.push(error.message));
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = request.url();
    const method = request.method();
    const isAdminConfig = method === 'GET' && new RegExp(`/api/admin/dashboards/${dashboardId}/config(?:\\?|$)`).test(url);
    const isPortalDetail = method === 'GET' && new RegExp(`/api/portal/dashboards/${dashboardId}(?:\\?|$)`).test(url);
    if (isAdminConfig || isPortalDetail) {
      const response = await route.fetch();
      const payload = await response.json();
      const root = envelopeData(payload);
      const persistedFilters = (root?.components || root?.dashboardSnapshot?.components || [])
        .filter((component) => String(component?.innerType || component?.componentType || '') === 'filter')
        .map(componentId);
      assert.ok(
        persistedFilters.includes(componentId(scenario.filterComponent)),
        `${isAdminConfig ? 'Admin config' : 'Portal detail'} must load the persisted scenario filter`,
      );
      if (isPortalDetail) {
        portalRevision = {
          dashboardId: String(root.dashboardId || dashboardId),
          publishRevision: String(root.publishRevision || ''),
          dashboardConfigRevision: String(root.dashboardConfigRevision || ''),
          dataRevision: String(root.dataRevision || ''),
          permissionRevision: String(root.permissionRevision || ''),
          presentationPolicyVersion: root.presentationPolicyVersion,
          presentationPolicyFingerprint: root.presentationPolicyFingerprint,
        };
      }
      diagnostics.persistedSurfaceLoads.push({
        url,
        filterId: componentId(scenario.filterComponent),
        persisted: true,
        revision: isPortalDetail ? portalRevision : null,
      });
      await route.fulfill({ response, json: payload });
      return;
    }
    if (method === 'POST' && url.includes(`/filter-options/${componentId(scenario.filterComponent)}`)) {
      optionAttempts += 1;
      if (scenario.failFirstOptionRequest && optionAttempts === 1) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          json: apiEnvelope(null, 'QA 首次选项请求失败'),
        });
        return;
      }
      const response = await route.fetch();
      const payload = await response.json();
      const root = envelopeData(payload);
      diagnostics.optionResponses.push({
        status: response.status(),
        optionCount: Array.isArray(root?.options) ? root.options.length : 0,
        truncated: root?.truncated,
        sourceRevision: root?.sourceRevision,
        sourceFingerprint: root?.sourceFingerprint,
      });
      await route.fulfill({ response, json: payload });
      return;
    }
    const isDashboardData = method === 'POST' && (
      new RegExp(`/api/admin/dashboards/${dashboardId}/preview(?:\\?|$)`).test(url)
      || new RegExp(`/api/portal/dashboards/${dashboardId}/data(?:\\?|$)`).test(url)
    );
    if (isDashboardData) {
      const body = parseRequestBody(request);
      const activeFilterRequest = hasActiveFilterPayload(body.filters);
      const clearedFilterRequest = !activeFilterRequest
        && dataRequests.some((entry) => entry.resultEvidence);
      if (activeFilterRequest || clearedFilterRequest) {
        const response = await route.fetch();
        const payload = await response.json();
        const requestedComponentIds = activeFilterRequest
          ? Object.keys(body.filters || {})
          : (Array.isArray(body.componentIds) ? body.componentIds.map(String) : []);
        const resultEvidence = summarizeDashboardFilterResult(payload, requestedComponentIds);
        dataRequests.push({
          url,
          body,
          responseStatus: response.status(),
          apiCode: payload?.code ?? null,
          resultEvidence,
        });
        await route.fulfill({ response, json: payload });
        return;
      }
      await route.continue();
      return;
    }
    await route.continue();
  });
  return { dataRequests, optionAttempts: () => optionAttempts, diagnostics };
}

async function readAndChooseOptions(page, host, filterType, useKeyboard = false) {
  if (filterType === 'checkbox') {
    const options = host.locator('[data-filter-option]');
    await options.first().waitFor({ state: 'visible', timeout: 10_000 });
    const optionValues = await options.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-filter-option-value')));
    const optionDom = await options.first().evaluate((node) => ({ tag: node.tagName, className: node.className }));
    if (useKeyboard && optionDom.tag === 'INPUT') {
      await options.first().focus();
      await options.first().press('Space');
    } else if (optionDom.tag === 'INPUT') await options.first().check();
    else await options.first().click();
    return { optionValues, optionDom };
  }
  const control = host.locator('[data-filter-control]').first();
  await control.click();
  const dropdown = page.locator('.ant-select-dropdown:visible').last();
  await dropdown.waitFor({ state: 'visible', timeout: 10_000 });
  const options = dropdown.locator('[data-filter-option]');
  await options.first().waitFor({ state: 'visible', timeout: 10_000 });
  const optionValues = await options.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-filter-option-value')));
  await options.first().click();
  return { optionValues, optionDom: null };
}

async function interactWithScenario(page, host, scenario, surfaceName) {
  if (scenario.filterType === 'select' || scenario.filterType === 'checkbox') {
    return readAndChooseOptions(
      page,
      host,
      scenario.filterType,
      surfaceName === 'admin-editor' && scenario.filterType === 'checkbox',
    );
  }
  if (scenario.filterType === 'input') {
    const input = host.locator('input').first();
    if (surfaceName === 'admin-editor') {
      await input.fill('');
      await input.pressSequentially(String(scenario.selectedValue));
    } else {
      await input.fill(String(scenario.selectedValue));
    }
    await input.press('Tab');
    return { optionValues: [], optionDom: null };
  }
  const control = host.locator('[data-filter-control]').first();
  await control.click();
  const dropdown = page.locator('.ant-picker-dropdown:visible').last();
  await dropdown.locator('td[title="2026-07-01"].ant-picker-cell-in-view').click();
  await dropdown.locator('td[title="2026-07-29"].ant-picker-cell-in-view').click();
  return { optionValues: [], optionDom: null };
}

function expectedPayloadForScenario(scenario, value = scenario.selectedValue) {
  if (scenario.targetMappings.length === 0 || value === undefined) return {};
  return Object.fromEntries(scenario.targetMappings.map((mapping) => [
    mapping.componentId,
    [{ field: mapping.field, operator: scenario.operator, value }],
  ]));
}

async function runRealSurfaceScenario(context, surface, scenario) {
  const page = await context.newPage();
  const routing = await installScenarioRoutes(page, scenario);
  try {
    console.log(`[filter-qa] ${scenario.name} / ${surface.name}`);
    await page.goto(surface.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const filterId = componentId(scenario.filterComponent);
    const host = page.locator(`[data-dashboard-filter-id="${filterId}"]`).first();
    await host.waitFor({ state: 'visible', timeout: 60_000 });
    const control = host.locator('[data-filter-control]');
    assert.equal(await control.count(), 1, `${surface.name}/${scenario.name} must expose exactly one real control hook`);
    if (scenario.failFirstOptionRequest) {
      await page.waitForFunction(
        (id) => document.querySelector(`[data-dashboard-filter-id="${id}"]`)?.getAttribute('data-filter-state') === 'error',
        filterId,
        { timeout: 15_000 },
      );
      await host.getByRole('button', { name: '重试' }).click();
    }
    await page.waitForFunction(
      (id) => ['ready', 'empty'].includes(document.querySelector(`[data-dashboard-filter-id="${id}"]`)?.getAttribute('data-filter-state') || ''),
      filterId,
      { timeout: 20_000 },
    );
    assert.equal(Number(await host.getAttribute('data-filter-option-count') || 0), scenario.expectedOptionCount);
    if (scenario.optionSourceIdentity) {
      assert.ok(routing.diagnostics.optionResponses.length > 0, `${surface.name}/${scenario.name} must request real options`);
      for (const optionResponse of routing.diagnostics.optionResponses) {
        assert.equal(optionResponse.sourceRevision, scenario.optionSourceIdentity.sourceRevision);
        assert.equal(optionResponse.sourceFingerprint, scenario.optionSourceIdentity.sourceFingerprint);
      }
    }
    const beforeInteractionCount = routing.dataRequests.length;
    const interaction = await interactWithScenario(page, host, scenario, surface.name);
    const optionValues = interaction.optionValues;
    routing.diagnostics.interaction = {
      optionDom: interaction.optionDom,
      observedFilterValue: await host.getAttribute('data-filter-value'),
    };
    const selectedPayload = expectedPayloadForScenario(
      scenario,
      scenario.action === 'select-and-clear' ? scenario.options[0].value : scenario.selectedValue,
    );
    let selectedResultRequest = null;
    let clearedResultRequest = null;
    if (scenario.targetMappings.length === 0) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 1_000));
      assert.equal(
        routing.dataRequests.length,
        beforeInteractionCount,
        `${surface.name}/${scenario.name} must not refresh data without targets`,
      );
    } else {
      selectedResultRequest = await waitForCapturedPayload(routing.dataRequests, selectedPayload, beforeInteractionCount);
    }
    let expectedFilterPayload = selectedPayload;
    if (scenario.action === 'select-and-clear') {
      const beforeClearCount = routing.dataRequests.length;
      await host.locator('.ant-select-clear').click();
      expectedFilterPayload = {};
      clearedResultRequest = await waitForCapturedPayload(routing.dataRequests, expectedFilterPayload, beforeClearCount);
    }
    const filterPayload = scenario.targetMappings.length === 0
      ? {}
      : routing.dataRequests.at(-1)?.body?.filters || {};
    assert.deepEqual(filterPayload, expectedFilterPayload, `${surface.name}/${scenario.name} filter payload mismatch`);
    const resultRequest = selectedResultRequest || clearedResultRequest;
    const resultEvidence = selectedResultRequest?.resultEvidence || clearedResultRequest?.resultEvidence || null;
    const clearedResultEvidence = clearedResultRequest?.resultEvidence || null;
    if (scenario.targetMappings.length > 0) {
      assert.ok(resultEvidence, `${surface.name}/${scenario.name} must capture a real backend result`);
      assert.ok(
        [200, 201].includes(Number(resultRequest.responseStatus)),
        `${surface.name}/${scenario.name} backend status must be successful`,
      );
      assert.equal(resultRequest.apiCode, 0, `${surface.name}/${scenario.name} backend envelope must succeed`);
      assert.ok(
        resultEvidence.components.every((component) => !component.missing && !component.error),
        `${surface.name}/${scenario.name} backend result must contain every target without errors`,
      );
      assert.equal(
        resultEvidence.revision.dashboardConfigRevision,
        scenario.fixtureIdentity.dashboardConfigRevision,
        `${surface.name}/${scenario.name} must use the saved config revision`,
      );
      assert.equal(resultEvidence.revision.dataRevision, scenario.fixtureIdentity.dataRevision);
      assert.equal(resultEvidence.revision.permissionRevision, scenario.fixtureIdentity.permissionRevision);
      if (surface.name === 'portal') {
        const requestPublishRevision = String(resultRequest.body.publishRevision || '');
        const persistedPortalLoad = routing.diagnostics.persistedSurfaceLoads.find((entry) => entry.revision);
        assert.ok(persistedPortalLoad, `${surface.name}/${scenario.name} must capture Portal detail identity`);
        assert.equal(requestPublishRevision, scenario.fixtureIdentity.publishRevision);
        assert.equal(persistedPortalLoad.revision.publishRevision, scenario.fixtureIdentity.publishRevision);
        assert.equal(resultEvidence.revision.publishRevision, scenario.fixtureIdentity.publishRevision);
      }
      assert.ok(
        resultEvidence.components.every((component) => component.sourceRevision && component.sourceFingerprint),
        `${surface.name}/${scenario.name} must expose source revision and fingerprint from the data response`,
      );
      if (scenario.action === 'select-and-clear') {
        assert.ok(clearedResultEvidence, `${surface.name}/${scenario.name} must capture the real cleared result`);
        assert.deepEqual(clearedResultRequest.body.filters || {}, {});
        assert.notEqual(
          resultEvidence.resultSignature,
          clearedResultEvidence.resultSignature,
          `${surface.name}/${scenario.name} NULL selection must change the real result before clear`,
        );
      }
    }
    if (surface.name === 'admin-editor' && (scenario.filterType === 'input' || scenario.filterType === 'checkbox')) {
      const editorComponent = host.locator('xpath=ancestor::*[@data-component-id]').first();
      await expectClassAbsent(editorComponent, 'is-active');
      if (scenario.name === 'input') {
        await editorComponent.focus();
        await editorComponent.press('Enter');
        await expectClassPresent(editorComponent, 'is-active');
      }
    }
    const expectedOptionValues = scenario.options.slice(0, optionValues.length).map((option) => JSON.stringify(option.value));
    assert.deepEqual(optionValues, expectedOptionValues, `${surface.name}/${scenario.name} option values mismatch`);
    if (scenario.failFirstOptionRequest) assert.equal(routing.optionAttempts(), 2, `${surface.name} must retry once`);
    return {
      surface: surface.name,
      type: await host.getAttribute('data-filter-control-type'),
      sourceMode: await host.getAttribute('data-filter-option-source-mode'),
      state: await host.getAttribute('data-filter-state'),
      optionCount: Number(await host.getAttribute('data-filter-option-count') || 0),
      optionValues,
      filterPayload,
      resultSignature: resultEvidence?.resultSignature || null,
      resultEvidence,
      clearedResultSignature: clearedResultEvidence?.resultSignature || null,
      clearedResultEvidence,
      optionAttempts: routing.optionAttempts(),
      persistedSurfaceLoads: routing.diagnostics.persistedSurfaceLoads,
      optionResponses: routing.diagnostics.optionResponses,
      dataRequestPublishRevision: resultRequest?.body?.publishRevision ?? null,
    };
  } catch (error) {
    const bodyText = await page.locator('body').innerText().catch(() => '');
    throw new Error(
      `${scenario.name}/${surface.name}: ${error?.message || String(error)}\n`
      + `url=${page.url()} diagnostics=${JSON.stringify(routing.diagnostics)} body=${bodyText.slice(0, 1000)}`,
      { cause: error },
    );
  } finally {
    await page.close();
  }
}

async function runRealScenarioAcrossSurfaces(context, scenario) {
  const surfaces = [];
  for (const surface of realSurfaceDefinitions().filter((item) => !requestedSurface || item.name === requestedSurface)) {
    surfaces.push(await runRealSurfaceScenario(context, surface, scenario));
  }
  assert.ok(surfaces.length > 0, `QA_SURFACE did not match a real surface: ${requestedSurface}`);
  const baseline = surfaces[0];
  for (const surfaceEvidence of surfaces.slice(1)) {
    assert.equal(surfaceEvidence.type, baseline.type, `${scenario.name} control type must match across surfaces`);
    assert.equal(surfaceEvidence.sourceMode, baseline.sourceMode, `${scenario.name} source mode must match across surfaces`);
    assert.equal(surfaceEvidence.optionCount, baseline.optionCount, `${scenario.name} total option count must match across surfaces`);
    const comparableOptionCount = Math.min(surfaceEvidence.optionValues.length, baseline.optionValues.length);
    assert.deepEqual(
      surfaceEvidence.optionValues.slice(0, comparableOptionCount),
      baseline.optionValues.slice(0, comparableOptionCount),
      `${scenario.name} virtualized optionValues must share the same ordered prefix`,
    );
    assert.deepEqual(surfaceEvidence.filterPayload, baseline.filterPayload, `${scenario.name} filterPayload must match across surfaces`);
    assert.deepEqual(
      surfaceEvidence.resultSignature,
      baseline.resultSignature,
      `${scenario.name} resultSignature must match across surfaces: ${JSON.stringify({
        baselineSurface: baseline.surface,
        baseline: baseline.resultEvidence,
        candidateSurface: surfaceEvidence.surface,
        candidate: surfaceEvidence.resultEvidence,
      })}`,
    );
    assert.equal(
      surfaceEvidence.clearedResultSignature,
      baseline.clearedResultSignature,
      `${scenario.name} cleared result identity must match across surfaces`,
    );
  }
  return { name: scenario.name, status: 'passed', surfaces };
}

async function resolvePermissionFixtureDashboard(adminToken) {
  const result = await requestApi(
    `/api/admin/dashboards?pageNo=1&pageSize=100&keyword=${encodeURIComponent(permissionDashboardCode)}`,
    { token: adminToken },
  );
  const dashboard = (result.data?.list || []).find((item) => item.dashboardCode === permissionDashboardCode);
  assert.ok(
    dashboard,
    `permission fixture ${permissionDashboardCode} is missing; run node tools/dashboardFilterPermissionFixture.mjs`,
  );
  const fixtureDashboardId = String(dashboard.dashboardId || dashboard.id || '').trim();
  assert.ok(fixtureDashboardId, 'permission fixture must expose dashboardId');
  assert.equal(String(dashboard.status), 'published', 'permission fixture must be published');
  return { dashboardId: fixtureDashboardId, dashboardCode: permissionDashboardCode };
}

function optionValues(result) {
  return (Array.isArray(result?.options) ? result.options : []).map((option) => option?.value);
}

function payloadForFilterComponent(filterComponent, value) {
  const config = filterComponent?.filterConfig || {};
  const operator = config.filterType === 'checkbox' ? 'in'
    : config.filterType === 'input' ? 'contains'
      : config.filterType === 'dateRange' ? 'between'
        : 'eq';
  return Object.fromEntries((config.targetMappings || []).map((mapping) => [
    String(mapping.componentId),
    [{ field: String(mapping.field), operator, value }],
  ]));
}

async function runRestrictedPortalSelection(browser, restrictedToken, fixture) {
  const restrictedContext = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  await restrictedContext.addInitScript((value) => localStorage.setItem('accessToken', value), restrictedToken);
  const page = await restrictedContext.newPage();
  const dataRequests = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST'
      && request.url().includes(`/api/portal/dashboards/${fixture.dashboardId}/data`)
    ) {
      dataRequests.push({ url: request.url(), body: parseRequestBody(request) });
    }
  });
  try {
    await page.goto(`${portalBase}/dashboards/${fixture.dashboardId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    const host = page.locator(`[data-dashboard-filter-id="${fixture.filterId}"]`).first();
    await host.waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForFunction(
      (id) => document.querySelector(`[data-dashboard-filter-id="${id}"]`)?.getAttribute('data-filter-state') === 'ready',
      fixture.filterId,
      { timeout: 30_000 },
    );
    assert.equal(
      Number(await host.getAttribute('data-filter-option-count') || 0),
      fixture.restrictedOptionValues.length,
      'restricted Portal must render the permission-limited option count',
    );
    const beforeInteractionCount = dataRequests.length;
    const responsePromise = page.waitForResponse((response) => (
      response.request().method() === 'POST'
      && response.url().includes(`/api/portal/dashboards/${fixture.dashboardId}/data`)
    ), { timeout: 60_000 });
    const interaction = await readAndChooseOptions(page, host, 'select');
    assert.deepEqual(
      interaction.optionValues,
      fixture.restrictedOptionValues.map((value) => JSON.stringify(value)),
      'restricted Portal must expose exactly the permission-limited option values',
    );
    const expectedPayload = payloadForFilterComponent(fixture.filterComponent, fixture.allowedValue);
    const request = await waitForCapturedPayload(dataRequests, expectedPayload, beforeInteractionCount);
    const response = await responsePromise;
    const responsePayload = await response.json();
    const resultEvidence = summarizeDashboardFilterResult(responsePayload, Object.keys(expectedPayload));
    assert.ok(
      resultEvidence.components.every((component) => !component.missing && !component.error),
      'restricted Portal result must contain every target without errors',
    );
    return {
      filterPayload: request.body.filters,
      optionValues: interaction.optionValues,
      publishRevision: request.body.publishRevision,
      resultSignature: resultEvidence.resultSignature,
      resultEvidence,
    };
  } finally {
    await restrictedContext.close();
  }
}

async function collectRestrictedUserEvidence(adminToken, browser) {
  const restrictedToken = process.env.QA_RESTRICTED_AUTH_TOKEN
    || await login(process.env.QA_RESTRICTED_USERNAME || 'tmall_test', process.env.QA_RESTRICTED_PASSWORD || 'tmall123');
  assert.notEqual(restrictedToken, adminToken, 'permission QA must use a distinct restricted identity');
  const permissionFixture = await resolvePermissionFixtureDashboard(adminToken);
  const adminDetailResult = await requestApi(
    `/api/portal/dashboards/${permissionFixture.dashboardId}`,
    { token: adminToken },
  );
  const restrictedDetailResult = await requestApi(
    `/api/portal/dashboards/${permissionFixture.dashboardId}`,
    { token: restrictedToken },
  );
  const adminDetail = adminDetailResult.data;
  const restrictedDetail = restrictedDetailResult.data;
  assert.equal(
    restrictedDetail.publishRevision,
    adminDetail.publishRevision,
    'permission comparison must use one published revision',
  );
  const filterComponent = (restrictedDetail.components || []).find((component) => (
    String(component?.innerType || component?.componentType || '') === 'filter'
    && component?.filterConfig?.optionSource?.mode === 'field'
  ));
  assert.ok(filterComponent, 'permission fixture must expose one published field-backed filter');
  const filterId = componentId(filterComponent);
  const optionBody = { publishRevision: restrictedDetail.publishRevision };
  const adminOptionsResult = await requestApi(
    `/api/portal/dashboards/${permissionFixture.dashboardId}/filter-options/${filterId}`,
    { method: 'POST', token: adminToken, body: optionBody },
  );
  const restrictedOptionsResult = await requestApi(
    `/api/portal/dashboards/${permissionFixture.dashboardId}/filter-options/${filterId}`,
    { method: 'POST', token: restrictedToken, body: optionBody },
  );
  const adminOptionValues = optionValues(adminOptionsResult.data);
  const restrictedOptionValues = optionValues(restrictedOptionsResult.data);
  const restrictedKeys = new Set(restrictedOptionValues.map((value) => JSON.stringify(value)));
  const adminKeys = new Set(adminOptionValues.map((value) => JSON.stringify(value)));
  assert.ok(restrictedOptionValues.length > 0, 'restricted option domain must remain usable');
  assert.ok(
    restrictedOptionValues.every((value) => adminKeys.has(JSON.stringify(value))),
    'restricted options must be a subset of the admin domain',
  );
  assert.ok(
    restrictedOptionValues.length < adminOptionValues.length,
    'row permission must remove at least one option from the restricted domain',
  );
  const excludedOptionValues = adminOptionValues.filter((value) => !restrictedKeys.has(JSON.stringify(value)));
  assert.ok(excludedOptionValues.length > 0, 'permission evidence must name an excluded value');
  const portalSelection = await runRestrictedPortalSelection(browser, restrictedToken, {
    dashboardId: permissionFixture.dashboardId,
    filterId,
    filterComponent,
    restrictedOptionValues,
    allowedValue: restrictedOptionValues[0],
  });
  return {
    status: 'passed',
    username: process.env.QA_RESTRICTED_USERNAME || 'tmall_test',
    dashboardId: permissionFixture.dashboardId,
    dashboardCode: permissionFixture.dashboardCode,
    filterId,
    publishRevision: restrictedDetail.publishRevision,
    permissionRevision: restrictedDetail.permissionRevision,
    adminOptionValues,
    restrictedOptionValues,
    excludedOptionValues,
    portalSelection,
  };
}

const evidence = {
  ok: false,
  dashboardId: null,
  sourceDashboardId,
  fixture: null,
  generatedAt: new Date().toISOString(),
  scenarioNames,
  contractEvidence: [],
  draftApiEvidence: [],
  isolatedRendererEvidence: null,
  realSurfaceScenarios: [],
  restrictedUserEvidence: null,
  surfaces: {},
  matrix: [],
};

let browser;
let context;
try {
  evidence.contractEvidence = collectContractEvidence();
  const token = process.env.QA_AUTH_TOKEN || await login();
  const sourceConfigResult = await requestApi(`/api/admin/dashboards/${sourceDashboardId}/config`, { token });
  const fixture = await ensureFilterMatrixFixture(token, sourceConfigResult.data);
  dashboardId = fixture.dashboardId;
  evidence.dashboardId = dashboardId;
  evidence.fixture = {
    dashboardId: fixture.dashboardId,
    dashboardCode: fixture.dashboardCode,
    identity: fixture.identity,
    sourceProbe: fixture.sourceProbe,
    adminOptions: fixture.adminOptions,
    portalOptions: fixture.portalOptions,
  };
  const config = fixture.config;
  const filters = (config.components || []).filter((component) =>
    String(component?.innerType || component?.componentType || '') === 'filter');
  const filterId = requestedFilterId || componentId(filters[0]);
  assert.ok(filterId, `dashboard ${dashboardId} must contain at least one filter`);
  assert.ok(filters.some((filter) => componentId(filter) === filterId), `filter ${filterId} must exist in dashboard config`);
  evidence.filterId = filterId;
  evidence.draftApiEvidence = fixture.draftApiEvidence;
  const scenarios = fixture.scenarios
    .filter((scenario) => !requestedScenario || scenario.name === requestedScenario);
  const permissionOnly = requestedScenario === 'permission-restricted';
  assert.ok(
    scenarios.length > 0 || permissionOnly,
    `QA_SCENARIO did not match a real-surface scenario: ${requestedScenario}`,
  );

  browser = await launchBrowser();
  context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  await context.addInitScript((value) => localStorage.setItem('accessToken', value), token);
  const page = await context.newPage();
  evidence.isolatedRendererEvidence = await mountIsolatedRendererFixture(page);
  await page.close();
  for (const scenario of scenarios) {
    evidence.realSurfaceScenarios.push(await runRealScenarioAcrossSurfaces(context, scenario));
  }
  evidence.restrictedUserEvidence = await collectRestrictedUserEvidence(token, browser);

  const executedScenarios = new Map();
  for (const scenario of evidence.realSurfaceScenarios) executedScenarios.set(scenario.name, scenario);
  for (const draft of evidence.draftApiEvidence) {
    assert.ok(draft.optionCount > 0, `${draft.name} must execute a real option query`);
    if (!executedScenarios.has(draft.name)) {
      executedScenarios.set(draft.name, { name: draft.name, status: 'passed', evidence: draft });
    }
  }
  executedScenarios.set('permission-restricted', {
    name: 'permission-restricted',
    status: evidence.restrictedUserEvidence.status,
    evidence: evidence.restrictedUserEvidence,
  });
  const requiredScenarioNames = requestedScenario ? [requestedScenario] : scenarioNames;
  evidence.matrix = requiredScenarioNames.map((name) => {
    const result = executedScenarios.get(name);
    assert.ok(result, `scenario ${name} was not executed`);
    assert.equal(result.status, 'passed', `scenario ${name} did not pass`);
    return { name, status: result.status, evidence: result.evidence || `realSurfaceScenarios.${name}` };
  });
  evidence.ok = true;
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ ok: true, filterId, evidencePath }, null, 2));
} catch (error) {
  evidence.error = error?.stack || error?.message || String(error);
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
  throw error;
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
}
