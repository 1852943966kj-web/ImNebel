import 'reflect-metadata';

import { NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import {
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
} from '../src/database/entities';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import { AiContextCompilerService } from '../src/modules/ai-context/ai-context-compiler.service';
import { PublishedSemanticModelReaderService } from '../src/modules/semantic-model/published-semantic-model-reader.service';
import { SemanticModelService } from '../src/modules/semantic-model/semantic-model.service';
import type { SemanticModelDefinition } from '../src/modules/semantic-model/semantic-model.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_context_m2_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m2-03');

const semanticEntities = [
  SemanticModelEntity,
  SemanticModelVersionEntity,
  SemanticModelTableEntity,
  SemanticModelFieldEntity,
  SemanticModelRelationshipEntity,
  SemanticModelMetricEntity,
];

type ContextGateEvidence = {
  schemaName: string;
  migration: string[];
  draftRejected: boolean;
  sourceFingerprint?: string;
  contextFingerprint?: string;
  contextBytes?: number;
  included?: Record<string, number>;
  excluded?: Record<string, number>;
  forbiddenMarkersAbsent?: boolean;
  deterministic?: boolean;
  cleanup?: { migrationReverted: boolean; schemaDropped: boolean };
};

function quoteIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]+$/.test(value)) {
    throw new Error(`unsafe schema identifier: ${value}`);
  }
  return `"${value}"`;
}

function scopedOptions() {
  return {
    type: 'postgres' as const,
    url: databaseUrl,
    extra: { options: `-c search_path=${schemaName},pg_catalog` },
    logging: false,
  };
}

function semanticDefinition(): SemanticModelDefinition {
  return {
    tables: [
      {
        tableCode: 'orders',
        tableName: '订单',
        sourceId: '777777777',
        schemaName: 'private_finance_schema',
        physicalTableName: 'physical_orders_m2_secret',
        tableAlias: 'physical_orders_alias',
        description: 'SELECT * FROM physical_orders_m2_secret',
        sortNo: 0,
      },
      {
        tableCode: 'credentials',
        tableName: '凭据映射',
        sourceId: '777777778',
        schemaName: 'vault_schema',
        physicalTableName: 'physical_credentials_m2_secret',
        tableAlias: 'physical_credentials_alias',
        description: 'Bearer m2-context-secret-token',
        sortNo: 1,
      },
    ],
    fields: [
      {
        tableCode: 'orders',
        fieldCode: 'revenue',
        fieldName: '销售收入',
        physicalFieldName: 'physical_revenue_m2_secret',
        dataType: 'numeric(18,2)',
        semanticRole: 'measure',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: '#,##0.00',
        description: '确认销售收入',
        sortNo: 0,
      },
      {
        tableCode: 'orders',
        fieldCode: 'internal_cost',
        fieldName: '内部成本',
        physicalFieldName: 'physical_cost_m2_secret',
        dataType: 'numeric(18,2)',
        semanticRole: 'measure',
        isVisible: false,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: '#,##0.00',
        description: null,
        sortNo: 1,
      },
      {
        tableCode: 'orders',
        fieldCode: 'credential_fk',
        fieldName: '凭据编号',
        physicalFieldName: 'physical_credential_fk',
        dataType: 'varchar',
        semanticRole: 'attribute',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: 'credential',
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 2,
      },
      {
        tableCode: 'credentials',
        fieldCode: 'credential_id',
        fieldName: '凭据编号',
        physicalFieldName: 'physical_credential_id',
        dataType: 'varchar',
        semanticRole: 'attribute',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: true,
        isRlsCandidate: false,
        sensitiveTag: 'secret',
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 0,
      },
    ],
    relationships: [
      {
        relationshipCode: 'orders_credentials',
        relationshipName: '订单凭据',
        leftTableCode: 'orders',
        rightTableCode: 'credentials',
        joinType: 'left',
        cardinality: 'many_to_one',
        joinConditions: [
          {
            leftFieldCode: 'credential_fk',
            rightFieldCode: 'credential_id',
            operator: 'eq',
          },
        ],
        description: null,
        sortNo: 0,
      },
    ],
    metrics: [
      {
        metricCode: 'revenue_metric',
        metricName: '销售收入',
        expression: 'SUM(private_finance_schema.physical_revenue_m2_secret)',
        fieldDependencies: ['revenue'],
        metricDependencies: [],
        displayFormat: '#,##0.00',
        description: '权威收入口径',
        isAuthoritative: true,
        sortNo: 0,
      },
      {
        metricCode: 'cost_metric',
        metricName: '内部成本',
        expression: 'SUM(physical_cost_m2_secret)',
        fieldDependencies: ['internal_cost'],
        metricDependencies: [],
        displayFormat: '#,##0.00',
        description: null,
        isAuthoritative: true,
        sortNo: 1,
      },
      {
        metricCode: 'cost_ratio_metric',
        metricName: '成本率',
        expression: 'cost_metric / revenue_metric',
        fieldDependencies: [],
        metricDependencies: ['cost_metric', 'revenue_metric'],
        displayFormat: '0.0%',
        description: null,
        isAuthoritative: false,
        sortNo: 2,
      },
    ],
  };
}

