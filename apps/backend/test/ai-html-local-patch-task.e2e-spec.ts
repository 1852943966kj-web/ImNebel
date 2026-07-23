import 'reflect-metadata';

import { ConflictException, NotFoundException } from '@nestjs/common';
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
  AiHtmlLocalPatchTaskEntity,
} from '../src/database/entities';
import { AiGenerationTaskStatus } from '../src/database/enums/ai-generation.enums';
import {
  AiHtmlAssetStatus,
  AiHtmlLocalPatchTaskStatus,
} from '../src/database/enums/ai-html-asset.enums';
import { AiGenerationTask2026071500030 } from '../src/database/migrations/202607150003-ai-generation-task';
import { AiHtmlSecureAsset2026071500040 } from '../src/database/migrations/202607150004-ai-html-secure-asset';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import { AiHtmlLocalPatchTask2026071600050 } from '../src/database/migrations/202607160005-ai-html-local-patch-task';
import type { AiContextCompilerService } from '../src/modules/ai-context/ai-context-compiler.service';
import { AiHtmlAssetService } from '../src/modules/ai-html-asset/ai-html-asset.service';
import { AiHtmlEditSessionService } from '../src/modules/ai-html-asset/ai-html-edit-session.service';
import { AiHtmlLocalPatchTaskService } from '../src/modules/ai-html-asset/ai-html-local-patch-task.service';
import {
  compileSecureAiHtmlAsset,
  type AiHtmlSecurityCompilationResult,
} from '../src/modules/ai-html-asset/ai-html-security-compiler';
import type { AiProviderService } from '../src/modules/ai-provider/ai-provider.service';
import type {
  OpenAiCompatibleClientService,
  OpenAiCompletionInput,
  OpenAiCompletionResult,
} from '../src/modules/ai-provider/openai-compatible-client.service';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_html_patch_m3_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m3-02');
const actorId = '3101';
const otherActorId = '3102';
const semanticFingerprint = stableFingerprint('m3-patch-semantic-v1');
const contextFingerprint = stableFingerprint('m3-patch-context-v1');

const entities = [
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
  AiHtmlLocalPatchTaskEntity,
];

const evidence = {
  schemaName,
  migrations: [] as string[],
  safeProposalPersisted: false,
  rawInputsNotPersisted: false,
  unsafeOutputRejected: false,
  protectedQueryChangeBlocked: false,
  staleCreateRejected: false,
  staleBundleRejected: false,
  sourceDriftRejected: false,
  cancellationPropagated: false,
  ownershipIsolated: false,
  cleanup: { migrationsReverted: false, schemaDropped: false },
};

function quoteIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]+$/.test(value)) {
    throw new Error(`unsafe schema identifier: ${value}`);
  }
  return `"${value}"`;
}

