import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

async function text(file) {
  return readFile(file, 'utf8');
}

function assertNotMatch(source, pattern, message) {
  assert.equal(pattern.test(source), false, message);
}

function assertMatch(source, pattern, message) {
  assert.equal(pattern.test(source), true, message);
}

const revisionModule = await text('apps/backend/src/modules/dashboard-revision/dashboard-revision.module.ts');
assertNotMatch(
  revisionModule,
  /from\s+['"][^'"]*(?:modules\/analysis|\.\.\/analysis|\.\.\/\.\.\/analysis)|AnalysisModule/,
  'DashboardRevisionModule must not import Analysis',
);
assertNotMatch(
  revisionModule,
  /from\s+['"][^'"]*(?:modules\/dashboard|\.\.\/dashboard|\.\.\/\.\.\/dashboard)|DashboardModule/,
  'DashboardRevisionModule must not import Dashboard',
);

const portalService = await text('apps/backend/src/modules/portal/portal.service.ts');
assertNotMatch(
  portalService,
  /\.getDashboardConfig\s*\(/,
  'PortalService must not read live dashboard config',
);
assertNotMatch(
  portalService,
  /\.previewDashboard\s*\(/,
  'PortalService must not call live previewDashboard',
);
assertMatch(
  portalService,
  /\.previewDashboardBundle\s*\(/,
  'PortalService should use immutable publish bundle preview',
);

const dashboardService = await text('apps/backend/src/modules/dashboard/dashboard.service.ts');
assertNotMatch(
  dashboardService,
  /analysisChartDefinition/,
  'old broad analysisChartDefinition helper must be removed',
);

const analysisService = await text('apps/backend/src/modules/analysis/analysis.service.ts');
assertMatch(
  analysisService,
  /queryPublishedAnalysisDataBatch/,
  'AnalysisService must expose a publish-snapshot batch query path',
);
assertMatch(
  analysisService,
  /queryPublishedAnalysisData\(snapshot:/,
  'AnalysisService must expose a publish-snapshot single query path',
);
const publishedBatchBody = analysisService.match(/async queryPublishedAnalysisDataBatch[\s\S]*?\n  private async queryAnalysisDataBatchForEntity/)?.[0] || '';
const publishedSingleBody = analysisService.match(/async queryPublishedAnalysisData\(snapshot:[\s\S]*?\n  private async queryAnalysisDataForEntity/)?.[0] || '';
assertNotMatch(
  publishedBatchBody,
  /getAnalysisTableEntity/,
  '发布包批量查询路径不得读取实时 AnalysisTableEntity',
);
assertNotMatch(
  publishedSingleBody,
  /getAnalysisTableEntity/,
  '发布包单图查询路径不得读取实时 AnalysisTableEntity',
);
assertMatch(
  dashboardService,
  /queryPublishedAnalysisDataBatch/,
  'DashboardService must use publish-snapshot batch queries for portal bundle data',
);
assertMatch(
  dashboardService,
  /queryPublishedAnalysisData\(/,
  'DashboardService must use publish-snapshot single queries for portal bundle filter options and fallbacks',
);

const publishBundleService = await text('apps/backend/src/modules/publish/dashboard-publish-bundle.service.ts');
const dashboardSyncSchema = await text('packages/schemas/src/dashboard-sync.ts');
assertMatch(
  dashboardSyncSchema,
  /export type DashboardPublishedFieldMapping/,
  '发布包 schema 必须定义强类型 DashboardPublishedFieldMapping',
);
assertMatch(
  dashboardSyncSchema,
  /fieldMappings:\s*DashboardPublishedFieldMapping\[\]/,
  '发布包 runtimeMappings.fieldMappings 必须是强类型逐条字段映射数组',
);
assertMatch(
  publishBundleService,
  /migrateLegacyChartConfigToSpec/,
  'publish bundle must backfill ChartSpec when a resolved definition predates Runtime 2.0',
);
assertMatch(
  publishBundleService,
  /buildChartQueryPlan/,
  'publish bundle must freeze the Runtime 2.0 QueryPlan',
);
assertMatch(
  publishBundleService,
  /chartSpec[\s\S]*queryPlan/,
  'published resolved definitions must preserve chartSpec and queryPlan together',
);
assertMatch(
  publishBundleService,
  /layoutMode:\s*this\.resolvePublishedLayoutMode\(candidate\.dashboardSnapshot\)/,
  'publish bundle must freeze the dashboard layout mode explicitly',
);
assertMatch(
  publishBundleService,
  /components:\s*this\.clone\(candidate\.components\)/,
  'publish bundle must expose immutable component runtime snapshots by component id',
);
assertMatch(
  publishBundleService,
  /sourceRef[\s\S]*chartSpecSnapshot[\s\S]*queryPlanSnapshot[\s\S]*dashboardOverrides/,
  'published component snapshots must preserve sourceRef, chartSpecSnapshot, queryPlanSnapshot and dashboardOverrides together',
);
assertMatch(
  publishBundleService,
  /runtimeMappings:\s*this\.clone\(candidate\.runtimeMappings\)/,
  'publish bundle must freeze filter, click linkage, drilldown and field mapping runtime mappings',
);
assertMatch(
  publishBundleService,
  /targetAnalysisTableId[\s\S]*sourceInputNodeId[\s\S]*targetInputNodeId[\s\S]*compatibilityStatus[\s\S]*explicit/,
  '发布包 runtimeMappings.fieldMappings 必须展开来源、目标、分析表、输入节点、兼容状态和显式映射信息',
);

assertMatch(
  portalService,
  /bundle\.components\?\.\[componentId\]/,
  'PortalService must read component runtime metadata from immutable bundle.components',
);
assertMatch(
  portalService,
  /chartSpecSnapshot[\s\S]*queryPlanSnapshot[\s\S]*sourceRef/,
  'PortalService must return frozen chart snapshots and source identity to the user client',
);

const canonicalConversionPaths = [
  'apps/backend/src/modules/dashboard-resolution/dashboard-resolution.service.ts',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/admin/src/editor-components/chart/Attr.vue',
];
for (const file of canonicalConversionPaths) {
  const source = await text(file);
  assertMatch(
    source,
    /normalizeAnalysisChartDefinition/,
    `${file} must import/use the canonical analysis chart converter`,
  );
}

const packageFiles = [
  'package.json',
  'apps/admin/package.json',
  'apps/backend/package.json',
  'apps/portal/package.json',
  'packages/schemas/package.json',
].concat(
  (await readdir('apps', { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join('apps', entry.name, 'package.json'))
    .filter((file, index, all) => all.indexOf(file) === index),
);

const realtimePackages = new Set([
  '@nestjs/websockets',
  '@nestjs/platform-socket.io',
  '@microsoft/fetch-event-source',
  'eventsource',
  'socket.io',
  'socket.io-client',
  'ws',
]);

for (const file of [...new Set(packageFiles)]) {
  let manifest;
  try {
    manifest = JSON.parse(await text(file));
  } catch {
    continue;
  }
  const dependencyNames = [
    ...Object.keys(manifest.dependencies || {}),
    ...Object.keys(manifest.devDependencies || {}),
    ...Object.keys(manifest.optionalDependencies || {}),
  ];
  const addedRealtime = dependencyNames.filter((name) => realtimePackages.has(name));
  assert.deepEqual(addedRealtime, [], `${file} must not add WebSocket/SSE dependencies`);
}

console.log('dashboard sync publish architecture tests passed');
