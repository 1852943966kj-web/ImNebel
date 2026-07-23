import {
  AI_HTML_MOCK_DATA_ORIGIN,
  AI_HTML_MOCK_PREVIEW_MAX_ROWS,
  AI_HTML_MOCK_PREVIEW_MODE,
  AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION,
  stableFingerprint,
  type AiHtmlMockAssetReference,
  type AiHtmlMockPreviewField,
  type AiHtmlMockQueryFilter,
  type AiHtmlMockQueryRequest,
  type AiHtmlMockQueryResult,
  type AiHtmlMockScalar,
  type AiHtmlQueryBinding,
  type AiHtmlQueryFilter,
  type AiSemanticContextField,
  type AiSemanticContextV1,
} from '@sanqingqi/schemas';

export const AI_HTML_MOCK_DEFAULT_GENERATED_ROWS = 12;

type MockGeneratorInput = {
  asset: AiHtmlMockAssetReference;
  binding: AiHtmlQueryBinding;
  context: AiSemanticContextV1;
  contextFingerprint: string;
  request: AiHtmlMockQueryRequest;
};

type InternalMockRow = {
  output: Record<string, AiHtmlMockScalar>;
  source: Record<string, AiHtmlMockScalar>;
  index: number;
};

type NormalizedFilter = {
  field: string;
  operator: string;
  value?: unknown;
  source: 'default' | 'runtime';
};

export class AiHtmlMockGenerationError extends Error {
  constructor(
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = 'AiHtmlMockGenerationError';
  }
}

export function describeAiHtmlMockFields(
  binding: AiHtmlQueryBinding,
  context: AiSemanticContextV1,
): AiHtmlMockPreviewField[] {
  const contextFields = contextFieldMap(context);
  const dimensions = new Set(binding.dimensions);
  const fields: AiHtmlMockPreviewField[] = [];
  const outputKeys = new Set<string>();

  [...binding.fields, ...binding.dimensions].forEach((fieldCode) => {
    if (outputKeys.has(fieldCode)) return;
    const field = requireContextField(
      contextFields,
      fieldCode,
      binding.queryId,
    );
    outputKeys.add(fieldCode);
    fields.push({
      key: fieldCode,
      sourceField: fieldCode,
      label: field.name,
      dataType: field.dataType,
      role: dimensions.has(fieldCode) ? 'dimension' : 'field',
      aggregation: null,
      displayFormat: field.displayFormat,
    });
  });

  binding.measures.forEach((measure) => {
    const field = requireContextField(
      contextFields,
      measure.field,
      binding.queryId,
    );
    if (outputKeys.has(measure.alias)) {
      throw new AiHtmlMockGenerationError('AI_HTML_MOCK_PROJECTION_COLLISION', {
        queryId: binding.queryId,
        field: measure.alias,
      });
    }
    outputKeys.add(measure.alias);
    fields.push({
      key: measure.alias,
      sourceField: measure.field,
      label: field.name,
      dataType: 'number',
      role: 'measure',
      aggregation: measure.aggregation,
      displayFormat: field.displayFormat,
    });
  });

  if (fields.length === 0) {
    throw new AiHtmlMockGenerationError('AI_HTML_MOCK_PROJECTION_EMPTY', {
      queryId: binding.queryId,
    });
  }
  return fields;
}

export function aiHtmlMockGeneratedRowLimit(
  binding: AiHtmlQueryBinding,
): number {
  const hasGroupingField =
    binding.fields.length > 0 || binding.dimensions.length > 0;
  if (!hasGroupingField) return 1;
  return Math.min(
    binding.maxRows,
    AI_HTML_MOCK_DEFAULT_GENERATED_ROWS,
    AI_HTML_MOCK_PREVIEW_MAX_ROWS,
  );
}

export function aiHtmlMockAllowedFilterFields(
  binding: AiHtmlQueryBinding,
): Set<string> {
  return new Set([
    ...binding.fields,
    ...binding.dimensions,
    ...binding.measures.map((measure) => measure.field),
    ...binding.defaultFilters.map((filter) => filter.field),
    ...(binding.sort ?? []).map((sort) => sort.field),
  ]);
}

