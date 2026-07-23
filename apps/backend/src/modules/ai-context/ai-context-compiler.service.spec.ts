import {
  stableFingerprint,
  validateAiSemanticContext,
} from '@sanqingqi/schemas';
import {
  AiContextCompilationError,
  AiContextCompilerService,
  compileAiSemanticContext,
} from './ai-context-compiler.service';
import type { SemanticModelSnapshot } from '../semantic-model/semantic-model.types';
import { SemanticModelVersionStatus } from '../semantic-model/semantic-model.types';
import { semanticModelContentFingerprint } from '../semantic-model/semantic-model.validator';

function publishedSnapshot(): SemanticModelSnapshot {
  const snapshot: SemanticModelSnapshot = {
    model: {
      id: 'model-9001',
      modelCode: 'sales_model',
      modelName: '销售经营模型',
      description:
        '连接 https://private.example/v1，password=do-not-send，负责人 13800138000',
      currentPublishedVersionId: 'version-42',
    },
    version: {
      id: 'version-42',
      versionNo: 42,
      status: SemanticModelVersionStatus.PUBLISHED,
      sourceVersionId: 'draft-41',
      definitionRevision: '7',
      contentFingerprint: null,
      validationSnapshot: [{ rawSql: 'SELECT * FROM physical_orders' }],
      createdBy: 'creator-user-100',
      updatedBy: 'updater-user-200',
      publishedBy: 'publisher-user-300',
      publishedAt: new Date('2026-07-15T10:00:00.000Z'),
    },
    tables: [
      {
        tableCode: 'orders',
        tableName: '订单',
        sourceId: 'source-credential-100',
        schemaName: 'private_schema',
        physicalTableName: 'physical_orders_secret',
        tableAlias: 'physical_orders_alias',
        description: 'SELECT amount FROM physical_orders_secret',
        sortNo: 2,
      },
      {
        tableCode: 'customers',
        tableName: '客户',
        sourceId: 'source-credential-100',
        schemaName: 'private_schema',
        physicalTableName: 'physical_customers_secret',
        tableAlias: 'physical_customers_alias',
        description: '客户业务维度',
        sortNo: 1,
      },
      {
        tableCode: 'credentials',
        tableName: 'password=database-secret',
        sourceId: 'source-credential-200',
        schemaName: 'vault_schema',
        physicalTableName: 'physical_credentials_secret',
        tableAlias: 'credential_alias',
        description: 'Bearer internal-token-value',
        sortNo: 3,
      },
    ],
    fields: [
      {
        tableCode: 'orders',
        fieldCode: 'revenue',
        fieldName: '销售收入',
        physicalFieldName: 'physical_revenue_secret',
        dataType: 'numeric(18,2)',
        semanticRole: 'measure',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: '#,##0.00',
        description: '确认收入',
        sortNo: 2,
      },
      {
        tableCode: 'customers',
        fieldCode: 'region',
        fieldName: '区域',
        physicalFieldName: 'physical_region_secret',
        dataType: 'varchar(64)',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: true,
        isPrimaryKey: false,
        isRlsCandidate: true,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: '经营区域',
        sortNo: 1,
      },
      {
        tableCode: 'orders',
        fieldCode: 'hidden_cost',
        fieldName: '内部成本',
        physicalFieldName: 'physical_cost_secret',
        dataType: 'decimal',
        semanticRole: 'measure',
        isVisible: false,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: null,
        description: null,
        sortNo: 3,
      },
      {
        tableCode: 'orders',
        fieldCode: 'api_secret',
        fieldName: '接口密钥',
        physicalFieldName: 'physical_api_secret',
        dataType: 'text',
        semanticRole: 'attribute',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: 'credential',
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 4,
      },
      {
        tableCode: 'credentials',
        fieldCode: 'access_token',
        fieldName: '访问令牌',
        physicalFieldName: 'physical_access_token',
        dataType: 'text',
        semanticRole: 'attribute',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: 'secret',
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 1,
      },
    ],
    relationships: [
      {
        relationshipCode: 'orders_customers',
        relationshipName: '订单客户',
        leftTableCode: 'orders',
        rightTableCode: 'customers',
        joinType: 'left',
        cardinality: 'many_to_one',
        joinConditions: [
          {
            leftFieldCode: 'api_secret',
            rightFieldCode: 'region',
            operator: 'eq',
          },
        ],
        description: '业务归属关系',
        sortNo: 2,
      },
      {
        relationshipCode: 'orders_credentials',
        relationshipName: '订单凭据',
        leftTableCode: 'orders',
        rightTableCode: 'credentials',
        joinType: 'inner',
        cardinality: 'many_to_one',
        joinConditions: [
          {
            leftFieldCode: 'api_secret',
            rightFieldCode: 'access_token',
            operator: 'eq',
          },
        ],
        description: null,
        sortNo: 1,
      },
    ],
    metrics: [
      {
        metricCode: 'revenue_metric',
        metricName: '销售收入',
        expression: 'SUM(private_schema.physical_orders_secret.amount)',
        fieldDependencies: ['revenue'],
        metricDependencies: [],
        displayFormat: '#,##0.00',
        description: '权威销售口径',
        isAuthoritative: true,
        sortNo: 2,
      },
      {
        metricCode: 'growth_metric',
        metricName: '收入增长',
        expression: 'revenue_metric / LAG(revenue_metric)',
        fieldDependencies: [],
        metricDependencies: ['revenue_metric'],
        displayFormat: '0.0%',
        description: '收入趋势',
        isAuthoritative: false,
        sortNo: 1,
      },
      {
        metricCode: 'cost_metric',
        metricName: '内部成本',
        expression: 'SUM(physical_cost_secret)',
        fieldDependencies: ['hidden_cost'],
        metricDependencies: [],
        displayFormat: null,
        description: null,
        isAuthoritative: true,
        sortNo: 3,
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
        sortNo: 4,
      },
    ],
  };
  return refreshFingerprint(snapshot);
}

