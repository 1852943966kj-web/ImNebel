#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'pg';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '..');
const artifactDir = path.join(rootDir, 'artifacts', 'performance');
const targetRows = Number(process.env.BI_FIXTURE_TARGET_ROWS || 1_000_000);

function asString(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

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

async function envValue(name) {
  return process.env[name] || (await dotenvValue(name));
}

function q(identifier) {
  const text = String(identifier);
  if (text.includes('\u0000')) throw new Error(`Unsafe identifier: ${identifier}`);
  return `"${text.replace(/"/g, '""')}"`;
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

export function ingestedTableName(datasetId, tableName) {
  const safe =
    asString(tableName)
      .replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .toLowerCase() || 'default';
  return `ds_${datasetId}__${safe}`;
}

export function buildInsertChunks(sourceRowCount, desiredRows = 1_000_000) {
  const sourceRows = Number(sourceRowCount);
  const target = Number(desiredRows);
  if (!Number.isFinite(sourceRows) || sourceRows <= 0) throw new Error('source table has no rows');
  if (!Number.isFinite(target) || target <= 0) throw new Error('target row count must be positive');
  const chunks = [];
  let inserted = 0;
  while (inserted < target) {
    const take = Math.min(sourceRows, target - inserted);
    chunks.push(take);
    inserted += take;
  }
  return chunks;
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

function sourceSpecFromNode(node, fallbackDatasetId, options = {}) {
  const config = node?.config || {};
  const tableName = asString(config.tableName || config.sourceTableName || node?.tableName);
  const datasetId = asString(config.datasetId || node?.datasetId || fallbackDatasetId);
  if (!tableName || !datasetId) return null;
  return {
    datasetId,
    tableName,
    physicalTable: ingestedTableName(datasetId, tableName),
    primary: options.primary === true,
  };
}

function dedupeSourceSpecs(specs) {
  const deduped = new Map();
  for (const spec of specs) {
    if (!spec?.datasetId || !spec?.tableName) continue;
    const key = `${spec.datasetId}::${spec.tableName}`;
    if (!deduped.has(key)) {
      deduped.set(key, spec);
    } else if (spec.primary) {
      deduped.set(key, { ...deduped.get(key), primary: true });
    }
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
    primary: false,
  };
}

export function sourceSpecsForInput(flowConfig, inputNodeId, fallbackDatasetId, fallbackTableName) {
  const nodes = normalizeFlowNodes(flowConfig);
  const byId = new Map();
  for (const node of nodes) {
    for (const id of nodeIds(node)) byId.set(id, node);
  }
  const specs = [];
  const seen = new Set();

  const visit = (rawId, primaryPath = false) => {
    const currentId = asString(rawId);
    if (!currentId || seen.has(currentId)) return;
    seen.add(currentId);
    const node = byId.get(currentId);
    if (!node) return;
    const source = sourceSpecFromNode(node, fallbackDatasetId, { primary: primaryPath });
    if (source) {
      specs.push(source);
      return;
    }
    const config = node?.config || {};
    visit(config.leftInputNodeId || node.inputNodeId || config.inputNodeId || config.sourceNodeId, primaryPath);
    visit(config.rightInputNodeId || node.rightInputNodeId, false);
    const relations = Array.isArray(config.relations) ? config.relations : [];
    for (const relation of relations) {
      const relationInput = asString(relation?.rightInputNodeId || relation?.inputNodeId || relation?.sourceNodeId);
      if (relationInput) {
        visit(relationInput, false);
      } else {
        const relationSpec = relationSourceSpec(relation, fallbackDatasetId);
        if (relationSpec) specs.push(relationSpec);
      }
    }
  };

  visit(inputNodeId, true);
  if (specs.length > 0) return dedupeSourceSpecs(specs);

  const sourceNode = nodes.find((node) => sourceSpecFromNode(node, fallbackDatasetId));
  const source = sourceNode ? sourceSpecFromNode(sourceNode, fallbackDatasetId) : null;
  if (source) return [source];
  if (fallbackDatasetId && fallbackTableName) {
    return [{
      datasetId: asString(fallbackDatasetId),
      tableName: asString(fallbackTableName),
      physicalTable: ingestedTableName(fallbackDatasetId, fallbackTableName),
      primary: true,
    }];
  }
  return [];
}

export function sourceSpecForInput(flowConfig, inputNodeId, fallbackDatasetId, fallbackTableName) {
  return sourceSpecsForInput(flowConfig, inputNodeId, fallbackDatasetId, fallbackTableName)[0] || null;
}

function rewriteIdsDeep(value, maps, key = '') {
  if (Array.isArray(value)) return value.map((item) => rewriteIdsDeep(item, maps));
  if (!value || typeof value !== 'object') {
    const text = asString(value);
    if (key === 'analysisTableId' && maps.analysisTableIds?.has(text)) return maps.analysisTableIds.get(text);
    if (key.toLowerCase().endsWith('datasetid') && maps.datasetIds?.has(text)) return maps.datasetIds.get(text);
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([entryKey, entryValue]) => [entryKey, rewriteIdsDeep(entryValue, maps, entryKey)]),
  );
}

export function rewriteFixtureConfig(config, maps) {
  return rewriteIdsDeep(config, maps);
}

export function configIfMatch(dashboardId, revisionContext = {}) {
  const configRevision = asString(revisionContext.dashboardConfigRevision || revisionContext.configRevision || '1') || '1';
  return `"config:${dashboardId}:${configRevision}"`;
}

function normalizeKind(value) {
  return asString(value).toLowerCase();
}

function chartLike(component) {
  const innerType = normalizeKind(component?.innerType || component?.componentType || component?.type);
  const chartType = normalizeKind(component?.chartType || component?.viewConfig?.chartType);
  return innerType === 'chart' || innerType === 'metriccard' || innerType === 'metric-card' || Boolean(chartType);
}

function componentKey(component) {
  return asString(component?.id || component?.componentCode || component?.componentId);
}

function componentAnalysisRef(component) {
  const viewConfig = component?.viewConfig || {};
  const analysisTableId = asString(
    viewConfig.analysisTableId ||
      viewConfig.analysisId ||
      viewConfig.analysisTable?.id ||
      component?.analysisTableId ||
      component?.analysisId ||
      component?.analysisTable?.id,
  );
  if (!analysisTableId) return null;
  return {
    componentId: componentKey(component),
    analysisTableId,
    inputNodeId: asString(viewConfig.inputNodeId || viewConfig.chartInputNodeId),
  };
}

function fieldName(value) {
  if (typeof value === 'string') return asString(value);
  return asString(value?.field || value?.code || value?.physicalFieldName || value?.businessFieldCode || value?.name);
}

function firstField(...groups) {
  for (const group of groups) {
    const values = Array.isArray(group) ? group : group ? [group] : [];
    for (const value of values) {
      const field = fieldName(value);
      if (field) return field;
    }
  }
  return '';
}

export function chooseBenchmarkLinkage(components) {
  for (const component of components) {
    const viewConfig = component?.viewConfig || {};
    const field = firstField(
      viewConfig.xField,
      viewConfig.cacheFields,
      viewConfig.availableFilterFields,
      viewConfig.tableFields,
    );
    if (field) return { componentId: componentKey(component), field };
  }
  for (const component of components) {
    const viewConfig = component?.viewConfig || {};
    const field = firstField(
      viewConfig.yFields,
      viewConfig.measures,
    );
    if (field) return { componentId: componentKey(component), field };
  }
  const fallback = components[0];
  return { componentId: componentKey(fallback), field: 'benchmark_linkage' };
}

async function requestRaw(apiBase, pathname, options = {}) {
  const response = await fetch(`${apiBase}${pathname}`, options);
  const text = await response.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${options.method || 'GET'} ${pathname} returned non-JSON HTTP ${response.status}`);
  }
  if (!response.ok) {
    throw new Error(`${options.method || 'GET'} ${pathname} failed HTTP ${response.status}: ${json.message || text.slice(0, 200)}`);
  }
  if (json && typeof json === 'object' && 'code' in json && json.code !== 0) {
    throw new Error(`${options.method || 'GET'} ${pathname} failed: ${json.message || JSON.stringify(json).slice(0, 200)}`);
  }
  return { response, data: json?.data ?? json };
}

async function requestJson(apiBase, token, pathname, options = {}) {
  const headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(options.body ? { 'content-type': 'application/json' } : {}),
    ...(options.headers || {}),
  };
  const { data } = await requestRaw(apiBase, pathname, { ...options, headers });
  return data;
}

async function loginToken(apiBase) {
  const username = process.env.BI_VISUAL_USERNAME || process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.BI_VISUAL_PASSWORD || process.env.ADMIN_PASSWORD || 'admin123';
  const data = await requestJson(apiBase, '', '/api/common/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  if (!data?.accessToken) throw new Error('login did not return accessToken');
  return data.accessToken;
}

async function tableExists(client, tableName) {
  const result = await client.query('SELECT to_regclass($1) AS name', [tableName]);
  return Boolean(result.rows[0]?.name);
}

async function countRows(client, tableName) {
  const result = await client.query(`SELECT count(*)::bigint AS count FROM ${q(tableName)}`);
  return Number(result.rows[0]?.count || 0);
}

async function loadAnalysisRows(client, analysisTableIds) {
  const ids = [...new Set(analysisTableIds.map(asString).filter(Boolean))];
  if (ids.length === 0) throw new Error('No analysis table ids found in dashboard config');
  const result = await client.query(
    `SELECT id::text AS id,
            table_code,
            table_name,
            dataset_id::text AS dataset_id,
            description,
            flow_config,
            chart_defs,
            table_relations,
            selected_table,
            status
       FROM bi_analysis_table
      WHERE id::text = ANY($1)`,
    [ids],
  );
  if (result.rows.length !== ids.length) {
    const found = new Set(result.rows.map((row) => String(row.id)));
    const missing = ids.filter((id) => !found.has(id));
    throw new Error(`Missing analysis tables: ${missing.join(',')}`);
  }
  return new Map(result.rows.map((row) => [String(row.id), row]));
}

async function cloneDataset(client, oldDatasetId, prefix, resources) {
  const code = `${prefix}_ds_${oldDatasetId}`.slice(0, 64);
  const result = await client.query(
    `INSERT INTO data_dataset (dataset_code, dataset_name, source_id, description, status, latest_data_at, storage_mode)
     SELECT $1,
            LEFT(dataset_name || ' benchmark fixture', 128),
            source_id,
            $2,
            status,
            NOW(),
            storage_mode
       FROM data_dataset
      WHERE id::text = $3
      RETURNING id::text AS id`,
    [code, `Disposable benchmark fixture generated from dataset ${oldDatasetId}`, String(oldDatasetId)],
  );
  const newDatasetId = result.rows[0]?.id;
  if (!newDatasetId) throw new Error(`Cannot clone dataset ${oldDatasetId}`);
  resources.datasets.push(newDatasetId);
  await client.query(
    `INSERT INTO data_dataset_field (
       dataset_id,
       physical_field_name,
       business_field_code,
       business_field_name,
       field_type,
       source_table_name,
       is_filterable,
       is_groupable,
       is_aggregatable,
       default_agg_type,
       display_format,
       number_format,
       is_hidden,
       sort_no,
       status
     )
     SELECT $1,
            physical_field_name,
            business_field_code,
            business_field_name,
            field_type,
            source_table_name,
            is_filterable,
            is_groupable,
            is_aggregatable,
            default_agg_type,
            display_format,
            number_format,
            is_hidden,
            sort_no,
            status
       FROM data_dataset_field
      WHERE dataset_id::text = $2`,
    [newDatasetId, String(oldDatasetId)],
  );
  return newDatasetId;
}

async function clonePhysicalTable(client, sourceSpec, datasetIdMap, resources, desiredRows) {
  const newDatasetId = datasetIdMap.get(String(sourceSpec.datasetId));
  if (!newDatasetId) throw new Error(`No cloned dataset for ${sourceSpec.datasetId}`);
  const sourceTable = sourceSpec.physicalTable;
  const targetTable = ingestedTableName(newDatasetId, sourceSpec.tableName);
  if (!(await tableExists(client, sourceTable))) throw new Error(`Source table does not exist: ${sourceTable}`);
  if (await tableExists(client, targetTable)) throw new Error(`Target table already exists: ${targetTable}`);
  const sourceRows = await countRows(client, sourceTable);
  const targetDesiredRows = Number.isFinite(Number(desiredRows)) && Number(desiredRows) > 0
    ? Number(desiredRows)
    : sourceRows;
  const chunks = buildInsertChunks(sourceRows, targetDesiredRows);
  await client.query(`CREATE TABLE ${q(targetTable)} AS SELECT * FROM ${q(sourceTable)} WITH NO DATA`);
  resources.physicalTables.push(targetTable);
  let inserted = 0;
  for (const chunk of chunks) {
    await client.query(`INSERT INTO ${q(targetTable)} SELECT * FROM ${q(sourceTable)} LIMIT ${chunk}`);
    inserted += chunk;
  }
  await client.query(`ANALYZE ${q(targetTable)}`);
  const targetCount = await countRows(client, targetTable);
  if (targetCount !== targetDesiredRows) throw new Error(`Expected ${targetDesiredRows} rows in ${targetTable}, got ${targetCount}`);
  return { sourceTable, targetTable, sourceRows, targetRows: targetCount, chunks, newDatasetId, primary: sourceSpec.primary === true };
}

async function cloneAnalysisTable(client, row, prefix, datasetIdMap, resources) {
  const oldDatasetId = String(row.dataset_id);
  const newDatasetId = datasetIdMap.get(oldDatasetId);
  if (!newDatasetId) throw new Error(`No cloned dataset for analysis ${row.id}`);
  const maps = { datasetIds: datasetIdMap, analysisTableIds: new Map() };
  const flowConfig = rewriteIdsDeep(row.flow_config, maps);
  const chartDefs = rewriteIdsDeep(row.chart_defs, maps);
  const tableRelations = rewriteIdsDeep(row.table_relations, maps);
  const result = await client.query(
    `INSERT INTO bi_analysis_table (
       table_code,
       table_name,
       dataset_id,
       description,
       flow_config,
       chart_defs,
       table_relations,
       selected_table,
       status
     )
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9)
     RETURNING id::text AS id`,
    [
      `${prefix}_analysis_${row.id}`.slice(0, 64),
      `${row.table_name || 'analysis'} benchmark fixture`.slice(0, 128),
      newDatasetId,
      `Disposable benchmark fixture generated from analysis ${row.id}`,
      JSON.stringify(flowConfig ?? []),
      JSON.stringify(chartDefs ?? []),
      JSON.stringify(tableRelations ?? []),
      row.selected_table,
      row.status,
    ],
  );
  const newAnalysisId = result.rows[0]?.id;
  if (!newAnalysisId) throw new Error(`Cannot clone analysis table ${row.id}`);
  resources.analysisTables.push(newAnalysisId);
  return newAnalysisId;
}

function uniqueSourceSpecs(analysisRows, analysisRefs) {
  const specs = new Map();
  for (const ref of analysisRefs) {
    const row = analysisRows.get(ref.analysisTableId);
    if (!row) continue;
    for (const spec of sourceSpecsForInput(row.flow_config, ref.inputNodeId, row.dataset_id, row.selected_table || row.table_name)) {
      if (!spec) continue;
      specs.set(`${spec.datasetId}::${spec.tableName}`, spec);
    }
  }
  return [...specs.values()];
}

async function createDashboardFixture(apiBase, token, sourceDashboardId, sourceConfig, maps, prefix, resources) {
  const rewrittenConfig = rewriteFixtureConfig(sourceConfig, maps);
  const primaryDatasetId = [...maps.datasetIds.values()][0];
  const created = await requestJson(apiBase, token, '/api/admin/dashboards', {
    method: 'POST',
    body: JSON.stringify({
      dashboardCode: `${prefix}_dash`.slice(0, 64),
      dashboardName: `Dashboard cache benchmark ${prefix}`,
      description: `Disposable benchmark clone of dashboard ${sourceDashboardId}`,
      datasetId: primaryDatasetId,
      allowExport: false,
      allowDetailView: false,
    }),
  });
  const dashboardId = asString(created?.dashboardId || created?.id);
  if (!dashboardId) throw new Error('create dashboard did not return dashboardId');
  resources.dashboardId = dashboardId;
  const revisions = await requestRaw(apiBase, `/api/admin/dashboards/${encodeURIComponent(dashboardId)}/revisions?sinceJournalRevision=0`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const ifMatch = configIfMatch(dashboardId, revisions.data);
  await requestJson(apiBase, token, `/api/admin/dashboards/${encodeURIComponent(dashboardId)}/config`, {
    method: 'PUT',
    headers: { 'if-match': ifMatch },
    body: JSON.stringify(rewrittenConfig),
  });
  return dashboardId;
}

async function cleanupResources(client, resources) {
  for (const tableName of [...(resources.physicalTables || [])].reverse()) {
    await client.query(`DROP TABLE IF EXISTS ${q(tableName)}`).catch(() => undefined);
  }
  if (resources.dashboardId) {
    const dashboardScopedTables = [
      'dashboard_component_dependency',
      'dashboard_component_revision',
      'dashboard_change_journal',
      'dashboard_definition_resolution',
      'dashboard_revision_state',
      'bi_dashboard_version',
    ];
    for (const tableName of dashboardScopedTables) {
      if (await tableExists(client, tableName)) {
        await client.query(`DELETE FROM ${q(tableName)} WHERE dashboard_id::text = $1 OR id::text = $1`, [String(resources.dashboardId)]).catch(() => undefined);
      }
    }
    if (await tableExists(client, 'bi_dashboard')) {
      await client.query('DELETE FROM bi_dashboard WHERE id::text = $1', [String(resources.dashboardId)]).catch(() => undefined);
    }
  }
  if (resources.analysisTables?.length) {
    await client.query('DELETE FROM bi_analysis_table WHERE id::text = ANY($1)', [resources.analysisTables]).catch(() => undefined);
  }
  if (resources.datasets?.length) {
    if (await tableExists(client, 'dataset_revision')) {
      await client.query('DELETE FROM dataset_revision WHERE dataset_id::text = ANY($1)', [resources.datasets]).catch(() => undefined);
    }
    await client.query('DELETE FROM data_dataset_field WHERE dataset_id::text = ANY($1)', [resources.datasets]).catch(() => undefined);
    await client.query('DELETE FROM data_dataset WHERE id::text = ANY($1)', [resources.datasets]).catch(() => undefined);
  }
}

async function runChild(command, args, env) {
  return await new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: rootDir,
      env,
      stdio: 'inherit',
      shell: false,
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

async function createFixtureAndRunBenchmark() {
  const apiBase = (process.env.BI_BENCH_BASE_URL || process.env.API_BASE || 'http://localhost:3000').replace(/\/$/, '');
  const sourceDashboardId = asString(process.env.BI_SOURCE_DASHBOARD_ID || process.env.BI_BENCH_DASHBOARD_ID || '4');
  const databaseUrl = await envValue('DATABASE_URL');
  if (!databaseUrl) throw new Error('DATABASE_URL is required to create the disposable fixture');
  await mkdir(artifactDir, { recursive: true });
  const stamp = Date.now().toString(36);
  const prefix = `bench_${stamp}`;
  const resources = { prefix, dashboardId: null, datasets: [], analysisTables: [], physicalTables: [] };
  const token = process.env.BI_BENCH_TOKEN || (await loginToken(apiBase));
  const sourceConfig = await requestJson(apiBase, token, `/api/admin/dashboards/${encodeURIComponent(sourceDashboardId)}/config`);
  const candidates = (Array.isArray(sourceConfig?.components) ? sourceConfig.components : []).filter(chartLike);
  const linkage = chooseBenchmarkLinkage(candidates);
  const orderedCandidates = [
    ...candidates.filter((component) => componentKey(component) === linkage.componentId),
    ...candidates.filter((component) => componentKey(component) !== linkage.componentId),
  ];
  const componentIds = orderedCandidates.slice(0, 10).map(componentKey);
  if (componentIds.length < 10) throw new Error(`Need at least 10 chart-like components, found ${componentIds.length}`);
  const analysisRefs = candidates.map(componentAnalysisRef).filter(Boolean);
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  const sourceTables = [];
  try {
    const analysisRows = await loadAnalysisRows(client, analysisRefs.map((ref) => ref.analysisTableId));
    const sourceSpecs = uniqueSourceSpecs(analysisRows, analysisRefs);
    if (sourceSpecs.length === 0) throw new Error('No source tables found for benchmark components');
    const oldDatasetIds = new Set([...sourceSpecs.map((spec) => spec.datasetId), ...[...analysisRows.values()].map((row) => String(row.dataset_id))]);
    const datasetIds = new Map();
    for (const oldDatasetId of oldDatasetIds) {
      datasetIds.set(String(oldDatasetId), await cloneDataset(client, oldDatasetId, prefix, resources));
    }
    for (const spec of sourceSpecs) {
      sourceTables.push(await clonePhysicalTable(client, spec, datasetIds, resources, spec.primary ? targetRows : undefined));
    }
    const analysisTableIds = new Map();
    for (const [oldAnalysisId, row] of analysisRows.entries()) {
      analysisTableIds.set(oldAnalysisId, await cloneAnalysisTable(client, row, prefix, datasetIds, resources));
    }
    const dashboardId = await createDashboardFixture(
      apiBase,
      token,
      sourceDashboardId,
      sourceConfig,
      { datasetIds, analysisTableIds },
      prefix,
      resources,
    );
    const benchEnv = {
      ...process.env,
      API_BASE: apiBase,
      BI_BENCH_BASE_URL: apiBase,
      BI_BENCH_TOKEN: token,
      BI_BENCH_DASHBOARD_ID: dashboardId,
      BI_BENCH_COMPONENT_IDS: componentIds.join(','),
      BI_BENCH_LINKAGE_FIELD: linkage.field,
      BI_BENCH_SAMPLES: process.env.BI_BENCH_SAMPLES || '100',
      BI_BENCH_CONCURRENCY: process.env.BI_BENCH_CONCURRENCY || '1,10',
      BI_BENCH_DATA_DISK: process.env.BI_BENCH_DATA_DISK || 'local-postgresql-disposable-fixture',
    };
    const manifestPath = path.join(artifactDir, `dashboard-cache-qualifying-fixture-${Date.now()}.json`);
    const auditExitCode = await runChild(process.execPath, [path.join(scriptDir, 'benchmark-fixture-audit.mjs')], benchEnv);
    const benchmarkExitCode = await runChild(process.execPath, [path.join(scriptDir, 'benchmark-dashboard-query-cache.mjs')], benchEnv);
    const manifest = {
      generatedAt: new Date().toISOString(),
      prefix,
      sourceDashboardId,
      dashboardId,
      componentIds,
      benchmarkLinkage: linkage,
      targetRows,
      sourceTables,
      resources,
      auditExitCode,
      benchmarkExitCode,
      cleanupCommand: `node scripts/dashboard-cache-qualifying-fixture.mjs --cleanup "${manifestPath}"`,
    };
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    console.log(`Disposable fixture manifest: ${manifestPath}`);
    if (auditExitCode !== 0 || benchmarkExitCode !== 0) process.exitCode = 1;
  } catch (error) {
    console.error(error?.message || error);
    if (!process.argv.includes('--keep-on-failure')) {
      await cleanupResources(client, resources);
    }
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

async function cleanupFromManifest(manifestPath) {
  if (!manifestPath) throw new Error('--cleanup requires a manifest path');
  const databaseUrl = await envValue('DATABASE_URL');
  if (!databaseUrl) throw new Error('DATABASE_URL is required for cleanup');
  const manifest = JSON.parse(await readFile(path.resolve(rootDir, manifestPath), 'utf8'));
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await cleanupResources(client, manifest.resources || {});
  } finally {
    await client.end();
  }
  console.log(`Cleaned disposable fixture resources from ${manifestPath}`);
}

async function runCli() {
  const cleanupIndex = process.argv.indexOf('--cleanup');
  if (cleanupIndex >= 0) return cleanupFromManifest(process.argv[cleanupIndex + 1]);
  return createFixtureAndRunBenchmark();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((error) => {
    console.error(error?.message || error);
    process.exitCode = 1;
  });
}
