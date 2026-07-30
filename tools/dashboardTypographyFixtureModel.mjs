export const TYPOGRAPHY_CHART_TYPES = [
  'bar',
  'horizontalBar',
  'line',
  'combo',
  'area',
  'pie',
  'funnel',
  'scatter',
  'bubble',
  'gauge',
  'gaugeFull',
  'metricCard',
];

export const TYPOGRAPHY_SIZES = [
  { key: 'small', width: 200, height: 150 },
  { key: 'medium', width: 360, height: 240 },
  { key: 'large', width: 720, height: 360 },
];

export const TYPOGRAPHY_SAFE_RAIL_SUFFIX = '-SAFE-RAIL-SCROLL-EVIDENCE-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789';

const GRID_SIZE = 5;
const UNIT_PIXELS = GRID_SIZE * 2;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function text(value) {
  return String(value ?? '').trim();
}

function measureId(measure) {
  return text(measure?.id || measure?.field);
}

function dimensionId(dimension) {
  return text(dimension?.id || dimension?.field);
}

function legacyMeasure(measure, candidates = []) {
  const id = measureId(measure);
  const existing = candidates.find((candidate) => text(candidate?.field || candidate?.id) === id);
  if (existing) return cloneJson(existing);
  return {
    field: text(measure?.field || measure?.id),
    aggregation: text(measure?.aggregation) || (measure?.kind === 'ratio' ? 'RATIO' : 'SUM'),
    ...(measure?.displayName ? { displayName: measure.displayName } : {}),
    ...(measure?.format?.unit ? { unit: measure.format.unit } : {}),
    ...(Number.isFinite(Number(measure?.format?.decimalPlaces))
      ? { decimalPlaces: Number(measure.format.decimalPlaces) }
      : {}),
  };
}

function resolveEncodings(chartType, dimensionIds, measureIds) {
  const dimension = dimensionIds[0];
  const first = measureIds[0];
  const second = measureIds[1] || first;
  const third = measureIds[2] || second;
  const cartesianY = [...new Set(measureIds.slice(0, 2).filter(Boolean))];

  if (chartType === 'combo') {
    const bar = [...new Set([first, second].filter(Boolean))];
    const line = third && !bar.includes(third) ? [third] : [second].filter(Boolean);
    return { x: [dimension].filter(Boolean), y: [...new Set([...bar, ...line])], bar, line };
  }
  if (chartType === 'line' || chartType === 'area') {
    return { x: [dimension].filter(Boolean), y: cartesianY, bar: [], line: cartesianY };
  }
  if (chartType === 'scatter') {
    return { x: [dimension].filter(Boolean), y: cartesianY, bar: [], line: [] };
  }
  if (chartType === 'bubble') {
    return { x: [dimension].filter(Boolean), y: [first].filter(Boolean), size: second, bar: [], line: [] };
  }
  if (chartType === 'gauge' || chartType === 'gaugeFull') {
    return {
      x: [],
      y: [...new Set([first, second].filter(Boolean))],
      value: first,
      target: second,
      bar: [],
      line: [],
    };
  }
  if (chartType === 'pie' || chartType === 'funnel') {
    return { x: [dimension].filter(Boolean), y: [first].filter(Boolean), bar: [first].filter(Boolean), line: [] };
  }
  return { x: [dimension].filter(Boolean), y: cartesianY, bar: cartesianY, line: [] };
}

function pageDefinitions() {
  return [
    { id: 'page_1', name: 'Small 200x150', order: 1 },
    { id: 'qa_typography_medium', name: 'Medium 360x240', order: 2 },
    { id: 'qa_typography_large_a', name: 'Large A 720x360', order: 3 },
    { id: 'qa_typography_large_b', name: 'Large B 720x360', order: 4 },
  ];
}

function placement(sizeKey, index) {
  if (sizeKey === 'small') {
    return { x: (index % 8) * 24, y: Math.floor(index / 8) * 18 };
  }
  if (sizeKey === 'medium') {
    return { x: (index % 5) * 39, y: Math.floor(index / 5) * 27 };
  }
  return { x: (index % 2) * 120, y: Math.floor(index / 2) * 36 };
}

function pageForSize(pages, sizeKey, chartIndex) {
  if (sizeKey === 'small') return pages[0];
  if (sizeKey === 'medium') return pages[1];
  return chartIndex < 6 ? pages[2] : pages[3];
}

function indexWithinPage(sizeKey, chartIndex) {
  if (sizeKey !== 'large') return chartIndex;
  return chartIndex % 6;
}

