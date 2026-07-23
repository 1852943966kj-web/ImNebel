import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const rootDir = resolve('.');
const apiBase = (process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = (process.env.ADMIN_BASE || 'http://localhost:5173').replace(/\/$/, '');
const portalBase = (process.env.PORTAL_BASE || 'http://localhost:5174').replace(/\/$/, '');
const dashboardId = String(process.env.DASHBOARD_ID || process.env.BI_VISUAL_DASHBOARD_ID || '20');
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const visualViewports = Object.freeze([
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1024x640', width: 1024, height: 640 },
]);
const viewport = { width: 1440, height: 900 };
const BROWSER_ZOOM_NOTE = 'Browser zoom must be 100%; the application does not compensate for browser zoom.';
const screenshotsDir = join(rootDir, 'screenshots', 'soft-signal-visual');
const visualContractPath = join(screenshotsDir, 'visual-contract.json');
const METRIC_GEOMETRY_MAX_DELTA = 12;
const METRIC_GEOMETRY_MAX_RATIO_DELTA = 0.03;
const DASHBOARD_20_RATIO_METRICS = [
  { label: '店铺销售完成率', componentTitle: '店铺销售', fieldNames: ['店铺销售完成率', '人员销售完成率'] },
  { label: '人员销售完成率', componentTitle: '人员销售', fieldNames: ['人员销售完成率'] },
  { label: '品类销售完成率', componentTitle: '品类销售', fieldNames: ['品类销售完成率', '人员销售完成率'] },
  { label: '人员费比_含短视频', fieldNames: ['人员费比_含短视频'] },
  { label: '人员费比_不含短视频', fieldNames: ['人员费比_不含短视频'] },
];
const DASHBOARD_20_GAUGE_FIELDS = ['实际销售额', '销售目标'];

const adminConfigPath = `/api/admin/dashboards/${dashboardId}/config`;
const adminPreviewPath = `/api/admin/dashboards/${dashboardId}/preview`;
const portalDetailPath = `/api/portal/dashboards/${dashboardId}`;
const portalDataPath = `/api/portal/dashboards/${dashboardId}/data`;
const portalRevisionsPath = `/api/portal/dashboards/${dashboardId}/revisions`;
const portalRecentViewPath = `/api/portal/dashboards/${dashboardId}/recent-view`;
const adminVisualQaFilterOptionsPath = `/api/admin/dashboards/${dashboardId}/filter-options/visual_qa_filter`;
const portalVisualQaFilterOptionsPath = `/api/portal/dashboards/${dashboardId}/filter-options/visual_qa_filter`;
const VISUAL_QA_TIMESTAMP = '2026-07-18T00:00:00.000Z';

const evidencePaths = {
  editorReady: join(screenshotsDir, 'editor-ready.png'),
  managementReady: join(screenshotsDir, 'management-ready.png'),
  portalReady: join(screenshotsDir, 'portal-ready.png'),
  states: join(screenshotsDir, 'states-loading-empty-error-invalid.png'),
  linkageRefresh: join(screenshotsDir, 'linkage-refresh.png'),
  portalViewports: {
    '1920x1080': join(screenshotsDir, 'portal-1920x1080.png'),
    '1440x900': join(screenshotsDir, 'portal-1440x900.png'),
    '1366x768': join(screenshotsDir, 'portal-1366x768.png'),
    '1024x640': join(screenshotsDir, 'portal-1024x640.png'),
  },
  portalFocusChart: join(screenshotsDir, 'portal-focus-chart.png'),
  portalFocusTable: join(screenshotsDir, 'portal-focus-table.png'),
  visualContract: visualContractPath,
};

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function unwrap(json, label) {
  if (!json || json.code !== 0) {
    throw new Error(`${label} failed: ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function requestJson(path, options = {}, label = path) {
  const response = await fetch(`${apiBase}${path}`, options);
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${label} returned non-JSON (${response.status}): ${text.slice(0, 300)}`);
  }
  if (!response.ok) {
    throw new Error(`${label} HTTP ${response.status}: ${JSON.stringify(json)}`);
  }
  return unwrap(json, label);
}

async function waitForHttp(url, label, timeoutMs = 3500) {
  const startedAt = Date.now();
  let lastError;
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.status < 500) return { ok: true, status: response.status };
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error(`${label} is not reachable at ${url}: ${lastError?.message || 'no response'}`);
}

