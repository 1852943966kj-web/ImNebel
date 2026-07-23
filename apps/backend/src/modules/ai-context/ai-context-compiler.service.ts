import { Injectable } from '@nestjs/common';
import {
  AI_SEMANTIC_CONTEXT_COMPILER_VERSION,
  AI_SEMANTIC_CONTEXT_SCHEMA_VERSION,
  aiSemanticContextTextIsSafe,
  stableFingerprint,
  stableStringify,
  validateAiSemanticContext,
  type AiSemanticContextAggregation,
  type AiSemanticContextDataType,
  type AiSemanticContextEntity,
  type AiSemanticContextMetric,
  type AiSemanticContextRelationship,
  type AiSemanticContextV1,
} from '@sanqingqi/schemas';
import { PublishedSemanticModelReaderService } from '../semantic-model/published-semantic-model-reader.service';
import type {
  SemanticModelFieldDefinition,
  SemanticModelMetricDefinition,
  SemanticModelSnapshot,
} from '../semantic-model/semantic-model.types';
import { SemanticModelVersionStatus } from '../semantic-model/semantic-model.types';
import { semanticModelContentFingerprint } from '../semantic-model/semantic-model.validator';

export type AiContextBudget = {
  maxBytes: number;
  maxEntities: number;
  maxFields: number;
  maxRelationships: number;
  maxMetrics: number;
};

export const DEFAULT_AI_CONTEXT_BUDGET: Readonly<AiContextBudget> =
  Object.freeze({
    maxBytes: 256 * 1024,
    maxEntities: 128,
    maxFields: 2_000,
    maxRelationships: 512,
    maxMetrics: 512,
  });

export type AiContextRedaction = {
  path: string;
  reason: 'unsafe_text';
};

export type AiContextCompilationResult = {
  source: {
    semanticModelId: string;
    semanticModelVersionId: string;
    semanticModelVersionNo: number;
    semanticContentFingerprint: string;
  };
  context: AiSemanticContextV1;
  canonicalJson: string;
  contextFingerprint: string;
  byteLength: number;
  budget: AiContextBudget;
  counts: {
    source: {
      entities: number;
      fields: number;
      relationships: number;
      metrics: number;
    };
    included: {
      entities: number;
      fields: number;
      relationships: number;
      metrics: number;
    };
    excluded: {
      entitiesWithoutSafeFields: number;
      invisibleFields: number;
      sensitiveFields: number;
      relationships: number;
      metrics: number;
      unsafeTextValues: number;
    };
  };
  redactions: AiContextRedaction[];
};

export type AiContextCompilationErrorCode =
  | 'AI_CONTEXT_BUDGET_INVALID'
  | 'AI_CONTEXT_SOURCE_NOT_PUBLISHED'
  | 'AI_CONTEXT_SOURCE_FINGERPRINT_MISSING'
  | 'AI_CONTEXT_SOURCE_FINGERPRINT_MISMATCH'
  | 'AI_CONTEXT_EMPTY_AFTER_POLICY'
  | 'AI_CONTEXT_CONTRACT_INVALID'
  | 'AI_CONTEXT_BUDGET_EXCEEDED';

export class AiContextCompilationError extends Error {
  readonly name = 'AiContextCompilationError';

