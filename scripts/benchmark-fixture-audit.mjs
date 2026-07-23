#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

const rootDir = process.cwd();
const artifactDir = path.join(rootDir, 'artifacts', 'performance');
const apiBase = (process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
const dashboardId = String(process.env.BI_BENCH_DASHBOARD_ID || process.env.DASHBOARD_ID || '4');
const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';

const requiredBenchmarkEnv = [
  'BI_BENCH_BASE_URL',
  'BI_BENCH_TOKEN',
  'BI_BENCH_DASHBOARD_ID',
  'BI_BENCH_COMPONENT_IDS',
  'BI_BENCH_SAMPLES',
  'BI_BENCH_CONCURRENCY',
  'BI_BENCH_DATA_DISK',
];

function parseDotEnvValue(line) {
  const index = line.indexOf('=');
  if (index < 0) return null;
  const key = line.slice(0, index).trim();
  let value = line.slice(index + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  return { key, value };
}

async function envValue(name) {
  if (process.env[name]) return process.env[name];
  return dotenvValue(name);
}

async function dotenvValue(name) {
  const envPath = path.join(rootDir, '.env');
  if (!existsSync(envPath)) return '';
  const text = await readFile(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parsed = parseDotEnvValue(line);
    if (parsed?.key === name) return parsed.value;
  }
  return '';
}

function q(identifier) {
  if (String(identifier).includes('\u0000')) throw new Error(`Unsafe identifier: ${identifier}`);
  return `"${identifier.replace(/"/g, '""')}"`;
}

function parseJsonish(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value !== 'string') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function asString(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

function ingestedTableName(datasetId, tableName) {
  const safe =
    asString(tableName)
      .replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .toLowerCase() || 'default';
  return `ds_${datasetId}__${safe}`;
}

function normalizeFlowNodes(flowConfig) {
  const parsed = parseJsonish(flowConfig);
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.nodes)) return parsed.nodes;
  if (Array.isArray(parsed?.steps)) return parsed.steps;
  return [];
}

function nodeIds(node) {
  return [
    node?.nodeId,
    node?.stepId,
    node?.id,
    node?.outputNodeId,
    node?.config?.outputNodeId,
  ]
    .map(asString)
    .filter(Boolean);
}

function nodeType(node) {
  return asString(node?.nodeType || node?.stepType || node?.type).toLowerCase();
}

function sourceSpecFromNode(node, fallbackDatasetId) {
  const config = node?.config || {};
  const tableName = asString(config.tableName || config.sourceTableName || node?.tableName);
  const datasetId = asString(config.datasetId || node?.datasetId || fallbackDatasetId);
  if (!tableName || !datasetId) return null;
  return {
    datasetId,
    tableName,
    physicalTable: ingestedTableName(datasetId, tableName),
    source: 'analysis-flow',
  };
}

function dedupeSourceSpecs(specs) {
  const deduped = new Map();
  for (const spec of specs) {
    if (!spec?.datasetId || !spec?.sourceTableName && !spec?.tableName) continue;
    const tableName = asString(spec.tableName || spec.sourceTableName);
    const key = `${spec.datasetId}::${tableName}`;
    if (!deduped.has(key)) deduped.set(key, spec);
  }
  return [...deduped.values()];
}

function relationSourceSpec(relation, fallbackDatasetId) {
  const tableName = asString(
    relation?.rightTableName ||
      relation?.rightSourceTableName ||
      relation?.tableName ||
      relation?.sourceTableName,
  );
  const datasetId = asString(
    relation?.rightDatasetId ||
      relation?.sourceDatasetId ||
      relation?.datasetId ||
      fallbackDatasetId,
  );
  if (!tableName || !datasetId) return null;
  return {
    datasetId,
    tableName,
    physicalTable: ingestedTableName(datasetId, tableName),
    source: 'analysis-flow',
  };
}

function sourceSpecsForInput(flowConfig, inputNodeId, fallbackDatasetId, fallbackTableName) {
  const nodes = normalizeFlowNodes(flowConfig);
  const byId = new Map();
  for (const node of nodes) {
    for (const id of nodeIds(node)) byId.set(id, node);
  }
  const specs = [];
  const seen = new Set();

  const visit = (rawId) => {
    const currentId = asString(rawId);
    if (!currentId || seen.has(currentId)) return;
    seen.add(currentId);
    const node = byId.get(currentId);
    if (!node) return;
    const source = sourceSpecFromNode(node, fallbackDatasetId);
    if (source) {
      specs.push(source);
      return;
    }
    const config = node?.config || {};
    visit(config.leftInputNodeId || node.inputNodeId || config.inputNodeId || config.sourceNodeId);
    visit(config.rightInputNodeId || node.rightInputNodeId);
    const relations = Array.isArray(config.relations) ? config.relations : [];
    for (const relation of relations) {
      const relationInput = asString(relation?.rightInputNodeId || relation?.inputNodeId || relation?.sourceNodeId);
      if (relationInput) {
        visit(relationInput);
      } else {
        const relationSpec = relationSourceSpec(relation, fallbackDatasetId);
        if (relationSpec) specs.push(relationSpec);
      }
    }
  };

  visit(inputNodeId);
  if (specs.length > 0) return dedupeSourceSpecs(specs);

  const sourceNode = nodes.find((node) => nodeType(node) === 'source' || sourceSpecFromNode(node, fallbackDatasetId));
  const fallbackSource = sourceNode ? sourceSpecFromNode(sourceNode, fallbackDatasetId) : null;
  if (fallbackSource) return [fallbackSource];
  if (fallbackDatasetId && fallbackTableName) {
    return [{
      datasetId: asString(fallbackDatasetId),
      tableName: asString(fallbackTableName),
      physicalTable: ingestedTableName(fallbackDatasetId, fallbackTableName),
      source: 'analysis-fallback',
    }];
  }
  return [];
}

function addTableSpec(tableSpecs, spec) {
  if (!spec) return;
  const physicalTable = asString(spec.physicalTable || spec.tableName);
  if (!physicalTable) return;
  tableSpecs.set(physicalTable, {
    source: spec.source || 'unknown',
    datasetId: asString(spec.datasetId) || null,
    sourceTableName: asString(spec.tableName) || null,
    physicalTable,
  });
}

async function requestJson(pathname, options = {}) {
  const response = await fetch(`${apiBase}${pathname}`, options);
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${pathname} returned non-JSON HTTP ${response.status}`);
  }
  if (!response.ok || json.code !== 0) {
    throw new Error(`${pathname} failed HTTP ${response.status}: ${json.message || text.slice(0, 200)}`);
  }
  return json.data;
}

async function loginToken() {
  const data = await requestJson('/api/common/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!data?.accessToken) throw new Error('login did not return accessToken');
  return data.accessToken;
}

function componentKey(component) {
  return String(component?.id || component?.componentCode || component?.componentId || '');
}

function normalizeKind(value) {
  return String(value || '').toLowerCase();
}

function chartLike(component) {
  const innerType = normalizeKind(component?.innerType || component?.componentType || component?.type);
  const chartType = normalizeKind(component?.chartType || component?.viewConfig?.chartType);
  return innerType === 'chart' || innerType === 'metriccard' || innerType === 'metric-card' || Boolean(chartType);
}

function tableCandidates(component) {
  const vc = component?.viewConfig || {};
  return [
    vc.sourceTableName,
    vc.tableName,
    vc.datasetTableName,
    vc.physicalTableName,
    component?.sourceTableName,
    component?.tableName,
  ].filter((value) => typeof value === 'string' && /^[a-zA-Z0-9_]+$/.test(value));
}

function analysisRef(component) {
  const vc = component?.viewConfig || {};
  const analysisTableId = asString(
    vc.analysisTableId ||
      vc.analysisId ||
      vc.analysisTable?.id ||
      component?.analysisTableId ||
      component?.analysisId ||
      component?.analysisTable?.id,
  );
  const inputNodeId = asString(vc.inputNodeId || vc.chartInputNodeId || component?.inputNodeId || component?.chartInputNodeId);
  return analysisTableId ? { analysisTableId, inputNodeId, componentId: componentKey(component) } : null;
}

function flowKey(component) {
  const vc = component?.viewConfig || {};
  return [
    vc.analysisTableId || component?.analysisTableId || '',
    vc.inputNodeId || vc.chartInputNodeId || '',
    vc.sourceTableName || '',
  ].join('::');
}

async function countTable(client, tableName) {
  const exists = await client.query('SELECT to_regclass($1) AS name', [tableName]);
  if (!exists.rows[0]?.name) return { tableName, exists: false, rows: null };
  const count = await client.query(`SELECT count(*)::bigint AS count FROM ${q(tableName)}`);
  return { tableName, exists: true, rows: Number(count.rows[0]?.count || 0) };
}

async function tableExists(client, tableName) {
  const exists = await client.query('SELECT to_regclass($1) AS name', [tableName]);
  return Boolean(exists.rows[0]?.name);
}

async function loadAnalysisRows(client, analysisTableIds) {
  if (analysisTableIds.length === 0) return new Map();
  if (!(await tableExists(client, 'bi_analysis_table'))) return new Map();
  const result = await client.query(
    'SELECT id::text AS id, dataset_id::text AS dataset_id, table_name, selected_table, flow_config FROM bi_analysis_table WHERE id::text = ANY($1)',
    [analysisTableIds],
  );
  return new Map(result.rows.map((row) => [String(row.id), row]));
}

async function loadDashboardDependencies(client, dashboardId) {
  if (!(await tableExists(client, 'dashboard_component_dependency'))) return [];
  const result = await client.query(
    'SELECT component_id, analysis_table_id::text AS analysis_table_id, input_node_id, dataset_id::text AS dataset_id FROM dashboard_component_dependency WHERE dashboard_id::text = $1 ORDER BY component_id',
    [String(dashboardId)],
  );
  return result.rows;
}

async function main() {
  const processEnvState = Object.fromEntries(requiredBenchmarkEnv.map((name) => [name, process.env[name] ? 'SET' : 'UNSET']));
  const dotenvEnvState = Object.fromEntries(
    await Promise.all(requiredBenchmarkEnv.map(async (name) => [name, (await dotenvValue(name)) ? 'SET' : 'UNSET'])),
  );
  const effectiveEnvState = Object.fromEntries(
    await Promise.all(requiredBenchmarkEnv.map(async (name) => [name, (await envValue(name)) ? 'SET' : 'UNSET'])),
  );
  const token = await loginToken();
  const config = await requestJson(`/api/admin/dashboards/${encodeURIComponent(dashboardId)}/config`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const components = Array.isArray(config?.components) ? config.components : [];
  const benchmarkCandidates = components.filter(chartLike);
  const firstTenComponentIds = benchmarkCandidates.slice(0, 10).map(componentKey);
  const flowGroups = new Map();
  for (const component of benchmarkCandidates) {
    const key = flowKey(component);
    const item = flowGroups.get(key) || { key, componentIds: [] };
    item.componentIds.push(componentKey(component));
    flowGroups.set(key, item);
  }
  const sharedFlowGroups = [...flowGroups.values()].filter((group) => group.componentIds.length >= 2);
  const databaseUrl = await envValue('DATABASE_URL');
  const tableCounts = [];
  const tableSpecs = new Map();
  for (const tableName of benchmarkCandidates.flatMap(tableCandidates)) {
    addTableSpec(tableSpecs, { physicalTable: tableName, tableName, source: 'component-config' });
  }
  const analysisRefs = benchmarkCandidates.map(analysisRef).filter(Boolean);
  let dashboardDependencyCount = 0;
  if (databaseUrl) {
    const client = new Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      const dependencies = await loadDashboardDependencies(client, dashboardId);
      dashboardDependencyCount = dependencies.length;
      const dependencyRefs = dependencies
        .filter((dependency) => dependency.analysis_table_id)
        .map((dependency) => ({
          analysisTableId: String(dependency.analysis_table_id),
          inputNodeId: asString(dependency.input_node_id),
          componentId: asString(dependency.component_id),
          datasetId: asString(dependency.dataset_id),
        }));
      const allRefs = [...analysisRefs, ...dependencyRefs];
      const analysisTableIds = [...new Set(allRefs.map((ref) => ref.analysisTableId).filter(Boolean))];
      const analysisRows = await loadAnalysisRows(client, analysisTableIds);
      for (const ref of allRefs) {
        const row = analysisRows.get(ref.analysisTableId);
        if (!row) continue;
        for (const spec of sourceSpecsForInput(row.flow_config, ref.inputNodeId, ref.datasetId || row.dataset_id, row.selected_table || row.table_name)) {
          addTableSpec(tableSpecs, spec);
        }
      }
      for (const physicalTable of [...tableSpecs.keys()].sort()) {
        const counted = await countTable(client, physicalTable);
        const spec = tableSpecs.get(physicalTable);
        tableCounts.push({ ...spec, ...counted });
      }
    } finally {
      await client.end();
    }
  }
  const maxTableRows = tableCounts.reduce((max, table) => Math.max(max, Number(table.rows || 0)), 0);
  const audit = {
    generatedAt: new Date().toISOString(),
    dashboardId,
    envState: effectiveEnvState,
    processEnvState,
    dotenvEnvState,
    dashboardComponentCount: components.length,
    benchmarkCandidateCount: benchmarkCandidates.length,
    firstTenComponentIds,
    sharedFlowGroupCount: sharedFlowGroups.length,
    sharedFlowGroups: sharedFlowGroups.map((group) => ({ componentCount: group.componentIds.length, componentIds: group.componentIds })),
    analysisRefCount: analysisRefs.length,
    dashboardDependencyCount,
    referencedTables: tableCounts,
    maxReferencedTableRows: maxTableRows,
    qualifyingReadiness: {
      hasRequiredProcessEnv: Object.values(processEnvState).every((state) => state === 'SET'),
      hasRequiredEffectiveEnv: Object.values(effectiveEnvState).every((state) => state === 'SET'),
      hasTenComponents: firstTenComponentIds.length >= 10,
      hasTwoSharedFlows: sharedFlowGroups.length >= 2,
      hasMillionRowReferencedTable: maxTableRows >= 1_000_000,
    },
  };
  audit.qualifyingReadiness.ready = Object.values(audit.qualifyingReadiness).every(Boolean);
  await mkdir(artifactDir, { recursive: true });
  const artifactPath = path.join(artifactDir, `benchmark-fixture-audit-${Date.now()}.json`);
  audit.artifactPath = artifactPath;
  await writeFile(artifactPath, JSON.stringify(audit, null, 2), 'utf8');
  console.log(JSON.stringify(audit, null, 2));
  if (!audit.qualifyingReadiness.ready) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
