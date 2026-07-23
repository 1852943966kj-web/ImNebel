import 'reflect-metadata';

import { NotFoundException } from '@nestjs/common';
import {
  stableFingerprint,
  type AiHtmlGenerationCandidateBundle,
} from '@sanqingqi/schemas';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
} from '../src/database/entities';
import { AiGenerationTaskStatus } from '../src/database/enums/ai-generation.enums';
import { AiHtmlAssetStatus } from '../src/database/enums/ai-html-asset.enums';
import { AiGenerationTask2026071500030 } from '../src/database/migrations/202607150003-ai-generation-task';
import { AiHtmlSecureAsset2026071500040 } from '../src/database/migrations/202607150004-ai-html-secure-asset';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import type { AiContextCompilerService } from '../src/modules/ai-context/ai-context-compiler.service';
import { AiHtmlAssetService } from '../src/modules/ai-html-asset/ai-html-asset.service';
import { AiHtmlEditSessionService } from '../src/modules/ai-html-asset/ai-html-edit-session.service';
import {
  compileSecureAiHtmlAsset,
  type AiHtmlSecurityCompilationResult,
} from '../src/modules/ai-html-asset/ai-html-security-compiler';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_html_edit_m3_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m3-01');
const actorId = '3001';
const otherActorId = '3002';
const semanticFingerprint = stableFingerprint('semantic-version-1');
const contextFingerprint = stableFingerprint('compiled-context-1');

const entities = [
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
];

const evidence = {
  schemaName,
  migrations: [] as string[],
  deterministicCurrentIndex: false,
  versionMappingRebuilt: false,
  ownedHistoryRetained: false,
  ownershipIsolated: false,
  crossAssetVersionRejected: false,
  candidateSourceRejected: false,
  cleanup: {
    migrationsReverted: false,
    schemaDropped: false,
  },
};

function quoteIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]+$/.test(value)) {
    throw new Error(`unsafe schema identifier: ${value}`);
  }
  return `"${value}"`;
}