  constructor(
    readonly code: AiContextCompilationErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

@Injectable()
export class AiContextCompilerService {
  constructor(
    private readonly publishedReader: PublishedSemanticModelReaderService,
  ) {}

  async compilePublishedVersion(
    semanticModelVersionId: string,
  ): Promise<AiContextCompilationResult> {
    const snapshot = await this.publishedReader.getPublishedVersion(
      semanticModelVersionId,
    );
    return compileAiSemanticContext(snapshot);
  }

  async compileCurrentPublishedModel(
    semanticModelId: string,
  ): Promise<AiContextCompilationResult> {
    const snapshot =
      await this.publishedReader.getCurrentPublishedVersion(semanticModelId);
    return compileAiSemanticContext(snapshot);
  }
}

export function compileAiSemanticContext(
  snapshot: SemanticModelSnapshot,
  budgetInput: Partial<AiContextBudget> = {},
): AiContextCompilationResult {
  assertPublishedSource(snapshot);
  const budget = normalizeBudget(budgetInput);
  const redactions: AiContextRedaction[] = [];

  const safeFields = snapshot.fields.filter(
    (field) => field.isVisible && field.sensitiveTag === null,
  );
  const safeFieldCodes = new Set(safeFields.map((field) => field.fieldCode));
  const fieldsByTable = groupFieldsByTable(safeFields);

  const entities: AiSemanticContextEntity[] = sortByCode(
    snapshot.tables,
    (table) => table.tableCode,
  ).flatMap((table) => {
    const fields = sortByCode(
      fieldsByTable.get(table.tableCode) ?? [],
      (field) => field.fieldCode,
    ).map((field) => ({
      code: field.fieldCode,
      name: requiredSafeText(
        field.fieldName,
        field.fieldCode,
        `fields.${field.fieldCode}.name`,
        redactions,
      ),
      description: optionalSafeText(
        field.description,
        `fields.${field.fieldCode}.description`,
        redactions,
      ),
      dataType: normalizeDataType(field.dataType),
      role: field.semanticRole,
      nullable: field.isNullable,
      defaultAggregation: normalizeAggregation(field.defaultAggregation),
      displayFormat: optionalSafeText(
        field.displayFormat,
        `fields.${field.fieldCode}.displayFormat`,
        redactions,
      ),
    }));
    if (!fields.length) return [];
    return [
      {
        code: table.tableCode,
        name: requiredSafeText(
          table.tableName,
          table.tableCode,
          `entities.${table.tableCode}.name`,
          redactions,
        ),
        description: optionalSafeText(
          table.description,
          `entities.${table.tableCode}.description`,
          redactions,
        ),
        fields,
      },
    ];
  });

  if (!entities.length) {
    throw new AiContextCompilationError('AI_CONTEXT_EMPTY_AFTER_POLICY', {
      sourceEntityCount: snapshot.tables.length,
      sourceFieldCount: snapshot.fields.length,
    });
  }

  const includedEntityCodes = new Set(entities.map((entity) => entity.code));
  const relationships: AiSemanticContextRelationship[] = sortByCode(
    snapshot.relationships.filter(
      (relationship) =>
        includedEntityCodes.has(relationship.leftTableCode) &&
        includedEntityCodes.has(relationship.rightTableCode),
    ),
    (relationship) => relationship.relationshipCode,
  ).map((relationship) => ({
    code: relationship.relationshipCode,
    name: requiredSafeText(
      relationship.relationshipName,
      relationship.relationshipCode,
      `relationships.${relationship.relationshipCode}.name`,
      redactions,
    ),
    description: optionalSafeText(
      relationship.description,
      `relationships.${relationship.relationshipCode}.description`,
      redactions,
    ),
    leftEntity: relationship.leftTableCode,
    rightEntity: relationship.rightTableCode,
    joinType: relationship.joinType,
    cardinality: relationship.cardinality,
  }));

  const includedMetrics = filterSafeMetrics(snapshot.metrics, safeFieldCodes);
  const metrics: AiSemanticContextMetric[] = sortByCode(
    includedMetrics,
    (metric) => metric.metricCode,
  ).map((metric) => ({
    code: metric.metricCode,
    name: requiredSafeText(
      metric.metricName,
      metric.metricCode,
      `metrics.${metric.metricCode}.name`,
      redactions,
    ),
    description: optionalSafeText(
      metric.description,
      `metrics.${metric.metricCode}.description`,
      redactions,
    ),
    displayFormat: optionalSafeText(
      metric.displayFormat,
      `metrics.${metric.metricCode}.displayFormat`,
      redactions,
    ),
    authoritative: metric.isAuthoritative,
    dependsOnMetrics: [...metric.metricDependencies].sort(compareCode),
  }));

  const context: AiSemanticContextV1 = {
    schemaVersion: AI_SEMANTIC_CONTEXT_SCHEMA_VERSION,
    compilerVersion: AI_SEMANTIC_CONTEXT_COMPILER_VERSION,
    model: {
      code: snapshot.model.modelCode,
      name: requiredSafeText(
        snapshot.model.modelName,
        snapshot.model.modelCode,
        'model.name',
        redactions,
      ),
      description: optionalSafeText(
        snapshot.model.description,
        'model.description',
        redactions,
      ),
      versionNo: snapshot.version.versionNo,
      sourceFingerprint: snapshot.version.contentFingerprint!,
    },
    entities,
    relationships,
    metrics,
    policy: {
      dataAccess: 'query_bindings_only',
      rowLevelSecurity: 'server_enforced',
      fieldSecurity: 'server_enforced',
      containsDataRows: false,
      containsSql: false,
      containsUserContext: false,
      containsConnectionDetails: false,
      containsSecrets: false,
    },
  };

  const validation = validateAiSemanticContext(context);
  if (!validation.ok) {
    throw new AiContextCompilationError('AI_CONTEXT_CONTRACT_INVALID', {
      issues: validation.issues.map(({ path, code }) => ({ path, code })),
    });
  }

  const includedFieldCount = entities.reduce(
    (total, entity) => total + entity.fields.length,
    0,
  );
  assertWithinBudget('entities', entities.length, budget.maxEntities);
  assertWithinBudget('fields', includedFieldCount, budget.maxFields);
  assertWithinBudget(
    'relationships',
    relationships.length,
    budget.maxRelationships,
  );
  assertWithinBudget('metrics', metrics.length, budget.maxMetrics);

  const canonicalJson = stableStringify(context);
  const byteLength = Buffer.byteLength(canonicalJson, 'utf8');
  assertWithinBudget('bytes', byteLength, budget.maxBytes);

  redactions.sort((left, right) =>
    compareCode(`${left.path}:${left.reason}`, `${right.path}:${right.reason}`),
  );
  const invisibleFields = snapshot.fields.filter(
    (field) => !field.isVisible,
  ).length;
  const sensitiveFields = snapshot.fields.filter(
    (field) => field.isVisible && field.sensitiveTag !== null,
  ).length;

  return {
    source: {
      semanticModelId: snapshot.model.id,
      semanticModelVersionId: snapshot.version.id,
      semanticModelVersionNo: snapshot.version.versionNo,
      semanticContentFingerprint: snapshot.version.contentFingerprint!,
    },
    context,
    canonicalJson,
    contextFingerprint: stableFingerprint(context),
    byteLength,
    budget: { ...budget },
    counts: {
      source: {
        entities: snapshot.tables.length,
        fields: snapshot.fields.length,
        relationships: snapshot.relationships.length,
        metrics: snapshot.metrics.length,
      },
      included: {
        entities: entities.length,
        fields: includedFieldCount,
        relationships: relationships.length,
        metrics: metrics.length,
      },
      excluded: {
        entitiesWithoutSafeFields: snapshot.tables.length - entities.length,
        invisibleFields,
        sensitiveFields,
        relationships: snapshot.relationships.length - relationships.length,
        metrics: snapshot.metrics.length - metrics.length,
        unsafeTextValues: redactions.length,
      },
    },
    redactions,
  };
}

function assertPublishedSource(snapshot: SemanticModelSnapshot): void {
  if (snapshot.version.status !== SemanticModelVersionStatus.PUBLISHED) {
    throw new AiContextCompilationError('AI_CONTEXT_SOURCE_NOT_PUBLISHED', {
      semanticModelVersionId: snapshot.version.id,
    });
  }
  if (
    typeof snapshot.version.contentFingerprint !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/.test(snapshot.version.contentFingerprint)
  ) {
    throw new AiContextCompilationError(
      'AI_CONTEXT_SOURCE_FINGERPRINT_MISSING',
      { semanticModelVersionId: snapshot.version.id },
    );
  }
  const actualFingerprint = semanticModelContentFingerprint({
    tables: snapshot.tables,
    fields: snapshot.fields,
    relationships: snapshot.relationships,
    metrics: snapshot.metrics,
  });
  if (actualFingerprint !== snapshot.version.contentFingerprint) {
    throw new AiContextCompilationError(
      'AI_CONTEXT_SOURCE_FINGERPRINT_MISMATCH',
      {
        semanticModelVersionId: snapshot.version.id,
        expectedFingerprint: snapshot.version.contentFingerprint,
        actualFingerprint,
      },
    );
  }
}

function normalizeBudget(input: Partial<AiContextBudget>): AiContextBudget {
  const budget = { ...DEFAULT_AI_CONTEXT_BUDGET, ...input };
  for (const [dimension, value] of Object.entries(budget)) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new AiContextCompilationError('AI_CONTEXT_BUDGET_INVALID', {
        dimension,
      });
    }
  }
  return budget;
}