async function login() {
  const data = await requestJson('/api/common/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  }, 'login');
  if (!data.accessToken) throw new Error('Login did not return accessToken');
  return data.accessToken;
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

function wrapData(data) {
  return { code: 0, message: 'ok', data };
}

function responseData(json) {
  return json && typeof json === 'object' && 'data' in json ? json.data : json;
}

function flattenComponents(config) {
  if (!config) return [];
  const direct = Array.isArray(config.components) ? config.components : [];
  const pageComponents = Array.isArray(config.pages)
    ? config.pages.flatMap((page) => Array.isArray(page.components) ? page.components : [])
    : [];
  return direct.length ? direct : pageComponents;
}

function eachComponent(config, visitor) {
  if (!config) return;
  if (Array.isArray(config.components)) config.components.forEach(visitor);
  if (Array.isArray(config.pages)) {
    config.pages.forEach((page) => {
      if (Array.isArray(page.components)) page.components.forEach(visitor);
    });
  }
}

function componentId(component) {
  return String(component?.id || component?.componentCode || component?.componentId || '');
}

const VISUAL_QA_SUPPORT_LAYOUT_IDS = [
  'visual_qa_filter',
  'visual_qa_bar',
  'visual_qa_line',
  'visual_qa_area',
  'visual_qa_funnel',
  'visual_qa_scatter',
  'visual_qa_bubble',
  'visual_qa_miniTrend',
  'visual_qa_metric',
  'visual_qa_rank',
];
const VISUAL_QA_SUPPORT_IDS = new Set(VISUAL_QA_SUPPORT_LAYOUT_IDS);

function currentPageIdOf(config) {
  return String(config?.currentPageId || config?.pages?.[0]?.id || 'page_1');
}

function isComponentOnPage(component, pageId) {
  return !pageId || String(component?.pageId || pageId) === pageId;
}

function activePageComponents(config, pageId = currentPageIdOf(config)) {
  return flattenComponents(config).filter((component) => isComponentOnPage(component, pageId));
}

function layoutBox(component) {
  const x = Number(component?.x) || 0;
  const y = Number(component?.y) || 0;
  const sizeX = Number(component?.sizeX) || 1;
  const sizeY = Number(component?.sizeY) || 1;
  return {
    x,
    y,
    right: x + sizeX,
    bottom: y + sizeY,
    sizeX,
    sizeY,
  };
}

function layoutBoxesOverlap(leftComponent, rightComponent) {
  const left = layoutBox(leftComponent);
  const right = layoutBox(rightComponent);
  return Math.min(left.right, right.right) > Math.max(left.x, right.x)
    && Math.min(left.bottom, right.bottom) > Math.max(left.y, right.y);
}

function componentBottom(component) {
  return layoutBox(component).bottom;
}

function isFilterComponent(component) {
  const kind = normalizeKind(component?.innerType || component?.componentType || component?.type);
  return kind === 'filter';
}

function normalizeKind(value) {
  return String(value || '').toLowerCase();
}

function isMetricCard(component) {
  const chartType = normalizeKind(component?.chartType || component?.viewConfig?.chartType || component?.innerType || component?.type);
  return chartType === 'metriccard' || chartType === 'chart-metriccard' || normalizeKind(component?.innerType) === 'metriccard';
}

function chartTypeOf(component) {
  return normalizeKind(component?.viewConfig?.chartSpec?.chartType || component?.viewConfig?.chartType || component?.innerType);
}

function isEChartsComponent(component) {
  const type = chartTypeOf(component);
  const kind = normalizeKind(component?.innerType || component?.componentType);
  const echartsTypes = ['bar', 'horizontalbar', 'line', 'area', 'combo', 'pie', 'funnel', 'scatter', 'bubble', 'gauge', 'gaugefull', 'minitrend'];
  return (kind === 'chart' || echartsTypes.includes(type)) && !['metriccard', 'table'].includes(type);
}

function expectedChartIds(config) {
  const currentPageId = currentPageIdOf(config);
  return activePageComponents(config, currentPageId)
    .filter(isEChartsComponent)
    .map(componentId)
    .filter(Boolean);
}

function runtimeMeasures(component) {
  const viewConfig = component?.viewConfig || {};
  const specMeasures = Array.isArray(viewConfig?.chartSpec?.measures) ? viewConfig.chartSpec.measures : [];
  const source = specMeasures.length > 0
    ? specMeasures.map((measure) => measure?.kind === 'ratio'
      ? {
          id: measure.id,
          field: measure.id,
          displayName: measure.displayName,
          kind: 'ratio',
          numeratorField: measure.numerator?.field,
          denominatorField: measure.denominator?.field,
          multiplier: measure.multiplier,
        }
      : {
          id: measure.id,
          field: measure.field,
          displayName: measure.displayName,
          kind: 'value',
        })
    : [
        ...(Array.isArray(viewConfig.metricItems) ? viewConfig.metricItems : []),
        ...(Array.isArray(viewConfig.yFields) ? viewConfig.yFields : []),
        ...(Array.isArray(viewConfig.barMeasures) ? viewConfig.barMeasures : []),
        ...(Array.isArray(viewConfig.lineMeasures) ? viewConfig.lineMeasures : []),
      ].map((measure) => typeof measure === 'string' ? { id: measure, field: measure, kind: 'value' } : {
        ...measure,
        id: measure?.id || measure?.field,
        kind: measure?.metricKind === 'ratio' || String(measure?.aggregation || '').toUpperCase() === 'RATIO'
          ? 'ratio'
          : 'value',
        multiplier: Number.isFinite(Number(measure?.ratioMultiplier)) ? Number(measure.ratioMultiplier) : 100,
      });
  return source.filter((measure, index, all) => {
    const id = String(measure?.id || measure?.field || '').trim();
    return id && all.findIndex((candidate) => String(candidate?.id || candidate?.field || '').trim() === id) === index;
  });
}

function finiteNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function measureNames(measure) {
  return [measure?.id, measure?.field, measure?.displayName].map((value) => String(value || '').trim()).filter(Boolean);
}

function measureValues(data, measure) {
  const values = [];
  const names = measureNames(measure);
  for (const row of Array.isArray(data?.rows) ? data.rows : []) {
    if (measure?.kind === 'ratio') {
      const numerator = finiteNumber(row?.[measure.numeratorField]);
      const denominator = finiteNumber(row?.[measure.denominatorField]);
      if (numerator !== null && denominator !== null && denominator !== 0) {
        values.push(numerator / denominator * (finiteNumber(measure.multiplier) ?? 100));
        continue;
      }
    }
    for (const name of names) {
      const value = finiteNumber(row?.[name]);
      if (value !== null) {
        values.push(value);
        break;
      }
    }
  }
  for (const series of Array.isArray(data?.series) ? data.series : []) {
    if (!names.includes(String(series?.name || '').trim())) continue;
    for (const item of Array.isArray(series.data) ? series.data : []) {
      const value = finiteNumber(item);
      if (value !== null) values.push(value);
    }
  }
  return values;
}

function assertDashboard20RuntimeEvidence(config, preview) {
  const configComponents = flattenComponents(config);
  const previewById = new Map();
  for (const item of Array.isArray(preview?.components) ? preview.components : []) {
    [item?.id, item?.componentCode, item?.componentId].filter(Boolean).forEach((key) => previewById.set(String(key), item));
  }
  const evidence = { ratios: {}, gauge: {} };
  for (const target of DASHBOARD_20_RATIO_METRICS) {
    const label = target.label;
    const matches = [];
    for (const component of configComponents) {
      const title = String(component?.viewConfig?.title || component?.title || component?.label || '');
      if (target.componentTitle && !title.includes(target.componentTitle)) continue;
      const measures = runtimeMeasures(component);
      const candidateMeasures = measures.filter((measure) =>
        measure.kind === 'ratio' && measureNames(measure).some((name) => target.fieldNames.includes(name))
      );
      const selectedMeasures = candidateMeasures.length > 0
        ? candidateMeasures
        : target.componentTitle && title.includes(target.componentTitle)
          ? measures.filter((measure) => measure.kind === 'ratio')
          : [];
      const data = previewById.get(componentId(component));
      for (const measure of selectedMeasures) {
        for (const value of measureValues(data, measure)) {
          if (Number.isFinite(value)) matches.push({ componentId: componentId(component), field: measure.id || measure.field, value });
        }
      }
    }
    const nonZero = matches.find((item) => Math.abs(item.value) > Number.EPSILON);
    if (!nonZero) throw new Error(`${label} missing or zero: ${JSON.stringify(matches)}`);
    evidence.ratios[label] = nonZero;
  }

  const gaugeComponents = configComponents.filter((component) => ['gauge', 'gaugefull'].includes(chartTypeOf(component)));
  for (const field of DASHBOARD_20_GAUGE_FIELDS) {
    const matches = [];
    for (const component of gaugeComponents) {
      const measures = runtimeMeasures(component);
      const spec = component?.viewConfig?.chartSpec;
      const encodingId = field === '实际销售额' ? spec?.encodings?.value : spec?.encodings?.target;
      const measure = measures.find((item) => measureNames(item).includes(field) || item.id === encodingId)
        || measures[field === '实际销售额' ? 0 : 1];
      if (!measure) continue;
      const data = previewById.get(componentId(component));
      for (const value of measureValues(data, measure)) {
        if (Number.isFinite(value)) matches.push({ componentId: componentId(component), field: measure.id || measure.field, value });
      }
    }
    const nonZero = matches.find((item) => Math.abs(item.value) > Number.EPSILON);
    if (!nonZero) throw new Error(`gauge ${field} missing or zero: ${JSON.stringify(matches)}`);
    evidence.gauge[field] = nonZero;
  }
  return evidence;
}

function visualQaFixtureComponents() {
  const baseStyle = { opacity: 1, borderStyle: 'solid', backgroundColor: 'transparent', boxShadow: 'none' };
  return [
    {
      id: 'visual_qa_filter',
      componentCode: 'visual_qa_filter',
      componentType: 'filter',
      innerType: 'filter',
      label: '月份',
      title: '月份',
      x: 4,
      y: 0,
      sizeX: 18,
      sizeY: 4,
      pageId: 'page_1',
      style: { ...baseStyle },
      filterConfig: {
        filterType: 'select',
        field: 'month',
        title: '月份',
        contextKey: 'visualQaMonth',
        options: [
          { label: '1月', value: '1月' },
          { label: '2月', value: '2月' },
          { label: '3月', value: '3月' },
        ],
        linkageTargets: VISUAL_QA_SUPPORT_LAYOUT_IDS.filter((id) => !['visual_qa_filter', 'visual_qa_metric'].includes(id)),
      },
    },
    {
      id: 'visual_qa_bar',
      componentCode: 'visual_qa_bar',
      componentType: 'chart',
      innerType: 'chart',
      label: '花费趋势',
      title: '花费趋势',
      x: 4,
      y: 4,
      sizeX: 24,
      sizeY: 15,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'bar',
        title: '花费趋势',
        xField: ['month'],
        yFields: [{ field: 'cost', displayName: '总花费', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        showLabel: true,
      },
    },
    {
      id: 'visual_qa_line',
      componentCode: 'visual_qa_line',
      componentType: 'chart',
      innerType: 'chart',
      label: '销售趋势',
      title: '销售趋势',
      x: 31,
      y: 4,
      sizeX: 26,
      sizeY: 15,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'line',
        title: '销售趋势',
        xField: ['month'],
        yFields: [{ field: 'sales', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        lineSmooth: true,
      },
    },
    {
      id: 'visual_qa_area',
      componentCode: 'visual_qa_area',
      componentType: 'chart',
      innerType: 'chart',
      label: '面积趋势',
      title: '面积趋势',
      x: 4,
      y: 22,
      sizeX: 24,
      sizeY: 14,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'area',
        title: '面积趋势',
        xField: ['month'],
        yFields: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        lineMeasures: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        lineSmooth: true,
      },
    },
    {
      id: 'visual_qa_funnel',
      componentCode: 'visual_qa_funnel',
      componentType: 'chart',
      innerType: 'chart',
      label: '转化漏斗',
      title: '转化漏斗',
      x: 31,
      y: 22,
      sizeX: 26,
      sizeY: 14,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'funnel',
        title: '转化漏斗',
        xField: ['stage'],
        yFields: [{ field: 'sales', displayName: '转化量', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        showLabel: true,
      },
    },
    {
      id: 'visual_qa_scatter',
      componentCode: 'visual_qa_scatter',
      componentType: 'chart',
      innerType: 'chart',
      label: '投放散点',
      title: '投放散点',
      x: 4,
      y: 40,
      sizeX: 24,
      sizeY: 14,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'scatter',
        title: '投放散点',
        xField: ['adSpend'],
        yFields: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
      },
    },
    {
      id: 'visual_qa_bubble',
      componentCode: 'visual_qa_bubble',
      componentType: 'chart',
      innerType: 'chart',
      label: '销售气泡',
      title: '销售气泡',
      x: 31,
      y: 40,
      sizeX: 26,
      sizeY: 14,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'bubble',
        title: '销售气泡',
        xField: ['adSpend'],
        yFields: [
          { field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 },
          { field: 'target', displayName: '目标', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 },
        ],
      },
    },
    {
      id: 'visual_qa_miniTrend',
      componentCode: 'visual_qa_miniTrend',
      componentType: 'chart',
      innerType: 'chart',
      label: '迷你趋势',
      title: '迷你趋势',
      x: 4,
      y: 58,
      sizeX: 24,
      sizeY: 10,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'miniTrend',
        title: '迷你趋势',
        xField: ['month'],
        yFields: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        lineMeasures: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
      },
    },
    {
      id: 'visual_qa_metric',
      componentCode: 'visual_qa_metric',
      componentType: 'metricCard',
      innerType: 'metricCard',
      label: '核心指标',
      title: '核心指标',
      x: 4,
      y: 22,
      sizeX: 48,
      sizeY: 24,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'metricCard',
        title: '核心指标',
        metricCardSchemaVersion: 2,
        metricCardLayout: 'hero-support-2',
        metricItems: [
          { field: 'sales', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 },
          { field: 'short_video_cost', displayName: '总花费_含短视频', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 },
          { field: 'cost', displayName: '总花费_不含短视频', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 },
        ],
      },
    },
    {
      id: 'visual_qa_rank',
      componentCode: 'visual_qa_rank',
      componentType: 'chart',
      innerType: 'chart',
      label: '产品排行',
      title: '产品排行',
      x: 4,
      y: 50,
      sizeX: 48,
      sizeY: 24,
      pageId: 'page_1',
      style: { ...baseStyle },
      viewConfig: {
        datasetId: 'visual-qa',
        sourceTableName: 'visual_qa_table',
        chartType: 'horizontalBar',
        title: '产品排行',
        xField: ['product'],
        yFields: [{ field: 'sales', displayName: '销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
        showLabel: true,
      },
    },
  ];
}

function visualQaRowsForComponent(component) {
  if (componentId(component) === 'visual_qa_funnel') {
    const rows = [
      { month: '1月', stage: '曝光', sales: 420000000 },
      { month: '2月', stage: '访问', sales: 286000000 },
      { month: '3月', stage: '加购', sales: 164000000 },
      { month: '4月', stage: '成交', sales: 98000000 },
    ];
    return {
      rows,
      categories: rows.map((row) => row.stage),
      series: [{ name: '转化量', data: rows.map((row) => row.sales) }],
    };
  }
  if (['visual_qa_scatter', 'visual_qa_bubble'].includes(componentId(component))) {
    const rows = [
      { month: '1月', shop: '华东旗舰店', adSpend: 12000000, sales: 122000000, target: 150000000 },
      { month: '2月', shop: '华南旗舰店', adSpend: 18000000, sales: 148500000, target: 168000000 },
      { month: '3月', shop: '华北旗舰店', adSpend: 24000000, sales: 172263600, target: 196000000 },
      { month: '4月', shop: '西南旗舰店', adSpend: 21000000, sales: 151800000, target: 180000000 },
    ];
    return {
      rows,
      categories: rows.map((row) => row.shop),
      series: [{ name: '销售额', data: rows.map((row) => row.sales) }],
    };
  }
  if (componentId(component) === 'visual_qa_rank') {
    const rows = Array.from({ length: 36 }, (_, index) => ({
      product: `产品 ${String(index + 1).padStart(2, '0')}`,
      sales: 98000000 - index * 2170000,
    }));
    return {
      rows,
      categories: rows.map((row) => row.product),
      series: [{ name: '销售额', data: rows.map((row) => row.sales) }],
    };
  }
  if (isMetricCard(component)) {
    return {
      rows: [{ sales: 172263600, short_video_cost: 45970300, cost: 42959100 }],
      series: [],
      categories: [],
    };
  }
  const rows = [
    { month: '1月', sales: 122000000, target: 150000000, short_video_cost: 29120000, cost: 26540000 },
    { month: '2月', sales: 148500000, target: 168000000, short_video_cost: 35860000, cost: 33170000 },
    { month: '3月', sales: 172263600, target: 196000000, short_video_cost: 45970300, cost: 42959100 },
    { month: '4月', sales: 151800000, target: 180000000, short_video_cost: 39240000, cost: 36530000 },
  ];
  return {
    rows,
    categories: rows.map((row) => row.month),
    series: [
      { name: '实际销售额', data: rows.map((row) => row.sales) },
      { name: '总花费', data: rows.map((row) => row.cost) },
    ],
  };
}

function firstMetricComponent(config) {
  return flattenComponents(config).find(isMetricCard) || flattenComponents(config)[0] || null;
}

function appendConfigComponent(config, component, position = 'end') {
  if (Array.isArray(config.components) && config.components.length > 0) {
    if (position === 'start') config.components.unshift(component);
    else config.components.push(component);
    return;
  }
  const currentPageId = config.currentPageId || config.pages?.[0]?.id || 'page_1';
  const currentPage = Array.isArray(config.pages)
    ? config.pages.find((page) => page.id === currentPageId) || config.pages[0]
    : null;
  if (currentPage) {
    if (!Array.isArray(currentPage.components)) currentPage.components = [];
    if (position === 'start') currentPage.components.unshift(component);
    else currentPage.components.push(component);
    return;
  }
  if (!Array.isArray(config.components)) config.components = [];
  if (position === 'start') config.components.unshift(component);
  else config.components.push(component);
}

function findConfigComponent(config, targetId) {
  return flattenComponents(config).find((component) => componentId(component) === targetId);
}

function componentHasLayoutOverlap(component, candidates) {
  return candidates.some((candidate) =>
    candidate !== component
    && !VISUAL_QA_SUPPORT_IDS.has(componentId(candidate))
    && layoutBoxesOverlap(component, candidate)
  );
}

function normalizeVisualQaOverlayLayout(config, pageId) {
  const pageComponents = activePageComponents(config, pageId);
  const overlappingFilters = pageComponents.filter((component) =>
    isFilterComponent(component)
    && !VISUAL_QA_SUPPORT_IDS.has(componentId(component))
    && componentHasLayoutOverlap(component, pageComponents)
  );
  const overlappingFilterIds = new Set(overlappingFilters.map(componentId));
  const stableComponents = pageComponents.filter((component) =>
    !VISUAL_QA_SUPPORT_IDS.has(componentId(component))
    && !overlappingFilterIds.has(componentId(component))
  );
  let nextY = stableComponents.reduce((maximum, component) => Math.max(maximum, componentBottom(component)), 0) + 4;

  for (const filter of overlappingFilters) {
    filter.pageId = pageId;
    filter.y = nextY;
    nextY += layoutBox(filter).sizeY + 4;
  }

  for (const targetId of VISUAL_QA_SUPPORT_LAYOUT_IDS) {
    const component = findConfigComponent(config, targetId);
    if (!component) continue;
    component.pageId = pageId;
    component.x = targetId === 'visual_qa_filter' ? 4 : Number(component.x) || 4;
    component.y = nextY;
    nextY += layoutBox(component).sizeY + 4;
  }
}

function ensureVisualQaSupportComponents(config) {
  const existingIds = new Set(flattenComponents(config).map(componentId));
  const pageId = currentPageIdOf(config);
  const templates = visualQaFixtureComponents();
  for (const template of templates) {
    if (existingIds.has(componentId(template))) continue;
    const component = clone(template);
    component.pageId = pageId;
    appendConfigComponent(config, component);
  }
  normalizeVisualQaOverlayLayout(config, pageId);
  const chartIds = activePageComponents(config, pageId).filter(isEChartsComponent).map(componentId).filter(Boolean);
  const filter = findConfigComponent(config, 'visual_qa_filter');
  if (filter?.filterConfig) {
    filter.filterConfig.linkageTargets = chartIds;
    filter.filterConfig.targetMappings = chartIds.map((targetId) => ({
      componentId: targetId,
      field: 'month',
      sourceType: 'dataset',
      sourceId: 'visual-qa',
      status: 'ok',
    }));
  }
}

function forceSoftSignalConfig(input) {
  const config = clone(input) || {};
  config.canvasStyle = {
    ...(config.canvasStyle || {}),
    themeId: 'soft-signal',
    themeVersion: 1,
    backgroundColor: '#F2F7F5',
  };
  if (flattenComponents(config).length === 0) {
    config.pages = [{ id: 'page_1', name: '页面1', order: 1 }];
    config.currentPageId = 'page_1';
    config.components = visualQaFixtureComponents();
    config.filters = [];
    config.interactions = [];
    config.drilldowns = [];
  }
  ensureVisualQaSupportComponents(config);

  let selectedMetricId = '';
  eachComponent(config, (component) => {
    if (!component || typeof component !== 'object') return;
    component.style = {
      ...(component.style || {}),
      backgroundColor: 'transparent',
      boxShadow: component.style?.boxShadow || 'none',
    };
    if (isMetricCard(component) && !selectedMetricId) {
      selectedMetricId = componentId(component);
      component.viewConfig = {
        ...(component.viewConfig || {}),
        metricCardLayout: 'hero-support-2',
      };
      component.metricCardLayout = 'hero-support-2';
    }
  });

  const fallbackMetric = firstMetricComponent(config);
  return { config, selectedMetricId: selectedMetricId || componentId(fallbackMetric) };
}

function withComponentRuntimeState(component, mode) {
  const next = clone(component) || {};
  if (mode === 'loading') {
    next.renderState = { phase: 'loading', content: 'data', freshness: 'refreshing' };
    return next;
  }
  if (mode === 'empty') {
    next.rows = [];
    next.series = [];
    next.categories = [];
    next.renderState = { phase: 'ready', content: 'empty', freshness: 'fresh' };
    return next;
  }
  if (mode === 'error') {
    next.renderState = {
      phase: 'error',
      content: next.rows?.length || next.series?.length ? 'data' : 'empty',
      freshness: 'stale',
      issue: { kind: 'query', message: 'QUERY_FAILED', retryable: true },
    };
    return next;
  }
  if (mode === 'invalid') {
    next.renderState = {
      phase: 'ready',
      content: next.rows?.length || next.series?.length ? 'data' : 'empty',
      freshness: 'stale',
      issue: { kind: 'invalidDefinition', message: 'FIELD_MISSING' },
    };
    return next;
  }
  if (mode === 'refreshing') {
    next.renderState = { phase: 'ready', content: 'data', freshness: 'refreshing' };
    return next;
  }
  next.renderState = { phase: 'ready', content: next.rows?.length || next.series?.length ? 'data' : 'empty', freshness: 'fresh' };
  return next;
}

function forceSoftSignalPreviewData(input, config, mode = 'ready') {
  const preview = clone(input) || {};
  const configComponents = flattenComponents(config);
  const configById = new Map(configComponents.map((component) => [componentId(component), component]));
  const sourceComponents = Array.isArray(preview.components) && preview.components.length > 0
    ? preview.components
    : configComponents.map((component) => ({
      id: componentId(component),
      componentCode: component.componentCode || componentId(component),
      componentId: componentId(component),
      componentType: component.componentType || component.innerType,
      title: component.viewConfig?.title || component.label || component.title,
      ...visualQaRowsForComponent(component),
    }));
  const sourceIds = new Set(sourceComponents.map(componentId));
  const components = [
    ...sourceComponents,
    ...configComponents
      .filter((component) => !sourceIds.has(componentId(component)))
      .map((component) => ({
        id: componentId(component),
        componentCode: component.componentCode || componentId(component),
        componentId: componentId(component),
        componentType: component.componentType || component.innerType,
        title: component.viewConfig?.title || component.label || component.title,
        ...visualQaRowsForComponent(component),
      })),
  ];
  preview.dashboardId = String(preview.dashboardId || dashboardId);
  preview.publishRevision = 'visual-qa';
  preview.dataRevision = 'visual-qa-data';
  preview.permissionRevision = 'visual-qa-permission';
  preview.canvasStyle = clone(config?.canvasStyle || preview.canvasStyle || {});
  preview.pages = clone(config?.pages || preview.pages || []);
  preview.currentPageId = config?.currentPageId || preview.currentPageId || preview.pages?.[0]?.id || 'page_1';
  preview.components = components.map((component) => {
    const sourceComponent = configById.get(componentId(component)) || component;
    const fixtureData = visualQaRowsForComponent(sourceComponent);
    return withComponentRuntimeState({
      ...component,
      rows: Array.isArray(component.rows) && component.rows.length > 0 ? component.rows : fixtureData.rows,
      series: Array.isArray(component.series) && component.series.length > 0 ? component.series : fixtureData.series,
      categories: Array.isArray(component.categories) && component.categories.length > 0 ? component.categories : fixtureData.categories,
    }, mode);
  });
  return preview;
}

function portalDetailFromAdminConfig(config) {
  const safeConfig = clone(config) || {};
  return {
    dashboardId,
    publishRevision: 'visual-qa',
    dataRevision: 'visual-qa-data',
    permissionRevision: 'visual-qa-permission',
    themeSnapshot: null,
    themeFingerprint: 'visual-qa',
    dashboardName: safeConfig.dashboardName || safeConfig.name || `Dashboard ${dashboardId} Visual QA`,
    dashboardCode: safeConfig.dashboardCode || `visual-qa-${dashboardId}`,
    description: safeConfig.description || null,
    categoryName: safeConfig.categoryName || 'Visual QA',
    isFavorite: false,
    updatedAt: safeConfig.updatedAt || VISUAL_QA_TIMESTAMP,
    dataUpdatedAt: safeConfig.dataUpdatedAt || VISUAL_QA_TIMESTAMP,
    canvasStyle: safeConfig.canvasStyle,
    pages: safeConfig.pages || [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: safeConfig.currentPageId || safeConfig.pages?.[0]?.id || 'page_1',
    filters: safeConfig.filters || [],
    components: flattenComponents(safeConfig),
    allowExport: false,
  };
}

function portalDataFromPreview(preview, config, mode = 'ready') {
  const forcedPreview = forceSoftSignalPreviewData(preview, config, mode);
  return {
    dashboardId,
    publishRevision: 'visual-qa',
    dataRevision: mode === 'refreshing' ? 'visual-qa-data-refreshing' : 'visual-qa-data',
    permissionRevision: 'visual-qa-permission',
    themeSnapshot: null,
    themeFingerprint: 'visual-qa',
    canvasStyle: forcedPreview.canvasStyle,
    pages: forcedPreview.pages,
    currentPageId: forcedPreview.currentPageId,
    filters: {},
    components: forcedPreview.components,
  };
}

async function fulfillJson(route, data, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(wrapData(data)),
  });
}

async function fetchOriginalData(route) {
  const response = await route.fetch();
  const text = await response.text();
  const json = parseJson(text);
  return { status: response.status(), json, data: responseData(json) };
}

function buildReadOnlyOverlay(state, evidence) {
  return async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    const path = url.pathname;

    if (path === portalRecentViewPath) {
      evidence.blockedMutations.push(`${method} ${path}`);
      await fulfillJson(route, null);
      return;
    }

    if (method === 'POST' && [adminVisualQaFilterOptionsPath, portalVisualQaFilterOptionsPath].includes(path)) {
      await fulfillJson(route, {
        field: 'month',
        options: [
          { label: '1月', value: '1月' },
          { label: '2月', value: '2月' },
          { label: '3月', value: '3月' },
        ],
      });
      return;
    }

    if (['PUT', 'PATCH', 'DELETE'].includes(method) || /\/(publish|offline|favorite|export)\b/.test(path)) {
      evidence.forbiddenWrites.push(`${method} ${path}`);
      await route.abort('blockedbyclient');
      return;
    }

    if (method === 'GET' && path === adminConfigPath) {
      const original = await fetchOriginalData(route);
      const { config, selectedMetricId } = forceSoftSignalConfig(original.data);
      state.adminConfig = config;
      state.componentId = state.componentId || selectedMetricId;
      await fulfillJson(route, config);
      return;
    }

    if (method === 'POST' && path === adminPreviewPath) {
      const original = await fetchOriginalData(route);
      const { config, selectedMetricId } = forceSoftSignalConfig(state.adminConfig || {});
      state.componentId = state.componentId || selectedMetricId;
      const preview = forceSoftSignalPreviewData(original.data, config, state.mode);
      state.adminPreview = preview;
      await fulfillJson(route, preview);
      return;
    }

    if (method === 'GET' && path === portalDetailPath) {
      const original = await fetchOriginalData(route);
      if (original.status < 400 && original.data) {
        const { config, selectedMetricId } = forceSoftSignalConfig(original.data);
        state.portalDetail = portalDetailFromAdminConfig(config);
        state.componentId = state.componentId || selectedMetricId;
      } else {
        evidence.overlayFallbacks.push(`portal detail ${original.status} replaced with in-memory read-only detail`);
        const { config, selectedMetricId } = forceSoftSignalConfig(state.adminConfig || {});
        state.portalDetail = portalDetailFromAdminConfig(config);
        state.componentId = state.componentId || selectedMetricId;
      }
      await fulfillJson(route, state.portalDetail);
      return;
    }

    if (method === 'POST' && path === portalDataPath) {
      const original = await fetchOriginalData(route);
      if (original.status >= 400) evidence.overlayFallbacks.push(`portal data ${original.status} replaced with in-memory read-only data`);
      const dataSource = original.status < 400 && original.data ? original.data : state.adminPreview;
      const data = portalDataFromPreview(dataSource, state.adminConfig || state.portalDetail, state.mode);
      state.portalData = data;
      await fulfillJson(route, data);
      return;
    }

    if (method === 'GET' && path === portalRevisionsPath) {
      await route.fulfill({
        status: 200,
        headers: { ETag: '"visual-qa"' },
        contentType: 'application/json',
        body: JSON.stringify(wrapData({
          dashboardId,
          publishRevision: 'visual-qa',
          dataRevision: 'visual-qa-data',
          permissionRevision: 'visual-qa-permission',
        })),
      });
      return;
    }

    await route.continue();
  };
}

