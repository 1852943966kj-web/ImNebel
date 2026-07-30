import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  TYPOGRAPHY_CHART_TYPES,
  TYPOGRAPHY_SAFE_RAIL_SUFFIX,
  TYPOGRAPHY_SIZES,
  buildTypographyFixtureConfig,
} from './dashboardTypographyFixtureModel.mjs';

const baseChart = {
  id: 'source-chart',
  componentCode: 'source-chart',
  componentType: 'chart',
  innerType: 'chart',
  component: 'ChartComponent',
  pageId: 'source-page',
  x: 0,
  y: 0,
  sizeX: 20,
  sizeY: 15,
  title: 'Source chart',
  viewConfig: {
    chartType: 'combo',
    title: 'Source chart',
    datasetId: 'dataset-1',
    analysisTableId: 'analysis-1',
    analysisStepId: 'step-1',
    inputNodeId: 'node-1',
    sourceRevision: 'revision-1',
    sourceRef: {
      kind: 'analysisChart',
      analysisTableId: 'analysis-1',
      analysisStepId: 'step-1',
      chartAssetId: 'step-1',
      sourceRevision: 'revision-1',
      sourceFingerprint: 'source-fingerprint',
    },
    xField: ['category'],
    yFields: [
      { field: 'actual', aggregation: 'SUM' },
      { field: 'target', aggregation: 'SUM' },
      { field: 'rate', aggregation: 'SUM' },
    ],
    barMeasures: [
      { field: 'actual', aggregation: 'SUM' },
      { field: 'target', aggregation: 'SUM' },
    ],
    lineMeasures: [{ field: 'rate', aggregation: 'SUM' }],
    metricItems: [],
    chartSpecSnapshot: {
      id: 'step-1',
      version: 2,
      chartType: 'combo',
      title: 'Source chart',
      dataSource: {
        kind: 'analysis',
        analysisTableId: 'analysis-1',
        inputNodeId: 'node-1',
        datasetId: 'dataset-1',
      },
      dimensions: [{ id: 'category', field: 'category' }],
      measures: [
        { id: 'actual', kind: 'value', field: 'actual', aggregation: 'SUM' },
        { id: 'target', kind: 'value', field: 'target', aggregation: 'SUM' },
        { id: 'rate', kind: 'value', field: 'rate', aggregation: 'SUM' },
      ],
      encodings: {
        x: ['category'],
        y: ['actual', 'target', 'rate'],
        bar: ['actual', 'target'],
        line: ['rate'],
      },
      visual: { label: { visible: true }, axis: { showGrid: true } },
      interaction: { filters: [] },
    },
    queryPlanSnapshot: {
      chartId: 'step-1',
      inputNodeId: 'node-1',
      dimensions: [{ id: 'category', field: 'category' }],
      measures: [
        { id: 'actual', kind: 'value', field: 'actual', aggregation: 'SUM' },
        { id: 'target', kind: 'value', field: 'target', aggregation: 'SUM' },
        { id: 'rate', kind: 'value', field: 'rate', aggregation: 'SUM' },
      ],
      filters: [],
      orderBy: [],
      requiredFields: ['category', 'actual', 'target', 'rate'],
      cacheFields: ['category', 'actual', 'target', 'rate'],
      fingerprint: 'query-fingerprint',
    },
  },
};

const baseMetric = {
  ...structuredClone(baseChart),
  id: 'source-metric',
  componentCode: 'source-metric',
  componentType: 'metricCard',
  innerType: 'metricCard',
  component: 'MetricCardComponent',
  viewConfig: {
    ...structuredClone(baseChart.viewConfig),
    chartType: 'metricCard',
    xField: [],
    chartSpecSnapshot: {
      ...structuredClone(baseChart.viewConfig.chartSpecSnapshot),
      chartType: 'metricCard',
      dimensions: [],
      encodings: { y: ['actual', 'target'], metrics: ['actual', 'target'] },
    },
    queryPlanSnapshot: {
      ...structuredClone(baseChart.viewConfig.queryPlanSnapshot),
      dimensions: [],
      requiredFields: ['actual', 'target'],
      cacheFields: ['actual', 'target'],
    },
  },
};

const sourceConfig = {
  dashboardName: 'Source dashboard',
  canvasStyle: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundColor: '#ffffff',
  },
  pages: [{ id: 'source-page', name: 'Source', order: 1 }],
  currentPageId: 'source-page',
  layout: [],
  components: [baseChart, baseMetric],
  filters: [],
  interactions: [],
  drilldowns: [],
};
const sourceBefore = structuredClone(sourceConfig);

const config = buildTypographyFixtureConfig({
  sourceConfig,
  baseChart,
  baseMetric,
  dashboardName: 'QA Typography Matrix',
});