function candidateBundle(version: 1 | 2): AiHtmlGenerationCandidateBundle {
  const second = version === 2;
  return {
    schemaVersion: 1,
    html: second
      ? [
          '<main data-ai-block-id="dashboard">',
          '  <aside data-ai-block-id="filter"><label data-ai-edit-key="label">Region</label></aside>',
          '  <section data-ai-block-id="trend"><h2 data-ai-edit-key="title">Quarterly trend</h2></section>',
          '</main>',
        ].join('\n')
      : [
          '<main data-ai-block-id="dashboard">',
          '  <h1 data-ai-edit-key="title">Sales cockpit</h1>',
          '  <section data-ai-block-id="trend">',
          '    <h2 data-ai-edit-key="title">Monthly trend</h2>',
          '    <span data-ai-edit-key="subtitle">Latest twelve months</span>',
          '  </section>',
          '  <aside data-ai-block-id="filter"><label data-ai-edit-key="label">Region</label></aside>',
          '</main>',
        ].join('\n'),
    styles: '.dashboard { display: grid; }',
    interactionPlan: {
      schemaVersion: 1,
      actions: [
        {
          actionId: 'filter_region',
          trigger: 'change',
          sourceBlockId: 'filter',
          operation: 'set_filter',
          targetBlockIds: ['trend'],
          field: 'region',
        },
        {
          actionId: 'refresh_trend',
          trigger: 'click',
          sourceBlockId: 'trend',
          operation: 'refresh_query',
          targetBlockIds: ['trend'],
          queryId: 'monthly_sales',
        },
      ],
    },
    manifest: {
      schemaVersion: 1,
      dashboardId: 'sales_dashboard',
      artifactVersion: `candidate-${version}`,
      semanticModelVersion: 'sales@v1',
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
          blockId: 'dashboard',
          label: 'Sales cockpit',
          kind: 'section',
          selector: '[data-ai-block-id="dashboard"]',
          queryIds: [],
        },
        {
          blockId: 'trend',
          label: second ? 'Quarterly trend' : 'Monthly trend',
          kind: 'visualization',
          selector: '[data-ai-block-id="trend"]',
          queryIds: ['monthly_sales'],
        },
        {
          blockId: 'filter',
          label: 'Region filter',
          kind: 'filter',
          selector: '[data-ai-block-id="filter"]',
          queryIds: [],
        },
      ],
      queryBindings: [
        {
          queryId: 'monthly_sales',
          semanticModelVersion: 'sales@v1',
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
          defaultFilters: [{ field: 'region', operator: 'eq', value: 'east' }],
          sort: [{ field: 'order_month', direction: 'asc' }],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

describe('AI HTML edit session M3-01 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let editSessionService: AiHtmlEditSessionService;
  let providerId: string;
  let semanticModelId: string;
  let semanticModelVersionId: string;
  let primaryAsset: AiHtmlAssetEntity;
  let firstVersion: AiHtmlAssetVersionEntity;
  let secondVersion: AiHtmlAssetVersionEntity;
  let foreignVersion: AiHtmlAssetVersionEntity;
  let candidateOnlyTask: AiGenerationTaskEntity;
  let taskSequence = 0;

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
      type: 'postgres',
      url: databaseUrl,
      extra: { options: `-c search_path=${schemaName},pg_catalog` },
      entities,
      migrations: [
        SemanticModelVersioning2026071500010,
        AiProviderSecurity2026071500020,
        AiGenerationTask2026071500030,
        AiHtmlSecureAsset2026071500040,
      ],
      migrationsTableName: 'm3_edit_gate_migrations',
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    const migrations = await dataSource.runMigrations({ transaction: 'all' });
    expect(migrations).toHaveLength(4);
    evidence.migrations = migrations.map((migration) => migration.name);

    const models = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO semantic_model (
         model_code, model_name, created_by, updated_by
       ) VALUES ($1, $2, $3, $3)
       RETURNING id::text AS id`,
      ['sales', 'Sales', actorId],
    );
    const model = models[0];
    if (!model) throw new Error('semantic model fixture was not created');
    semanticModelId = model.id;
    const versions = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO semantic_model_version (
         model_id, version_no, status, definition_revision,
         content_fingerprint, validation_snapshot, created_by, updated_by,
         published_by, published_at
       ) VALUES ($1, 1, 'published', 1, $2, '[]'::jsonb, $3, $3, $3, now())
       RETURNING id::text AS id`,
      [semanticModelId, semanticFingerprint, actorId],
    );
    const semanticVersion = versions[0];
    if (!semanticVersion) {
      throw new Error('semantic model version fixture was not created');
    }
    semanticModelVersionId = semanticVersion.id;
    await dataSource.query(
      'UPDATE semantic_model SET current_published_version_id = $1 WHERE id = $2',
      [semanticModelVersionId, semanticModelId],
    );

    const providers = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO ai_provider (
         provider_code, provider_name, base_url, default_model,
         created_by, updated_by
       ) VALUES ($1, $2, $3, $4, $5, $5)
       RETURNING id::text AS id`,
      [
        'm3_edit_provider',
        'M3 Edit Provider',
        'https://api.example.com/v1',
        'test-model',
        actorId,
      ],
    );
    const provider = providers[0];
    if (!provider) throw new Error('provider fixture was not created');
    providerId = provider.id;

    const firstTask = await createSucceededTask(candidateBundle(1));
    ({ asset: primaryAsset, version: firstVersion } =
      await createAssetWithVersion(firstTask, 'Primary asset'));
    const secondTask = await createSucceededTask(candidateBundle(2));
    secondVersion = await appendVersion(primaryAsset, secondTask, 2, false);

    const foreignTask = await createSucceededTask(candidateBundle(1));
    ({ version: foreignVersion } = await createAssetWithVersion(
      foreignTask,
      'Foreign asset',
    ));
    candidateOnlyTask = await createSucceededTask(candidateBundle(1));

    const assetService = new AiHtmlAssetService(
      dataSource,
      null as unknown as AiContextCompilerService,
    );
    editSessionService = new AiHtmlEditSessionService(assetService);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      for (let index = 0; index < 4; index += 1) {
        await dataSource.undoLastMigration({ transaction: 'all' });
      }
      evidence.cleanup.migrationsReverted = true;
      await dataSource.destroy();
    }
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        `DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`,
      );
      evidence.cleanup.schemaDropped = true;
      await adminDataSource.destroy();
    }
    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'integration-summary.json'),
      `${JSON.stringify(evidence, null, 2)}\n`,
      'utf8',
    );
  });

  async function createSucceededTask(
    candidate: AiHtmlGenerationCandidateBundle,
  ): Promise<AiGenerationTaskEntity> {
    taskSequence += 1;
    const now = new Date();
    const repository = dataSource.getRepository(AiGenerationTaskEntity);
    return repository.save(
      repository.create({
        providerId,
        providerType: 'openai_compatible',
        providerConfigRevision: '1',
        modelName: 'test-model',
        semanticModelId,
        semanticModelVersionId,
        semanticModelVersionNo: 1,
        semanticContentFingerprint: semanticFingerprint,
        contextFingerprint,
        contextByteLength: 512,
        promptFingerprint: stableFingerprint(`prompt-${taskSequence}`),
        promptLength: 16,
        templateVersion: 'ai-html-gen.v1',
        status: AiGenerationTaskStatus.SUCCEEDED,
        progressPercent: 100,
        attemptCount: 1,
        maxAttempts: 1,
        totalTimeoutMs: 60_000,
        cancelRequestedAt: null,
        startedAt: now,
        finishedAt: now,
        errorCode: null,
        errorCategory: null,
        errorRetryable: null,
        providerRequestId: `m3-${taskSequence}`,
        finishReason: 'stop',
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        providerLatencyMs: 10,
        totalLatencyMs: 20,
        candidateBundle: candidate,
        candidateFingerprint: stableFingerprint(candidate),
        createdBy: actorId,
        retryOfTaskId: null,
      }),
    );
  }

  async function createAssetWithVersion(
    task: AiGenerationTaskEntity,
    assetName: string,
  ): Promise<{
    asset: AiHtmlAssetEntity;
    version: AiHtmlAssetVersionEntity;
  }> {
    return dataSource.transaction(async (manager) => {
      const assetRepository = manager.getRepository(AiHtmlAssetEntity);
      const asset = await assetRepository.save(
        assetRepository.create({
          assetName,
          semanticModelId,
          semanticModelVersionId,
          status: AiHtmlAssetStatus.EDITABLE,
          currentVersionId: null,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
      const version = await saveVersion(manager, asset, task, 1);
      asset.currentVersionId = version.id;
      await assetRepository.save(asset);
      return { asset, version };
    });
  }

  async function appendVersion(
    asset: AiHtmlAssetEntity,
    task: AiGenerationTaskEntity,
    versionNo: number,
    makeCurrent: boolean,
  ): Promise<AiHtmlAssetVersionEntity> {
    return dataSource.transaction(async (manager) => {
      const version = await saveVersion(manager, asset, task, versionNo);
      if (makeCurrent) {
        await manager.getRepository(AiHtmlAssetEntity).update(asset.id, {
          currentVersionId: version.id,
          updatedBy: actorId,
        });
        asset.currentVersionId = version.id;
      }
      return version;
    });
  }

  async function saveVersion(
    manager: EntityManager,
    asset: AiHtmlAssetEntity,
    task: AiGenerationTaskEntity,
    versionNo: number,
  ): Promise<AiHtmlAssetVersionEntity> {
    const compiled = compileSecureAiHtmlAsset(
      task.candidateBundle,
      task.candidateFingerprint!,
    );
    const repository = manager.getRepository(AiHtmlAssetVersionEntity);
    return repository.save(
      repository.create(versionInput(asset, task, versionNo, compiled)),
    );
  }

  it('builds a deterministic index from the current formal version', async () => {
    const first = await editSessionService.describe(primaryAsset.id, actorId);
    const repeated = await editSessionService.describe(
      primaryAsset.id,
      actorId,
    );

    expect(repeated).toEqual(first);
    expect(first.asset).toMatchObject({
      source: 'secure_asset_version',
      assetVersionId: firstVersion.id,
      assetVersionNo: 1,
      isCurrentVersion: true,
    });
    expect(first.blocks.map((block) => block.blockId)).toEqual([
      'dashboard',
      'trend',
      'filter',
    ]);
    expect(first.blocks[1]?.editableNodes.map((node) => node.nodeId)).toEqual([
      'block:trend',
      'edit:trend:title',
      'edit:trend:subtitle',
    ]);
    evidence.deterministicCurrentIndex = true;
  });

  it('rebuilds mappings after a current version switch and retains owned history', async () => {
    const previous = await editSessionService.describe(
      primaryAsset.id,
      actorId,
    );
    await dataSource.getRepository(AiHtmlAssetEntity).update(primaryAsset.id, {
      currentVersionId: secondVersion.id,
      updatedBy: actorId,
    });
    primaryAsset.currentVersionId = secondVersion.id;

    const current = await editSessionService.describe(primaryAsset.id, actorId);
    const history = await editSessionService.describe(
      primaryAsset.id,
      actorId,
      firstVersion.id,
    );

    expect(current.asset).toMatchObject({
      assetVersionId: secondVersion.id,
      assetVersionNo: 2,
      isCurrentVersion: true,
      artifactVersion: 'candidate-2',
    });
    expect(current.blocks.map((block) => block.blockId)).toEqual([
      'dashboard',
      'filter',
      'trend',
    ]);
    expect(current.blocks[2]?.editableNodes.map((node) => node.nodeId)).toEqual(
      ['block:trend', 'edit:trend:title'],
    );
    expect(current.indexFingerprint).not.toBe(previous.indexFingerprint);
    expect(history.asset).toMatchObject({
      assetVersionId: firstVersion.id,
      isCurrentVersion: false,
    });
    expect(history.indexFingerprint).toBe(previous.indexFingerprint);
    evidence.versionMappingRebuilt = true;
    evidence.ownedHistoryRetained = true;
  });

  it('isolates owners, assets and unpromoted generation candidates', async () => {
    await expect(
      editSessionService.describe(primaryAsset.id, otherActorId),
    ).rejects.toBeInstanceOf(NotFoundException);
    evidence.ownershipIsolated = true;
    await expect(
      editSessionService.describe(primaryAsset.id, actorId, foreignVersion.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    evidence.crossAssetVersionRejected = true;
    await expect(
      editSessionService.describe(candidateOnlyTask.id, actorId),
    ).rejects.toBeInstanceOf(NotFoundException);
    evidence.candidateSourceRejected = true;
  });
});

function versionInput(
  asset: AiHtmlAssetEntity,
  task: AiGenerationTaskEntity,
  versionNo: number,
  compiled: AiHtmlSecurityCompilationResult,
) {
  return {
    assetId: asset.id,
    versionNo,
    generationTaskId: task.id,
    semanticModelId: task.semanticModelId,
    semanticModelVersionId: task.semanticModelVersionId,
    semanticContentFingerprint: task.semanticContentFingerprint,
    contextFingerprint: task.contextFingerprint,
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
    createdBy: task.createdBy,
  };
}