function assertWithinBudget(
  dimension: string,
  actual: number,
  limit: number,
): void {
  if (actual > limit) {
    throw new AiContextCompilationError('AI_CONTEXT_BUDGET_EXCEEDED', {
      dimension,
      actual,
      limit,
    });
  }
}

function filterSafeMetrics(
  metrics: SemanticModelMetricDefinition[],
  safeFieldCodes: Set<string>,
): SemanticModelMetricDefinition[] {
  const included = new Map(
    metrics
      .filter((metric) =>
        metric.fieldDependencies.every((code) => safeFieldCodes.has(code)),
      )
      .map((metric) => [metric.metricCode, metric]),
  );

  let changed = true;
  while (changed) {
    changed = false;
    for (const metric of included.values()) {
      if (
        metric.metricDependencies.some(
          (dependency) => !included.has(dependency),
        )
      ) {
        included.delete(metric.metricCode);
        changed = true;
      }
    }
  }
  return [...included.values()];
}

function groupFieldsByTable(
  fields: SemanticModelFieldDefinition[],
): Map<string, SemanticModelFieldDefinition[]> {
  const result = new Map<string, SemanticModelFieldDefinition[]>();
  for (const field of fields) {
    const tableFields = result.get(field.tableCode) ?? [];
    tableFields.push(field);
    result.set(field.tableCode, tableFields);
  }
  return result;
}