assert.deepEqual(sourceConfig, sourceBefore, 'fixture builder must not mutate the source dashboard');
assert.equal(config.canvasStyle.grid, 5, 'fixture grid must represent 10 logical pixels per unit');
assert.equal(config.pages.length, 4);
assert.equal(config.pages[0].id, 'page_1', 'fixture must reuse the dashboard system default page');
assert.deepEqual(config.pages.map((page) => page.name), [
  'Small 200x150',
  'Medium 360x240',
  'Large A 720x360',
  'Large B 720x360',
]);
assert.equal(config.currentPageId, config.pages[0].id);
assert.equal(config.components.length, TYPOGRAPHY_CHART_TYPES.length * TYPOGRAPHY_SIZES.length);
assert.equal(config.layout.length, config.components.length);

const seenIds = new Set();
for (const component of config.components) {
  const id = String(component.id || component.componentCode);
  assert.ok(id && !seenIds.has(id), `fixture component id must be unique: ${id}`);
  assert.notEqual(id, 'source-chart');
  assert.notEqual(id, 'source-metric');
  seenIds.add(id);

  const chartType = component.viewConfig.chartType;
  const logicalWidth = component.sizeX * config.canvasStyle.grid * 2;
  const logicalHeight = component.sizeY * config.canvasStyle.grid * 2;
  assert.ok(TYPOGRAPHY_CHART_TYPES.includes(chartType), `unsupported fixture type ${chartType}`);
  assert.ok(TYPOGRAPHY_SIZES.some((size) => size.width === logicalWidth && size.height === logicalHeight));
  assert.equal(component.viewConfig.dashboardOverrides.lockSourceRevision, true);
  assert.equal(component.viewConfig.chartSpecSnapshot.chartType, chartType);
  assert.deepEqual(component.viewConfig.chartSpec, component.viewConfig.chartSpecSnapshot);
  assert.deepEqual(component.viewConfig.queryPlan, component.viewConfig.queryPlanSnapshot);

  const layout = config.layout.find((item) => item.componentCode === id);
  assert.ok(layout, `layout must include ${id}`);
  assert.equal(layout.widgetId, id, 'layout keeps the renderer-compatible widget id alias');
  assert.deepEqual(
    { x: layout.x, y: layout.y, sizeX: layout.sizeX, sizeY: layout.sizeY },
    { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY },
  );
}

for (const chartType of TYPOGRAPHY_CHART_TYPES) {
  const records = config.components.filter((component) => component.viewConfig.chartType === chartType);
  assert.equal(records.length, TYPOGRAPHY_SIZES.length, `${chartType} must exist at every required size`);
}

for (const component of config.components.filter((item) => item.viewConfig.chartType === 'bubble')) {
  assert.equal(component.viewConfig.chartSpecSnapshot.encodings.size, 'target');
  assert.deepEqual(component.viewConfig.chartSpecSnapshot.encodings.y, ['actual']);
  assert.equal(component.viewConfig.bubbleSizeField, 'target');
}

for (const component of config.components.filter((item) => ['gauge', 'gaugeFull'].includes(item.viewConfig.chartType))) {
  assert.deepEqual(component.viewConfig.chartSpecSnapshot.dimensions, []);
  assert.equal(component.viewConfig.chartSpecSnapshot.encodings.value, 'actual');
  assert.equal(component.viewConfig.chartSpecSnapshot.encodings.target, 'target');
  assert.deepEqual(component.viewConfig.queryPlanSnapshot.dimensions, []);
}

for (const component of config.components.filter((item) => item.viewConfig.chartType === 'metricCard')) {
  assert.equal(component.innerType, 'metricCard');
  assert.equal(component.componentType, 'metricCard');
}

for (const component of config.components.filter((item) => item.viewConfig.chartType === 'horizontalBar')) {
  assert.equal(component.viewConfig.yFields[0].unitSuffix, TYPOGRAPHY_SAFE_RAIL_SUFFIX);
  assert.equal(component.viewConfig.chartSpecSnapshot.measures[0].unitSuffix, TYPOGRAPHY_SAFE_RAIL_SUFFIX);
}

const fixtureScript = await readFile('tools/dashboardTypographyFixture.mjs', 'utf8');
assert.match(fixtureScript, /QA_TYPOGRAPHY_DASHBOARD_CODE/, 'fixture must use a stable QA dashboard code');
assert.match(fixtureScript, /QA_TYPOGRAPHY_SOURCE_DASHBOARD_ID/, 'fixture must name its read-only source dashboard');
assert.match(fixtureScript, /dashboardCode\s*===\s*typographyDashboardCode/, 'fixture must reuse only the exact QA dashboard');
assert.match(fixtureScript, /buildTypographyFixtureConfig/, 'API writer must delegate matrix construction to the tested model');
assert.match(fixtureScript, /expectedConfigRevision/, 'publish must bind the saved config revision');
assert.match(fixtureScript, /If-Match/, 'config save must use optimistic concurrency');
assert.match(fixtureScript, /inheritDataRule:\s*false/, 'typography fixture must isolate rendering from row-permission rules');
assert.doesNotMatch(fixtureScript, /DELETE.*dashboards|method:\s*'DELETE'/is, 'fixture must never delete a dashboard');

console.log('dashboard typography fixture model contract passed');