function attachRuntimeGuards(page, label, evidence, state) {
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locationUrl = message.location()?.url || '';
    const text = message.text();
    if (text.includes('Failed to load resource') && locationUrl.includes('/favicon.ico')) return;
    evidence.consoleErrors.push(locationUrl ? `${label}: ${text} (${locationUrl})` : `${label}: ${text}`);
  });
  page.on('pageerror', (error) => {
    evidence.pageErrors.push(`${label}: ${error.message}`);
  });
  page.on('response', (response) => {
    const url = response.url();
    if (response.status() >= 400 && !url.includes('/favicon.ico') && !url.includes('/recent-view')) {
      evidence.failedResponses.push(`${label}: ${response.status()} ${url}`);
    }
  });
  page.route('**/*', buildReadOnlyOverlay(state, evidence));
}

async function openAppPage(page, base, path, token) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.evaluate((value) => {
    localStorage.setItem('accessToken', value);
    localStorage.setItem('token', value);
  }, token);
  await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(600);
}

async function waitForSurface(page, surface) {
  const selectors = {
    editor: '.editor-component[data-component-id]',
    management: '.dashboard-reading-grid__item[data-component-id], .dashboard-canvas-renderer__widget[data-component-id]',
    portal: '.dashboard-reading-grid__item[data-component-id], .portal-widget-card[data-component-id]',
  };
  const selector = selectors[surface];
  if (!selector) throw new Error(`Unknown visual QA surface: ${surface}`);
  await page.waitForSelector(selector, { timeout: 45000 });
  await page.waitForSelector('[data-runtime-state="ready"], [data-runtime-state="empty"], [data-runtime-state="invalid"]', { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(800);
}

async function verifyPortalLoginPage(page, report) {
  const errorOffset = report.consoleErrors.length;
  await page.goto(`${portalBase}/login`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(300);
  report.loginConsoleErrors = report.consoleErrors.slice(errorOffset);
  if (report.loginConsoleErrors.length > 0) {
    throw new Error(`Portal login emitted console errors: ${JSON.stringify(report.loginConsoleErrors)}`);
  }
  const loginText = await page.locator('body').innerText();
  if (!/三青漆\s*BI/.test(loginText) || !/登\s*录/.test(loginText)) {
    throw new Error(`Portal login page did not render its expected identity: ${loginText.slice(0, 240)}`);
  }
}

async function assertBrowserZoom100(page, visualViewport) {
  const metrics = await page.evaluate(() => ({
    devicePixelRatio: window.devicePixelRatio,
    visualViewportScale: window.visualViewport?.scale ?? 1,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    documentZoom: Number.parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1,
  }));
  const widthMatches = Math.abs(metrics.innerWidth - visualViewport.width) <= 1;
  if (!widthMatches || Math.abs(metrics.visualViewportScale - 1) > 0.001 || Math.abs(metrics.documentZoom - 1) > 0.001) {
    throw new Error(`${BROWSER_ZOOM_NOTE} ${JSON.stringify({ visualViewport, metrics })}`);
  }
  return {
    ...metrics,
    browserZoomPercent: 100,
    note: BROWSER_ZOOM_NOTE,
  };
}

async function collectAdaptiveReadingEvidence(page, surface, consoleErrors) {
  const evidence = await page.evaluate(({ pageSurface }) => {
    const componentSelector = '.dashboard-reading-grid__item[data-component-id], .dashboard-canvas-renderer__widget[data-component-id], .portal-widget-card[data-component-id]';
    const isVisible = (node) => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const items = Array.from(document.querySelectorAll(componentSelector))
      .filter(isVisible)
      .map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          id: node.getAttribute('data-component-id') || '',
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };
      });
    const layoutKind = document.querySelector('.dashboard-reading-grid__item[data-component-id]')
      ? 'reading-grid'
      : 'fixed-canvas';
    const overlaps = [];
    const gaps = [];
    for (let leftIndex = 0; leftIndex < items.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < items.length; rightIndex += 1) {
        const left = items[leftIndex];
        const right = items[rightIndex];
        const intersectionWidth = Math.min(left.right, right.right) - Math.max(left.left, right.left);
        const intersectionHeight = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);
        if (intersectionWidth > 0.5 && intersectionHeight > 0.5) {
          overlaps.push({ left: left.id, right: right.id, intersectionWidth, intersectionHeight });
          continue;
        }
        if (intersectionHeight > 0.5) {
          const horizontalGap = Math.max(left.left, right.left) - Math.min(left.right, right.right);
          if (horizontalGap >= 0) gaps.push(horizontalGap);
        }
        if (intersectionWidth > 0.5) {
          const verticalGap = Math.max(left.top, right.top) - Math.min(left.bottom, right.bottom);
          if (verticalGap >= 0) gaps.push(verticalGap);
        }
      }
    }
    const portalRoot = document.querySelector('.dashboard-view');
    const declaredChartFontSize = Number.parseFloat(
      portalRoot ? getComputedStyle(portalRoot).getPropertyValue('--portal-chart-font-size') : '',
    );
    const svgFontSizes = Array.from(document.querySelectorAll('.runtime-chart-echarts svg text, .echarts-instance svg text'))
      .filter(isVisible)
      .map((node) => Number.parseFloat(getComputedStyle(node).fontSize))
      .filter(Number.isFinite);
    const chartFontSizes = [declaredChartFontSize, ...svgFontSizes].filter(Number.isFinite);
    const modal = document.querySelector('.portal-chart-focus-modal');
    const modalScrollNodes = modal
      ? [modal, ...modal.querySelectorAll('*')].filter((node) => {
          if (!(node instanceof HTMLElement)) return false;
          const overflowY = getComputedStyle(node).overflowY;
          return ['auto', 'scroll'].includes(overflowY) && node.scrollHeight > node.clientHeight + 1;
        })
      : [];
    const firstItem = items[0];
    const mobileSingleColumn = items.length <= 1 || items.every((item) =>
      Math.abs(item.left - firstItem.left) <= 1 && Math.abs(item.width - firstItem.width) <= 1
    );
    return {
      surface: pageSurface,
      layoutKind,
      gridItemCount: items.length,
      overlaps,
      minimumGap: gaps.length > 0 ? Number(Math.min(...gaps).toFixed(2)) : null,
      documentOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      minimumChartFontSize: chartFontSizes.length > 0 ? Math.min(...chartFontSizes) : null,
      visibleDisclosureCount: Array.from(document.querySelectorAll('.portal-chart-disclosure')).filter(isVisible).length,
      modalScrollContainers: modalScrollNodes.length,
      modalScrollSelectors: modalScrollNodes.map((node) => node.className || node.tagName),
      mobileSingleColumn,
    };
  }, { pageSurface: surface });
  return { ...evidence, consoleErrors: [...consoleErrors] };
}