function refreshFingerprint(
  snapshot: SemanticModelSnapshot,
): SemanticModelSnapshot {
  snapshot.version.contentFingerprint = semanticModelContentFingerprint({
    tables: snapshot.tables,
    fields: snapshot.fields,
    relationships: snapshot.relationships,
    metrics: snapshot.metrics,
  });
  return snapshot;
}

describe('compileAiSemanticContext', () => {
  it('emits only business-safe metadata and removes unsafe dependency closures', () => {
    const source = publishedSnapshot();
    const sourceBefore = structuredClone(source);

    const compiled = compileAiSemanticContext(source);

    expect(source).toEqual(sourceBefore);
    expect(validateAiSemanticContext(compiled.context)).toEqual({
      ok: true,
      value: compiled.context,
    });
    expect(compiled.context.entities.map((entity) => entity.code)).toEqual([
      'customers',
      'orders',
    ]);
    expect(
      compiled.context.entities.flatMap((entity) =>
        entity.fields.map((field) => field.code),
      ),
    ).toEqual(['region', 'revenue']);
    expect(
      compiled.context.relationships.map((relationship) => relationship.code),
    ).toEqual(['orders_customers']);
    expect(compiled.context.metrics.map((metric) => metric.code)).toEqual([
      'growth_metric',
      'revenue_metric',
    ]);
    expect(compiled.context.metrics[0].dependsOnMetrics).toEqual([
      'revenue_metric',
    ]);
    expect(compiled.context.model.description).toBeNull();
    expect(compiled.context.entities[1].description).toBeNull();
    expect(compiled.counts).toEqual({
      source: { entities: 3, fields: 5, relationships: 2, metrics: 4 },
      included: { entities: 2, fields: 2, relationships: 1, metrics: 2 },
      excluded: {
        entitiesWithoutSafeFields: 1,
        invisibleFields: 1,
        sensitiveFields: 2,
        relationships: 1,
        metrics: 2,
        unsafeTextValues: 2,
      },
    });
    expect(compiled.redactions).toEqual([
      { path: 'entities.orders.description', reason: 'unsafe_text' },
      { path: 'model.description', reason: 'unsafe_text' },
    ]);

    for (const forbidden of [
      'source-credential',
      'private_schema',
      'physical_',
      'SELECT',
      'publisher-user',
      'password=',
      'private.example',
      '13800138000',
      'api_secret',
      'access_token',
      'hidden_cost',
      'cost_metric',
      'expression',
      'joinConditions',
    ]) {
      expect(compiled.canonicalJson).not.toContain(forbidden);
    }
    expect(compiled.context.policy).toEqual({
      dataAccess: 'query_bindings_only',
      rowLevelSecurity: 'server_enforced',
      fieldSecurity: 'server_enforced',
      containsDataRows: false,
      containsSql: false,
      containsUserContext: false,
      containsConnectionDetails: false,
      containsSecrets: false,
    });
    expect(compiled.contextFingerprint).toBe(
      stableFingerprint(compiled.context),
    );
    expect(compiled.contextFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(compiled.byteLength).toBe(
      Buffer.byteLength(compiled.canonicalJson, 'utf8'),
    );
  });

  it('produces byte-identical context and fingerprint for reordered input', () => {
    const first = publishedSnapshot();
    const second = publishedSnapshot();
    second.tables.reverse();
    second.fields.reverse();
    second.relationships.reverse();
    second.relationships.forEach((relationship) =>
      relationship.joinConditions.reverse(),
    );
    second.metrics.reverse();
    second.metrics.forEach((metric) => {
      metric.fieldDependencies.reverse();
      metric.metricDependencies.reverse();
    });

    const firstResult = compileAiSemanticContext(first);
    const secondResult = compileAiSemanticContext(second);

    expect(secondResult.context).toEqual(firstResult.context);
    expect(secondResult.canonicalJson).toBe(firstResult.canonicalJson);
    expect(secondResult.contextFingerprint).toBe(
      firstResult.contextFingerprint,
    );
  });

  it('changes the fingerprint when safe business semantics change', () => {
    const first = publishedSnapshot();
    const second = publishedSnapshot();
    second.fields[0].fieldName = '确认销售收入';
    refreshFingerprint(second);

    expect(compileAiSemanticContext(second).contextFingerprint).not.toBe(
      compileAiSemanticContext(first).contextFingerprint,
    );
  });

  it('replaces unsafe required labels with stable business codes', () => {
    const source = publishedSnapshot();
    source.model.modelName = 'api_key=do-not-send';
    source.tables.find((table) => table.tableCode === 'orders')!.tableName =
      'https://private-table.example';
    source.fields.find((field) => field.fieldCode === 'revenue')!.fieldName =
      'Authorization: Bearer private-field-token';
    source.relationships.find(
      (relationship) => relationship.relationshipCode === 'orders_customers',
    )!.relationshipName = 'owner@example.com';
    source.metrics.find(
      (metric) => metric.metricCode === 'revenue_metric',
    )!.metricName = 'SELECT amount FROM orders';
    refreshFingerprint(source);

    const compiled = compileAiSemanticContext(source);

    expect(compiled.context.model.name).toBe('sales_model');
    expect(
      compiled.context.entities.find((entity) => entity.code === 'orders')
        ?.name,
    ).toBe('orders');
    expect(
      compiled.context.entities
        .flatMap((entity) => entity.fields)
        .find((field) => field.code === 'revenue')?.name,
    ).toBe('revenue');
    expect(compiled.context.relationships[0].name).toBe('orders_customers');
    expect(
      compiled.context.metrics.find(
        (metric) => metric.code === 'revenue_metric',
      )?.name,
    ).toBe('revenue_metric');
    expect(compiled.redactions).toEqual(
      expect.arrayContaining([
        { path: 'model.name', reason: 'unsafe_text' },
        { path: 'entities.orders.name', reason: 'unsafe_text' },
        { path: 'fields.revenue.name', reason: 'unsafe_text' },
        {
          path: 'relationships.orders_customers.name',
          reason: 'unsafe_text',
        },
        { path: 'metrics.revenue_metric.name', reason: 'unsafe_text' },
      ]),
    );
    for (const forbidden of [
      'do-not-send',
      'private-table.example',
      'private-field-token',
      'owner@example.com',
      'SELECT amount',
    ]) {
      expect(compiled.canonicalJson).not.toContain(forbidden);
    }
  });

  it('rejects count, byte, and invalid budgets with safe diagnostics', () => {
    const source = publishedSnapshot();

    for (const [budget, dimension] of [
      [{ maxEntities: 1 }, 'entities'],
      [{ maxFields: 1 }, 'fields'],
      [{ maxRelationships: 0 }, 'invalid'],
      [{ maxMetrics: 1 }, 'metrics'],
      [{ maxBytes: 1 }, 'bytes'],
    ] as const) {
      try {
        compileAiSemanticContext(source, budget);
        throw new Error(`expected budget rejection for ${dimension}`);
      } catch (error) {
        expect(error).toBeInstanceOf(AiContextCompilationError);
        const compilationError = error as AiContextCompilationError;
        if (dimension === 'invalid') {
          expect(compilationError.code).toBe('AI_CONTEXT_BUDGET_INVALID');
          expect(compilationError.details).toEqual({
            dimension: 'maxRelationships',
          });
        } else {
          expect(compilationError.code).toBe('AI_CONTEXT_BUDGET_EXCEEDED');
          expect(compilationError.details).toEqual(
            expect.objectContaining({ dimension }),
          );
        }
        expect(JSON.stringify(compilationError.details)).not.toContain(
          'database-secret',
        );
      }
    }
  });

  it('fails closed for drafts, missing fingerprints, and empty safe models', () => {
    const draft = publishedSnapshot();
    draft.version.status = SemanticModelVersionStatus.DRAFT;
    expect(() => compileAiSemanticContext(draft)).toThrow(
      expect.objectContaining({ code: 'AI_CONTEXT_SOURCE_NOT_PUBLISHED' }),
    );

    const missingFingerprint = publishedSnapshot();
    missingFingerprint.version.contentFingerprint = null;
    expect(() => compileAiSemanticContext(missingFingerprint)).toThrow(
      expect.objectContaining({
        code: 'AI_CONTEXT_SOURCE_FINGERPRINT_MISSING',
      }),
    );

    const mismatchedFingerprint = publishedSnapshot();
    mismatchedFingerprint.version.contentFingerprint = `sha256:${'f'.repeat(64)}`;
    expect(() => compileAiSemanticContext(mismatchedFingerprint)).toThrow(
      expect.objectContaining({
        code: 'AI_CONTEXT_SOURCE_FINGERPRINT_MISMATCH',
      }),
    );

    const empty = publishedSnapshot();
    empty.fields.forEach((field) => {
      field.isVisible = false;
    });
    refreshFingerprint(empty);
    expect(() => compileAiSemanticContext(empty)).toThrow(
      expect.objectContaining({ code: 'AI_CONTEXT_EMPTY_AFTER_POLICY' }),
    );
  });
});

describe('AiContextCompilerService', () => {
  it('reads only through the published semantic model boundary', async () => {
    const snapshot = publishedSnapshot();
    const reader = {
      getPublishedVersion: jest.fn(async () => snapshot),
      getCurrentPublishedVersion: jest.fn(async () => snapshot),
    };
    const service = new AiContextCompilerService(reader as never);

    const byVersion = await service.compilePublishedVersion('version-42');
    const byModel = await service.compileCurrentPublishedModel('model-9001');

    expect(reader.getPublishedVersion).toHaveBeenCalledWith('version-42');
    expect(reader.getCurrentPublishedVersion).toHaveBeenCalledWith(
      'model-9001',
    );
    expect(byModel.contextFingerprint).toBe(byVersion.contextFingerprint);
  });

  it('does not fall back when the published reader rejects a draft', async () => {
    const rejection = new Error('PUBLISHED_SEMANTIC_MODEL_VERSION_NOT_FOUND');
    const reader = {
      getPublishedVersion: jest.fn(async () => {
        throw rejection;
      }),
      getCurrentPublishedVersion: jest.fn(),
    };
    const service = new AiContextCompilerService(reader as never);

    await expect(service.compilePublishedVersion('draft-1')).rejects.toBe(
      rejection,
    );
    expect(reader.getCurrentPublishedVersion).not.toHaveBeenCalled();
  });
});