function requiredSafeText(
  value: string,
  fallback: string,
  path: string,
  redactions: AiContextRedaction[],
): string {
  const normalized = normalizeText(value);
  if (normalized && aiSemanticContextTextIsSafe(normalized)) return normalized;
  redactions.push({ path, reason: 'unsafe_text' });
  return fallback;
}

function optionalSafeText(
  value: string | null,
  path: string,
  redactions: AiContextRedaction[],
): string | null {
  if (value === null) return null;
  const normalized = normalizeText(value);
  if (!normalized) return null;
  if (aiSemanticContextTextIsSafe(normalized)) return normalized;
  redactions.push({ path, reason: 'unsafe_text' });
  return null;
}

function normalizeText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

function normalizeAggregation(
  value: string | null,
): AiSemanticContextAggregation | null {
  if (!value) return null;
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (
    ['SUM', 'AVG', 'COUNT', 'COUNT_DISTINCT', 'MAX', 'MIN'].includes(normalized)
  ) {
    return normalized as AiSemanticContextAggregation;
  }
  return null;
}

function normalizeDataType(value: string): AiSemanticContextDataType {
  const type = value
    .trim()
    .toLowerCase()
    .replace(/\(.+\)$/, '');
  if (
    [
      'smallint',
      'int',
      'integer',
      'bigint',
      'decimal',
      'numeric',
      'real',
      'float',
      'double',
      'money',
    ].includes(type)
  ) {
    return 'number';
  }
  if (
    ['char', 'varchar', 'nvarchar', 'text', 'string', 'uuid'].includes(type)
  ) {
    return 'string';
  }
  if (['date', 'timestamp', 'timestamptz', 'datetime', 'time'].includes(type)) {
    return 'temporal';
  }
  if (['bool', 'boolean'].includes(type)) return 'boolean';
  if (['json', 'jsonb', 'object', 'array'].includes(type)) return 'json';
  if (['bytea', 'binary', 'varbinary', 'blob'].includes(type)) return 'binary';
  return 'unknown';
}

function sortByCode<T>(values: T[], codeOf: (value: T) => string): T[] {
  return [...values].sort((left, right) =>
    compareCode(codeOf(left), codeOf(right)),
  );
}

function compareCode(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
