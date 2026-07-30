import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const apiBase = (process.env.QA_API_BASE || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.QA_ADMIN_BASE || process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.QA_PORTAL_BASE || process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = process.env.QA_DASHBOARD_ID || process.env.DASHBOARD_ID || '20';
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const artifactDir = resolve('artifacts/chart-runtime-consistency');
const evidencePath = resolve(artifactDir, 'dashboard-null-category-interaction-qa.json');

const QA_SOURCE_ID = 'qa_null_category_source';
const QA_TARGET_ID = 'qa_null_category_target';
const QA_ANALYSIS_ID = 'qa_null_category_analysis';
const QA_INPUT_NODE_ID = 'qa_null_category_out';
const QA_PAGE_ID = 'qa_null_category_page';
const QA_FIELD = 'qa_nullable_department';
const QA_MEASURE = 'qa_sales';
const QA_NULL_DATA_INDEX = 1;

const sourceRows = [
  { [QA_FIELD]: '', [QA_MEASURE]: 7 },
  { [QA_FIELD]: null, [QA_MEASURE]: 23 },
  { [QA_FIELD]: '有效类目', [QA_MEASURE]: 11 },
];

const targetRows = [
  { [QA_FIELD]: '', [QA_MEASURE]: 70 },
  { [QA_FIELD]: null, [QA_MEASURE]: 230 },
  { [QA_FIELD]: '有效类目', [QA_MEASURE]: 110 },
];

function qaFieldDefinitions() {
  return [
    {
      code: QA_FIELD,
      name: '空类目部门',
      type: 'string',
      fieldType: 'string',
      origin: 'dataset',
      businessFieldCode: QA_FIELD,
      businessFieldName: '空类目部门',
      physicalFieldName: QA_FIELD,
      sourceTable: 'qa_null_category_table',
      sourceTableName: 'qa_null_category_table',
    },
    {
      code: QA_MEASURE,
      name: '销售额',
      type: 'number',
      fieldType: 'number',
      origin: 'dataset',
      businessFieldCode: QA_MEASURE,
      businessFieldName: '销售额',
      physicalFieldName: QA_MEASURE,
      sourceTable: 'qa_null_category_table',
      sourceTableName: 'qa_null_category_table',
    },
  ];
}

function qaAnalysisTableDetail() {
  return {
    id: QA_ANALYSIS_ID,
    analysisTableId: QA_ANALYSIS_ID,
    tableCode: QA_ANALYSIS_ID,
    tableName: 'QA 空类目分析表',
    datasetId: 'qa_null_category_dataset',
    inputNodeId: QA_INPUT_NODE_ID,
    updatedAt: '2026-07-27T00:00:00.000Z',
    flowConfig: {
      version: 2,
      nodes: [
        {
          id: QA_INPUT_NODE_ID,
          type: 'input',
          data: { datasetId: 'qa_null_category_dataset' },
        },
      ],
      edges: [],
    },
  };
}

function qaDatasetPreview() {
  const rows = [...sourceRows, ...targetRows];
  return {
    datasetId: 'qa_null_category_dataset',
    datasetName: 'QA 空类目数据集',
    fields: qaFieldDefinitions(),
    rows: deepClone(rows),
    tables: ['qa_null_category_table'],
    tableRowCounts: { qa_null_category_table: rows.length },
    total: rows.length,
    pageNo: 1,
    pageSize: rows.length,
    previewDate: null,
    warning: null,
  };
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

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
  if (!response.ok || !token) {
    throw new Error(`login failed: ${response.status} ${JSON.stringify(json)}`);
  }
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

async function installToken(page, base, token) {
  void base;
  await page.addInitScript((value) => {
    window.localStorage.setItem('accessToken', value);
  }, token);
}

async function settleTwoFrames(page) {
  await page.evaluate(() => new Promise((resolveFrame) => {
    requestAnimationFrame(() => requestAnimationFrame(resolveFrame));
  }));
}

function isRecord(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function unwrapEnvelope(payload) {
  return isRecord(payload) && Object.prototype.hasOwnProperty.call(payload, 'data')
    ? payload.data
    : payload;
}

function wrapLike(originalPayload, data) {
  return isRecord(originalPayload) && Object.prototype.hasOwnProperty.call(originalPayload, 'data')
    ? {
        ...originalPayload,
        code: Number(originalPayload.code ?? 0),
        message: typeof originalPayload.message === 'string' ? originalPayload.message : 'success',
        data,
      }
    : data;
}

function jsonResponse(status, payload) {
  return {
    status: status >= 200 && status < 600 ? status : 200,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  };
}

function qaChartSpec(componentId, title) {
  return {
    id: componentId,
    version: 2,
    chartType: 'bar',
    title,
    dataSource: {
      kind: 'analysis',
      analysisTableId: QA_ANALYSIS_ID,
      inputNodeId: QA_INPUT_NODE_ID,
      datasetId: 'qa_null_category_dataset',
    },
    dimensions: [{ id: QA_FIELD, field: QA_FIELD, displayName: '空类目部门' }],
    measures: [{
      id: QA_MEASURE,
      kind: 'value',
      field: QA_MEASURE,
      aggregation: 'SUM',
      displayName: '销售额',
      format: { decimalPlaces: 0 },
      color: componentId === QA_SOURCE_ID ? '#1677FF' : '#FA8C16',
      colorOpacity: 100,
    }],
    encodings: { x: [QA_FIELD], y: [QA_MEASURE] },
    visual: {
      label: { visible: true, position: 'outside' },
      axis: { showGrid: true, softenAxis: true },
      bar: { widthMode: 'auto', categoryGapPercent: 20, seriesGapPercent: 0, fillMode: 'solid' },
    },
    interaction: {},
  };
}

function qaViewConfig(componentId, title, isSource) {
  const spec = qaChartSpec(componentId, title);
  return {
    datasetId: 'qa_null_category_dataset',
    analysisTableId: QA_ANALYSIS_ID,
    inputNodeId: QA_INPUT_NODE_ID,
    chartType: 'bar',
    title,
    xField: [QA_FIELD],
    yFields: [{
      field: QA_MEASURE,
      aggregation: 'SUM',
      displayName: '销售额',
      decimalPlaces: 0,
      color: isSource ? '#1677FF' : '#FA8C16',
      colorOpacity: 100,
    }],
    barMeasures: [{
      field: QA_MEASURE,
      aggregation: 'SUM',
      displayName: '销售额',
      decimalPlaces: 0,
      color: isSource ? '#1677FF' : '#FA8C16',
      colorOpacity: 100,
    }],
    lineMeasures: [],
    tableFields: [QA_FIELD, QA_MEASURE],
    metricItems: [],
    sortField: '',
    sortDirection: '',
    analysisFilters: [],
    availableFilterFields: [QA_FIELD, QA_MEASURE],
    showLabel: true,
    showGridLines: true,
    labelPosition: 'outside',
    bar: { widthMode: 'auto', categoryGapPercent: 20, seriesGapPercent: 0, fillMode: 'solid' },
    chartSpec: spec,
    chartSpecSnapshot: spec,
    queryPlan: {
      chartId: componentId,
      inputNodeId: QA_INPUT_NODE_ID,
      dimensions: [{ id: QA_FIELD, field: QA_FIELD }],
      measures: [{ id: QA_MEASURE, kind: 'value', field: QA_MEASURE, aggregation: 'SUM' }],
      filters: [],
      orderBy: [{ field: QA_FIELD, direction: 'asc' }],
      requiredFields: [QA_FIELD, QA_MEASURE],
      cacheFields: [QA_FIELD, QA_MEASURE],
      fingerprint: `qa-null-category:${componentId}`,
    },
    clickLinkage: isSource
      ? {
          mode: 'single',
          enabled: true,
          sourceField: QA_FIELD,
          targets: [{ componentId: QA_TARGET_ID, targetField: QA_FIELD }],
        }
      : {
          mode: 'single',
          enabled: false,
          sourceField: '',
          targets: [],
        },
    drilldown: { enabled: false, levels: [] },
  };
}

function qaBusinessSlotGeometry(componentId) {
  if (componentId === QA_SOURCE_ID) {
    return { x: 0, y: 9, sizeX: 48, sizeY: 20, width: 960, height: 400 };
  }
  return { x: 72, y: 9, sizeX: 24, sizeY: 20, width: 480, height: 400 };
}

function qaComponent(componentId, pageId, input) {
  const isSource = componentId === QA_SOURCE_ID;
  const title = isSource ? '店铺销售 QA 空类目联动来源' : '人员销售 QA 空类目联动目标';
  const geometry = qaBusinessSlotGeometry(componentId);
  return {
    id: componentId,
    componentCode: componentId,
    componentType: 'chart',
    innerType: 'chart',
    component: 'UserView',
    name: '图表',
    label: title,
    title,
    pageId,
    x: geometry.x,
    y: geometry.y,
    sizeX: geometry.sizeX,
    sizeY: geometry.sizeY,
    zIndex: 9999,
    style: {
      width: geometry.width,
      height: geometry.height,
      rotate: 0,
      opacity: 1,
      fontSize: 14,
      color: '#1f2937',
      fontWeight: 'normal',
      textAlign: 'left',
      borderColor: 'transparent',
      borderStyle: 'solid',
      borderWidth: 1,
      borderRadius: 8,
      backgroundColor: 'transparent',
      backgroundImage: null,
      boxShadow: 'none',
    },
    attr: {
      isShow: true,
      isLock: false,
      linkage: { data: [], duration: 0 },
      canvasId: 'canvas-main',
      animations: [],
      events: {},
    },
    commonBackground: {
      borderRadius: 8,
      backgroundColor: 'transparent',
      backgroundImage: null,
      backgroundColorSelect: false,
      backgroundImageEnable: false,
    },
    viewConfig: qaViewConfig(componentId, title, isSource),
    previewData: qaDataComponent(componentId, input?.filteredToNull === true),
    previewPending: false,
  };
}

function qaDataComponent(componentId, filteredToNull = false) {
  const rows = componentId === QA_SOURCE_ID
    ? sourceRows
    : filteredToNull
      ? targetRows.filter((row) => row[QA_FIELD] === null)
      : targetRows;
  return {
    id: componentId,
    componentId,
    componentCode: componentId,
    chartId: componentId,
    rows: deepClone(rows),
    total: rows.length,
    sourceFingerprint: `qa-null-category:${componentId}:${filteredToNull ? 'null-filter' : 'all'}`,
  };
}

function injectQaPage(rawPages) {
  const sourcePages = Array.isArray(rawPages) && rawPages.length
    ? rawPages
    : [{ id: 'page_1', name: '页面1', order: 1 }];
  return [
    { id: QA_PAGE_ID, name: '业务 QA 空类目', order: -999 },
    ...sourcePages.filter((page) => String(page?.id || '') !== QA_PAGE_ID),
  ];
}

function hasNullInteractionFilter(payload) {
  const filters = isRecord(payload?.interactionFilters) ? payload.interactionFilters : {};
  return Object.values(filters).some((items) =>
    Array.isArray(items) && items.some((filter) => filter?.value === null),
  );
}

function hasEmptyInteractionFilters(payload) {
  const filters = isRecord(payload?.interactionFilters) ? payload.interactionFilters : {};
  return Object.keys(filters).length === 0;
}

function hasNullQueryFilter(payload) {
  const queryPlanFilters = Array.isArray(payload?.queryPlan?.filters) ? payload.queryPlan.filters : [];
  const directFilters = Array.isArray(payload?.filters) ? payload.filters : [];
  return [...queryPlanFilters, ...directFilters].some((filter) => filter?.value === null);
}

function hasEmptyQueryFilters(payload) {
  const queryPlanFilters = Array.isArray(payload?.queryPlan?.filters) ? payload.queryPlan.filters : [];
  const directFilters = Array.isArray(payload?.filters) ? payload.filters : [];
  return queryPlanFilters.length === 0 && directFilters.length === 0;
}

function interactionFilterDetails(payload) {
  const filters = isRecord(payload?.interactionFilters) ? payload.interactionFilters : {};
  return Object.entries(filters).flatMap(([targetId, items]) =>
    Array.isArray(items)
      ? items.map((filter) => ({
          targetId,
          field: filter?.field,
          operator: filter?.operator,
          value: filter?.value,
          sourceComponentId: filter?.sourceComponentId,
        }))
      : [],
  );
}

function queryFilterDetails(payload) {
  const queryPlanFilters = Array.isArray(payload?.queryPlan?.filters) ? payload.queryPlan.filters : [];
  const directFilters = Array.isArray(payload?.filters) ? payload.filters : [];
  return [...queryPlanFilters, ...directFilters].map((filter) => ({
    field: filter?.field,
    operator: filter?.operator,
    value: filter?.value,
    sourceComponentId: filter?.sourceComponentId,
  }));
}

function summarizeRequestPayload(url, payload) {
  const isAnalysisQuery = /\/api\/admin\/analysis-tables\/[^/]+\/query(?:\?|$)/.test(url);
  const details = isAnalysisQuery ? queryFilterDetails(payload) : interactionFilterDetails(payload);
  return {
    kind: isAnalysisQuery ? 'analysis-query' : 'dashboard-runtime',
    refreshReason: payload?.refreshReason || '',
    componentIds: Array.isArray(payload?.componentIds) ? payload.componentIds.map(String) : [],
    interactionFilterDetails: interactionFilterDetails(payload),
    queryFilterDetails: queryFilterDetails(payload),
    hasNullInteractionValue: hasNullInteractionFilter(payload),
    hasNullQueryFilter: hasNullQueryFilter(payload),
    emptyInteractionFilters: hasEmptyInteractionFilters(payload),
    emptyQueryFilters: hasEmptyQueryFilters(payload),
    nullValueCount: details.filter((filter) => filter.value === null).length,
  };
}

function summarizeFailureRequest(request) {
  const rawBody = request.postData() || '';
  const payload = parseBody(rawBody) || {};
  return {
    url: request.url(),
    method: request.method(),
    resourceType: request.resourceType(),
    summary: request.method() === 'POST' ? summarizeRequestPayload(request.url(), payload) : undefined,
  };
}

function collectUnexpectedFailures({ failedResponses, requestFailures, pageErrors, consoleMessages }) {
  const responseFailures = (Array.isArray(failedResponses) ? failedResponses : [])
    .filter((item) => Number(item?.status) >= 400)
    .map((item) => ({ source: 'response', ...item }));
  const requestFailureRecords = (Array.isArray(requestFailures) ? requestFailures : [])
    .map((item) => ({ source: 'requestfailed', ...item }));
  const pageErrorRecords = (Array.isArray(pageErrors) ? pageErrors : [])
    .map((item) => ({ source: 'pageerror', ...item }));
  const consoleHttpErrors = (Array.isArray(consoleMessages) ? consoleMessages : [])
    .filter((message) => message?.type === 'error' && /\b(?:4\d\d|5\d\d)\b|Failed to load resource|Internal Server Error/i.test(String(message?.text || '')))
    .map((message) => ({ source: 'console', type: message.type, text: message.text }));
  return [
    ...responseFailures,
    ...requestFailureRecords,
    ...pageErrorRecords,
    ...(responseFailures.length === 0 ? consoleHttpErrors : []),
  ];
}

function parseBody(rawBody) {
  try {
    return rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return null;
  }
}

function includesQaComponentRequest(payload, fallback = false) {
  const ids = Array.isArray(payload?.componentIds) ? payload.componentIds.map(String) : [];
  if (ids.length === 0) return fallback;
  return ids.includes(QA_SOURCE_ID) || ids.includes(QA_TARGET_ID);
}

function dashboardDataForRequest(payload, upstreamData = {}) {
  const requestedIds = Array.isArray(payload?.componentIds) ? payload.componentIds.map(String) : [];
  const includeAll = requestedIds.length === 0;
  const nullFilter = hasNullInteractionFilter(payload);
  const clearFilter = hasEmptyInteractionFilters(payload);
  const upstreamComponents = Array.isArray(upstreamData?.components)
    ? upstreamData.components.filter((component) => {
        const id = String(component?.id || component?.componentId || component?.componentCode || '');
        return id !== QA_SOURCE_ID && id !== QA_TARGET_ID;
      })
    : [];
  const qaComponents = [];
  if (includeAll || requestedIds.includes(QA_SOURCE_ID)) qaComponents.push(qaDataComponent(QA_SOURCE_ID, false));
  if (includeAll || requestedIds.includes(QA_TARGET_ID)) qaComponents.push(qaDataComponent(QA_TARGET_ID, nullFilter ? true : false));
  return {
    ...upstreamData,
    canvasStyle: {
      ...(isRecord(upstreamData?.canvasStyle) ? upstreamData.canvasStyle : {}),
      layoutMode: 'business',
    },
    pages: injectQaPage(upstreamData?.pages),
    currentPageId: QA_PAGE_ID,
    components: [...upstreamComponents, ...qaComponents],
    filters: upstreamData?.filters || {},
    qaNullCategoryApplied: {
      nullFilter,
      clearFilter,
      requestedIds,
    },
  };
}

function analysisQueryDataForRequest(payload) {
  const nullFilter = hasNullQueryFilter(payload);
  return {
    rows: deepClone(nullFilter ? targetRows.filter((row) => row[QA_FIELD] === null) : targetRows),
    total: nullFilter ? 1 : targetRows.length,
    sourceFingerprint: `qa-null-category:analysis-query:${nullFilter ? 'null-filter' : 'all'}`,
  };
}

function injectQaComponents(data, surfaceName) {
  if (!isRecord(data)) return data;
  const pages = injectQaPage(data.pages);
  const currentPageId = QA_PAGE_ID;
  const components = Array.isArray(data.components) ? data.components : [];
  const withoutQaComponents = components.filter((component) => {
    const id = String(component?.id || component?.componentId || component?.componentCode || '');
    return id !== QA_SOURCE_ID && id !== QA_TARGET_ID;
  });
  const layout = Array.isArray(data.layout) ? data.layout : [];
  const withoutQaLayout = layout.filter((item) => {
    const id = String(item?.componentCode || item?.componentId || item?.id || '');
    return id !== QA_SOURCE_ID && id !== QA_TARGET_ID;
  });
  return {
    ...data,
    canvasStyle: {
      ...(isRecord(data.canvasStyle) ? data.canvasStyle : {}),
      layoutMode: 'business',
    },
    currentPageId,
    pages,
    components: [
      qaComponent(QA_SOURCE_ID, currentPageId, { surfaceName }),
      qaComponent(QA_TARGET_ID, currentPageId, { surfaceName }),
      ...withoutQaComponents,
    ],
    layout: [
      { x: 0, y: 9, width: 960, height: 400, zIndex: 9999, componentCode: QA_SOURCE_ID },
      { x: 72, y: 9, width: 480, height: 400, zIndex: 9998, componentCode: QA_TARGET_ID },
      ...withoutQaLayout,
    ],
  };
}

async function fetchRouteJson(route) {
  const response = await route.fetch();
  const text = await response.text();
  return {
    response,
    payload: text ? JSON.parse(text) : {},
  };
}

async function installQaRoutes(page, surfaceName) {
  await page.route(/\/api\/admin\/analysis-tables\/qa_null_category_analysis\/fields(?:\?|$)/, async (route) => {
    await route.fulfill(jsonResponse(200, {
      code: 0,
      message: 'success',
      data: {
        analysisTableId: QA_ANALYSIS_ID,
        fields: qaFieldDefinitions(),
        flowConfig: qaAnalysisTableDetail().flowConfig,
      },
    }));
  });

  await page.route(/\/api\/admin\/analysis-tables\/qa_null_category_analysis(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    await route.fulfill(jsonResponse(200, {
      code: 0,
      message: 'success',
      data: qaAnalysisTableDetail(),
    }));
  });

  await page.route(/\/api\/admin\/datasets\/qa_null_category_dataset\/preview(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    await route.fulfill(jsonResponse(200, {
      code: 0,
      message: 'success',
      data: qaDatasetPreview(),
    }));
  });

  await page.route(/\/api\/admin\/datasets\/qa_null_category_dataset\/fields(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    await route.fulfill(jsonResponse(200, {
      code: 0,
      message: 'success',
      data: qaFieldDefinitions(),
    }));
  });

  await page.route(/\/api\/admin\/datasets\/qa_null_category_dataset\/query(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    const rows = [...sourceRows, ...targetRows];
    await route.fulfill(jsonResponse(200, {
      code: 0,
      message: 'success',
      data: {
        datasetId: 'qa_null_category_dataset',
        tableName: 'qa_null_category_table',
        rows: deepClone(rows),
        total: rows.length,
      },
    }));
  });

  await page.route(/\/api\/admin\/analysis-tables\/qa_null_category_analysis\/query(?:\?|$)/, async (route) => {
    const payload = parseBody(route.request().postData() || '') || {};
    await route.fulfill(jsonResponse(200, {
      code: 0,
      message: 'success',
      data: analysisQueryDataForRequest(payload),
    }));
  });

  await page.route(/\/api\/admin\/dashboards\/[^/]+\/config(?:\?|$)/, async (route) => {
    const { response, payload } = await fetchRouteJson(route);
    const data = unwrapEnvelope(payload);
    await route.fulfill(jsonResponse(response.status(), wrapLike(payload, injectQaComponents(data, surfaceName))));
  });

  await page.route(/\/api\/portal\/dashboards\/[^/]+(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    const url = route.request().url();
    if (/\/(?:data|revisions|recent-view|favorite|export)(?:\?|$)/.test(url)) {
      await route.fallback();
      return;
    }
    const { response, payload } = await fetchRouteJson(route);
    const data = unwrapEnvelope(payload);
    await route.fulfill(jsonResponse(response.status(), wrapLike(payload, injectQaComponents(data, surfaceName))));
  });

  await page.route(/\/api\/(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data)(?:\?|$)/, async (route) => {
    const rawBody = route.request().postData() || '';
    const payload = parseBody(rawBody) || {};
    let upstreamPayload = { code: 0, message: 'success', data: { components: [] } };
    let upstreamStatus = 200;
    try {
      const upstream = await fetchRouteJson(route);
      upstreamPayload = upstream.payload;
      upstreamStatus = upstream.response.status();
    } catch {
      upstreamPayload = { code: 0, message: 'success', data: { components: [] } };
      upstreamStatus = 200;
    }
    const upstreamData = unwrapEnvelope(upstreamPayload) || {};
    const nextData = dashboardDataForRequest(payload, upstreamData);
    await route.fulfill(jsonResponse(upstreamStatus, wrapLike(upstreamPayload, nextData)));
  });
}

async function installNullClickProbe(page) {
  await page.evaluate(async ({ sourceId, nullIndex }) => {
    const resourceUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/echarts_core\.js(?:\?|$)/.test(name));
    if (!resourceUrl) throw new Error('ECharts runtime module not found');
    const { getInstanceByDom } = await import(resourceUrl);

    const optionItems = (value) => Array.isArray(value) ? value : value ? [value] : [];
    const component = () => document.querySelector(`[data-component-id="${sourceId}"]`);
    const host = () => component()?.querySelector('.runtime-chart-echarts');
    const instance = () => {
      const target = host();
      return target ? getInstanceByDom(target) : null;
    };
    const hostMetrics = () => {
      const target = host();
      if (!target) return null;
      const rect = target.getBoundingClientRect();
      const localWidth = Number(target.clientWidth || rect.width || 1);
      const localHeight = Number(target.clientHeight || rect.height || 1);
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        scaleX: rect.width / Math.max(1, localWidth),
        scaleY: rect.height / Math.max(1, localHeight),
      };
    };
    const pointFromGraphic = (chart, metrics, seriesIndex, dataIndex) => {
      const model = chart.getModel?.();
      const seriesModel = model?.getSeriesByIndex?.(seriesIndex) || model?.getSeries?.()?.[seriesIndex];
      const data = seriesModel?.getData?.();
      const count = Math.max(0, Number(data?.count?.()) || 0);
      let renderIndex = dataIndex;
      for (let index = 0; index < count; index += 1) {
        const rawIndex = Number(data?.getRawIndex?.(index));
        if (Number.isFinite(rawIndex) && rawIndex === Number(dataIndex)) {
          renderIndex = index;
          break;
        }
      }
      const graphic = data?.getItemGraphicEl?.(renderIndex);
      if (!graphic || typeof graphic.getBoundingRect !== 'function') return null;
      const sourceRect = graphic.getBoundingRect();
      const rect = typeof sourceRect?.clone === 'function' ? sourceRect.clone() : sourceRect;
      const transform = graphic.getComputedTransform?.() ?? graphic.transform;
      if (rect && transform && typeof rect.applyTransform === 'function') rect.applyTransform(transform);
      const width = Number(rect?.width || 0);
      const height = Number(rect?.height || 0);
      if (!(width > 1) || !(height > 1)) return null;
      return {
        x: metrics.left + (Number(rect.x || 0) + width / 2) * metrics.scaleX,
        y: metrics.top + (Number(rect.y || 0) + height / 2) * metrics.scaleY,
        dataIndex,
        renderIndex,
        seriesIndex,
        source: 'echarts-graphic-el',
        rect: {
          x: metrics.left + Number(rect.x || 0) * metrics.scaleX,
          y: metrics.top + Number(rect.y || 0) * metrics.scaleY,
          width: width * metrics.scaleX,
          height: height * metrics.scaleY,
        },
      };
    };
    const hoverDataAt = (chart, metrics, x, y) => {
      const localX = (x - metrics.left) / (Number(metrics.scaleX) || 1);
      const localY = (y - metrics.top) / (Number(metrics.scaleY) || 1);
      const hover = chart.getZr?.()?.handler?.findHover?.(localX, localY, null);
      let current = hover?.target || hover?.topTarget || null;
      for (let depth = 0; current && depth < 10; depth += 1) {
        const directDataIndex = current.dataIndex ?? current.dataIndexInside ?? current.rawIndex;
        const directSeriesIndex = current.seriesIndex ?? current.componentIndex;
        if (Number.isFinite(Number(directSeriesIndex)) && Number.isFinite(Number(directDataIndex))) {
          return { seriesIndex: Number(directSeriesIndex), dataIndex: Number(directDataIndex), elementType: String(current.type || '') };
        }
        for (const key of Object.keys(current || {})) {
          if (!key.startsWith('__ec')) continue;
          const value = current[key];
          if (!value || typeof value !== 'object') continue;
          const eventData = value.eventData && typeof value.eventData === 'object' ? value.eventData : null;
          const dataIndex = value.dataIndex ?? value.dataIndexInside ?? value.rawIndex ?? eventData?.dataIndex;
          const seriesIndex = value.seriesIndex ?? eventData?.seriesIndex;
          if (Number.isFinite(Number(seriesIndex)) && Number.isFinite(Number(dataIndex))) {
            return { seriesIndex: Number(seriesIndex), dataIndex: Number(dataIndex), elementType: String(current.type || '') };
          }
        }
        current = current.parent || null;
      }
      return null;
    };
    const hitTest = (chart, metrics, point) => {
      const offsets = [];
      for (let dx = -16; dx <= 16; dx += 4) {
        for (let dy = -16; dy <= 16; dy += 4) offsets.push({ dx, dy });
      }
      for (const offset of offsets) {
        const x = Math.round(point.x + offset.dx);
        const y = Math.round(point.y + offset.dy);
        if (x < metrics.left || x > metrics.right || y < metrics.top || y > metrics.bottom) continue;
        const data = hoverDataAt(chart, metrics, x, y);
        if (!data) continue;
        if (Number(data.seriesIndex) !== Number(point.seriesIndex)) continue;
        if (Number(data.dataIndex) !== Number(point.renderIndex) && Number(data.dataIndex) !== Number(point.dataIndex)) continue;
        return { ...point, x, y, hitElementType: data.elementType, hitDataIndex: data.dataIndex };
      }
      return null;
    };
    const highlightedState = () => {
      const chart = instance();
      const option = chart?.getOption?.() || {};
      const highlights = optionItems(option.series).flatMap((serie, seriesIndex) => {
        const data = Array.isArray(serie?.data) ? serie.data : [];
        return data.flatMap((datum, dataIndex) => {
          const itemStyle = datum && typeof datum === 'object' && !Array.isArray(datum) ? datum.itemStyle : undefined;
          const selected = itemStyle?.opacity === 1 && Number(itemStyle?.borderWidth || 0) >= 2;
          return selected ? [{
            seriesIndex,
            dataIndex,
            value: datum?.value ?? datum,
            borderColor: itemStyle.borderColor || '',
          }] : [];
        });
      });
      const optionItemsSafe = (value) => Array.isArray(value) ? value : value ? [value] : [];
      return {
        highlights,
        xCategories: optionItemsSafe(option.xAxis)[0]?.data || [],
        yCategories: optionItemsSafe(option.yAxis)[0]?.data || [],
        series: optionItems(option.series).map((serie, seriesIndex) => ({
          seriesIndex,
          type: serie?.type,
          data: Array.isArray(serie?.data)
            ? serie.data.map((datum, dataIndex) => ({ dataIndex, value: datum?.value ?? datum, itemStyle: datum?.itemStyle }))
            : [],
        })),
        linked: document.querySelectorAll('.chart-component-linked').length,
        filtered: document.querySelectorAll('.chart-component-filtered').length,
        refreshing: document.querySelectorAll('.dashboard-canvas-renderer__widget--refreshing').length,
      };
    };
    const discoverNullPoint = () => {
      const chart = instance();
      const metrics = hostMetrics();
      if (!chart || !metrics) return null;
      const option = chart.getOption?.() || {};
      const seriesItems = optionItems(option.series);
      const seriesIndex = seriesItems.findIndex((serie) => serie?.type === 'bar' && Array.isArray(serie.data) && serie.data.length > nullIndex);
      if (seriesIndex < 0) return null;
      const graphicPoint = pointFromGraphic(chart, metrics, seriesIndex, nullIndex);
      if (!graphicPoint) return null;
      const hitPoint = hitTest(chart, metrics, graphicPoint) || graphicPoint;
      const element = document.elementFromPoint(hitPoint.x, hitPoint.y);
      return {
        ...hitPoint,
        domTarget: element ? {
          tag: element.tagName,
          className: typeof element.className === 'string' ? element.className : String(element.getAttribute('class') || ''),
          pointerEvents: getComputedStyle(element).pointerEvents,
        } : null,
      };
    };
    const waitForPersistentState = (mode) => new Promise((resolve, reject) => {
      const startedAt = performance.now();
      const deadline = startedAt + 1800;
      let settled = false;
      const pass = (state) => {
        if (mode === 'null-selected') {
          return state.highlights.some((item) => Number(item.dataIndex) === Number(nullIndex));
        }
        if (mode === 'clear') return state.highlights.length === 0;
        return false;
      };
      const tick = () => {
        if (settled) return;
        const state = highlightedState();
        if (pass(state)) {
          settled = true;
          resolve({ paintMs: performance.now() - (window.__qaNullCategoryPointerAt || startedAt), waitMs: performance.now() - startedAt, state });
          return;
        }
        if (performance.now() > deadline) {
          settled = true;
          reject(new Error(`timed out waiting for ${mode}: ${JSON.stringify(state)}`));
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    document.addEventListener('pointerdown', () => {
      window.__qaNullCategoryPointerAt = performance.now();
    }, true);
    window.__qaNullCategory = {
      discoverNullPoint,
      highlightedState,
      waitForPersistentState,
    };
  }, { sourceId: QA_SOURCE_ID, nullIndex: QA_NULL_DATA_INDEX });
}

async function clickAndWaitNullState(page, point, mode) {
  await page.mouse.move(point.x, point.y);
  await page.evaluate((waitMode) => {
    window.__qaNullCategoryPendingWait = window.__qaNullCategory.waitForPersistentState(waitMode);
  }, mode);
  await page.mouse.click(point.x, point.y);
  return page.evaluate(() => window.__qaNullCategoryPendingWait);
}

function nullRequestMatcher(surfaceName) {
  return (response) => {
    const request = response.request();
    if (request.method() !== 'POST') return false;
    const url = response.url();
    const payload = parseBody(request.postData() || '') || {};
    void surfaceName;
    return /\/api\/(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data)(?:\?|$)/.test(url)
      && response.status() < 400
      && hasNullInteractionFilter(payload);
  };
}

function clearRequestMatcher(surfaceName) {
  return (response) => {
    const request = response.request();
    if (request.method() !== 'POST') return false;
    const url = response.url();
    const payload = parseBody(request.postData() || '') || {};
    void surfaceName;
    return /\/api\/(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data)(?:\?|$)/.test(url)
      && response.status() < 400
      && hasEmptyInteractionFilters(payload);
  };
}

async function responseEvidence(response) {
  const requestPayload = parseBody(response.request().postData() || '') || {};
  let responseJson = null;
  try {
    responseJson = await response.json();
  } catch {
    responseJson = null;
  }
  const responseData = unwrapEnvelope(responseJson);
  const components = Array.isArray(responseData?.components)
    ? responseData.components
    : [];
  const target = components.find((component) => String(component?.id || component?.componentId || component?.componentCode || '') === QA_TARGET_ID);
  const rows = Array.isArray(responseData?.rows)
    ? responseData.rows
    : Array.isArray(target?.rows)
      ? target.rows
      : [];
  return {
    url: response.url(),
    status: response.status(),
    requestSummary: summarizeRequestPayload(response.url(), requestPayload),
    requestBody: requestPayload,
    responseRows: rows,
    responseRowCount: rows.length,
    targetComponent: target
      ? {
          id: String(target.id || target.componentId || target.componentCode || ''),
          rowCount: Array.isArray(target.rows) ? target.rows.length : 0,
          rows: target.rows || [],
        }
      : null,
  };
}

async function runSurface(browser, token, surface) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const consoleMessages = [];
  const requestRecords = [];
  const responseRecords = [];
  const failedResponses = [];
  const requestFailures = [];
  const pageErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      consoleMessages.push({ type: message.type(), text: message.text() });
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push({
      message: String(error?.message || error),
      stack: String(error?.stack || '').split('\n').slice(0, 6).join('\n'),
    });
  });
  page.on('requestfailed', (request) => {
    requestFailures.push({
      ...summarizeFailureRequest(request),
      failureText: request.failure()?.errorText || '',
    });
  });
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    if (!/\/api\/(?:admin\/analysis-tables\/qa_null_category_analysis\/query|(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data))(?:\?|$)/.test(request.url())) return;
    const payload = parseBody(request.postData() || '') || {};
    requestRecords.push({
      url: request.url(),
      at: Date.now(),
      summary: summarizeRequestPayload(request.url(), payload),
      body: payload,
    });
  });
  page.on('response', async (response) => {
    const request = response.request();
    if (response.status() >= 400) {
      failedResponses.push({
        ...summarizeFailureRequest(request),
        status: response.status(),
        statusText: response.statusText(),
      });
    }
    if (request.method() !== 'POST') return;
    if (!/\/api\/(?:admin\/analysis-tables\/qa_null_category_analysis\/query|(?:admin|portal)\/dashboards\/[^/]+\/(?:preview|data))(?:\?|$)/.test(response.url())) return;
    const payload = parseBody(request.postData() || '') || {};
    responseRecords.push({
      url: response.url(),
      at: Date.now(),
      status: response.status(),
      summary: summarizeRequestPayload(response.url(), payload),
    });
  });

  try {
    await installQaRoutes(page, surface.name);
    await installToken(page, surface.base, token);
    await page.goto(surface.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    await page.waitForSelector(`[data-component-id="${QA_SOURCE_ID}"] .runtime-chart-echarts canvas`, { timeout: 60_000 });
    await settleTwoFrames(page);
    await installNullClickProbe(page);
    const nullPoint = await page.waitForFunction(() =>
      window.__qaNullCategory?.discoverNullPoint?.() || false,
    null, { timeout: 30_000 }).then((handle) => handle.jsonValue());
    assert.ok(
      nullPoint && Number(nullPoint.dataIndex) === QA_NULL_DATA_INDEX && nullPoint.domTarget,
      `${surface.name} must discover a real clickable null-category bar: ${JSON.stringify(nullPoint)}`,
    );

    const nullResponsePromise = page.waitForResponse(nullRequestMatcher(surface.name), { timeout: 20_000 });
    const nullTiming = await clickAndWaitNullState(page, nullPoint, 'null-selected');
    const nullResponse = await nullResponsePromise;
    await page.waitForTimeout(360);
    const nullState = await page.evaluate(() => window.__qaNullCategory.highlightedState());
    assert.ok(
      nullState.highlights.some((item) => Number(item.dataIndex) === QA_NULL_DATA_INDEX),
      `${surface.name} null selection must remain on the null row after recompute, not drift to the empty-string row: ${JSON.stringify(nullState)}`,
    );
    assert.ok(
      !nullState.highlights.some((item) => Number(item.dataIndex) === 0),
      `${surface.name} null selection must not highlight the empty-string category row: ${JSON.stringify(nullState)}`,
    );
    const nullEvidence = await responseEvidence(nullResponse);
    assert.equal(
      nullEvidence.requestSummary.nullValueCount > 0,
      true,
      `${surface.name} null click request must carry a structured null filter value: ${JSON.stringify(nullEvidence.requestSummary)}`,
    );
    assert.equal(
      nullEvidence.responseRows.length,
      1,
      `${surface.name} null filter response must reduce the QA target data to one null row: ${JSON.stringify(nullEvidence)}`,
    );
    assert.equal(
      nullEvidence.responseRows[0]?.[QA_FIELD],
      null,
      `${surface.name} null filter response must preserve null row identity: ${JSON.stringify(nullEvidence.responseRows)}`,
    );

    const clearResponsePromise = page.waitForResponse(clearRequestMatcher(surface.name), { timeout: 20_000 })
      .catch((error) => ({ error: String(error?.message || error) }));
    const clearTiming = await clickAndWaitNullState(page, nullPoint, 'clear');
    const clearResponse = await clearResponsePromise;
    await page.waitForTimeout(240);
    const clearState = await page.evaluate(() => window.__qaNullCategory.highlightedState());
    assert.deepEqual(
      clearState.highlights,
      [],
      `${surface.name} clicking the selected null category again must clear persistent highlight: ${JSON.stringify(clearState)}`,
    );
    assert.ok(
      clearResponse && !clearResponse.error,
      `${surface.name} clear click must emit a real clear request after null selection: ${JSON.stringify({ clearResponse, requestRecords })}`,
    );
    const clearEvidence = await responseEvidence(clearResponse);
    const unexpectedFailures = collectUnexpectedFailures({
      failedResponses,
      requestFailures,
      pageErrors,
      consoleMessages,
    });
    assert.deepEqual(
      unexpectedFailures,
      [],
      `${surface.name} must not hide page/network failures while reporting null category QA success: ${JSON.stringify(unexpectedFailures, null, 2)}`,
    );

    return {
      name: surface.name,
      url: surface.url,
      ok: true,
      sourceComponentId: QA_SOURCE_ID,
      targetComponentId: QA_TARGET_ID,
      nullPoint,
      nullTiming,
      clearTiming,
      nullState,
      clearState,
      nullEvidence,
      clearEvidence,
      requestRecords,
      responseRecords,
      failedResponses,
      requestFailures,
      pageErrors,
      consoleMessages,
      unexpectedFailures,
    };
  } catch (error) {
    const unexpectedFailures = collectUnexpectedFailures({
      failedResponses,
      requestFailures,
      pageErrors,
      consoleMessages,
    });
    let diagnostic = null;
    try {
      diagnostic = await page.evaluate((sourceId) => {
        const component = document.querySelector(`[data-component-id="${sourceId}"]`);
        const rect = component?.getBoundingClientRect();
        return {
          hasSourceComponent: Boolean(component),
          sourceHtml: component?.outerHTML?.slice(0, 1200) || '',
          sourceText: component?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 500) || '',
          sourceRect: rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
          componentIds: Array.from(document.querySelectorAll('[data-component-id]')).map((node) => node.getAttribute('data-component-id')).slice(-20),
          body: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 1000),
        };
      }, QA_SOURCE_ID);
    } catch (diagnosticError) {
      diagnostic = { error: String(diagnosticError?.message || diagnosticError) };
    }
    throw new Error(`${surface.name} null category QA failed: ${error?.stack || error?.message || error}\n${JSON.stringify({ diagnostic, requestRecords, responseRecords, failedResponses, requestFailures, pageErrors, consoleMessages, unexpectedFailures }, null, 2)}`);
  } finally {
    await context.close();
  }
}

