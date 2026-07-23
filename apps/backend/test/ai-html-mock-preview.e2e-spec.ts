import 'reflect-metadata';

import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  stableFingerprint,
  type AiHtmlGenerationCandidateBundle,
} from '@sanqingqi/schemas';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import {
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
  AiProviderEntity,
  AiProviderHealthLogEntity,
  AiProviderSecretVersionEntity,
  AiProviderUsageLogEntity,
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
} from '../src/database/entities';
import { AiGenerationTaskStatus } from '../src/database/enums/ai-generation.enums';
import { AiHtmlSecureAsset2026071500040 } from '../src/database/migrations/202607150004-ai-html-secure-asset';
import { AiGenerationTask2026071500030 } from '../src/database/migrations/202607150003-ai-generation-task';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import { AiContextCompilerService } from '../src/modules/ai-context/ai-context-compiler.service';
import { AiHtmlAssetService } from '../src/modules/ai-html-asset/ai-html-asset.service';
import { AiHtmlMockPreviewService } from '../src/modules/ai-html-asset/ai-html-mock-preview.service';
import { PublishedSemanticModelReaderService } from '../src/modules/semantic-model/published-semantic-model-reader.service';
import { SemanticModelService } from '../src/modules/semantic-model/semantic-model.service';
import type { SemanticModelDefinition } from '../src/modules/semantic-model/semantic-model.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_html_mock_m2_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m2-06');
const actorId = '2601';
const otherActorId = '2602';

const entities = [
  SemanticModelEntity,
  SemanticModelVersionEntity,
  SemanticModelTableEntity,
  SemanticModelFieldEntity,
  SemanticModelRelationshipEntity,
  SemanticModelMetricEntity,
  AiProviderEntity,
  AiProviderSecretVersionEntity,
  AiProviderHealthLogEntity,
  AiProviderUsageLogEntity,
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
];

type GateEvidence = {
  schemaName: string;
  migrations: string[];
  assetId?: string;
  assetVersionId?: string;
  descriptorValidated?: boolean;
  deterministicRows?: number;
  physicalTableAbsent?: boolean;
  ownershipIsolated?: boolean;
  invalidFilterRejected?: boolean;
  cleanup?: { migrationsReverted: boolean; schemaDropped: boolean };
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
        sourceId: '9901',
        schemaName: 'never_created_schema',
        physicalTableName: 'never_created_orders',
        tableAlias: 'o',
        description: '模拟预览不得读取的物理表',
        sortNo: 0,
      },
    ],
    fields: [
      {
        tableCode: 'orders',
        fieldCode: 'order_month',
        fieldName: '订单月份',
        physicalFieldName: 'physical_month',
        dataType: 'date',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: 'YYYY-MM',
        description: null,
        sortNo: 0,
      },
      {
        tableCode: 'orders',
        fieldCode: 'region',
        fieldName: '区域',
        physicalFieldName: 'physical_region',
        dataType: 'varchar(64)',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: true,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 1,
      },
      {
        tableCode: 'orders',
        fieldCode: 'sales_amount',
        fieldName: '销售额',
        physicalFieldName: 'physical_amount',
        dataType: 'numeric(18,2)',
        semanticRole: 'measure',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'SUM',
        displayFormat: '#,##0.00',
        description: '销售收入',
        sortNo: 2,
      },
      {
        tableCode: 'orders',
        fieldCode: 'private_cost',
        fieldName: '内部成本',
        physicalFieldName: 'physical_private_cost',
        dataType: 'numeric(18,2)',
        semanticRole: 'measure',
        isVisible: false,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: 'internal',
        defaultAggregation: 'SUM',
        displayFormat: '#,##0.00',
        description: null,
        sortNo: 3,
      },
    ],
    relationships: [],
    metrics: [],
  };
}