async function collectStableAdaptiveReadingEvidence(page, surface, consoleErrors) {
  let latest = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    latest = await collectAdaptiveReadingEvidence(page, surface, consoleErrors);
    if (latest.gridItemCount > 0) return latest;
    await page.waitForSelector('.dashboard-reading-grid__item[data-component-id], .dashboard-canvas-renderer__widget[data-component-id], .portal-widget-card[data-component-id]', { state: 'visible', timeout: 5000 });
    await page.waitForTimeout(300);
  }
  return latest;
}

function assertAdaptiveReadingEvidence(evidence, visualViewport) {
  if (evidence.gridItemCount <= 0) throw new Error(`${evidence.surface} reading grid is empty at ${visualViewport.name}`);
  if (evidence.overlaps.length > 0) {
    throw new Error(`${evidence.surface} card overlaps at ${visualViewport.name}: ${JSON.stringify(evidence.overlaps)}`);
  }
  if (evidence.layoutKind !== 'fixed-canvas' && evidence.minimumGap !== null && evidence.minimumGap < 16) {
    throw new Error(`${evidence.surface} minimum gap is below 16px at ${visualViewport.name}: ${evidence.minimumGap}`);
  }
  if (evidence.documentOverflowX) {
    throw new Error(`${evidence.surface} document overflows horizontally at ${visualViewport.name}: ${evidence.documentWidth}/${evidence.viewportWidth}`);
  }
  if (evidence.surface === 'portal' && (!Number.isFinite(evidence.minimumChartFontSize) || evidence.minimumChartFontSize < 12)) {
    throw new Error(`Portal minimumChartFontSize < 12 at ${visualViewport.name}: ${evidence.minimumChartFontSize}`);
  }
  if (evidence.modalScrollContainers > 1) {
    throw new Error(`Portal modalScrollContainers > 1: ${JSON.stringify(evidence.modalScrollSelectors)}`);
  }
  if (visualViewport.width <= 390 && evidence.layoutKind === 'reading-grid' && !evidence.mobileSingleColumn) {
    throw new Error(`Portal reading grid is not single-column at ${visualViewport.name}`);
  }
}

