import 'reflect-metadata';

import { ConflictException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import type { AiHtmlGenerationCandidateBundle } from '@sanqingqi/schemas';
import {
  AiGenerationTaskEntity,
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
import { AiGenerationTask2026071500030 } from '../src/database/migrations/202607150003-ai-generation-task';
import { AiProviderSecurity2026071500020 } from '../src/database/migrations/202607150002-ai-provider-security';
import { SemanticModelVersioning2026071500010 } from '../src/database/migrations/202607150001-semantic-model-versioning';
import { AiContextCompilerService } from '../src/modules/ai-context/ai-context-compiler.service';
import { AiGenerationTaskService } from '../src/modules/ai-generation/ai-generation-task.service';
import { AiProviderClientError } from '../src/modules/ai-provider/ai-provider-client.error';
import { AiProviderService } from '../src/modules/ai-provider/ai-provider.service';
import type {
  OpenAiCompletionInput,
  OpenAiCompletionResult,
} from '../src/modules/ai-provider/openai-compatible-client.service';
import { KeyringSecretKeyProvider } from '../src/modules/security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../src/modules/security/secret-protection/secret-protection.service';
import { PublishedSemanticModelReaderService } from '../src/modules/semantic-model/published-semantic-model-reader.service';
import { SemanticModelService } from '../src/modules/semantic-model/semantic-model.service';
import type { SemanticModelDefinition } from '../src/modules/semantic-model/semantic-model.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(120_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName = `ai_generation_m2_${Date.now()}_${randomBytes(4).toString('hex')}`;
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m2-04');
const actorId = '1001';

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
];

type GateEvidence = {
  schemaName: string;
  migrations: string[];
  promptColumnsAbsent?: boolean;
  callableGate?: boolean;
  successAtomic?: boolean;
  failureHasNoCandidate?: boolean;
  persistenceFailureNoRetry?: boolean;
  retryAttempts?: number;
  totalTimeoutFailed?: boolean;
  cancellationHasNoCandidate?: boolean;
  manualRetry?: boolean;
  recoveryFailClosed?: boolean;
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
    metrics: [
      {
        metricCode: 'revenue_metric',
        metricName: '销售收入',
        expression: 'SUM(physical_amount)',
        fieldDependencies: ['sales_amount'],
        metricDependencies: [],
        displayFormat: '#,##0.00',
        description: '权威口径',
        isAuthoritative: true,
        sortNo: 0,
      },
    ],
  };
}

