#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Client } from 'pg';

const rootDir = process.cwd();
const artifactDir = path.join(rootDir, 'artifacts', 'performance');
const backendIngestionDist = path.join(rootDir, 'apps', 'backend', 'dist', 'modules', 'data', 'ingestion.service.js');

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

async function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envPath = path.join(rootDir, '.env');
  if (!existsSync(envPath)) throw new Error('DATABASE_URL is not set and .env is missing');
  const text = await readFile(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parsed = parseDotEnvValue(line);
    if (parsed?.key === 'DATABASE_URL' && parsed.value) return parsed.value;
  }
  throw new Error('DATABASE_URL is not set and .env has no DATABASE_URL');
}

function q(identifier) {
  if (!/^[a-zA-Z0-9_]+$/.test(identifier)) throw new Error(`Unsafe identifier: ${identifier}`);
  return `"${identifier.replace(/"/g, '""')}"`;
}

async function tableExists(client, tableName) {
  const result = await client.query('SELECT to_regclass($1) AS name', [tableName]);
  return Boolean(result.rows[0]?.name);
}

async function countRows(client, tableName) {
  const result = await client.query(`SELECT count(*)::int AS count FROM ${q(tableName)}`);
  return Number(result.rows[0]?.count || 0);
}

async function createRowsTable(client, tableName, values) {
  await client.query(`DROP TABLE IF EXISTS ${q(tableName)}`);
  await client.query(`CREATE TABLE ${q(tableName)} (id int PRIMARY KEY, label text NOT NULL)`);
  for (const value of values) {
    await client.query(`INSERT INTO ${q(tableName)} (id, label) VALUES ($1, $2)`, [value, `row-${value}`]);
  }
}

class PgQueryRunner {
  constructor(client) {
    this.client = client;
    this.isTransactionActive = false;
    this.manager = { query: (sql, params) => this.query(sql, params) };
  }
  async connect() {}
  async startTransaction() {
    await this.client.query('BEGIN');
    this.isTransactionActive = true;
  }
  async commitTransaction() {
    await this.client.query('COMMIT');
    this.isTransactionActive = false;
  }
  async rollbackTransaction() {
    await this.client.query('ROLLBACK');
    this.isTransactionActive = false;
  }
  async release() {}
  async query(sql, params) {
    return this.client.query(sql, params);
  }
}