async function exercisePortalWorkflow(page, report) {
  const workflowViewport = visualViewports.find((item) => item.name === '1366x768');
  await page.setViewportSize({ width: workflowViewport.width, height: workflowViewport.height });
  await page.waitForTimeout(500);
  await assertBrowserZoom100(page, workflowViewport);

  const filterControl = page.locator('.filter-component .ant-select').first();
  if (await filterControl.count() === 0) throw new Error('Portal workflow filter control is missing');
  await filterControl.scrollIntoViewIfNeeded();
  await filterControl.click();
  const firstFilterOption = page.locator('.ant-select-item-option:visible').first();
  await firstFilterOption.waitFor({ state: 'visible', timeout: 5000 });
  await firstFilterOption.click();
  await page.waitForTimeout(600);
  const filterEvidence = await page.evaluate(() => {
    const isVisible = (node) => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const selectedValues = Array.from(document.querySelectorAll('.filter-component .ant-select-selection-item'))
      .filter(isVisible)
      .map((node) => String(node.textContent || '').trim())
      .filter(Boolean);
    return {
      chipCount: Array.from(document.querySelectorAll('.portal-filter-chip')).filter(isVisible).length,
      selectedValues,
    };
  });
  const hasSelectedCanvasFilter = filterEvidence.selectedValues.some((value) => /[123]月/.test(value));
  if (filterEvidence.chipCount <= 0 && !hasSelectedCanvasFilter) {
    throw new Error(`Portal workflow filter did not expose an applied state: ${JSON.stringify(filterEvidence)}`);
  }

  const rankItem = page.locator('.dashboard-reading-grid__item[data-component-id="visual_qa_rank"], .portal-widget-card[data-component-id="visual_qa_rank"]').first();
  await rankItem.scrollIntoViewIfNeeded();
  const focusTrigger = rankItem.locator('.portal-chart-detail-button[aria-label^="查看"], .portal-chart-toolbar__button[aria-label^="放大"]').first();
  if (await focusTrigger.count() === 0) throw new Error('Portal chart focus trigger is missing');
  await focusTrigger.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.portal-chart-focus-modal__content', { state: 'visible', timeout: 5000 });
  await page.waitForTimeout(400);
  let chartModalEvidence = null;
  const focusedChartPane = page.locator('.portal-chart-focus-modal__chart').first();
  if (await focusedChartPane.count() > 0) {
    await focusedChartPane.waitFor({ state: 'visible', timeout: 5000 });
    chartModalEvidence = await collectAdaptiveReadingEvidence(page, 'portal', report.consoleErrors);
    assertAdaptiveReadingEvidence(chartModalEvidence, workflowViewport);
    if (chartModalEvidence.modalScrollContainers !== 1) {
      throw new Error(`Focused horizontal rank must use exactly one scroll container: ${JSON.stringify(chartModalEvidence)}`);
    }
    await page.screenshot({ path: evidencePaths.portalFocusChart, fullPage: false });
    report.evidencePaths.portalFocusChart = evidencePaths.portalFocusChart;
  }

  const tableTab = page.locator('[role="tab"]').filter({ hasText: '明细' }).first();
  if (await tableTab.count() > 0) await tableTab.click();
  await page.waitForSelector('.portal-chart-focus-modal__table', { state: 'visible', timeout: 5000 });
  await page.waitForTimeout(250);
  const tableModalEvidence = await collectAdaptiveReadingEvidence(page, 'portal', report.consoleErrors);
  assertAdaptiveReadingEvidence(tableModalEvidence, workflowViewport);
  await page.screenshot({ path: evidencePaths.portalFocusTable, fullPage: false });

  await page.getByRole('button', { name: '关闭图表详情' }).click();
  await page.waitForSelector('.portal-chart-focus-modal', { state: 'hidden', timeout: 5000 });
  await page.waitForTimeout(350);
  const focusRestored = await focusTrigger.evaluate((element) => document.activeElement === element);
  if (!focusRestored) throw new Error('Portal focus did not return to the chart trigger');

  const filterChip = page.locator('.portal-filter-chip').first();
  if (await filterChip.count() > 0) {
    await filterChip.click();
    await page.waitForSelector('.portal-filter-chip', { state: 'detached', timeout: 5000 }).catch(() => {});
  }
  report.evidencePaths.portalFocusTable = evidencePaths.portalFocusTable;
  return {
    filterApplied: true,
    filterEvidence,
    chartTabOpened: Boolean(chartModalEvidence),
    tableTabOpened: true,
    chartModalEvidence,
    tableModalEvidence,
    focusRestored,
  };
}

