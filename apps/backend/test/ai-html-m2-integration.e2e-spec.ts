import 'reflect-metadata';

import { UnprocessableEntityException } from '@nestjs/common';
import type { AiHtmlGenerationCandidateBundle } from '@sanqingqi/schemas';
import { randomBytes } from 'node:crypto';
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
import { AiGenerationTaskService } from '../src/modules/ai-generation/ai-generation-task.service';
import { AiHtmlAssetService } from '../src/modules/ai-html-asset/ai-html-asset.service';
import { AiHtmlMockPreviewService } from '../src/modules/ai-html-asset/ai-html-mock-preview.service';
import { AiProviderClientError } from '../src/modules/ai-provider/ai-provider-client.error';
import { AiProviderEgressService } from '../src/modules/ai-provider/ai-provider-egress.service';
import type {
  AiProviderHttpRequest,
  AiProviderHttpResponse,
} from '../src/modules/ai-provider/ai-provider-https-transport.service';
import { AiProviderRequestLimiterService } from '../src/modules/ai-provider/ai-provider-request-limiter.service';
import { AiProviderService } from '../src/modules/ai-provider/ai-provider.service';
import { OpenAiCompatibleClientService } from '../src/modules/ai-provider/openai-compatible-client.service';
import { KeyringSecretKeyProvider } from '../src/modules/security/secret-protection/secret-key.provider';
import { SecretProtectionService } from '../src/modules/security/secret-protection/secret-protection.service';
import { PublishedSemanticModelReaderService } from '../src/modules/semantic-model/published-semantic-model-reader.service';
import { SemanticModelService } from '../src/modules/semantic-model/semantic-model.service';
import type { SemanticModelDefinition } from '../src/modules/semantic-model/semantic-model.types';

loadEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });
jest.setTimeout(180_000);

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:5432/sanqingqi_bi';
const schemaName =
  'ai_html_m2_gate_' + Date.now() + '_' + randomBytes(4).toString('hex');
const artifactRoot = resolve(__dirname, '../../../artifacts/ai-html-m2-07');
const actorId = '2701';
const providerSecret = 'm2-07-provider-plaintext-secret';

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

type TransportSendMock = jest.Mock<
  Promise<AiProviderHttpResponse>,
  [AiProviderHttpRequest]
>;

type FailureEvidence = {
  name: string;
  stage: 'generation_output' | 'security_promotion' | 'provider';
  errorCode: string;
  issueCode?: string;
  status: string;
  candidatePersisted: boolean;
  assetCreated: boolean;
};

type GateEvidence = {
  schemaName: string;
  migrations: string[];
  provider: {
    healthChecked: boolean;
    callable: boolean;
    encryptedSecret: boolean;
  };
  endToEnd?: {
    taskId: string;
    assetId: string;
    assetVersionId: string;
    bundleFingerprint: string;
    mockRows: number;
    deterministicMock: boolean;
    physicalDataReads: number;
    publishable: boolean;
  };
  failures: FailureEvidence[];
  cleanup?: {
    migrationsReverted: boolean;
    schemaDropped: boolean;
  };
};

type GenerationOutputCase = {
  name: string;
  expectedCode: string;
  marker: string;
  content: () => string;
};

type SecurityCase = {
  name: string;
  issueCode: string;
  mutate: (candidate: AiHtmlGenerationCandidateBundle) => void;
};

type ProviderFailureCase = {
  name: string;
  expectedCode: string;
  expectedCategory: string;
  expectedHttpStatus: number | null;
  marker: string;
  arrange: (send: TransportSendMock) => void;
};

function quoteIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]+$/.test(value)) {
    throw new Error('unsafe schema identifier: ' + value);
  }
  return '"' + value + '"';
}

function scopedOptions() {
  return {
    type: 'postgres' as const,
    url: databaseUrl,
    extra: { options: '-c search_path=' + schemaName + ',pg_catalog' },
    logging: false,
  };
}