function buildChartComponent({ source, chartType, size, chartIndex, pages }) {
  const component = cloneJson(source);
  const id = `qa_typography_${chartType}_${size.key}`;
  const page = pageForSize(pages, size.key, chartIndex);
  const position = placement(size.key, indexWithinPage(size.key, chartIndex));
  const sizeX = size.width / UNIT_PIXELS;
  const sizeY = size.height / UNIT_PIXELS;
  const title = `QA ${chartType} ${size.width}x${size.height}`;
  const viewConfig = component.viewConfig || {};
  const chartSpec = cloneJson(viewConfig.chartSpecSnapshot || viewConfig.chartSpec || {});
  const queryPlan = cloneJson(viewConfig.queryPlanSnapshot || viewConfig.queryPlan || {});
  const dimensions = Array.isArray(chartSpec.dimensions) ? chartSpec.dimensions : [];
  const measures = Array.isArray(chartSpec.measures) ? chartSpec.measures : [];
  const dimensionIds = dimensions.map(dimensionId).filter(Boolean);
  const measureIds = measures.map(measureId).filter(Boolean);
  const encodings = chartType === 'metricCard'
    ? { y: measureIds, metrics: measureIds }
    : resolveEncodings(chartType, dimensionIds, measureIds);
  const noDimensions = chartType === 'metricCard' || chartType === 'gauge' || chartType === 'gaugeFull';
  const runtimeDimensions = noDimensions ? [] : dimensions.slice(0, 1);
  const runtimeDimensionIds = runtimeDimensions.map(dimensionId).filter(Boolean);
  const legacyCandidates = [
    ...(Array.isArray(viewConfig.yFields) ? viewConfig.yFields : []),
    ...(Array.isArray(viewConfig.barMeasures) ? viewConfig.barMeasures : []),
    ...(Array.isArray(viewConfig.lineMeasures) ? viewConfig.lineMeasures : []),
    ...(Array.isArray(viewConfig.metricItems) ? viewConfig.metricItems : []),
  ];
  const legacyMeasures = measures.map((measure) => legacyMeasure(measure, legacyCandidates));
  if (chartType === 'horizontalBar' && measures.length > 0 && legacyMeasures.length > 0) {
    measures[0] = { ...measures[0], unitSuffix: TYPOGRAPHY_SAFE_RAIL_SUFFIX };
    legacyMeasures[0] = { ...legacyMeasures[0], unitSuffix: TYPOGRAPHY_SAFE_RAIL_SUFFIX };
  }
  const legacyById = new Map(measures.map((measure, index) => [measureId(measure), legacyMeasures[index]]));
  const barMeasures = (encodings.bar || []).map((key) => cloneJson(legacyById.get(key))).filter(Boolean);
  const lineMeasures = (encodings.line || []).map((key) => cloneJson(legacyById.get(key))).filter(Boolean);
  const dashboardOverrides = {
    ...(viewConfig.dashboardOverrides || {}),
    titleOverride: title,
    lockSourceRevision: true,
    layoutVariant: 'business',
    layoutGeometryCustomized: true,
    layoutGeometries: {
      ...(viewConfig.dashboardOverrides?.layoutGeometries || {}),
      business: { ...position, sizeX, sizeY },
    },
  };

  chartSpec.id = id;
  chartSpec.chartType = chartType;
  chartSpec.title = title;
  chartSpec.dimensions = runtimeDimensions;
  chartSpec.encodings = encodings;
  queryPlan.chartId = id;
  queryPlan.dimensions = runtimeDimensions;
  if (noDimensions) {
    queryPlan.orderBy = [];
    delete queryPlan.sort;
  }

  component.id = id;
  component.componentCode = id;
  component.pageId = page.id;
  component.x = position.x;
  component.y = position.y;
  component.sizeX = sizeX;
  component.sizeY = sizeY;
  component.title = title;
  component.style = {
    ...(component.style || {}),
    width: size.width,
    height: size.height,
    backgroundColor: 'transparent',
  };
  component.viewConfig = {
    ...viewConfig,
    chartType,
    title,
    xField: runtimeDimensionIds,
    yFields: legacyMeasures,
    barMeasures,
    lineMeasures,
    metricItems: chartType === 'metricCard' ? legacyMeasures : [],
    bubbleSizeField: chartType === 'bubble' ? encodings.size : '',
    fieldsLockedInDashboard: true,
    dashboardOverrides,
    dashboardVisualOverrides: {
      ...(viewConfig.dashboardVisualOverrides || {}),
      layoutVariant: 'business',
      layoutGeometryCustomized: true,
      layoutGeometries: {
        ...(viewConfig.dashboardVisualOverrides?.layoutGeometries || {}),
        business: { ...position, sizeX, sizeY },
      },
    },
    chartSpec: cloneJson(chartSpec),
    chartSpecSnapshot: cloneJson(chartSpec),
    queryPlan: cloneJson(queryPlan),
    queryPlanSnapshot: cloneJson(queryPlan),
  };
  return component;
}

export function buildTypographyFixtureConfig({ sourceConfig, baseChart, baseMetric, dashboardName }) {
  if (!baseChart?.viewConfig?.chartSpecSnapshot || !baseChart?.viewConfig?.queryPlanSnapshot) {
    throw new Error('Typography fixture requires a chart with frozen chart and query snapshots.');
  }
  if (!baseMetric?.viewConfig?.chartSpecSnapshot || !baseMetric?.viewConfig?.queryPlanSnapshot) {
    throw new Error('Typography fixture requires a metric card with frozen chart and query snapshots.');
  }

  const pages = pageDefinitions();
  const components = [];
  for (const size of TYPOGRAPHY_SIZES) {
    for (const [chartIndex, chartType] of TYPOGRAPHY_CHART_TYPES.entries()) {
      components.push(buildChartComponent({
        source: chartType === 'metricCard' ? baseMetric : baseChart,
        chartType,
        size,
        chartIndex,
        pages,
      }));
    }
  }

  return {
    dashboardName,
    canvasStyle: {
      ...(cloneJson(sourceConfig?.canvasStyle || {})),
      width: 1920,
      height: 1080,
      grid: GRID_SIZE,
      scale: 1,
      backgroundColor: '#ffffff',
      backgroundImage: null,
    },
    pages,
    currentPageId: pages[0].id,
    layout: components.map((component) => ({
      componentCode: component.id,
      widgetId: component.id,
      x: component.x,
      y: component.y,
      sizeX: component.sizeX,
      sizeY: component.sizeY,
    })),
    components,
    filters: [],
    interactions: [],
    drilldowns: [],
  };
}