async function collectChartRuntimeSurfaceEvidence(page, surface, config) {
  const expectedIds = expectedChartIds(config);
  const evidence = await page.evaluate(({ ids, pageSurface }) => {
    const escapeCss = (value) => (window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/"/g, '\\"'));
    return ids.map((id) => {
      const component = document.querySelector(`[data-component-id="${escapeCss(id)}"]`);
      if (!component) return { componentId: id, missing: true, instanceCount: 0, runtimeState: '', stateText: '' };
      const stateNode = component.querySelector('[data-runtime-state]');
      return {
        componentId: id,
        missing: false,
        instanceCount: component.querySelectorAll('.runtime-chart-echarts, .echarts-instance').length,
        runtimeState: stateNode?.getAttribute('data-runtime-state') || '',
        stateText: String(stateNode?.textContent || component.textContent || '').trim().slice(0, 240),
        surface: pageSurface,
      };
    });
  }, { ids: expectedIds, pageSurface: surface });
  const unexplained = evidence.filter((item) => {
    if (item.missing) return true;
    if (item.instanceCount > 0) return false;
    return !['empty', 'invalid', 'error'].includes(item.runtimeState) || !item.stateText;
  });
  if (unexplained.length > 0) {
    throw new Error(`${surface} blank chart components without explicit state: ${JSON.stringify(unexplained)}`);
  }
  const readyChartsWithEmptyState = evidence.filter((item) =>
    item.instanceCount > 0
      && item.runtimeState === 'ready'
      && /暂无数据/.test(item.stateText)
  );
  if (readyChartsWithEmptyState.length > 0) {
    throw new Error(`${surface} ready charts also render empty-state copy: ${JSON.stringify(readyChartsWithEmptyState)}`);
  }
  const explicitStateOnly = evidence.filter((item) => item.instanceCount === 0 && ['empty', 'invalid', 'error'].includes(item.runtimeState));
  const instanceCount = evidence.reduce((total, item) => total + item.instanceCount, 0);
  const expectedInstanceCount = expectedIds.length - explicitStateOnly.length;
  if (instanceCount !== expectedInstanceCount) {
    throw new Error(`${surface} ECharts instance count ${instanceCount} does not match expected ${expectedInstanceCount}: ${JSON.stringify(evidence)}`);
  }
  return {
    expectedChartIds: expectedIds,
    expectedInstanceCount,
    instanceCount,
    explicitStateOnly,
    components: evidence,
  };
}

async function collectSurfaceContract(page, surface, targetComponentId) {
  return page.evaluate(({ surface: pageSurface, targetId }) => {
    const escapeCss = (value) => (window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/"/g, '\\"'));
    const componentRoot =
      (targetId && document.querySelector(`[data-component-id="${escapeCss(targetId)}"]`)) ||
      document.querySelector('.metric-card-renderer')?.closest('[data-component-id]') ||
      document.querySelector('[data-component-id]');
    if (!componentRoot) throw new Error(`${pageSurface} component not found`);
    const component = componentRoot.querySelector('.portal-widget-card, .dashboard-canvas-renderer__adaptive-widget') || componentRoot;
    const componentRect = component.getBoundingClientRect();
    const componentStyle = getComputedStyle(component);
    const cssWidth = Number.parseFloat(componentStyle.width) || componentRect.width || 1;
    const cssHeight = Number.parseFloat(componentStyle.height) || componentRect.height || 1;
    const scaleX = componentRect.width / cssWidth || 1;
    const scaleY = componentRect.height / cssHeight || 1;
    const normalizedRect = (node) => {
      const rect = node.getBoundingClientRect();
      return {
        x: Number(((rect.left - componentRect.left) / scaleX).toFixed(2)),
        y: Number(((rect.top - componentRect.top) / scaleY).toFixed(2)),
        width: Number((rect.width / scaleX).toFixed(2)),
        height: Number((rect.height / scaleY).toFixed(2)),
      };
    };
    const visualRect = (node) => {
      const rect = node.getBoundingClientRect();
      return {
        x: Number((rect.left - componentRect.left).toFixed(2)),
        y: Number((rect.top - componentRect.top).toFixed(2)),
        width: Number(rect.width.toFixed(2)),
        height: Number(rect.height.toFixed(2)),
        metricWidthFillRatio: Number((rect.width / Math.max(1, componentRect.width)).toFixed(4)),
      };
    };
    const readVar = (style, names) => {
      for (const name of names) {
        const value = style.getPropertyValue(name).trim();
        if (value) return value;
      }
      return '';
    };
    const metricRects = Array.from(component.querySelectorAll('[data-metric-index]')).map((node) => ({
      index: Number(node.getAttribute('data-metric-index')),
      ...normalizedRect(node),
    })).sort((a, b) => a.index - b.index);
    const metricVisualRects = Array.from(component.querySelectorAll('[data-metric-index]')).map((node) => ({
      index: Number(node.getAttribute('data-metric-index')),
      ...visualRect(node),
    })).sort((a, b) => a.index - b.index);
    const canvasPixelContent = (node) => {
      if (!(node instanceof HTMLCanvasElement)) return null;
      if (node.width <= 0 || node.height <= 0) {
        return { nonBlankPixels: 0, sampledPixels: 0, readError: '' };
      }
      try {
        const context = node.getContext('2d', { willReadFrequently: true });
        if (!context) return { nonBlankPixels: 0, sampledPixels: 0, readError: '2d context unavailable' };
        const data = context.getImageData(0, 0, node.width, node.height).data;
        const stride = Math.max(1, Math.floor(Math.sqrt((node.width * node.height) / 10000)));
        let nonBlankPixels = 0;
        let sampledPixels = 0;
        for (let y = 0; y < node.height; y += stride) {
          for (let x = 0; x < node.width; x += stride) {
            const offset = (y * node.width + x) * 4;
            const alpha = data[offset + 3];
            const isPainted = alpha > 0;
            const isNotWhite = data[offset] < 250 || data[offset + 1] < 250 || data[offset + 2] < 250 || alpha < 250;
            sampledPixels += 1;
            if (isPainted && isNotWhite) nonBlankPixels += 1;
          }
        }
        return { nonBlankPixels, sampledPixels, readError: '' };
      } catch (error) {
        return { nonBlankPixels: 0, sampledPixels: 0, readError: error?.message || String(error) };
      }
    };
    const chartProjection = Array.from(component.ownerDocument.querySelectorAll('.runtime-chart-echarts canvas, .runtime-chart-echarts svg, .echarts-instance canvas, .echarts-instance svg')).map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        tag: node.tagName.toLowerCase(),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        pixelContent: canvasPixelContent(node),
        svgPaintNodeCount: node instanceof SVGElement ? node.querySelectorAll('path,text,line,rect,circle,polyline,polygon').length : null,
      };
    });
    const stateNodes = Array.from(component.querySelectorAll('[data-runtime-state]')).map((node) => node.getAttribute('data-runtime-state')).filter(Boolean);
    const tokens = {
      canvasBackground: readVar(componentStyle, ['--dashboard-surface-canvas', '--portal-surface-canvas']) || getComputedStyle(document.querySelector('.preview-canvas') || document.body).backgroundColor,
      componentBackground: componentStyle.backgroundColor,
      primaryText: readVar(componentStyle, ['--dashboard-text-primary', '--portal-text-primary']) || componentStyle.color,
      surfaceComponent: readVar(componentStyle, ['--dashboard-surface-component', '--portal-surface-component']),
      surfacePlot: readVar(componentStyle, ['--dashboard-surface-plot', '--portal-surface-plot']),
    };
    return {
      surface: pageSurface,
      componentId: componentRoot.getAttribute('data-component-id') || component.getAttribute('data-component-id') || '',
      componentRect: {
        width: Number(cssWidth.toFixed(2)),
        height: Number(cssHeight.toFixed(2)),
      },
      componentScale: {
        x: Number(scaleX.toFixed(4)),
        y: Number(scaleY.toFixed(4)),
      },
      metricRects,
      metricVisualRects,
      tokens,
      stateNodes,
      metricRendererCount: component.querySelectorAll('.metric-card-renderer').length,
      chartOption: chartProjection,
      runtimeText: document.body.innerText.slice(0, 1200),
    };
  }, { surface, targetId: targetComponentId });
}