await mkdir(artifactDir, { recursive: true });
const token = process.env.QA_AUTH_TOKEN || await login();
const browser = await launchBrowser();
const surfaces = [
  {
    name: 'admin-editor',
    base: adminBase,
    url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/editor`,
  },
  {
    name: 'admin-preview',
    base: adminBase,
    url: `${adminBase}/dashboard-center/dashboards/${dashboardId}/preview`,
  },
  {
    name: 'portal',
    base: portalBase,
    url: `${portalBase}/dashboards/${dashboardId}`,
  },
];

const evidence = {
  ok: false,
  dashboardId,
  generatedAt: new Date().toISOString(),
  fixture: {
    sourceComponentId: QA_SOURCE_ID,
    targetComponentId: QA_TARGET_ID,
    field: QA_FIELD,
    nullDataIndex: QA_NULL_DATA_INDEX,
    sourceRows,
    targetRows,
    routeInjectedOnly: true,
  },
  surfaces: [],
};

try {
  for (const surface of surfaces) {
    const result = await runSurface(browser, token, surface);
    evidence.surfaces.push(result);
  }
  evidence.ok = true;
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    surfaces: evidence.surfaces.map((surface) => ({
      name: surface.name,
      nullFilterKind: surface.nullEvidence.requestSummary.kind,
      nullValueCount: surface.nullEvidence.requestSummary.nullValueCount,
      responseRowCount: surface.nullEvidence.responseRowCount,
      selectedIndexesAfterNull: surface.nullState.highlights.map((item) => item.dataIndex),
      clearHighlightCount: surface.clearState.highlights.length,
    })),
    evidencePath,
  }, null, 2));
} catch (error) {
  evidence.error = String(error?.stack || error?.message || error);
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  throw error;
} finally {
  await browser.close();
}