export function generateAiHtmlMockQuery(
  input: MockGeneratorInput,
): AiHtmlMockQueryResult {
  const { asset, binding, context, contextFingerprint, request } = input;
  const fields = describeAiHtmlMockFields(binding, context);
  const contextFields = contextFieldMap(context);
  const seedFingerprint = stableFingerprint({
    contract: AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION,
    assetVersionId: asset.assetVersionId,
    bundleFingerprint: asset.bundleFingerprint,
    contextFingerprint,
    queryId: binding.queryId,
  });
  const rowLimit = aiHtmlMockGeneratedRowLimit(binding);
  const warnings: string[] = [];
  const filters = normalizeFilters(
    binding.defaultFilters,
    request.filters ?? [],
    warnings,
  );
  const neededSourceFields = new Set([
    ...fields.map((field) => field.sourceField),
    ...filters.map((filter) => filter.field),
    ...(binding.sort ?? []).map((sort) => sort.field),
  ]);
  neededSourceFields.forEach((fieldCode) =>
    requireContextField(contextFields, fieldCode, binding.queryId),
  );

  let rows = Array.from({ length: rowLimit }, (_, index) =>
    generateRow({
      index,
      seedFingerprint,
      fields,
      neededSourceFields,
      contextFields,
    }),
  );
  const appliedFilters = filters.filter((filter) => {
    if (!isSupportedGeneratorOperator(filter.operator)) {
      warnings.push(
        `筛选 ${filter.field}:${filter.operator} 在模拟模式中未执行`,
      );
      return false;
    }
    rows = applyFilter(rows, filter);
    return true;
  });
  rows = applySort(rows, binding);

  const outputRows = rows.map((row) => row.output);
  const hasGroupingField = fields.some((field) => field.role !== 'measure');
  return {
    schemaVersion: AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION,
    mode: AI_HTML_MOCK_PREVIEW_MODE,
    publishable: false,
    asset,
    queryId: binding.queryId,
    seedFingerprint,
    maxRows: binding.maxRows,
    rowCount: outputRows.length,
    truncated: hasGroupingField && binding.maxRows > rowLimit,
    fields,
    rows: outputRows,
    diagnostics: {
      dataOrigin: AI_HTML_MOCK_DATA_ORIGIN,
      containsRealData: false,
      physicalDataReads: 0,
      stableSeed: true,
      appliedFilterCount: appliedFilters.length,
      warnings: warnings.slice(0, 50),
    },
  };
}

function generateRow(input: {
  index: number;
  seedFingerprint: string;
  fields: AiHtmlMockPreviewField[];
  neededSourceFields: Set<string>;
  contextFields: Map<string, AiSemanticContextField>;
}): InternalMockRow {
  const source: Record<string, AiHtmlMockScalar> = {};
  input.neededSourceFields.forEach((fieldCode) => {
    const field = input.contextFields.get(fieldCode);
    if (!field) return;
    source[fieldCode] = mockFieldValue(
      field,
      input.index,
      input.seedFingerprint,
    );
  });

  const output: Record<string, AiHtmlMockScalar> = {};
  input.fields.forEach((field) => {
    if (field.role !== 'measure') {
      output[field.key] = source[field.sourceField] ?? null;
      return;
    }
    const value = mockMeasureValue(field, input.index, input.seedFingerprint);
    output[field.key] = value;
    source[field.sourceField] = value;
  });
  return { output, source, index: input.index };
}

function mockFieldValue(
  field: AiSemanticContextField,
  index: number,
  seedFingerprint: string,
): AiHtmlMockScalar {
  const random = stableUnit(seedFingerprint, `${field.code}:${index}`);
  switch (field.dataType) {
    case 'number':
      return Math.round((index + 1) * 10 + random * 7);
    case 'temporal':
      return mockDate(index);
    case 'boolean':
      return (index + Math.floor(random * 10)) % 2 === 0;
    case 'json':
      return `{"mockIndex":${index + 1}}`;
    case 'binary':
      return `mock-binary-${String(index + 1).padStart(2, '0')}`;
    case 'unknown':
      return `模拟值 ${String(index + 1).padStart(2, '0')}`;
    case 'string':
    default:
      return `${field.name}示例 ${String(index + 1).padStart(2, '0')}`;
  }
}

function mockMeasureValue(
  field: AiHtmlMockPreviewField,
  index: number,
  seedFingerprint: string,
): number {
  const random = stableUnit(seedFingerprint, `${field.key}:${index}:measure`);
  if (field.aggregation === 'COUNT') {
    return 20 + index * 3 + Math.floor(random * 8);
  }
  if (field.aggregation === 'COUNT_DISTINCT') {
    return 8 + index * 2 + Math.floor(random * 5);
  }
  const base = 10_000 + stableInteger(seedFingerprint, field.key, 0, 8_000);
  const trend =
    index * (420 + stableInteger(seedFingerprint, field.sourceField, 0, 180));
  const wave = Math.round((random - 0.5) * 1_600);
  const value = Math.max(0, base + trend + wave);
  if (field.aggregation === 'AVG') return Math.round((value / 100) * 100) / 100;
  return Math.round(value);
}