function maxMetricDelta(base, other) {
  const baseRects = base?.metricRects || [];
  const otherRects = other?.metricRects || [];
  if (!baseRects.length || !otherRects.length || baseRects.length !== otherRects.length) return Number.POSITIVE_INFINITY;
  let max = 0;
  for (let index = 0; index < baseRects.length; index += 1) {
    for (const field of ['x', 'y', 'width', 'height']) {
      max = Math.max(max, Math.abs(Number(baseRects[index][field]) - Number(otherRects[index][field])));
    }
  }
  return Number(max.toFixed(2));
}

function normalizedMetricRects(surface) {
  const componentWidth = Math.max(1, Number(surface?.componentRect?.width) || 1);
  const componentHeight = Math.max(1, Number(surface?.componentRect?.height) || 1);
  return (surface?.metricRects || []).map((rect) => ({
    index: rect.index,
    x: Number(rect.x) / componentWidth,
    y: Number(rect.y) / componentHeight,
    width: Number(rect.width) / componentWidth,
    height: Number(rect.height) / componentHeight,
  }));
}

function maxMetricRatioDelta(base, other) {
  const baseRects = normalizedMetricRects(base);
  const otherRects = normalizedMetricRects(other);
  if (!baseRects.length || !otherRects.length || baseRects.length !== otherRects.length) return Number.POSITIVE_INFINITY;
  let max = 0;
  for (let index = 0; index < baseRects.length; index += 1) {
    for (const field of ['x', 'y', 'width', 'height']) {
      max = Math.max(max, Math.abs(Number(baseRects[index][field]) - Number(otherRects[index][field])));
    }
  }
  return Number(max.toFixed(4));
}

function tokensMatch(contract) {
  const surfaces = [contract.editor, contract.management, contract.portal].filter(Boolean);
  const expected = {
    componentBackground: 'rgb(251, 253, 252)',
    primaryText: '#18352E',
  };
  return surfaces.every((surface) => {
    const primary = String(surface.tokens.primaryText || '').toUpperCase();
    return surface.tokens.componentBackground === expected.componentBackground
      && (primary === expected.primaryText || primary === 'RGB(24, 53, 46)');
  });
}

function chartProjectionParity(contract) {
  const projections = [contract.editor?.chartOption, contract.management?.chartOption, contract.portal?.chartOption]
    .filter((item) => Array.isArray(item) && item.length > 0)
    .map((item) => JSON.stringify(item.map((entry) => entry.tag)));
  if (projections.length < 2) return true;
  return projections.every((value) => value === projections[0]);
}

function assertChartProjectionIntegrity(contract) {
  const entries = [
    ['editor', contract.editor?.chartOption],
    ['management', contract.management?.chartOption],
    ['portal', contract.portal?.chartOption],
  ].flatMap(([surface, items]) => (Array.isArray(items) ? items.map((item) => ({ surface, ...item })) : []));
  if (entries.length === 0) {
    throw new Error('No ECharts canvas or svg projections were captured');
  }
  const zeroSize = entries.filter((entry) => entry.width <= 0 || entry.height <= 0);
  if (zeroSize.length > 0) {
    throw new Error(`Zero-size ECharts projections captured: ${JSON.stringify(zeroSize)}`);
  }
  const blankCanvases = entries.filter((entry) =>
    entry.tag === 'canvas' && Number(entry.pixelContent?.nonBlankPixels || 0) <= 0
  );
  if (blankCanvases.length > 0) {
    throw new Error(`Blank ECharts canvases captured: ${JSON.stringify(blankCanvases)}`);
  }
  const emptySvgs = entries.filter((entry) =>
    entry.tag === 'svg' && Number(entry.svgPaintNodeCount || 0) <= 0
  );
  if (emptySvgs.length > 0) {
    throw new Error(`Blank ECharts SVG projections captured: ${JSON.stringify(emptySvgs)}`);
  }
  return {
    checked: entries.length,
    nonBlankPixels: entries
      .filter((entry) => entry.tag === 'canvas')
      .reduce((total, entry) => total + Number(entry.pixelContent?.nonBlankPixels || 0), 0),
  };
}

async function captureStateEvidence(page, state, token, report) {
  state.mode = 'loading';
  await openAppPage(page, adminBase, `/dashboard-center/dashboards/${dashboardId}/preview`, token);
  await waitForSurface(page, 'management');
  state.mode = 'empty';
  await openAppPage(page, adminBase, `/dashboard-center/dashboards/${dashboardId}/preview`, token);
  await waitForSurface(page, 'management');
  state.mode = 'error';
  await openAppPage(page, adminBase, `/dashboard-center/dashboards/${dashboardId}/preview`, token);
  await waitForSurface(page, 'management');
  state.mode = 'invalid';
  await openAppPage(page, adminBase, `/dashboard-center/dashboards/${dashboardId}/preview`, token);
  await waitForSurface(page, 'management');
  await page.screenshot({ path: evidencePaths.states, fullPage: true });
  report.evidencePaths.states = evidencePaths.states;

  state.mode = 'refreshing';
  await openAppPage(page, adminBase, `/dashboard-center/dashboards/${dashboardId}/preview`, token);
  await waitForSurface(page, 'management');
  await page.screenshot({ path: evidencePaths.linkageRefresh, fullPage: true });
  report.evidencePaths.linkageRefresh = evidencePaths.linkageRefresh;
  state.mode = 'ready';
}