function semanticDefinition(): SemanticModelDefinition {
  return {
    tables: [
      {
        tableCode: 'orders',
        tableName: '订单',
        sourceId: '9907',
        schemaName: 'never_created_schema',
        physicalTableName: 'never_created_orders',
        tableAlias: 'o',
        description: 'M2 总门禁只允许使用语义元数据',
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
        sensitiveTag: 'internal',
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
      '<main class="dashboard">',
      '  <section data-ai-block-id="summary"><h2>销售概览</h2></section>',
      '  <section data-ai-block-id="trend"><h2>月度趋势</h2></section>',
      '</main>',
    ].join('\n'),
    styles: [
      ':root { color-scheme: light; }',
      '.dashboard { display: grid; gap: 16px; background: #f4f6f5; }',
    ].join('\n'),
    interactionPlan: {
      schemaVersion: 1,
      actions: [
        {
          actionId: 'refresh_sales',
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
      dashboardId: 'm2_gate_sales_dashboard',
      artifactVersion: 'candidate-m2-07',
      semanticModelVersion: 'm2_gate_sales@v1',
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
      ],
      queryBindings: [
        {
          queryId: 'sales_summary',
          semanticModelVersion: 'm2_gate_sales@v1',
          source: 'orders',
          fields: [],
          dimensions: [],
          measures: [
            {
              field: 'sales_amount',
              aggregation: 'SUM',
              alias: 'sales',
            },
          ],
          defaultFilters: [],
          maxRows: 1,
        },
        {
          queryId: 'monthly_sales',
          semanticModelVersion: 'm2_gate_sales@v1',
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
          sort: [{ field: 'order_month', direction: 'asc' }],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

function openAiResponse(
  content: string,
  statusCode = 200,
  headers: Record<string, string> = {},
): AiProviderHttpResponse {
  return {
    statusCode,
    headers,
    body: Buffer.from(
      JSON.stringify({
        id: 'm2-gate-completion',
        model: 'm2-gate-model',
        choices: [
          {
            message: { role: 'assistant', content },
            finish_reason: 'stop',
          },
        ],
        usage: {
          prompt_tokens: 120,
          completion_tokens: 80,
          total_tokens: 200,
        },
      }),
      'utf8',
    ),
  };
}

async function waitForStatus(
  dataSource: DataSource,
  taskId: string,
  statuses: AiGenerationTaskStatus[],
  timeoutMs = 15_000,
): Promise<AiGenerationTaskEntity> {
  const deadline = Date.now() + timeoutMs;
  const repository = dataSource.getRepository(AiGenerationTaskEntity);
  while (Date.now() < deadline) {
    const task = await repository.findOneByOrFail({ id: taskId });
    if (statuses.includes(task.status)) return task;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 20));
  }
  throw new Error('task ' + taskId + ' did not reach ' + statuses.join(','));
}

async function securityRejectionCodes(
  operation: Promise<unknown>,
): Promise<string[]> {
  let caught: unknown;
  try {
    await operation;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(UnprocessableEntityException);
  const response = (caught as UnprocessableEntityException).getResponse() as {
    code?: unknown;
    issues?: Array<{ code?: unknown }>;
  };
  expect(response.code).toBe('AI_HTML_ASSET_SECURITY_REJECTED');
  return (response.issues ?? []).map((issue) => String(issue.code ?? ''));
}

describe('AI HTML M2-07 integrated generation gate', () => {
  let adminDataSource: DataSource;
  let dataSource: DataSource;
  let providerService: AiProviderService;
  let providerClient: OpenAiCompatibleClientService;
  let taskService: AiGenerationTaskService;
  let assetService: AiHtmlAssetService;
  let previewService: AiHtmlMockPreviewService;
  let transport: { send: TransportSendMock };
  let providerId: string;
  let publishedVersionId: string;

  const evidence: GateEvidence = {
    schemaName,
    migrations: [],
    provider: {
      healthChecked: false,
      callable: false,
      encryptedSecret: false,
    },
    failures: [],
  };

  beforeAll(async () => {
    adminDataSource = new DataSource({
      type: 'postgres',
      url: databaseUrl,
      synchronize: false,
      logging: false,
    });
    await adminDataSource.initialize();
    await adminDataSource.query('CREATE SCHEMA ' + quoteIdentifier(schemaName));

    dataSource = new DataSource({
      ...scopedOptions(),
      entities,
      migrations: [
        SemanticModelVersioning2026071500010,
        AiProviderSecurity2026071500020,
        AiGenerationTask2026071500030,
        AiHtmlSecureAsset2026071500040,
      ],
      migrationsTableName: 'm2_integrated_gate_migrations',
      synchronize: false,
    });
    await dataSource.initialize();
    evidence.migrations = (
      await dataSource.runMigrations({ transaction: 'all' })
    ).map((migration) => migration.name);

    const semanticService = new SemanticModelService(dataSource);
    const created = await semanticService.createModel(
      {
        modelCode: 'm2_gate_sales',
        modelName: 'M2 总门禁销售模型',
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

    providerService = new AiProviderService(
      dataSource,
      new SecretProtectionService(
        new KeyringSecretKeyProvider({ v1: Buffer.alloc(32, 27) }, 'v1'),
      ),
    );
    const provider = await providerService.createProvider(
      {
        providerCode: 'm2_gate_provider',
        providerName: 'M2 Gate Provider',
        baseUrl: 'https://api.example.com/v1',
        apiPath: '/chat/completions',
        defaultModel: 'm2-gate-model',
        apiKey: providerSecret,
        requestsPerMinute: 1000,
        maxConcurrency: 4,
      },
      actorId,
    );
    providerId = provider.id;

    transport = {
      send: jest.fn<Promise<AiProviderHttpResponse>, [AiProviderHttpRequest]>(),
    };
    const egress = new AiProviderEgressService({
      lookup: jest.fn(async () => [{ address: '8.8.8.8', family: 4 as const }]),
    });
    providerClient = new OpenAiCompatibleClientService(
      providerService,
      egress,
      transport as never,
      new AiProviderRequestLimiterService(),
    );

    transport.send.mockResolvedValueOnce(openAiResponse('OK'));
    const health = await providerClient.testConnection(providerId, actorId);
    expect(health).toMatchObject({ healthy: true, applied: true });
    evidence.provider.healthChecked = true;
    await providerService.enableProvider(providerId, actorId);
    await providerService.setDefaultProvider(providerId, actorId);

    const compiler = new AiContextCompilerService(
      new PublishedSemanticModelReaderService(dataSource),
    );
    taskService = new AiGenerationTaskService(
      dataSource,
      compiler,
      providerService,
      providerClient,
    );
    await taskService.onModuleInit();
    assetService = new AiHtmlAssetService(dataSource, compiler);
    previewService = new AiHtmlMockPreviewService(assetService, compiler);
  });

  beforeEach(() => {
    transport.send.mockReset();
  });

  afterAll(async () => {
    taskService?.onModuleDestroy();
    let migrationsReverted = false;
    if (dataSource?.isInitialized) {
      for (let index = 0; index < 4; index += 1) {
        await dataSource.undoLastMigration({ transaction: 'all' });
      }
      const rows = await dataSource.query<
        Array<{
          providerTable: string | null;
          taskTable: string | null;
          assetTable: string | null;
        }>
      >(
        [
          'SELECT',
          '  to_regclass(\'ai_provider\')::text AS "providerTable",',
          '  to_regclass(\'ai_generation_task\')::text AS "taskTable",',
          '  to_regclass(\'ai_html_asset\')::text AS "assetTable"',
        ].join('\n'),
      );
      expect(rows[0]).toEqual({
        providerTable: null,
        taskTable: null,
        assetTable: null,
      });
      migrationsReverted = true;
      await dataSource.destroy();
    }

    let schemaDropped = false;
    if (adminDataSource?.isInitialized) {
      await adminDataSource.query(
        'DROP SCHEMA IF EXISTS ' + quoteIdentifier(schemaName) + ' CASCADE',
      );
      const rows = await adminDataSource.query<Array<{ remaining: number }>>(
        'SELECT COUNT(*)::int AS remaining FROM pg_namespace WHERE nspname = $1',
        [schemaName],
      );
      expect(rows[0]?.remaining).toBe(0);
      schemaDropped = true;
      await adminDataSource.destroy();
    }
    evidence.cleanup = { migrationsReverted, schemaDropped };
    await mkdir(artifactRoot, { recursive: true });
    await writeFile(
      resolve(artifactRoot, 'integration-summary.json'),
      JSON.stringify(evidence, null, 2) + '\n',
      'utf8',
    );
  });

  it('runs the full M1/M2 schema and enables only a healthy encrypted provider', async () => {
    expect(evidence.migrations).toEqual([
      'SemanticModelVersioning2026071500010',
      'AiProviderSecurity2026071500020',
      'AiGenerationTask2026071500030',
      'AiHtmlSecureAsset2026071500040',
    ]);
    const schemaRows = await dataSource.query<Array<{ currentSchema: string }>>(
      'SELECT current_schema() AS "currentSchema"',
    );
    expect(schemaRows[0]?.currentSchema).toBe(schemaName);

    const callable = await providerService.getCallableOptions();
    expect(callable).toEqual([
      expect.objectContaining({ id: providerId, isDefault: true }),
    ]);
    evidence.provider.callable = true;

    const secret = await dataSource
      .getRepository(AiProviderSecretVersionEntity)
      .findOneByOrFail({ providerId });
    const encryptedPayload = JSON.stringify(secret.secretPayload);
    expect(encryptedPayload).not.toContain(providerSecret);
    expect(encryptedPayload).toContain('ciphertext');
    evidence.provider.encryptedSecret = true;

    const physicalRows = await dataSource.query<
      Array<{ physicalTable: string | null }>
    >(
      'SELECT to_regclass(\'never_created_schema.never_created_orders\')::text AS "physicalTable"',
    );
    expect(physicalRows[0]?.physicalTable).toBeNull();

    const columns = await dataSource.query<Array<{ columnName: string }>>(
      [
        'SELECT column_name AS "columnName"',
        'FROM information_schema.columns',
        'WHERE table_schema = current_schema()',
        "  AND table_name = 'ai_generation_task'",
      ].join('\n'),
    );
    expect(columns.map((column) => column.columnName)).not.toEqual(
      expect.arrayContaining([
        'prompt',
        'prompt_text',
        'raw_prompt',
        'raw_response',
        'api_key',
      ]),
    );
  });

  it('generates, promotes and deterministically previews one safe asset end to end', async () => {
    const rawPrompt = '生成 M2 销售驾驶舱，仅使用已发布语义字段';
    const candidate = candidateBundle();
    transport.send.mockResolvedValueOnce(
      openAiResponse(JSON.stringify(candidate)),
    );

    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: rawPrompt,
        maxAttempts: 1,
      },
      actorId,
    );
    const task = await waitForStatus(dataSource, String(created.id), [
      AiGenerationTaskStatus.SUCCEEDED,
    ]);
    expect(task.candidateBundle).toEqual(candidate);
    expect(task.candidateFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);

    const request = transport.send.mock.calls[0]?.[0];
    expect(request).toBeDefined();
    expect(request.headers.authorization).toBe('Bearer ' + providerSecret);
    expect(request.target).toMatchObject({
      hostname: 'api.example.com',
      address: '8.8.8.8',
    });
    const requestBody = request.body.toString('utf8');
    expect(requestBody).toContain(rawPrompt.normalize('NFKC'));
    expect(requestBody).toContain('sales_amount');
    expect(requestBody).not.toContain('private_cost');
    expect(requestBody).not.toContain('physical_amount');
    expect(requestBody).not.toContain('never_created_orders');
    expect(requestBody).not.toContain(providerSecret);

    const taskView = await taskService.getTask(task.id, actorId);
    const taskJson = JSON.stringify(taskView);
    expect(taskJson).not.toContain(rawPrompt);
    expect(taskJson).not.toContain(providerSecret);

    const promoted = (await assetService.promoteGenerationTask(
      task.id,
      { assetName: 'M2 总门禁销售资产' },
      actorId,
    )) as {
      id: string;
      version: {
        id: string;
        bundle: { fingerprints: { bundle: string } };
      };
    };
    const descriptor = await previewService.describe(promoted.id, actorId);
    expect(descriptor).toMatchObject({
      mode: 'mock',
      publishable: false,
      asset: {
        source: 'secure_asset_current_version',
        assetId: promoted.id,
        assetVersionId: promoted.version.id,
      },
      diagnostics: {
        containsRealData: false,
        physicalDataReads: 0,
        stableSeed: true,
      },
    });
    expect(descriptor.document.trustedScript).toContain('window.SanqingqiBI');
    expect(descriptor.document.trustedScript).toContain(
      'runtime.query(queryId, payload)',
    );
    expect(JSON.stringify(descriptor)).not.toContain('never_created_orders');
    expect(JSON.stringify(descriptor)).not.toContain('physical_private_cost');

    const first = await previewService.query(
      promoted.id,
      'monthly_sales',
      {},
      actorId,
    );
    const second = await previewService.query(
      promoted.id,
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

    const usage = await dataSource
      .getRepository(AiProviderUsageLogEntity)
      .findOneOrFail({
        where: { providerId, operation: 'html_generate' },
        order: { id: 'DESC' },
      });
    expect(usage).toMatchObject({
      requestStatus: 'success',
      errorCode: null,
      promptTokens: 120,
      completionTokens: 80,
      totalTokens: 200,
    });
    expect(JSON.stringify(usage)).not.toContain(rawPrompt);
    expect(JSON.stringify(usage)).not.toContain(providerSecret);

    evidence.endToEnd = {
      taskId: task.id,
      assetId: promoted.id,
      assetVersionId: promoted.version.id,
      bundleFingerprint: promoted.version.bundle.fingerprints.bundle,
      mockRows: first.rowCount,
      deterministicMock: true,
      physicalDataReads: first.diagnostics.physicalDataReads,
      publishable: first.publishable,
    };
  });

  const generationOutputCases: GenerationOutputCase[] = [
    {
      name: '非 JSON 响应',
      expectedCode: 'AI_GENERATION_OUTPUT_NOT_JSON',
      marker: 'upstream-private-not-json',
      content: () => 'upstream-private-not-json',
    },
    {
      name: 'Markdown 代码围栏',
      expectedCode: 'AI_GENERATION_OUTPUT_NOT_JSON',
      marker: '\x60\x60\x60json',
      content: () =>
        '\x60\x60\x60json\n' +
        JSON.stringify(candidateBundle()) +
        '\n\x60\x60\x60',
    },
    {
      name: 'AI 原始 script 字段',
      expectedCode: 'AI_GENERATION_OUTPUT_CONTRACT_INVALID',
      marker: 'https://evil.invalid/raw-script',
      content: () =>
        JSON.stringify({
          ...candidateBundle(),
          script: 'fetch("https://evil.invalid/raw-script")',
        }),
    },
    {
      name: '物理表 source',
      expectedCode: 'AI_GENERATION_OUTPUT_CONTRACT_INVALID',
      marker: 'never_created_orders',
      content: () => {
        const candidate = candidateBundle();
        candidate.manifest.queryBindings[0].source = 'never_created_orders';
        return JSON.stringify(candidate);
      },
    },
    {
      name: '漂移的语义版本',
      expectedCode: 'AI_GENERATION_OUTPUT_CONTRACT_INVALID',
      marker: 'm2_gate_sales@v999',
      content: () => {
        const candidate = candidateBundle();
        candidate.manifest.semanticModelVersion = 'm2_gate_sales@v999';
        return JSON.stringify(candidate);
      },
    },
  ];

  it.each(generationOutputCases)(
    'rejects invalid generation output: $name',
    async ({ name, expectedCode, marker, content }) => {
      const assetCount = await dataSource
        .getRepository(AiHtmlAssetEntity)
        .count();
      transport.send.mockResolvedValueOnce(openAiResponse(content()));
      const created = await taskService.createTask(
        {
          semanticModelVersionId: publishedVersionId,
          providerId,
          prompt: 'M2 非法输出门禁：' + name,
          maxAttempts: 1,
        },
        actorId,
      );
      const failed = await waitForStatus(dataSource, String(created.id), [
        AiGenerationTaskStatus.FAILED,
      ]);
      expect(failed).toMatchObject({
        errorCode: expectedCode,
        errorCategory: 'output',
        errorRetryable: false,
        candidateBundle: null,
        candidateFingerprint: null,
        attemptCount: 1,
      });
      expect(transport.send).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(failed)).not.toContain(marker);
      expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(
        assetCount,
      );
      evidence.failures.push({
        name,
        stage: 'generation_output',
        errorCode: expectedCode,
        status: failed.status,
        candidatePersisted: false,
        assetCreated: false,
      });
    },
  );

  const securityCases: SecurityCase[] = [
    {
      name: 'HTML 事件属性',
      issueCode: 'HTML_EVENT_ATTRIBUTE_FORBIDDEN',
      mutate: (candidate) => {
        candidate.html = [
          '<main class="dashboard">',
          '  <section data-ai-block-id="summary" onclick="alert(1)">销售概览</section>',
          '  <section data-ai-block-id="trend">月度趋势</section>',
          '</main>',
        ].join('\n');
      },
    },
    {
      name: 'CSS 外部导入',
      issueCode: 'CSS_AT_RULE_FORBIDDEN',
      mutate: (candidate) => {
        candidate.styles = '@import "https://evil.invalid/theme.css";';
      },
    },
    {
      name: 'manifest 未批准库',
      issueCode: 'HTML_LIBRARY_NOT_APPROVED',
      mutate: (candidate) => {
        candidate.manifest.libraries = [{ name: 'd3', version: '7.9.0' }];
      },
    },
  ];

  it.each(securityCases)(
    'blocks contract-valid but unsafe asset: $name',
    async ({ name, issueCode, mutate }) => {
      const candidate = candidateBundle();
      mutate(candidate);
      transport.send.mockResolvedValueOnce(
        openAiResponse(JSON.stringify(candidate)),
      );
      const created = await taskService.createTask(
        {
          semanticModelVersionId: publishedVersionId,
          providerId,
          prompt: 'M2 安全晋级门禁：' + name,
          maxAttempts: 1,
        },
        actorId,
      );
      const succeeded = await waitForStatus(dataSource, String(created.id), [
        AiGenerationTaskStatus.SUCCEEDED,
      ]);
      expect(succeeded.candidateBundle).toEqual(candidate);

      const assetCount = await dataSource
        .getRepository(AiHtmlAssetEntity)
        .count();
      const issueCodes = await securityRejectionCodes(
        assetService.promoteGenerationTask(
          succeeded.id,
          { assetName: '不得创建的资产：' + name },
          actorId,
        ),
      );
      expect(issueCodes).toContain(issueCode);
      expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(
        assetCount,
      );
      evidence.failures.push({
        name,
        stage: 'security_promotion',
        errorCode: 'AI_HTML_ASSET_SECURITY_REJECTED',
        issueCode,
        status: 'promotion_rejected',
        candidatePersisted: true,
        assetCreated: false,
      });
    },
  );

  const providerFailureCases: ProviderFailureCase[] = [
    {
      name: 'HTTP 429',
      expectedCode: 'AI_PROVIDER_UPSTREAM_RATE_LIMITED',
      expectedCategory: 'capacity',
      expectedHttpStatus: 429,
      marker: 'upstream-private-rate-limit-body',
      arrange: (send) => {
        send.mockResolvedValueOnce({
          statusCode: 429,
          headers: { 'retry-after': '0' },
          body: Buffer.from('upstream-private-rate-limit-body', 'utf8'),
        });
      },
    },
    {
      name: 'HTTP 503',
      expectedCode: 'AI_PROVIDER_UPSTREAM_UNAVAILABLE',
      expectedCategory: 'upstream',
      expectedHttpStatus: 503,
      marker: 'upstream-private-503-body',
      arrange: (send) => {
        send.mockResolvedValueOnce({
          statusCode: 503,
          headers: {},
          body: Buffer.from('upstream-private-503-body', 'utf8'),
        });
      },
    },
    {
      name: '传输超时',
      expectedCode: 'AI_PROVIDER_TIMEOUT',
      expectedCategory: 'timeout',
      expectedHttpStatus: null,
      marker: 'transport-private-timeout',
      arrange: (send) => {
        send.mockRejectedValueOnce(
          new AiProviderClientError('AI_PROVIDER_TIMEOUT', 'timeout', true),
        );
      },
    },
    {
      name: 'Provider 非法 JSON',
      expectedCode: 'AI_PROVIDER_RESPONSE_INVALID',
      expectedCategory: 'protocol',
      expectedHttpStatus: 200,
      marker: 'upstream-private-invalid-json',
      arrange: (send) => {
        send.mockResolvedValueOnce({
          statusCode: 200,
          headers: {},
          body: Buffer.from('upstream-private-invalid-json', 'utf8'),
        });
      },
    },
  ];

  it.each(providerFailureCases)(
    'fails closed for provider fault: $name',
    async ({
      name,
      expectedCode,
      expectedCategory,
      expectedHttpStatus,
      marker,
      arrange,
    }) => {
      arrange(transport.send);
      const assetCount = await dataSource
        .getRepository(AiHtmlAssetEntity)
        .count();
      const created = await taskService.createTask(
        {
          semanticModelVersionId: publishedVersionId,
          providerId,
          prompt: 'M2 Provider 故障演练：' + name,
          maxAttempts: 1,
        },
        actorId,
      );
      const failed = await waitForStatus(dataSource, String(created.id), [
        AiGenerationTaskStatus.FAILED,
      ]);
      expect(failed).toMatchObject({
        errorCode: expectedCode,
        errorCategory: expectedCategory,
        candidateBundle: null,
        candidateFingerprint: null,
        attemptCount: 1,
      });
      expect(transport.send).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(failed)).not.toContain(marker);
      expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(
        assetCount,
      );

      const usage = await dataSource
        .getRepository(AiProviderUsageLogEntity)
        .findOneOrFail({
          where: { providerId, errorCode: expectedCode },
          order: { id: 'DESC' },
        });
      expect(usage).toMatchObject({
        requestStatus: 'error',
        httpStatus: expectedHttpStatus,
        errorCode: expectedCode,
      });
      expect(JSON.stringify(usage)).not.toContain(marker);
      expect(JSON.stringify(usage)).not.toContain(providerSecret);

      evidence.failures.push({
        name,
        stage: 'provider',
        errorCode: expectedCode,
        status: failed.status,
        candidatePersisted: false,
        assetCreated: false,
      });
    },
  );

  it('propagates cancellation through the provider client without a partial asset', async () => {
    transport.send.mockImplementationOnce(
      (request: AiProviderHttpRequest) =>
        new Promise<AiProviderHttpResponse>((_resolveResponse, reject) => {
          const rejectCancelled = () =>
            reject(
              new AiProviderClientError(
                'AI_PROVIDER_REQUEST_CANCELLED',
                'cancelled',
                false,
              ),
            );
          if (request.signal?.aborted) {
            rejectCancelled();
          } else {
            request.signal?.addEventListener('abort', rejectCancelled, {
              once: true,
            });
          }
        }),
    );
    const assetCount = await dataSource
      .getRepository(AiHtmlAssetEntity)
      .count();
    const created = await taskService.createTask(
      {
        semanticModelVersionId: publishedVersionId,
        providerId,
        prompt: 'M2 主动取消故障演练',
        maxAttempts: 3,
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
    expect(await dataSource.getRepository(AiHtmlAssetEntity).count()).toBe(
      assetCount,
    );

    const usage = await dataSource
      .getRepository(AiProviderUsageLogEntity)
      .findOneOrFail({
        where: {
          providerId,
          errorCode: 'AI_PROVIDER_REQUEST_CANCELLED',
        },
        order: { id: 'DESC' },
      });
    expect(usage.requestStatus).toBe('error');
    evidence.failures.push({
      name: '主动取消',
      stage: 'provider',
      errorCode: 'AI_PROVIDER_REQUEST_CANCELLED',
      status: cancelled.status,
      candidatePersisted: false,
      assetCreated: false,
    });
  });
});