function candidateBundle(version: 1 | 2): AiHtmlGenerationCandidateBundle {
  return {
    schemaVersion: 1,
    html: [
      '<main data-ai-block-id="dashboard">',
      `  <section data-ai-block-id="trend"><h2 data-ai-edit-key="title">${version === 1 ? 'Monthly' : 'Quarterly'} trend</h2></section>`,
      '</main>',
    ].join('\n'),
    styles: '.dashboard { display: grid; }',
    interactionPlan: {
      schemaVersion: 1,
      actions: [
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
          label: 'Sales dashboard',
          kind: 'section',
          selector: '[data-ai-block-id="dashboard"]',
          queryIds: [],
        },
        {
          blockId: 'trend',
          label: version === 1 ? 'Monthly trend' : 'Quarterly trend',
          kind: 'visualization',
          selector: '[data-ai-block-id="trend"]',
          queryIds: ['monthly_sales'],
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
          defaultFilters: [],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

function safeOutput(title = 'Quarterly sales trend'): string {
  return JSON.stringify({
    schemaVersion: 1,
    blockId: 'trend',
    textChanges: [{ editKey: 'title', text: title }],
    styleDeclarations: [{ property: 'color', value: '#163d33' }],
    protectedChanges: [],
  });
}

function completion(
  content: string,
  requestId = `patch-${Date.now()}`,
): OpenAiCompletionResult {
  return {
    requestId,
    providerId: '1',
    model: 'test-model',
    content,
    finishReason: 'stop',
    usage: { promptTokens: 20, completionTokens: 10, totalTokens: 30 },
    latencyMs: 12,
  };
}

describe('AI HTML local patch M3-02 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let patchService: AiHtmlLocalPatchTaskService;
  let editSessionService: AiHtmlEditSessionService;
  let providerId: string;
  let semanticModelId: string;
  let semanticModelVersionId: string;
  let asset: AiHtmlAssetEntity;
  let secondVersion: AiHtmlAssetVersionEntity;
  let taskSequence = 0;
  const completeMock = jest.fn<
    Promise<OpenAiCompletionResult>,
    [OpenAiCompletionInput]
  >();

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
        AiHtmlLocalPatchTask2026071600050,
      ],
      migrationsTableName: 'm3_patch_gate_migrations',
      synchronize: false,
      logging: false,
    });
    await dataSource.initialize();
    const migrations = await dataSource.runMigrations({ transaction: 'all' });
    expect(migrations).toHaveLength(5);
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
    const semanticVersions = await dataSource.query<Array<{ id: string }>>(
      `INSERT INTO semantic_model_version (
         model_id, version_no, status, definition_revision,
         content_fingerprint, validation_snapshot, created_by, updated_by,
         published_by, published_at
       ) VALUES ($1, 1, 'published', 1, $2, '[]'::jsonb, $3, $3, $3, now())
       RETURNING id::text AS id`,
      [semanticModelId, semanticFingerprint, actorId],
    );
    const semanticVersion = semanticVersions[0];
    if (!semanticVersion) {
      throw new Error('semantic version fixture was not created');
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
        'm3_patch_provider',
        'M3 Patch Provider',
        'https://api.example.com/v1',
        'test-model',
        actorId,
      ],
    );
    const provider = providers[0];
    if (!provider) throw new Error('provider fixture was not created');
    providerId = provider.id;

    const firstTask = await createSucceededGenerationTask(candidateBundle(1));
    ({ asset } = await createAsset(firstTask));
    const nextTask = await createSucceededGenerationTask(candidateBundle(2));
    secondVersion = await appendVersion(asset, nextTask, 2);

    const assetService = new AiHtmlAssetService(
      dataSource,
      null as unknown as AiContextCompilerService,
    );
    editSessionService = new AiHtmlEditSessionService(assetService);
    const providerService = {
      resolveForInvocation: jest.fn(() =>
        Promise.resolve({
          providerId,
          providerType: 'openai_compatible',
          configRevision: '1',
          defaultModel: 'test-model',
        }),
      ),
    } as unknown as AiProviderService;
    const providerClient = {
      complete: completeMock,
    } as unknown as OpenAiCompatibleClientService;
    patchService = new AiHtmlLocalPatchTaskService(
      dataSource,
      editSessionService,
      providerService,
      providerClient,
    );
    await patchService.onModuleInit();
  });

  afterAll(async () => {
    patchService?.onModuleDestroy();
    if (dataSource?.isInitialized) {
      for (let index = 0; index < 5; index += 1) {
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

  beforeEach(() => completeMock.mockReset());

  async function createSucceededGenerationTask(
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
        providerRequestId: `generation-${taskSequence}`,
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

  async function createAsset(task: AiGenerationTaskEntity) {
    return dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(AiHtmlAssetEntity);
      const created = await repository.save(
        repository.create({
          assetName: 'Patch asset',
          semanticModelId,
          semanticModelVersionId,
          status: AiHtmlAssetStatus.EDITABLE,
          currentVersionId: null,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
      const version = await saveVersion(manager, created, task, 1);
      created.currentVersionId = version.id;
      await repository.save(created);
      return { asset: created, version };
    });
  }

  async function appendVersion(
    currentAsset: AiHtmlAssetEntity,
    task: AiGenerationTaskEntity,
    versionNo: number,
  ) {
    return dataSource.transaction((manager) =>
      saveVersion(manager, currentAsset, task, versionNo),
    );
  }

  async function saveVersion(
    manager: EntityManager,
    currentAsset: AiHtmlAssetEntity,
    task: AiGenerationTaskEntity,
    versionNo: number,
  ) {
    const compiled = compileSecureAiHtmlAsset(
      task.candidateBundle,
      task.candidateFingerprint!,
    );
    const repository = manager.getRepository(AiHtmlAssetVersionEntity);
    return repository.save(
      repository.create(versionInput(currentAsset, task, versionNo, compiled)),
    );
  }

  async function currentCreateInput(prompt: string) {
    const session = await editSessionService.describe(asset.id, actorId);
    return {
      assetVersionId: session.asset.assetVersionId,
      bundleFingerprint: session.asset.bundleFingerprint,
      editIndexFingerprint: session.indexFingerprint,
      blockId: 'trend',
      nodeId: 'edit:trend:title',
      providerId,
      prompt,
      totalTimeoutMs: 10_000,
    };
  }

  async function waitForTerminal(taskId: string) {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const task = await patchService.getTask(asset.id, taskId, actorId);
      if (
        [
          AiHtmlLocalPatchTaskStatus.SUCCEEDED,
          AiHtmlLocalPatchTaskStatus.FAILED,
          AiHtmlLocalPatchTaskStatus.CANCELLED,
        ].includes(task.status)
      ) {
        return task;
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
    }
    throw new Error(`patch task ${taskId} did not finish`);
  }

  async function waitForProviderCall(): Promise<void> {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      if (completeMock.mock.calls.length) return;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
    }
    throw new Error('provider was not called');
  }

  it('persists only a validated local proposal and operational metadata', async () => {
    const rawPrompt = 'TOP_SECRET_PROMPT make the title concise';
    completeMock.mockResolvedValueOnce(completion(safeOutput('Sales trend')));
    const created = await patchService.createTask(
      asset.id,
      await currentCreateInput(rawPrompt),
      actorId,
    );
    const result = await waitForTerminal(created.id);

    expect(result.status).toBe(AiHtmlLocalPatchTaskStatus.SUCCEEDED);
    expect(result.proposal).toMatchObject({
      mode: 'local_patch_proposal',
      publishable: false,
      impact: {
        applicable: true,
        changedFiles: ['html', 'styles'],
        changedBlockIds: ['trend'],
        queryBindings: 'unchanged',
      },
    });
    expect(JSON.stringify(result)).not.toContain(rawPrompt);
    expect(JSON.stringify(result)).not.toContain('htmlFragment');
    const columns = await dataSource.query<Array<{ columnName: string }>>(
      `SELECT column_name AS "columnName"
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'ai_html_local_patch_task'`,
    );
    const columnNames = columns.map((column) => column.columnName);
    expect(columnNames).not.toEqual(
      expect.arrayContaining([
        'prompt_content',
        'context_content',
        'raw_response',
      ]),
    );
    const stored = await dataSource
      .getRepository(AiHtmlLocalPatchTaskEntity)
      .findOneByOrFail({ id: created.id });
    expect(JSON.stringify(stored)).not.toContain(rawPrompt);
    evidence.safeProposalPersisted = true;
    evidence.rawInputsNotPersisted = true;
  });

  it('fails closed for whole-page model output', async () => {
    completeMock.mockResolvedValueOnce(
      completion(
        JSON.stringify({
          schemaVersion: 1,
          blockId: 'trend',
          textChanges: [],
          styleDeclarations: [],
          protectedChanges: [],
          html: '<main>rewrite everything</main>',
        }),
      ),
    );
    const created = await patchService.createTask(
      asset.id,
      await currentCreateInput('Rewrite the whole page'),
      actorId,
    );
    const result = await waitForTerminal(created.id);

    expect(result).toMatchObject({
      status: AiHtmlLocalPatchTaskStatus.FAILED,
      proposal: null,
      patchFingerprint: null,
      error: { code: 'AI_HTML_LOCAL_PATCH_OUTPUT_CONTRACT_INVALID' },
    });
    evidence.unsafeOutputRejected = true;
  });

  it('records query binding requests as non-applicable confirmation proposals', async () => {
    completeMock.mockResolvedValueOnce(
      completion(
        JSON.stringify({
          schemaVersion: 1,
          blockId: 'trend',
          textChanges: [],
          styleDeclarations: [],
          protectedChanges: [
            {
              kind: 'query_binding',
              operation: 'remove',
              queryId: 'monthly_sales',
              targetQueryId: null,
            },
          ],
        }),
      ),
    );
    const created = await patchService.createTask(
      asset.id,
      await currentCreateInput('Remove the monthly query'),
      actorId,
    );
    const result = await waitForTerminal(created.id);

    expect(result.proposal).toMatchObject({
      impact: {
        applicable: false,
        queryBindings: 'confirmation_required',
        requiresExplicitConfirmation: true,
      },
    });
    evidence.protectedQueryChangeBlocked = true;
  });

  it('rejects stale create identities before calling the provider', async () => {
    const input = await currentCreateInput('Stale request');
    input.editIndexFingerprint = 'sha256:' + '0'.repeat(64);

    await expect(
      patchService.createTask(asset.id, input, actorId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(completeMock).not.toHaveBeenCalled();
    evidence.staleCreateRejected = true;
  });

  it('rejects stale bundle fingerprints before calling the provider', async () => {
    const input = await currentCreateInput('Stale bundle request');
    input.bundleFingerprint = 'sha256:' + '1'.repeat(64);

    await expect(
      patchService.createTask(asset.id, input, actorId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(completeMock).not.toHaveBeenCalled();
    evidence.staleBundleRejected = true;
  });

  it('propagates cancellation to an in-flight provider request', async () => {
    completeMock.mockImplementationOnce(
      (input) =>
        new Promise((_resolvePromise, rejectPromise) => {
          input.signal?.addEventListener(
            'abort',
            () => rejectPromise(new Error('aborted')),
            { once: true },
          );
        }),
    );
    const created = await patchService.createTask(
      asset.id,
      await currentCreateInput('Cancel this request'),
      actorId,
    );
    await waitForProviderCall();
    await patchService.cancelTask(asset.id, created.id, actorId);
    const result = await waitForTerminal(created.id);

    expect(result.status).toBe(AiHtmlLocalPatchTaskStatus.CANCELLED);
    expect(completeMock.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    evidence.cancellationPropagated = true;
  });

  it('isolates task ownership', async () => {
    completeMock.mockResolvedValueOnce(completion(safeOutput()));
    const created = await patchService.createTask(
      asset.id,
      await currentCreateInput('Owned task'),
      actorId,
    );
    await waitForTerminal(created.id);

    await expect(
      patchService.getTask(asset.id, created.id, otherActorId),
    ).rejects.toBeInstanceOf(NotFoundException);
    evidence.ownershipIsolated = true;
  });

  it('discards a completion when the formal current version changes in flight', async () => {
    let resolveCompletion: ((value: OpenAiCompletionResult) => void) | null =
      null;
    completeMock.mockImplementationOnce(
      () =>
        new Promise((resolvePromise) => {
          resolveCompletion = resolvePromise;
        }),
    );
    const created = await patchService.createTask(
      asset.id,
      await currentCreateInput('Generate after version drift'),
      actorId,
    );
    await waitForProviderCall();
    await dataSource.getRepository(AiHtmlAssetEntity).update(asset.id, {
      currentVersionId: secondVersion.id,
      updatedBy: actorId,
    });
    asset.currentVersionId = secondVersion.id;
    resolveCompletion?.(completion(safeOutput('Stale result')));
    const result = await waitForTerminal(created.id);

    expect(result).toMatchObject({
      status: AiHtmlLocalPatchTaskStatus.FAILED,
      proposal: null,
      patchFingerprint: null,
      error: {
        code: 'AI_HTML_LOCAL_PATCH_SOURCE_CHANGED',
        retryable: false,
      },
    });
    evidence.sourceDriftRejected = true;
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