async function main() {
  mkdirSync(screenshotsDir, { recursive: true });
  const report = {
    ok: false,
    generatedAt: new Date().toISOString(),
    dashboardId,
    viewport,
    viewports: visualViewports,
    apiBase,
    adminBase,
    portalBase,
    geometryMaxDelta: null,
    metricGeometryMaxRatioDelta: null,
    tokenParity: false,
    chartOptionParity: false,
    consoleErrors: [],
    pageErrors: [],
    failedResponses: [],
    badResponses: [],
    blockedMutations: [],
    forbiddenWrites: [],
    overlayFallbacks: [],
    loginConsoleErrors: [],
    evidencePaths: { visualContract: evidencePaths.visualContract },
    contract: {},
    chartRuntimeSurfaces: {},
    responsiveSurfaces: {},
    browserZoom: {},
    workflow: null,
    gates: {},
  };
  report.badResponses = report.failedResponses;

  const state = {
    mode: 'ready',
    adminConfig: null,
    adminPreview: null,
    portalDetail: null,
    portalData: null,
    componentId: '',
  };

  let browser;
  try {
    report.gates.api = await waitForHttp(`${apiBase}/health`, 'API');
    report.gates.admin = await waitForHttp(adminBase, 'Admin frontend');
    report.gates.portal = await waitForHttp(portalBase, 'Portal frontend');

    const token = await login();
    const seedConfig = await requestJson(adminConfigPath, { headers: authHeaders(token) }, 'read admin dashboard config');
    if (dashboardId === '20') {
      const livePreview = await requestJson(adminPreviewPath, {
        method: 'POST',
        headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }, 'read Dashboard 20 runtime preview');
      report.gates.dashboard20RuntimeEvidence = assertDashboard20RuntimeEvidence(seedConfig, livePreview);
    } else {
      report.gates.dashboard20RuntimeEvidence = { skipped: true, reason: 'Dashboard 20 only' };
    }
    const { config, selectedMetricId } = forceSoftSignalConfig(seedConfig);
    state.adminConfig = config;
    state.componentId = selectedMetricId;

    const launchOptions = { headless: true };
    if (existsSync(chromePath)) launchOptions.executablePath = chromePath;
    browser = await chromium.launch(launchOptions);
    const adminPage = await browser.newPage({ viewport });
    const portalPage = await browser.newPage({ viewport });
    attachRuntimeGuards(adminPage, 'visual-qa-admin', report, state);
    attachRuntimeGuards(portalPage, 'visual-qa-portal', report, state);
    await verifyPortalLoginPage(portalPage, report);

    await openAppPage(adminPage, adminBase, `/dashboard-center/dashboards/${dashboardId}/editor`, token);
    await waitForSurface(adminPage, 'editor');
    report.contract.editor = await collectSurfaceContract(adminPage, 'editor', state.componentId);
    report.chartRuntimeSurfaces.editor = await collectChartRuntimeSurfaceEvidence(adminPage, 'editor', config);
    await adminPage.screenshot({ path: evidencePaths.editorReady, fullPage: true });
    report.evidencePaths.editorReady = evidencePaths.editorReady;

    await openAppPage(adminPage, adminBase, `/dashboard-center/dashboards/${dashboardId}/preview`, token);
    await waitForSurface(adminPage, 'management');
    report.contract.management = await collectSurfaceContract(adminPage, 'management', state.componentId);
    report.chartRuntimeSurfaces.management = await collectChartRuntimeSurfaceEvidence(adminPage, 'management', config);
    await adminPage.screenshot({ path: evidencePaths.managementReady, fullPage: true });
    report.evidencePaths.managementReady = evidencePaths.managementReady;

    await openAppPage(portalPage, portalBase, `/dashboards/${dashboardId}`, token);
    await waitForSurface(portalPage, 'portal');
    report.contract.portal = await collectSurfaceContract(portalPage, 'portal', state.componentId);
    report.chartRuntimeSurfaces.portal = await collectChartRuntimeSurfaceEvidence(portalPage, 'portal', config);
    await portalPage.screenshot({ path: evidencePaths.portalReady, fullPage: true });
    report.evidencePaths.portalReady = evidencePaths.portalReady;

    for (const visualViewport of visualViewports) {
      await adminPage.setViewportSize({ width: visualViewport.width, height: visualViewport.height });
      await portalPage.setViewportSize({ width: visualViewport.width, height: visualViewport.height });
      await Promise.all([
        waitForSurface(adminPage, 'management'),
        waitForSurface(portalPage, 'portal'),
      ]);
      report.browserZoom[visualViewport.name] = {
        management: await assertBrowserZoom100(adminPage, visualViewport),
        portal: await assertBrowserZoom100(portalPage, visualViewport),
      };
      const managementEvidence = await collectStableAdaptiveReadingEvidence(adminPage, 'management', report.consoleErrors);
      const portalEvidence = await collectStableAdaptiveReadingEvidence(portalPage, 'portal', report.consoleErrors);
      const screenshotPath = evidencePaths.portalViewports[visualViewport.name];
      await portalPage.screenshot({ path: screenshotPath, fullPage: false });
      report.evidencePaths[`portal-${visualViewport.name}`] = screenshotPath;
      assertAdaptiveReadingEvidence(managementEvidence, visualViewport);
      assertAdaptiveReadingEvidence(portalEvidence, visualViewport);
      report.responsiveSurfaces[visualViewport.name] = {
        management: managementEvidence,
        portal: portalEvidence,
      };
    }

    report.workflow = await exercisePortalWorkflow(portalPage, report);

    await adminPage.setViewportSize(viewport);
    await captureStateEvidence(adminPage, state, token, report);

    const managementPortalDelta = maxMetricDelta(report.contract.management, report.contract.portal);
    const managementPortalRatioDelta = maxMetricRatioDelta(report.contract.management, report.contract.portal);
    const editorManagementDelta = maxMetricDelta(report.contract.editor, report.contract.management);
    report.geometryMaxDelta = managementPortalDelta;
    report.metricGeometryMaxRatioDelta = managementPortalRatioDelta;
    report.gates.editorReadingGeometryDelta = {
      value: editorManagementDelta,
      gated: false,
      reason: 'The editor preserves fixed canvas geometry while reading surfaces adapt.',
    };
    report.tokenParity = tokensMatch(report.contract);
    report.chartOptionParity = chartProjectionParity(report.contract);
    report.gates.chartProjectionIntegrity = assertChartProjectionIntegrity(report.contract);

    report.gates.metricGeometryMaxDelta = {
      value: report.geometryMaxDelta,
      threshold: METRIC_GEOMETRY_MAX_DELTA,
      gated: false,
      reason: 'Reading surfaces may have different available pixel widths.',
    };
    report.gates.metricGeometryMaxRatioDelta = {
      value: report.metricGeometryMaxRatioDelta,
      threshold: METRIC_GEOMETRY_MAX_RATIO_DELTA,
    };

    if (!Number.isFinite(report.metricGeometryMaxRatioDelta) || report.metricGeometryMaxRatioDelta > METRIC_GEOMETRY_MAX_RATIO_DELTA) {
      throw new Error(`Metric geometry ratio delta exceeded ${METRIC_GEOMETRY_MAX_RATIO_DELTA}: ${report.metricGeometryMaxRatioDelta}`);
    }
    if (!report.tokenParity) throw new Error('Computed token parity failed');
    if (!report.chartOptionParity) throw new Error('Chart option projection parity failed');
    if (report.consoleErrors.length || report.pageErrors.length || report.failedResponses.length || report.forbiddenWrites.length) {
      throw new Error(`Runtime failures: ${JSON.stringify({
        consoleErrors: report.consoleErrors,
        pageErrors: report.pageErrors,
        failedResponses: report.failedResponses,
        forbiddenWrites: report.forbiddenWrites,
      })}`);
    }

    report.ok = true;
    writeFileSync(visualContractPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({
      ok: true,
      dashboardId,
      geometryMaxDelta: report.geometryMaxDelta,
      metricGeometryMaxRatioDelta: report.metricGeometryMaxRatioDelta,
      tokenParity: report.tokenParity,
      chartOptionParity: report.chartOptionParity,
      dashboard20RuntimeEvidence: report.gates.dashboard20RuntimeEvidence,
      chartRuntimeSurfaces: report.chartRuntimeSurfaces,
      responsiveSurfaces: report.responsiveSurfaces,
      workflow: report.workflow,
      consoleErrors: report.consoleErrors,
      failedResponses: report.failedResponses,
      evidencePaths: report.evidencePaths,
    }, null, 2));
  } catch (error) {
    report.error = error?.message || String(error);
    writeFileSync(visualContractPath, JSON.stringify(report, null, 2));
    console.error(JSON.stringify(report, null, 2));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
}

main();