function candidateBundle(): AiHtmlGenerationCandidateBundle {
  return {
    schemaVersion: 1,
    html: '<main data-ai-block-id="sales_overview"></main>',
    styles: ':root { color: #111; }',
    interactionPlan: { schemaVersion: 1, actions: [] },
    manifest: {
      schemaVersion: 1,
      dashboardId: 'sales_dashboard',
      artifactVersion: 'candidate-1',
      semanticModelVersion: 'sales_generation@v1',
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
          semanticModelVersion: 'sales_generation@v1',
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

function completion(
  providerId: string,
  content = JSON.stringify(candidateBundle()),
): OpenAiCompletionResult {
  return {
    requestId: randomUUID(),
    providerId,
    model: 'generation-model',
    content,
    finishReason: 'stop',
    usage: { promptTokens: 120, completionTokens: 80, totalTokens: 200 },
    latencyMs: 25,
  };
}

async function waitForStatus(
  dataSource: DataSource,
  taskId: string,
  statuses: AiGenerationTaskStatus[],
  timeoutMs = 10_000,
): Promise<AiGenerationTaskEntity> {
  const deadline = Date.now() + timeoutMs;
  const repository = dataSource.getRepository(AiGenerationTaskEntity);
  while (Date.now() < deadline) {
    const task = await repository.findOneByOrFail({ id: taskId });
    if (statuses.includes(task.status)) return task;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 20));
  }
  throw new Error(`task ${taskId} did not reach ${statuses.join(',')}`);
}

async function expectPostgresCode(
  operation: Promise<unknown>,
  expected: string[],
): Promise<string> {
  try {
    await operation;
  } catch (error) {
    const code = String((error as { code?: unknown }).code ?? '');
    expect(expected).toContain(code);
    return code;
  }
  throw new Error(`expected PostgreSQL error ${expected.join(' or ')}`);
}

describe('AI generation task M2-04 real PostgreSQL gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let providerService: AiProviderService;
  let semanticService: SemanticModelService;
  let taskService: AiGenerationTaskService;
  let providerClient: {
    complete: jest.Mock<
      Promise<OpenAiCompletionResult>,
      [OpenAiCompletionInput]
    >;
  };
  let providerId: string;
  let publishedVersionId: string;
  let draftVersionId: string;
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
      ],
      migrationsTableName: 'm2_generation_gate_migrations',
      synchronize: false,
    });
    await dataSource.initialize();
    evidence.migrations = (
      await dataSource.runMigrations({ transaction: 'all' })
    ).map((migration) => migration.name);

    semanticService = new SemanticModelService(dataSource);
    const createdModel = await semanticService.createModel(
      {
        modelCode: 'sales_generation',
        modelName: '销售生成模型',
        description: null,
      },
      actorId,
    );
    const replaced = await semanticService.replaceDraftDefinition(
      createdModel.version.id,
      semanticDefinition(),
      actorId,
      createdModel.version.definitionRevision,
    );
    const published = await semanticService.publishVersion(
      replaced.version.id,
      actorId,
      replaced.version.definitionRevision,
    );
    publishedVersionId = published.version.id;
    const draft = await semanticService.createDraftVersion(
      published.model.id,
      { sourceVersionId: publishedVersionId },
      actorId,
    );
    draftVersionId = draft.version.id;

    providerService = new AiProviderService(
      dataSource,
      new SecretProtectionService(
        new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 23) }, 'v1'),
      ),
    );
    const provider = await providerService.createProvider(
      {
        providerCode: 'generation_provider',
        providerName: 'Generation Provider',
        baseUrl: 'https://api.example.com/v1',
        defaultModel: 'generation-model',
        apiKey: 'm2-generation-secret-key',
      },
      actorId,
    );
    providerId = provider.id;
    const probe = await providerService.resolveForHealthCheck(providerId);
    await providerService.recordHealthResult(probe, {
      healthy: true,
      latencyMs: 10,
      checkedBy: actorId,
    });
    await providerService.enableProvider(providerId, actorId);
    await providerService.setDefaultProvider(providerId, actorId);

    providerClient = {
      complete: jest.fn<
        Promise<OpenAiCompletionResult>,
        [OpenAiCompletionInput]
      >(),
    };
    const reader = new PublishedSemanticModelReaderService(dataSource);
    const compiler = new AiContextCompilerService(reader);
    taskService = new AiGenerationTaskService(
      dataSource,
      compiler,
      providerService,
      providerClient as never,
    );
    await taskService.onModuleInit();
  });

  afterEach(() => {
    providerClient.complete.mockReset();
  });

  afterAll(async () => {
    taskService?.onModuleDestroy();
    let migrationsReverted = false;
    if (dataSource?.isInitialized) {
      await dataSource.undoLastMigration({ transaction: 'all' });
      await dataSource.undoLastMigration({ transaction: 'all' });
      await dataSource.undoLastMigration({ transaction: 'all' });
      const [{ taskTable }] = await dataSource.query(
        'SELECT to_regclass(\'ai_generation_task\')::text AS "taskTable"',
      );
      expect(taskTable).toBeNull();
      migrationsReverted = true;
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
    evidence.cleanup = { migrationsReverted, schemaDropped };
    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'integration-summary.json'),
      `${JSON.stringify(evidence, null, 2)}\n`,
      'utf8',
    );
  });

  it('runs all explicit migrations and creates no prompt or raw response columns', async () => {
    expect(evidence.migrations).toEqual([
      'SemanticModelVersioning2026071500010',
      'AiProviderSecurity2026071500020',
      'AiGenerationTask2026071500030',
    ]);
    const columns: Array<{ columnName: string }> = await dataSource.query(
      `SELECT column_name AS "columnName"
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name = 'ai_generation_task'`,
    );
    const names = columns.map((column) => column.columnName);
    expect(names).toContain('prompt_fingerprint');
    expect(names).toContain('candidate_bundle');
    expect(names).not.toEqual(
      expect.arrayContaining([
        'prompt',
        'prompt_text',
        'raw_prompt',
        'raw_response',
        'api_key',
      ]),
    );
    evidence.promptColumnsAbsent = true;
  });

  it('rejects draft semantic versions and inactive providers before creating a task', async () => {
    const before = await dataSource
      .getRepository(AiGenerationTaskEntity)
      .count();
    await expect(
      taskService.createTask(
        {
          semanticModelVersionId: draftVersionId,
          providerId,
          prompt: '草稿不能生成',
        },
        actorId,
      ),
    ).rejects.toBeTruthy();

    await providerService.disableProvider(providerId, actorId);
    try {
      await expect(
        taskService.createTask(
          {
            semanticModelVersionId: publishedVersionId,
            providerId,
            prompt: '停用 Provider 不能生成',
          },
          actorId,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    } finally {
      await providerService.enableProvider(providerId, actorId);
      await providerService.setDefaultProvider(providerId, actorId);
    }
    expect(await dataSource.getRepository(AiGenerationTaskEntity).count()).toBe(
      before,
    );
    evidence.callableGate = true;
  });

  it('atomically saves a contract-valid candidate without prompt, physical metadata or secrets', async () => {
    providerClient.complete.mockResolvedValueOnce(completion(providerId));
    const rawPrompt = '生成销售驾驶舱，突出月度销售额';
    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: rawPrompt,
      },
      actorId,
    );
    expect(created.status).toBe(AiGenerationTaskStatus.QUEUED);
    const taskId = String(created.id);
    const task = await waitForStatus(dataSource, taskId, [
      AiGenerationTaskStatus.SUCCEEDED,
    ]);

    expect(task.candidateBundle).toEqual(candidateBundle());
    expect(task.candidateFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(task).toMatchObject({
      providerId,
      modelName: 'generation-model',
      semanticModelVersionId: publishedVersionId,
      promptTokens: 120,
      completionTokens: 80,
      totalTokens: 200,
      progressPercent: 100,
    });
    const call = providerClient.complete.mock.calls[0][0];
    expect(call).toMatchObject({
      providerId,
      expectedConfigRevision: '1',
      operation: 'html_generate',
    });
    const messages = JSON.stringify(call.messages);
    expect(messages).toContain(rawPrompt.normalize('NFKC'));
    expect(messages).toContain('sales_amount');
    expect(messages).not.toContain('private_cost');
    expect(messages).not.toContain('physical_orders');
    expect(messages).not.toContain('private_schema');
    expect(messages).not.toContain('m2-generation-secret-key');

    const view = await taskService.getTask(taskId, actorId);
    expect(JSON.stringify(view)).not.toContain(rawPrompt);
    expect(JSON.stringify(view)).not.toContain(completion(providerId).content);
    await expectPostgresCode(
      dataSource.query(
        `UPDATE ai_generation_task SET status = 'failed', error_code = 'DIRECT_WRITE',
           error_category = 'test', error_retryable = false
         WHERE id = $1`,
        [taskId],
      ),
      ['23514'],
    );
    expect(
      await dataSource
        .getRepository(AiGenerationTaskEntity)
        .findOneByOrFail({ id: taskId }),
    ).toMatchObject({ status: AiGenerationTaskStatus.SUCCEEDED });
    evidence.successAtomic = true;
  });

  it('persists safe diagnostics and usage but no candidate or raw output on contract failure', async () => {
    const rawResponse = 'not-json-upstream-private-response';
    providerClient.complete.mockResolvedValueOnce(
      completion(providerId, rawResponse),
    );
    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: '生成一个会失败的候选页面',
        maxAttempts: 3,
      },
      actorId,
    );
    const task = await waitForStatus(dataSource, String(created.id), [
      AiGenerationTaskStatus.FAILED,
    ]);
    expect(task).toMatchObject({
      errorCode: 'AI_GENERATION_OUTPUT_NOT_JSON',
      errorCategory: 'output',
      errorRetryable: false,
      candidateBundle: null,
      candidateFingerprint: null,
      totalTokens: 200,
      attemptCount: 1,
    });
    expect(providerClient.complete).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(task)).not.toContain(rawResponse);
    evidence.failureHasNoCandidate = true;
  });

  it('retries only a bounded retryable failure and succeeds on the second attempt', async () => {
    providerClient.complete
      .mockRejectedValueOnce(
        new AiProviderClientError(
          'AI_PROVIDER_UPSTREAM_UNAVAILABLE',
          'upstream',
          true,
        ),
      )
      .mockResolvedValueOnce(completion(providerId));
    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: '自动重试后生成销售页面',
        maxAttempts: 2,
      },
      actorId,
    );
    const task = await waitForStatus(dataSource, String(created.id), [
      AiGenerationTaskStatus.SUCCEEDED,
    ]);
    expect(task.attemptCount).toBe(2);
    expect(providerClient.complete).toHaveBeenCalledTimes(2);
    evidence.retryAttempts = task.attemptCount;
  });

  it('does not call the provider again when candidate persistence fails', async () => {
    providerClient.complete.mockResolvedValueOnce(completion(providerId));
    const persistenceSpy = jest
      .spyOn(taskService as never, 'finishSucceeded' as never)
      .mockRejectedValueOnce(
        new Error('simulated persistence failure') as never,
      );
    try {
      const created = await taskService.createTask(
        {
          semanticModelVersionId: publishedVersionId,
          providerId,
          prompt: '持久化失败不能重复调用模型',
          maxAttempts: 3,
        },
        actorId,
      );
      const failed = await waitForStatus(dataSource, String(created.id), [
        AiGenerationTaskStatus.FAILED,
      ]);
      expect(failed).toMatchObject({
        errorCode: 'AI_GENERATION_INTERNAL_ERROR',
        errorCategory: 'execution',
        attemptCount: 1,
        totalTokens: 200,
        candidateBundle: null,
        candidateFingerprint: null,
      });
      expect(providerClient.complete).toHaveBeenCalledTimes(1);
      evidence.persistenceFailureNoRetry = true;
    } finally {
      persistenceSpy.mockRestore();
    }
  });

  it('actively cancels an in-flight call and never saves a partial candidate', async () => {
    providerClient.complete.mockImplementationOnce(
      (input: OpenAiCompletionInput) =>
        new Promise<OpenAiCompletionResult>((_resolveCompletion, reject) => {
          const rejectCancelled = () =>
            reject(
              new AiProviderClientError(
                'AI_PROVIDER_REQUEST_CANCELLED',
                'cancelled',
                false,
              ),
            );
          if (input.signal?.aborted) rejectCancelled();
          else
            input.signal?.addEventListener('abort', rejectCancelled, {
              once: true,
            });
        }),
    );
    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: '这个任务将被取消',
      },
      actorId,
    );
    const taskId = String(created.id);
    await waitForStatus(dataSource, taskId, [AiGenerationTaskStatus.RUNNING]);
    await taskService.cancelTask(taskId, actorId);
    const cancelled = await waitForStatus(dataSource, taskId, [
      AiGenerationTaskStatus.CANCELLED,
    ]);
    expect(cancelled).toMatchObject({
      candidateBundle: null,
      candidateFingerprint: null,
    });
    expect(cancelled.cancelRequestedAt).toBeInstanceOf(Date);
    evidence.cancellationHasNoCandidate = true;
  });

  it('enforces the task total timeout independently of the provider', async () => {
    providerClient.complete.mockImplementationOnce(
      (input: OpenAiCompletionInput) =>
        new Promise<OpenAiCompletionResult>((_resolveCompletion, reject) => {
          const rejectCancelled = () =>
            reject(
              new AiProviderClientError(
                'AI_PROVIDER_REQUEST_CANCELLED',
                'cancelled',
                false,
              ),
            );
          if (input.signal?.aborted) rejectCancelled();
          else
            input.signal?.addEventListener('abort', rejectCancelled, {
              once: true,
            });
        }),
    );
    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: '这个任务将触发总超时',
        maxAttempts: 3,
        totalTimeoutMs: 1_000,
      },
      actorId,
    );
    const failed = await waitForStatus(
      dataSource,
      String(created.id),
      [AiGenerationTaskStatus.FAILED],
      5_000,
    );
    expect(failed).toMatchObject({
      errorCode: 'AI_GENERATION_TOTAL_TIMEOUT',
      errorCategory: 'timeout',
      candidateBundle: null,
      candidateFingerprint: null,
    });
    evidence.totalTimeoutFailed = true;
  });

  it('creates a new audited task for manual retry and requires the original prompt', async () => {
    const prompt = '手动重试生成销售页面';
    providerClient.complete.mockResolvedValueOnce(
      completion(providerId, 'invalid-json'),
    );
    const failed = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt,
        maxAttempts: 1,
      },
      actorId,
    );
    await waitForStatus(dataSource, String(failed.id), [
      AiGenerationTaskStatus.FAILED,
    ]);
    await expect(
      taskService.retryTask(
        String(failed.id),
        { prompt: '另一个提示词' },
        actorId,
      ),
    ).rejects.toBeTruthy();

    providerClient.complete.mockResolvedValueOnce(completion(providerId));
    const retried = await taskService.retryTask(
      String(failed.id),
      { prompt },
      actorId,
    );
    const succeeded = await waitForStatus(dataSource, String(retried.id), [
      AiGenerationTaskStatus.SUCCEEDED,
    ]);
    expect(succeeded.retryOfTaskId).toBe(String(failed.id));
    evidence.manualRetry = true;
  });

  it('fails persisted queue state closed when transient execution input is lost', async () => {
    const repository = dataSource.getRepository(AiGenerationTaskEntity);
    const source = await repository.findOneOrFail({
      where: { status: AiGenerationTaskStatus.SUCCEEDED },
      order: { id: 'ASC' },
    });
    const interrupted = await repository.save(
      repository.create({
        ...source,
        id: undefined,
        status: AiGenerationTaskStatus.QUEUED,
        progressPercent: 0,
        attemptCount: 0,
        cancelRequestedAt: null,
        startedAt: null,
        finishedAt: null,
        errorCode: null,
        errorCategory: null,
        errorRetryable: null,
        providerRequestId: null,
        finishReason: null,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        providerLatencyMs: null,
        totalLatencyMs: null,
        candidateBundle: null,
        candidateFingerprint: null,
        retryOfTaskId: null,
        createdAt: undefined,
        updatedAt: undefined,
      }),
    );
    const recoveryService = new AiGenerationTaskService(
      dataSource,
      new AiContextCompilerService(
        new PublishedSemanticModelReaderService(dataSource),
      ),
      providerService,
      providerClient as never,
    );
    await recoveryService.onModuleInit();
    const recovered = await repository.findOneByOrFail({ id: interrupted.id });
    expect(recovered).toMatchObject({
      status: AiGenerationTaskStatus.FAILED,
      errorCode: 'AI_GENERATION_EXECUTION_INTERRUPTED',
      errorCategory: 'execution',
      errorRetryable: true,
      candidateBundle: null,
    });
    recoveryService.onModuleDestroy();
    evidence.recoveryFailClosed = true;
  });
});
