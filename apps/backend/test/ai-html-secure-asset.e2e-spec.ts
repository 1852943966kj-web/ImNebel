import 'reflect-metadata';

import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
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
import { AiHtmlAssetStatus } from '../src/database/enums/ai-html-asset.enums';
import { AiHtmlSecureAsset2026071500040 } from '../src/database/migrations/202607150004-ai-html-secure-asset';
import { AiGenerationTask2026071500030 } from '../src/database/migrations/202607150003-ai-generation-task';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import { AiContextCompilerService } from '../src/modules/ai-context/ai-context-compiler.service';
import { AiHtmlAssetService } from '../src/modules/ai-html-asset/ai-html-asset.service';
import { compileSecureAiHtmlAsset } from '../src/modules/ai-html-asset/ai-html-security-compiler';
import { PublishedSemanticModelReaderService } from '../src/modules/semantic-model/published-semantic-model-reader.service';
import { SemanticModelService } from '../src/modules/semantic-model/semantic-model.service';
import type { SemanticModelDefinition } from '../src/modules/semantic-model/semantic-model.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_html_asset_m2_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m2-05');
const actorId = '2001';
const otherActorId = '2002';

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
  promotedAtomically?: boolean;
  idempotentPromotion?: boolean;
  unsafeCandidateRolledBack?: boolean;
  ownershipIsolated?: boolean;
  contextDriftRejected?: boolean;
  databaseGuards?: string[];
  bundleFingerprint?: string;
  compilerVersion?: string;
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
        sourceId: '9001',
        schemaName: 'private_schema',
        physicalTableName: 'physical_orders',
        tableAlias: 'o',
        description: '业务订单',
        sortNo: 0,
      },
    ],
    fields: [
      {
        tableCode: 'orders',
        fieldCode: 'order_month',
        fieldName: '月份',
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
        description: '确认收入',
        sortNo: 1,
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
        sensitiveTag: null,
        defaultAggregation: 'SUM',
        displayFormat: '#,##0.00',
        description: null,
        sortNo: 2,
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
      '<main class="dashboard" data-ai-block-id="sales_overview">',
      '  <h1>销售总览</h1>',
      '  <svg viewBox="0 0 20 20"><path d="M0 15 L10 5 L20 10"></path></svg>',
      '</main>',
    ].join('\n'),
    styles: [
      ':root { color-scheme: light; }',
      '.dashboard { display: grid; background: linear-gradient(#fff, #eef2f6); }',
    ].join('\n'),
    interactionPlan: {
      schemaVersion: 1,
      actions: [
        {
          actionId: 'refresh_sales',
          trigger: 'click',
          sourceBlockId: 'sales_overview',
          operation: 'refresh_query',
          targetBlockIds: ['sales_overview'],
          queryId: 'monthly_sales',
        },
      ],
    },
    manifest: {
      schemaVersion: 1,
      dashboardId: 'secure_sales_dashboard',
      artifactVersion: 'candidate-1',
      semanticModelVersion: 'secure_sales@v1',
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
          blockId: 'sales_overview',
          label: '销售总览',
          kind: 'visualization',
          selector: '[data-ai-block-id="sales_overview"]',
          queryIds: ['monthly_sales'],
        },
      ],
      queryBindings: [
        {
          queryId: 'monthly_sales',
          semanticModelVersion: 'secure_sales@v1',
          source: 'orders',
          fields: [],
          dimensions: ['order_month'],
          measures: [
            {
              field: 'sales_amount',
              aggregation: 'SUM',
              alias: 'sales',
            },
          ],
          defaultFilters: [],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

async function expectPostgresCode(
  operation: Promise<unknown>,
  expected: string[],
): Promise<string> {
  try {
    await operation;
  } catch (error) {
    const rawCode = (error as { code?: unknown }).code;
    const code = typeof rawCode === 'string' ? rawCode : '';
    expect(expected).toContain(code);
    return code;
  }
  throw new Error(`expected PostgreSQL error ${expected.join(' or ')}`);
}

describe('AI HTML secure asset M2-05 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let compiler: AiContextCompilerService;
  let assetService: AiHtmlAssetService;
  let providerId: string;
  let publishedVersionId: string;
  let successfulTaskId: string;
  let promotedAssetId: string;
  let taskSequence = 0;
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
      migrationsTableName: 'm2_asset_gate_migrations',
      synchronize: false,
    });
    await dataSource.initialize();
    evidence.migrations = (
      await dataSource.runMigrations({ transaction: 'all' })
    ).map((migration) => migration.name);

    const semanticService = new SemanticModelService(dataSource);
    const created = await semanticService.createModel(
      {
        modelCode: 'secure_sales',
        modelName: '安全销售模型',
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

    const providers = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO ai_provider (
         provider_code, provider_name, base_url, default_model, created_by, updated_by
       ) VALUES ($1, $2, $3, $4, $5, $5)
       RETURNING id::text AS id`,
      [
        'm2_asset_provider',
        'M2 Asset Provider',
        'https://api.example.com/v1',
        'test-model',
        actorId,
      ],
    );
    const provider = providers[0];
    if (!provider) throw new Error('provider fixture was not created');
    providerId = provider.id;

    compiler = new AiContextCompilerService(
      new PublishedSemanticModelReaderService(dataSource),
    );
    assetService = new AiHtmlAssetService(dataSource, compiler);
  });

  afterAll(async () => {
    let migrationsReverted = false;
    if (dataSource?.isInitialized) {
      for (let index = 0; index < 4; index += 1) {
        await dataSource.undoLastMigration({ transaction: 'all' });
      }
      const cleanupRows = await dataSource.query<
        Array<{ assetTable: string | null; taskTable: string | null }>
      >(
        `SELECT
           to_regclass('ai_html_asset')::text AS "assetTable",
           to_regclass('ai_generation_task')::text AS "taskTable"`,
      );
      const cleanup = cleanupRows[0];
      if (!cleanup) throw new Error('cleanup verification returned no row');
      const { assetTable, taskTable } = cleanup;
      expect(assetTable).toBeNull();
      expect(taskTable).toBeNull();
      migrationsReverted = true;
      await dataSource.destroy();
    }
    let schemaDropped = false;
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        `DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`,
      );
      const remainingRows = await adminDataSource.query<
        Array<{ remaining: number }>
      >(
        'SELECT COUNT(*)::int AS remaining FROM pg_namespace WHERE nspname = $1',
        [schemaName],
      );
      const remaining = remainingRows[0]?.remaining;
      expect(remaining).toBe(0);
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

  async function createSucceededTask(
    candidate: AiHtmlGenerationCandidateBundle,
    overrides: Partial<AiGenerationTaskEntity> = {},
  ): Promise<AiGenerationTaskEntity> {
    taskSequence += 1;
    const context = await compiler.compilePublishedVersion(publishedVersionId);
    const repository = dataSource.getRepository(AiGenerationTaskEntity);
    return repository.save(
      repository.create({
        providerId,
        providerType: 'openai_compatible',
        providerConfigRevision: '1',
        modelName: 'test-model',
        semanticModelId: context.source.semanticModelId,
        semanticModelVersionId: context.source.semanticModelVersionId,
        semanticModelVersionNo: context.source.semanticModelVersionNo,
        semanticContentFingerprint: context.source.semanticContentFingerprint,
        contextFingerprint: context.contextFingerprint,
        contextByteLength: context.byteLength,
        promptFingerprint: stableFingerprint(`prompt-${taskSequence}`),
        promptLength: 16,
        templateVersion: 'ai-html-gen.v1',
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
        ...overrides,
      }),
    );
  }

  it('runs all explicit migrations and creates immutable asset tables', async () => {
    expect(evidence.migrations).toEqual([
      'SemanticModelVersioning2026071500010',
      'AiProviderSecurity2026071500020',
      'AiGenerationTask2026071500030',
      'AiHtmlSecureAsset2026071500040',
    ]);
    const tables: Array<{ tableName: string }> = await dataSource.query(
      `SELECT table_name AS "tableName"
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_name IN ('ai_html_asset', 'ai_html_asset_version')
       ORDER BY table_name`,
    );
    expect(tables.map((table) => table.tableName)).toEqual([
      'ai_html_asset',
      'ai_html_asset_version',
    ]);
  });

  it('atomically promotes a successful candidate into one secure current version', async () => {
    const task = await createSucceededTask(candidateBundle());
    successfulTaskId = task.id;
    const result = (await assetService.promoteGenerationTask(
      task.id,
      { assetName: '销售安全驾驶舱' },
      actorId,
    )) as {
      id: string;
      currentVersionId: string;
      alreadyPromoted: boolean;
      version: {
        id: string;
        bundle: {
          compilerVersion: string;
          trustedRuntime: string;
          fingerprints: { bundle: string; candidate: string };
        };
      };
    };
    promotedAssetId = result.id;

    expect(result.alreadyPromoted).toBe(false);
    expect(result.currentVersionId).toBe(result.version.id);
    expect(result.version.bundle.compilerVersion).toBe('ai-html-runtime.v1');
    expect(result.version.bundle.trustedRuntime).not.toContain('<script');
    expect(result.version.bundle.fingerprints.candidate).toBe(
      task.candidateFingerprint,
    );
    expect(result.version.bundle.fingerprints.bundle).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );

    const countRows = await dataSource.query<
      Array<{ assets: number; versions: number }>
    >(
      `SELECT
         (SELECT COUNT(*)::int FROM ai_html_asset) AS assets,
         (SELECT COUNT(*)::int FROM ai_html_asset_version) AS versions`,
    );
    const counts = countRows[0];
    expect(counts).toEqual({ assets: 1, versions: 1 });
    const persisted = await dataSource
      .getRepository(AiHtmlAssetEntity)
      .findOneByOrFail({ id: result.id });
    expect(persisted).toMatchObject({
      status: AiHtmlAssetStatus.EDITABLE,
      currentVersionId: result.version.id,
      semanticModelVersionId: publishedVersionId,
      createdBy: actorId,
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('physical_orders');
    expect(serialized).not.toContain('private_schema');
    expect(serialized).not.toContain('private_cost');
    evidence.promotedAtomically = true;
    evidence.bundleFingerprint = result.version.bundle.fingerprints.bundle;
    evidence.compilerVersion = result.version.bundle.compilerVersion;
  });

  it('is idempotent under concurrent repeated promotion', async () => {
    const concurrentTask = await createSucceededTask(candidateBundle());
    const [first, second] = (await Promise.all([
      assetService.promoteGenerationTask(
        concurrentTask.id,
        { assetName: '并发晋级资产' },
        actorId,
      ),
      assetService.promoteGenerationTask(
        concurrentTask.id,
        { assetName: '并发重复请求' },
        actorId,
      ),
    ])) as Array<{
      id: string;
      alreadyPromoted: boolean;
      version: { id: string };
    }>;
    expect(first.id).toBe(second.id);
    expect(first.version.id).toBe(second.version.id);
    expect([first.alreadyPromoted, second.alreadyPromoted].sort()).toEqual([
      false,
      true,
    ]);
    expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(2);
    expect(
      await dataSource.getRepository(AiHtmlAssetVersionEntity).count(),
    ).toBe(2);
    evidence.idempotentPromotion = true;
  });

  it('rejects unsafe candidates without leaving an asset shell or version', async () => {
    const unsafe = candidateBundle();
    unsafe.html =
      '<main data-ai-block-id="sales_overview"><script>window.parent.postMessage(document.cookie, "*")</script></main>';
    const task = await createSucceededTask(unsafe);
    await expect(
      assetService.promoteGenerationTask(
        task.id,
        { assetName: '危险候选' },
        actorId,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(2);
    expect(
      await dataSource.getRepository(AiHtmlAssetVersionEntity).count(),
    ).toBe(2);
    expect(
      await dataSource
        .getRepository(AiGenerationTaskEntity)
        .findOneByOrFail({ id: task.id }),
    ).toMatchObject({
      status: AiGenerationTaskStatus.SUCCEEDED,
      candidateFingerprint: task.candidateFingerprint,
    });
    evidence.unsafeCandidateRolledBack = true;
  });

  it('isolates task and asset ownership', async () => {
    await expect(
      assetService.promoteGenerationTask(
        successfulTaskId,
        { assetName: '越权晋级' },
        otherActorId,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      assetService.getAsset(promotedAssetId, otherActorId),
    ).rejects.toBeInstanceOf(NotFoundException);
    const owned = (await assetService.getAsset(promotedAssetId, actorId)) as {
      id: string;
      version: { bundle: { fingerprints: { bundle: string } } };
    };
    expect(owned.id).toBe(promotedAssetId);
    expect(owned.version.bundle.fingerprints.bundle).toBe(
      evidence.bundleFingerprint,
    );
    evidence.ownershipIsolated = true;
  });

  it('fails closed when the persisted semantic context fingerprint drifts', async () => {
    const task = await createSucceededTask(candidateBundle(), {
      contextFingerprint: `sha256:${'0'.repeat(64)}`,
    });
    await expect(
      assetService.promoteGenerationTask(
        task.id,
        { assetName: '上下文漂移候选' },
        actorId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(2);
    evidence.contextDriftRejected = true;
  });

  it('enforces database guards against incomplete, cross-owner and mutable assets', async () => {
    const guardCodes: string[] = [];
    const assetRepository = dataSource.getRepository(AiHtmlAssetEntity);
    const versionRepository = dataSource.getRepository(
      AiHtmlAssetVersionEntity,
    );
    guardCodes.push(
      await expectPostgresCode(
        assetRepository.save(
          assetRepository.create({
            assetName: '无当前版本的可编辑资产',
            semanticModelId: (
              await compiler.compilePublishedVersion(publishedVersionId)
            ).source.semanticModelId,
            semanticModelVersionId: publishedVersionId,
            status: AiHtmlAssetStatus.EDITABLE,
            currentVersionId: null,
            createdBy: actorId,
            updatedBy: actorId,
          }),
        ),
        ['23514'],
      ),
    );

    const sourceTask = await createSucceededTask(candidateBundle());
    const compiled = compileSecureAiHtmlAsset(
      sourceTask.candidateBundle,
      sourceTask.candidateFingerprint!,
    );
    const versionInput = {
      versionNo: 1,
      generationTaskId: sourceTask.id,
      semanticModelId: sourceTask.semanticModelId,
      semanticModelVersionId: sourceTask.semanticModelVersionId,
      semanticContentFingerprint: sourceTask.semanticContentFingerprint,
      contextFingerprint: sourceTask.contextFingerprint,
      schemaVersion: compiled.bundle.schemaVersion,
      securityPolicyVersion: compiled.bundle.securityPolicyVersion,
      compilerVersion: compiled.bundle.compilerVersion,
      htmlContent: compiled.bundle.html,
      stylesContent: compiled.bundle.styles,
      interactionPlan: compiled.bundle.interactionPlan,
      trustedRuntime: compiled.bundle.trustedRuntime,
      manifest: compiled.bundle.manifest,
      cspManifest: compiled.bundle.csp,
      fingerprints: compiled.bundle.fingerprints,
      validationSummary: compiled.validationSummary,
      createdBy: actorId,
    };
    guardCodes.push(
      await expectPostgresCode(
        dataSource.transaction(async (manager) => {
          const shell = await manager.getRepository(AiHtmlAssetEntity).save({
            assetName: '策略约束测试资产',
            semanticModelId: sourceTask.semanticModelId,
            semanticModelVersionId: sourceTask.semanticModelVersionId,
            status: AiHtmlAssetStatus.EDITABLE,
            currentVersionId: null,
            createdBy: actorId,
            updatedBy: actorId,
          });
          await manager.getRepository(AiHtmlAssetVersionEntity).save({
            ...versionInput,
            assetId: shell.id,
            compilerVersion: 'untrusted-runtime',
          });
        }),
        ['23514'],
      ),
    );
    const incompleteCsp = { ...compiled.bundle.csp };
    delete (incompleteCsp as Partial<typeof incompleteCsp>).workerSrc;
    guardCodes.push(
      await expectPostgresCode(
        dataSource.transaction(async (manager) => {
          const shell = await manager.getRepository(AiHtmlAssetEntity).save({
            assetName: '缺失 CSP 键测试资产',
            semanticModelId: sourceTask.semanticModelId,
            semanticModelVersionId: sourceTask.semanticModelVersionId,
            status: AiHtmlAssetStatus.EDITABLE,
            currentVersionId: null,
            createdBy: actorId,
            updatedBy: actorId,
          });
          await manager.getRepository(AiHtmlAssetVersionEntity).save({
            ...versionInput,
            assetId: shell.id,
            cspManifest: incompleteCsp,
          });
        }),
        ['23514'],
      ),
    );
    guardCodes.push(
      await expectPostgresCode(
        dataSource.transaction(async (manager) => {
          const foreignShell = await manager
            .getRepository(AiHtmlAssetEntity)
            .save({
              assetName: '其他所有者资产',
              semanticModelId: sourceTask.semanticModelId,
              semanticModelVersionId: sourceTask.semanticModelVersionId,
              status: AiHtmlAssetStatus.EDITABLE,
              currentVersionId: null,
              createdBy: otherActorId,
              updatedBy: otherActorId,
            });
          await manager.getRepository(AiHtmlAssetVersionEntity).save({
            ...versionInput,
            assetId: foreignShell.id,
          });
        }),
        ['23514'],
      ),
    );

    const promotedVersion = await versionRepository.findOneByOrFail({
      generationTaskId: successfulTaskId,
    });
    guardCodes.push(
      await expectPostgresCode(
        dataSource.query(
          `UPDATE ai_html_asset_version
           SET html_content = html_content || '<p>tampered</p>'
           WHERE id = $1`,
          [promotedVersion.id],
        ),
        ['55000'],
      ),
    );
    guardCodes.push(
      await expectPostgresCode(
        dataSource.query(
          `UPDATE ai_html_asset SET created_by = $1 WHERE id = $2`,
          [otherActorId, promotedAssetId],
        ),
        ['55000'],
      ),
    );
    guardCodes.push(
      await expectPostgresCode(
        dataSource.query(
          `UPDATE ai_generation_task SET updated_at = now() WHERE id = $1`,
          [successfulTaskId],
        ),
        ['55000'],
      ),
    );
    const unchangedVersion = await versionRepository.findOneByOrFail({
      id: promotedVersion.id,
    });
    expect(unchangedVersion.htmlContent).not.toContain('tampered');
    evidence.databaseGuards = guardCodes;
  });
});