function candidateBundle(): AiHtmlGenerationCandidateBundle {
  return {
    schemaVersion: 1,
    html: [
      '<main class="dashboard">',
      '  <section data-ai-block-id="summary"><h2>销售概览</h2></section>',
      '  <section data-ai-block-id="trend"><h2>月度趋势</h2></section>',
      '  <section data-ai-block-id="detail"><h2>区域明细</h2></section>',
      '</main>',
    ].join('\n'),
    styles: [
      ':root { color-scheme: light; }',
      '.dashboard { display: grid; gap: 16px; background: #f4f6f5; }',
    ].join('\n'),
    interactionPlan: { schemaVersion: 1, actions: [] },
    manifest: {
      schemaVersion: 1,
      dashboardId: 'mock_sales_dashboard',
      artifactVersion: 'candidate-1',
      semanticModelVersion: 'mock_sales@v1',
      entrypoints: {
        html: 'index.html',
        styles: 'styles.css',
        script: 'runtime.js',
      },
      runtime: {
        mode: 'platform_compiled',
        compilerVersion: 'pending-m2-05',
      },
      libraries: [],
      viewport: { width: 1440, height: 900, responsive: true },
      blocks: [
        {
          blockId: 'summary',
          label: '销售概览',
          kind: 'metric',
          selector: '[data-ai-block-id="summary"]',
          queryIds: ['sales_summary'],
        },
        {
          blockId: 'trend',
          label: '月度趋势',
          kind: 'visualization',
          selector: '[data-ai-block-id="trend"]',
          queryIds: ['monthly_sales'],
        },
        {
          blockId: 'detail',
          label: '区域明细',
          kind: 'table',
          selector: '[data-ai-block-id="detail"]',
          queryIds: ['regional_sales'],
        },
      ],
      queryBindings: [
        {
          queryId: 'sales_summary',
          semanticModelVersion: 'mock_sales@v1',
          source: 'orders',
          fields: [],
          dimensions: [],
          measures: [
            { field: 'sales_amount', aggregation: 'SUM', alias: 'sales' },
          ],
          defaultFilters: [],
          maxRows: 1,
        },
        {
          queryId: 'monthly_sales',
          semanticModelVersion: 'mock_sales@v1',
          source: 'orders',
          fields: [],
          dimensions: ['order_month'],
          measures: [
            { field: 'sales_amount', aggregation: 'SUM', alias: 'sales' },
          ],
          defaultFilters: [],
          sort: [{ field: 'order_month', direction: 'asc' }],
          maxRows: 24,
        },
        {
          queryId: 'regional_sales',
          semanticModelVersion: 'mock_sales@v1',
          source: 'orders',
          fields: ['region'],
          dimensions: [],
          measures: [
            { field: 'sales_amount', aggregation: 'SUM', alias: 'sales' },
          ],
          defaultFilters: [],
          sort: [{ field: 'sales_amount', direction: 'desc' }],
          maxRows: 50,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

describe('AI HTML mock preview M2-06 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let compiler: AiContextCompilerService;
  let assetService: AiHtmlAssetService;
  let mockPreviewService: AiHtmlMockPreviewService;
  let providerId: string;
  let publishedVersionId: string;
  let assetId: string;
  const evidence: GateEvidence = { schemaName, migrations: [] };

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
      entities,
      migrations: [
        SemanticModelVersioning2026071500010,
        AiProviderSecurity2026071500020,
        AiGenerationTask2026071500030,
        AiHtmlSecureAsset2026071500040,
      ],
      migrationsTableName: 'm2_mock_gate_migrations',
      synchronize: false,
    });
    await dataSource.initialize();
    evidence.migrations = (
      await dataSource.runMigrations({ transaction: 'all' })
    ).map((migration) => migration.name);

    const semanticService = new SemanticModelService(dataSource);
    const created = await semanticService.createModel(
      {
        modelCode: 'mock_sales',
        modelName: '模拟销售模型',
        description: null,
      },
      actorId,
    );
    const replaced = await semanticService.replaceDraftDefinition(
      created.version.id,
      semanticDefinition(),
      actorId,
      created.version.definitionRevision,
    );
    const published = await semanticService.publishVersion(
      replaced.version.id,
      actorId,
      replaced.version.definitionRevision,
    );
    publishedVersionId = published.version.id;

    const providerRows = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO ai_provider (
         provider_code, provider_name, base_url, default_model, created_by, updated_by
       ) VALUES ($1, $2, $3, $4, $5, $5)
       RETURNING id::text AS id`,
      [
        'm2_mock_provider',
        'M2 Mock Provider',
        'https://api.example.com/v1',
        'test-model',
        actorId,
      ],
    );
    if (!providerRows[0]) throw new Error('provider fixture was not created');
    providerId = providerRows[0].id;

    compiler = new AiContextCompilerService(
      new PublishedSemanticModelReaderService(dataSource),
    );
    assetService = new AiHtmlAssetService(dataSource, compiler);
    mockPreviewService = new AiHtmlMockPreviewService(assetService, compiler);

    const compilation =
      await compiler.compilePublishedVersion(publishedVersionId);
    const candidate = candidateBundle();
    const taskRepository = dataSource.getRepository(AiGenerationTaskEntity);
    const task = await taskRepository.save(
      taskRepository.create({
        providerId,
        providerType: 'openai_compatible',
        providerConfigRevision: '1',
        modelName: 'test-model',
        semanticModelId: compilation.source.semanticModelId,
        semanticModelVersionId: compilation.source.semanticModelVersionId,
        semanticModelVersionNo: compilation.source.semanticModelVersionNo,
        semanticContentFingerprint:
          compilation.source.semanticContentFingerprint,
        contextFingerprint: compilation.contextFingerprint,
        contextByteLength: compilation.byteLength,
        promptFingerprint: stableFingerprint('m2-06 mock preview prompt'),
        promptLength: 26,
        templateVersion: 'ai-html-generation-v2',
        status: AiGenerationTaskStatus.SUCCEEDED,
        progressPercent: 100,
        attemptCount: 1,
        maxAttempts: 1,
        totalTimeoutMs: 60_000,
        cancelRequestedAt: null,
        startedAt: new Date(),
        finishedAt: new Date(),
        errorCode: null,
        errorCategory: null,
        errorRetryable: null,
        providerRequestId: randomUUID(),
        finishReason: 'stop',
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        providerLatencyMs: 25,
        totalLatencyMs: 40,
        candidateBundle: candidate,
        candidateFingerprint: stableFingerprint(candidate),
        createdBy: actorId,
        retryOfTaskId: null,
      }),
    );
    const promoted = (await assetService.promoteGenerationTask(
      task.id,
      { assetName: '真实库模拟预览资产' },
      actorId,
    )) as { id: string; version: { id: string } };
    assetId = promoted.id;
    evidence.assetId = promoted.id;
    evidence.assetVersionId = promoted.version.id;
  });

  afterAll(async () => {
    let migrationsReverted = false;
    if (dataSource?.isInitialized) {
      for (let index = 0; index < 4; index += 1) {
        await dataSource.undoLastMigration({ transaction: 'all' });
      }
      migrationsReverted = true;
      await dataSource.destroy();
    }
    let schemaDropped = false;
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        `DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`,
      );
      const remaining = await adminDataSource.query<Array<{ count: number }>>(
        'SELECT COUNT(*)::int AS count FROM pg_namespace WHERE nspname = $1',
        [schemaName],
      );
      expect(remaining[0]?.count).toBe(0);
      schemaDropped = true;
      await adminDataSource.destroy();
    }
    evidence.cleanup = { migrationsReverted, schemaDropped };
    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'integration-summary.json'),
      `${JSON.stringify(evidence, null, 2)}\n`,
      'utf8',
    );
  });

  it('runs the unchanged M1/M2 migrations and references no physical table', async () => {
    expect(evidence.migrations).toEqual([
      'SemanticModelVersioning2026071500010',
      'AiProviderSecurity2026071500020',
      'AiGenerationTask2026071500030',
      'AiHtmlSecureAsset2026071500040',
    ]);
    const physical = await dataSource.query<
      Array<{ tableName: string | null }>
    >(
      `SELECT to_regclass('never_created_schema.never_created_orders')::text AS "tableName"`,
    );
    expect(physical[0]?.tableName).toBeNull();
    evidence.physicalTableAbsent = true;
  });

  it('describes the promoted current version with an immutable mock-only gate', async () => {
    const descriptor = await mockPreviewService.describe(assetId, actorId);
    expect(descriptor).toMatchObject({
      mode: 'mock',
      publishable: false,
      asset: {
        source: 'secure_asset_current_version',
        assetId,
        assetVersionId: evidence.assetVersionId,
      },
      diagnostics: {
        containsRealData: false,
        physicalDataReads: 0,
        stableSeed: true,
      },
    });
    expect(descriptor.queries.map((query) => query.queryId)).toEqual([
      'sales_summary',
      'monthly_sales',
      'regional_sales',
    ]);
    expect(JSON.stringify(descriptor)).not.toContain('never_created_orders');
    expect(JSON.stringify(descriptor)).not.toContain('physical_private_cost');
    evidence.descriptorValidated = true;
  });

  it('returns deterministic bounded rows and rejects unbound filters', async () => {
    const first = await mockPreviewService.query(
      assetId,
      'monthly_sales',
      {},
      actorId,
    );
    const second = await mockPreviewService.query(
      assetId,
      'monthly_sales',
      {},
      actorId,
    );
    expect(second).toEqual(first);
    expect(first.rowCount).toBe(12);
    expect(first.rows.every((row) => Number.isFinite(row.sales))).toBe(true);
    expect(first.diagnostics).toMatchObject({
      containsRealData: false,
      physicalDataReads: 0,
    });
    evidence.deterministicRows = first.rowCount;

    await expect(
      mockPreviewService.query(
        assetId,
        'monthly_sales',
        {
          filters: [{ field: 'private_cost', operator: 'eq', value: 100 }],
        },
        actorId,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    evidence.invalidFilterRejected = true;
  });

  it('preserves asset ownership isolation for descriptor and query APIs', async () => {
    await expect(
      mockPreviewService.describe(assetId, otherActorId),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      mockPreviewService.query(assetId, 'monthly_sales', {}, otherActorId),
    ).rejects.toBeInstanceOf(NotFoundException);
    evidence.ownershipIsolated = true;
  });
});