function mockDate(index: number): string {
  const year = 2025 + Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

function normalizeFilters(
  defaults: AiHtmlQueryFilter[],
  runtime: AiHtmlMockQueryFilter[],
  warnings: string[],
): NormalizedFilter[] {
  const filters: NormalizedFilter[] = [];
  defaults.forEach((filter) => {
    if (!filter.field || !filter.operator) return;
    if (
      filter.operator === 'current_year' ||
      filter.operator === 'current_month'
    ) {
      filters.push({
        field: filter.field,
        operator: filter.operator,
        source: 'default',
      });
      return;
    }
    if (!isSupportedGeneratorOperator(filter.operator)) {
      warnings.push(
        `默认筛选 ${filter.field}:${filter.operator} 在模拟模式中未执行`,
      );
      return;
    }
    filters.push({ ...filter, source: 'default' });
  });
  runtime.forEach((filter) => filters.push({ ...filter, source: 'runtime' }));
  return filters;
}

function applyFilter(
  rows: InternalMockRow[],
  filter: NormalizedFilter,
): InternalMockRow[] {
  if (filter.operator === 'current_year') {
    const years = rows
      .map((row) => String(row.source[filter.field] ?? '').slice(0, 4))
      .filter((value) => /^\d{4}$/.test(value));
    const latest = years.sort().at(-1);
    return latest
      ? rows.filter(
          (row) =>
            String(row.source[filter.field] ?? '').slice(0, 4) === latest,
        )
      : rows;
  }
  if (filter.operator === 'current_month') {
    const months = rows
      .map((row) => String(row.source[filter.field] ?? '').slice(0, 7))
      .filter((value) => /^\d{4}-\d{2}$/.test(value));
    const latest = months.sort().at(-1);
    return latest
      ? rows.filter(
          (row) =>
            String(row.source[filter.field] ?? '').slice(0, 7) === latest,
        )
      : rows;
  }
  return rows.filter((row) =>
    matchesFilter(row.source[filter.field] ?? null, filter),
  );
}

function matchesFilter(
  actual: AiHtmlMockScalar,
  filter: NormalizedFilter,
): boolean {
  switch (filter.operator) {
    case 'eq':
      return compareScalar(actual, filter.value) === 0;
    case 'neq':
      return compareScalar(actual, filter.value) !== 0;
    case 'in':
      return Array.isArray(filter.value)
        ? filter.value.some((value) => compareScalar(actual, value) === 0)
        : false;
    case 'not_in':
      return Array.isArray(filter.value)
        ? filter.value.every((value) => compareScalar(actual, value) !== 0)
        : false;
    case 'contains':
      return scalarText(actual).includes(scalarText(filter.value));
    case 'starts_with':
      return scalarText(actual).startsWith(scalarText(filter.value));
    case 'gt':
      return compareScalar(actual, filter.value) > 0;
    case 'gte':
      return compareScalar(actual, filter.value) >= 0;
    case 'lt':
      return compareScalar(actual, filter.value) < 0;
    case 'lte':
      return compareScalar(actual, filter.value) <= 0;
    case 'between':
      return (
        Array.isArray(filter.value) &&
        compareScalar(actual, filter.value[0]) >= 0 &&
        compareScalar(actual, filter.value[1]) <= 0
      );
    case 'is_null':
      return actual === null;
    case 'not_null':
      return actual !== null;
    default:
      return true;
  }
}

function applySort(
  rows: InternalMockRow[],
  binding: AiHtmlQueryBinding,
): InternalMockRow[] {
  const sort = binding.sort ?? [];
  if (sort.length === 0) return rows;
  return [...rows].sort((left, right) => {
    for (const order of sort) {
      const comparison = compareScalar(
        left.source[order.field] ?? null,
        right.source[order.field] ?? null,
      );
      if (comparison !== 0)
        return order.direction === 'desc' ? -comparison : comparison;
    }
    return left.index - right.index;
  });
}

function compareScalar(left: unknown, right: unknown): number {
  if (left === right) return 0;
  if (left === null || left === undefined) return -1;
  if (right === null || right === undefined) return 1;
  if (typeof left === 'number' && typeof right === 'number')
    return left - right;
  if (typeof left === 'boolean' && typeof right === 'boolean') {
    return Number(left) - Number(right);
  }
  return scalarText(left).localeCompare(scalarText(right), 'zh-CN');
}

function scalarText(value: unknown): string {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return String(value);
  }
  return '';
}

function isSupportedGeneratorOperator(operator: string): boolean {
  return new Set([
    'eq',
    'neq',
    'in',
    'not_in',
    'contains',
    'starts_with',
    'gt',
    'gte',
    'lt',
    'lte',
    'between',
    'is_null',
    'not_null',
    'current_year',
    'current_month',
  ]).has(operator);
}

function contextFieldMap(
  context: AiSemanticContextV1,
): Map<string, AiSemanticContextField> {
  return new Map(
    context.entities.flatMap((entity) =>
      entity.fields.map((field) => [field.code, field] as const),
    ),
  );
}

function requireContextField(
  fields: Map<string, AiSemanticContextField>,
  fieldCode: string,
  queryId: string,
): AiSemanticContextField {
  const field = fields.get(fieldCode);
  if (!field) {
    throw new AiHtmlMockGenerationError('AI_HTML_MOCK_FIELD_NOT_IN_CONTEXT', {
      queryId,
      field: fieldCode,
    });
  }
  return field;
}

function stableUnit(seedFingerprint: string, token: string): number {
  const fingerprint = stableFingerprint(`${seedFingerprint}:${token}`);
  return Number.parseInt(fingerprint.slice(7, 15), 16) / 0xffffffff;
}

function stableInteger(
  seedFingerprint: string,
  token: string,
  min: number,
  max: number,
): number {
  return min + Math.floor(stableUnit(seedFingerprint, token) * (max - min + 1));
}