async function cleanup(client, prefix) {
  const result = await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE $1`,
    [`${prefix}%`],
  );
  for (const row of result.rows) {
    await client.query(`DROP TABLE IF EXISTS ${q(row.tablename)} CASCADE`);
  }
}

async function runSwap(service, client, staged, options = {}) {
  const queryRunner = new PgQueryRunner(client);
  await queryRunner.connect();
  await queryRunner.startTransaction();
  try {
    await service.swapStaging(staged, queryRunner);
    if (options.onAfterSwap) await options.onAfterSwap(queryRunner);
    if (options.forceFailure) throw new Error(options.forceFailure);
    await queryRunner.commitTransaction();
  } catch (error) {
    if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
  }
}

async function main() {
  if (!existsSync(backendIngestionDist)) {
    throw new Error('Compiled IngestionService not found; run npm --workspace @sanqingqi/backend run build first');
  }
  const require = createRequire(import.meta.url);
  const { IngestionService } = require(backendIngestionDist);
  const service = new IngestionService();
  const client = new Client({ connectionString: await databaseUrl() });
  const prefix = `bi_atomic_rehearsal_${Date.now()}_`;
  const report = {
    ok: false,
    generatedAt: new Date().toISOString(),
    prefix,
    checks: [],
  };

  await client.connect();
  try {
    await cleanup(client, prefix);
    const live = `${prefix}live`;
    const staging = `${prefix}live__staging_fail`;
    await createRowsTable(client, live, [1, 2]);
    await createRowsTable(client, staging, [10, 11, 12]);
    const beforeRollbackLive = await countRows(client, live);
    try {
      await runSwap(service, client, {
        datasetId: 'rehearsal',
        sourceTableId: 'live',
        liveTable: live,
        stagingTable: staging,
        rowCount: 3,
      }, { forceFailure: 'forced revision failure' });
    } catch (error) {
      if (!String(error?.message || error).includes('forced revision failure')) throw error;
    }
    const afterRollbackLive = await countRows(client, live);
    const afterRollbackStaging = await countRows(client, staging);
    report.checks.push({
      name: 'forced rollback keeps old live rows and staging table',
      beforeRollbackLive,
      afterRollbackLive,
      afterRollbackStaging,
      ok: beforeRollbackLive === 2 && afterRollbackLive === 2 && afterRollbackStaging === 3,
    });

    const revisionTable = `${prefix}revision`;
    await client.query(`CREATE TABLE ${q(revisionTable)} (source_table_id text PRIMARY KEY)`);
    const successStaging = `${prefix}live__staging_success`;
    await createRowsTable(client, successStaging, [20, 21, 22]);
    await runSwap(service, client, {
      datasetId: 'rehearsal',
      sourceTableId: 'live',
      liveTable: live,
      stagingTable: successStaging,
      rowCount: 3,
    }, {
      onAfterSwap: (queryRunner) => queryRunner.query(`INSERT INTO ${q(revisionTable)} (source_table_id) VALUES ($1)`, ['live']),
    });
    const afterSuccessLive = await countRows(client, live);
    const successStagingExists = await tableExists(client, successStaging);
    const revisionRows = await countRows(client, revisionTable);
    report.checks.push({
      name: 'successful swap and revision marker commit together',
      afterSuccessLive,
      successStagingExists,
      revisionRows,
      ok: afterSuccessLive === 3 && !successStagingExists && revisionRows === 1,
    });

    const liveA = `${prefix}partial_a`;
    const liveB = `${prefix}partial_b`;
    const stagingA = `${prefix}partial_a__staging`;
    const stagingB = `${prefix}partial_b__staging`;
    await createRowsTable(client, liveA, [1]);
    await createRowsTable(client, liveB, [1, 2, 3, 4]);
    await createRowsTable(client, stagingA, [7, 8]);
    await createRowsTable(client, stagingB, [9, 10, 11, 12, 13]);
    await runSwap(service, client, {
      datasetId: 'rehearsal',
      sourceTableId: 'partial_a',
      liveTable: liveA,
      stagingTable: stagingA,
      rowCount: 2,
    }, {
      onAfterSwap: (queryRunner) => queryRunner.query(`INSERT INTO ${q(revisionTable)} (source_table_id) VALUES ($1)`, ['partial_a']),
    });
    try {
      await runSwap(service, client, {
        datasetId: 'rehearsal',
        sourceTableId: 'partial_b',
        liveTable: liveB,
        stagingTable: stagingB,
        rowCount: 5,
      }, { forceFailure: 'forced partial failure' });
    } catch (error) {
      if (!String(error?.message || error).includes('forced partial failure')) throw error;
    }
    const partialALive = await countRows(client, liveA);
    const partialBLive = await countRows(client, liveB);
    const partialBStaging = await countRows(client, stagingB);
    const revisionSources = await client.query(`SELECT source_table_id FROM ${q(revisionTable)} ORDER BY source_table_id`);
    report.checks.push({
      name: 'partial two-table rehearsal commits only successful table',
      partialALive,
      partialBLive,
      partialBStaging,
      revisionSources: revisionSources.rows.map((row) => row.source_table_id),
      ok: partialALive === 2
        && partialBLive === 4
        && partialBStaging === 5
        && revisionSources.rows.some((row) => row.source_table_id === 'partial_a')
        && !revisionSources.rows.some((row) => row.source_table_id === 'partial_b'),
    });

    report.ok = report.checks.every((check) => check.ok);
    await mkdir(artifactDir, { recursive: true });
    const artifactPath = path.join(artifactDir, `atomic-ingestion-rehearsal-${Date.now()}.json`);
    report.artifactPath = artifactPath;
    await writeFile(artifactPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } finally {
    await cleanup(client, prefix).catch(() => undefined);
    await client.end();
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