describe('AI context compiler M2-03 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let semanticService: SemanticModelService;
  let compiler: AiContextCompilerService;
  const evidence: ContextGateEvidence = {
    schemaName,
    migration: [],
    draftRejected: false,
  };

  beforeAll(async () => {
    adminDataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      synchronize: false,
      logging: false,
    });
    await adminDataSource.initialize();
    await adminDataSource.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);

    dataSource = new DataSource({
      ...scopedOptions(),
      entities: semanticEntities,
      migrations: [SemanticModelVersioning2026071500010],
      migrationsTableName: 'm2_context_gate_migrations',
      synchronize: false,
    });
    await dataSource.initialize();
    evidence.migration = (
      await dataSource.runMigrations({ transaction: 'all' })
    ).map((migration) => migration.name);
    semanticService = new SemanticModelService(dataSource);
    const reader = new PublishedSemanticModelReaderService(dataSource);
    compiler = new AiContextCompilerService(reader);
  });

  afterAll(async () => {
    let migrationReverted = false;
    if (dataSource?.isInitialized) {
      await dataSource.undoLastMigration({ transaction: 'all' });
      const [{ tableName }] = await dataSource.query(
        'SELECT to_regclass(\'semantic_model\')::text AS "tableName"',
      );
      expect(tableName).toBeNull();
      migrationReverted = true;
      await dataSource.destroy();
    }
    let schemaDropped = false;
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        `DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`,
      );
      const [{ remaining }] = await adminDataSource.query(
        'SELECT COUNT(*)::int AS remaining FROM pg_namespace WHERE nspname = $1',
        [schemaName],
      );
      expect(remaining).toBe(0);
      schemaDropped = true;
      await adminDataSource.destroy();
    }
    evidence.cleanup = { migrationReverted, schemaDropped };
    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'integration-summary.json'),
      `${JSON.stringify(evidence, null, 2)}\n`,
      'utf8',
    );
  });

  it('runs the semantic migration in an isolated schema', async () => {
    expect(evidence.migration).toEqual([
      'SemanticModelVersioning2026071500010',
    ]);
    const [{ currentSchema, tableCount }] = await dataSource.query(
      `SELECT
         current_schema() AS "currentSchema",
         (
           SELECT COUNT(*)::int
           FROM information_schema.tables
           WHERE table_schema = current_schema()
             AND table_name LIKE 'semantic_model%'
         ) AS "tableCount"`,
    );
    expect(currentSchema).toBe(schemaName);
    expect(tableCount).toBe(6);
  });

  it('rejects the draft, then compiles the published version without sensitive input', async () => {
    const created = await semanticService.createModel(
      {
        modelCode: 'm2_context_sales',
        modelName: '销售上下文',
        description:
          'postgresql://reader:database-secret@private-db/sales，管理员 admin@example.com',
      },
      '888888881',
    );
    await expect(
      compiler.compilePublishedVersion(created.version.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    evidence.draftRejected = true;

    const saved = await semanticService.replaceDraftDefinition(
      created.version.id,
      semanticDefinition(),
      '888888882',
      '0',
    );
    const published = await semanticService.publishVersion(
      created.version.id,
      '888888883',
      saved.version.definitionRevision,
    );

    const first = await compiler.compilePublishedVersion(published.version.id);
    const second = await compiler.compileCurrentPublishedModel(
      published.model.id,
    );
    expect(second.canonicalJson).toBe(first.canonicalJson);
    expect(second.contextFingerprint).toBe(first.contextFingerprint);
    expect(first.context.entities).toEqual([
      expect.objectContaining({
        code: 'orders',
        fields: [expect.objectContaining({ code: 'revenue' })],
      }),
    ]);
    expect(first.context.relationships).toEqual([]);
    expect(first.context.metrics).toEqual([
      expect.objectContaining({ code: 'revenue_metric' }),
    ]);
    expect(first.context.model.description).toBeNull();
    expect(first.contextFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(first.source.semanticContentFingerprint).toBe(
      published.version.contentFingerprint,
    );

    for (const forbidden of [
      '777777777',
      'private_finance_schema',
      'physical_',
      'SUM(',
      'postgresql://',
      'database-secret',
      'private-db',
      'admin@example.com',
      '888888881',
      '888888882',
      '888888883',
      'internal_cost',
      'credential_fk',
      'credential_id',
      'cost_metric',
      'cost_ratio_metric',
      'expression',
      'joinConditions',
    ]) {
      expect(first.canonicalJson).not.toContain(forbidden);
    }

    evidence.sourceFingerprint = first.source.semanticContentFingerprint;
    evidence.contextFingerprint = first.contextFingerprint;
    evidence.contextBytes = first.byteLength;
    evidence.included = first.counts.included;
    evidence.excluded = first.counts.excluded;
    evidence.forbiddenMarkersAbsent = true;
    evidence.deterministic = true;
  });
});
