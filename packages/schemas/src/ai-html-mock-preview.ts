import type {
  AiHtmlAggregation,
  AiHtmlBlockKind,
  AiHtmlContractIssue,
  AiHtmlRefreshPolicy,
  AiHtmlValidationResult,
  AiHtmlViewport,
} from "./ai-html-runtime.js";
import type { AiSemanticContextDataType } from "./ai-semantic-context.js";

export const AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION = 1 as const;
export const AI_HTML_MOCK_PREVIEW_MODE = "mock" as const;
export const AI_HTML_MOCK_ASSET_SOURCE =
  "secure_asset_current_version" as const;
export const AI_HTML_MOCK_DATA_ORIGIN =
  "synthetic_from_semantic_metadata" as const;
export const AI_HTML_MOCK_PREVIEW_MAX_ROWS = 200;
export const AI_HTML_MOCK_PREVIEW_MAX_FILTERS = 32;

export const AI_HTML_MOCK_FILTER_OPERATORS = [
  "eq",
  "neq",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "gt",
  "gte",
  "lt",
  "lte",
  "between",
  "is_null",
  "not_null",
] as const;

export type AiHtmlMockFilterOperator =
  (typeof AI_HTML_MOCK_FILTER_OPERATORS)[number];
export type AiHtmlMockScalar = string | number | boolean | null;
export type AiHtmlMockPreviewFieldRole = "field" | "dimension" | "measure";

export type AiHtmlMockAssetReference = {
  source: typeof AI_HTML_MOCK_ASSET_SOURCE;
  assetId: string;
  assetName: string;
  assetStatus: "editable";
  assetVersionId: string;
  assetVersionNo: number;
  semanticModelVersionId: string;
  artifactVersion: string;
  bundleFingerprint: string;
};

export type AiHtmlMockPreviewField = {
  key: string;
  sourceField: string;
  label: string;
  dataType: AiSemanticContextDataType;
  role: AiHtmlMockPreviewFieldRole;
  aggregation: AiHtmlAggregation | null;
  displayFormat: string | null;
};

export type AiHtmlMockPreviewBlock = {
  blockId: string;
  label: string;
  kind: AiHtmlBlockKind;
  queryIds: string[];
};

export type AiHtmlMockPreviewQuery = {
  queryId: string;
  blockIds: string[];
  maxRows: number;
  generatedRowLimit: number;
  fields: AiHtmlMockPreviewField[];
};

export type AiHtmlMockPreviewDiagnostics = {
  dataOrigin: typeof AI_HTML_MOCK_DATA_ORIGIN;
  containsRealData: false;
  physicalDataReads: 0;
  stableSeed: true;
  warnings: string[];
};

export type AiHtmlMockQueryDiagnostics = AiHtmlMockPreviewDiagnostics & {
  appliedFilterCount: number;
};

export type AiHtmlMockPreviewDescriptor = {
  schemaVersion: typeof AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION;
  mode: typeof AI_HTML_MOCK_PREVIEW_MODE;
  publishable: false;
  asset: AiHtmlMockAssetReference;
  dashboard: {
    dashboardId: string;
    viewport: AiHtmlViewport;
    refreshPolicy: AiHtmlRefreshPolicy;
  };
  document: {
    html: string;
    styles: string;
    trustedScript: string;
  };
  blocks: AiHtmlMockPreviewBlock[];
  queries: AiHtmlMockPreviewQuery[];
  diagnostics: AiHtmlMockPreviewDiagnostics;
};

export type AiHtmlMockQueryFilter = {
  field: string;
  operator: AiHtmlMockFilterOperator;
  value?: AiHtmlMockScalar | AiHtmlMockScalar[];
};

export type AiHtmlMockQueryRequest = {
  filters?: AiHtmlMockQueryFilter[];
};

export type AiHtmlMockQueryResult = {
  schemaVersion: typeof AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION;
  mode: typeof AI_HTML_MOCK_PREVIEW_MODE;
  publishable: false;
  asset: AiHtmlMockAssetReference;
  queryId: string;
  seedFingerprint: string;
  maxRows: number;
  rowCount: number;
  truncated: boolean;
  fields: AiHtmlMockPreviewField[];
  rows: Array<Record<string, AiHtmlMockScalar>>;
  diagnostics: AiHtmlMockQueryDiagnostics;
};

const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const POSITIVE_ID_PATTERN = /^[1-9][0-9]*$/;
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const MAX_QUERY_ROWS = 5000;
const MAX_WARNINGS = 50;
const MAX_DOCUMENT_BYTES = {
  html: 2 * 1024 * 1024,
  styles: 1024 * 1024,
  trustedScript: 1024 * 1024,
} as const;
const ROOT_KEYS = new Set([
  "schemaVersion",
  "mode",
  "publishable",
  "asset",
  "dashboard",
  "document",
  "blocks",
  "queries",
  "diagnostics",
]);
const RESULT_KEYS = new Set([
  "schemaVersion",
  "mode",
  "publishable",
  "asset",
  "queryId",
  "seedFingerprint",
  "maxRows",
  "rowCount",
  "truncated",
  "fields",
  "rows",
  "diagnostics",
]);
const ASSET_KEYS = new Set([
  "source",
  "assetId",
  "assetName",
  "assetStatus",
  "assetVersionId",
  "assetVersionNo",
  "semanticModelVersionId",
  "artifactVersion",
  "bundleFingerprint",
]);
const DASHBOARD_KEYS = new Set(["dashboardId", "viewport", "refreshPolicy"]);
const VIEWPORT_KEYS = new Set(["width", "height", "responsive", "breakpoints"]);
const REFRESH_KEYS = new Set(["mode", "intervalSeconds"]);
const DOCUMENT_KEYS = new Set(["html", "styles", "trustedScript"]);
const BLOCK_KEYS = new Set(["blockId", "label", "kind", "queryIds"]);
const QUERY_KEYS = new Set([
  "queryId",
  "blockIds",
  "maxRows",
  "generatedRowLimit",
  "fields",
]);
const FIELD_KEYS = new Set([
  "key",
  "sourceField",
  "label",
  "dataType",
  "role",
  "aggregation",
  "displayFormat",
]);
const DIAGNOSTIC_KEYS = new Set([
  "dataOrigin",
  "containsRealData",
  "physicalDataReads",
  "stableSeed",
  "warnings",
]);
const QUERY_DIAGNOSTIC_KEYS = new Set([
  ...DIAGNOSTIC_KEYS,
  "appliedFilterCount",
]);
const REQUEST_KEYS = new Set(["filters"]);
const FILTER_KEYS = new Set(["field", "operator", "value"]);
const BLOCK_KINDS = new Set<AiHtmlBlockKind>([
  "section",
  "metric",
  "visualization",
  "table",
  "filter",
  "text",
  "decoration",
  "custom",
]);
const DATA_TYPES = new Set<AiSemanticContextDataType>([
  "number",
  "string",
  "temporal",
  "boolean",
  "json",
  "binary",
  "unknown",
]);
const FIELD_ROLES = new Set<AiHtmlMockPreviewFieldRole>([
  "field",
  "dimension",
  "measure",
]);
const AGGREGATIONS = new Set<AiHtmlAggregation>([
  "SUM",
  "AVG",
  "COUNT",
  "COUNT_DISTINCT",
  "MAX",
  "MIN",
]);
const FILTER_OPERATORS = new Set<string>(AI_HTML_MOCK_FILTER_OPERATORS);

export function validateAiHtmlMockPreviewDescriptor(
  input: unknown,
): AiHtmlValidationResult<AiHtmlMockPreviewDescriptor> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) {
    return invalid("MOCK_PREVIEW_OBJECT_REQUIRED", "模拟预览描述必须是对象");
  }
  rejectUnknownKeys(input, ROOT_KEYS, "", issues);
  validateImmutableMockGate(input, issues);
  validateAssetReference(input.asset, "asset", issues);
  validateDashboard(input.dashboard, issues);
  validateDocument(input.document, issues);

  const queryIds = validateQueries(input.queries, issues);
  const blockIds = validateBlocks(input.blocks, queryIds, issues);
  validateQueryBlockReferences(input.queries, blockIds, issues);
  validateDiagnostics(input.diagnostics, "diagnostics", false, issues);

  if (issues.length) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlMockPreviewDescriptor };
}

export function validateAiHtmlMockQueryRequest(
  input: unknown,
  allowedFields?: Iterable<string>,
): AiHtmlValidationResult<AiHtmlMockQueryRequest> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) {
    return invalid("MOCK_QUERY_REQUEST_REQUIRED", "模拟查询参数必须是对象");
  }
  rejectUnknownKeys(input, REQUEST_KEYS, "", issues);
  if (input.filters === undefined) {
    return issues.length
      ? { ok: false, issues }
      : { ok: true, value: input as AiHtmlMockQueryRequest };
  }
  if (
    !Array.isArray(input.filters) ||
    input.filters.length > AI_HTML_MOCK_PREVIEW_MAX_FILTERS
  ) {
    issue(
      issues,
      "filters",
      "MOCK_FILTERS_INVALID",
      `filters 必须是不超过 ${AI_HTML_MOCK_PREVIEW_MAX_FILTERS} 项的数组`,
    );
    return { ok: false, issues };
  }
  const allowed = allowedFields ? new Set(allowedFields) : null;
  input.filters.forEach((filter, index) => {
    const path = `filters[${index}]`;
    if (!isRecord(filter)) {
      issue(issues, path, "MOCK_FILTER_OBJECT_REQUIRED", "筛选项必须是对象");
      return;
    }
    rejectUnknownKeys(filter, FILTER_KEYS, path, issues);
    requiredFieldCode(filter.field, `${path}.field`, issues);
    if (
      allowed &&
      typeof filter.field === "string" &&
      !allowed.has(filter.field)
    ) {
      issue(
        issues,
        `${path}.field`,
        "MOCK_FILTER_FIELD_NOT_BOUND",
        "筛选字段未绑定到当前 queryId",
      );
    }
    const operator = String(filter.operator ?? "");
    if (!FILTER_OPERATORS.has(operator)) {
      issue(
        issues,
        `${path}.operator`,
        "MOCK_FILTER_OPERATOR_UNSUPPORTED",
        "筛选操作符不在模拟预览白名单中",
      );
      return;
    }
    validateFilterValue(operator, filter.value, `${path}.value`, issues);
  });
  return issues.length
    ? { ok: false, issues }
    : { ok: true, value: input as AiHtmlMockQueryRequest };
}

export function validateAiHtmlMockQueryResult(
  input: unknown,
): AiHtmlValidationResult<AiHtmlMockQueryResult> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) {
    return invalid("MOCK_QUERY_RESULT_REQUIRED", "模拟查询结果必须是对象");
  }
  rejectUnknownKeys(input, RESULT_KEYS, "", issues);
  validateImmutableMockGate(input, issues);
  validateAssetReference(input.asset, "asset", issues);
  requiredSafeId(input.queryId, "queryId", issues);
  fingerprint(input.seedFingerprint, "seedFingerprint", issues);
  boundedInteger(input.maxRows, 1, MAX_QUERY_ROWS, "maxRows", issues);
  boundedInteger(
    input.rowCount,
    0,
    AI_HTML_MOCK_PREVIEW_MAX_ROWS,
    "rowCount",
    issues,
  );
  if (typeof input.truncated !== "boolean") {
    issue(
      issues,
      "truncated",
      "MOCK_TRUNCATED_INVALID",
      "truncated 必须是布尔值",
    );
  }

  const fieldKeys = validateFields(input.fields, "fields", issues);
  validateRows(input.rows, input.fields, fieldKeys, input.maxRows, issues);
  if (
    Array.isArray(input.rows) &&
    Number.isInteger(input.rowCount) &&
    input.rowCount !== input.rows.length
  ) {
    issue(
      issues,
      "rowCount",
      "MOCK_ROW_COUNT_MISMATCH",
      "rowCount 必须与 rows 长度一致",
    );
  }
  validateDiagnostics(input.diagnostics, "diagnostics", true, issues);

  if (issues.length) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlMockQueryResult };
}

function validateImmutableMockGate(
  input: Record<string, unknown>,
  issues: AiHtmlContractIssue[],
): void {
  if (input.schemaVersion !== AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION) {
    issue(
      issues,
      "schemaVersion",
      "MOCK_SCHEMA_VERSION_UNSUPPORTED",
      "模拟预览合同版本不受支持",
    );
  }
  if (input.mode !== AI_HTML_MOCK_PREVIEW_MODE) {
    issue(issues, "mode", "MOCK_MODE_REQUIRED", "预览模式必须固定为 mock");
  }
  if (input.publishable !== false) {
    issue(
      issues,
      "publishable",
      "MOCK_RESULT_NOT_PUBLISHABLE",
      "模拟预览必须固定为不可发布",
    );
  }
}

function validateAssetReference(
  input: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    issue(
      issues,
      path,
      "MOCK_ASSET_REFERENCE_REQUIRED",
      "正式资产引用必须是对象",
    );
    return;
  }
  rejectUnknownKeys(input, ASSET_KEYS, path, issues);
  if (input.source !== AI_HTML_MOCK_ASSET_SOURCE) {
    issue(
      issues,
      `${path}.source`,
      "MOCK_FORMAL_ASSET_REQUIRED",
      "模拟预览只能引用正式资产当前版本",
    );
  }
  positiveId(input.assetId, `${path}.assetId`, issues);
  requiredText(input.assetName, `${path}.assetName`, 128, issues);
  if (input.assetStatus !== "editable") {
    issue(
      issues,
      `${path}.assetStatus`,
      "MOCK_ASSET_STATUS_INVALID",
      "只有可编辑正式资产可以模拟预览",
    );
  }
  positiveId(input.assetVersionId, `${path}.assetVersionId`, issues);
  boundedInteger(
    input.assetVersionNo,
    1,
    2_147_483_647,
    `${path}.assetVersionNo`,
    issues,
  );
  positiveId(
    input.semanticModelVersionId,
    `${path}.semanticModelVersionId`,
    issues,
  );
  requiredText(input.artifactVersion, `${path}.artifactVersion`, 256, issues);
  fingerprint(input.bundleFingerprint, `${path}.bundleFingerprint`, issues);
}

function validateDashboard(
  input: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    issue(
      issues,
      "dashboard",
      "MOCK_DASHBOARD_REQUIRED",
      "预览看板信息必须是对象",
    );
    return;
  }
  rejectUnknownKeys(input, DASHBOARD_KEYS, "dashboard", issues);
  requiredSafeId(input.dashboardId, "dashboard.dashboardId", issues);
  validateViewport(input.viewport, issues);
  validateRefreshPolicy(input.refreshPolicy, issues);
}

function validateViewport(input: unknown, issues: AiHtmlContractIssue[]): void {
  const path = "dashboard.viewport";
  if (!isRecord(input)) {
    issue(issues, path, "MOCK_VIEWPORT_REQUIRED", "viewport 必须是对象");
    return;
  }
  rejectUnknownKeys(input, VIEWPORT_KEYS, path, issues);
  boundedInteger(input.width, 320, 7680, `${path}.width`, issues);
  boundedInteger(input.height, 240, 4320, `${path}.height`, issues);
  if (typeof input.responsive !== "boolean") {
    issue(
      issues,
      `${path}.responsive`,
      "MOCK_RESPONSIVE_INVALID",
      "responsive 必须是布尔值",
    );
  }
  if (input.breakpoints !== undefined) {
    if (!Array.isArray(input.breakpoints) || input.breakpoints.length > 16) {
      issue(
        issues,
        `${path}.breakpoints`,
        "MOCK_BREAKPOINTS_INVALID",
        "breakpoints 格式无效",
      );
    } else {
      input.breakpoints.forEach((value, index) =>
        boundedInteger(
          value,
          240,
          7680,
          `${path}.breakpoints[${index}]`,
          issues,
        ),
      );
    }
  }
}

function validateRefreshPolicy(
  input: unknown,
  issues: AiHtmlContractIssue[],
): void {
  const path = "dashboard.refreshPolicy";
  if (!isRecord(input)) {
    issue(
      issues,
      path,
      "MOCK_REFRESH_POLICY_REQUIRED",
      "refreshPolicy 必须是对象",
    );
    return;
  }
  rejectUnknownKeys(input, REFRESH_KEYS, path, issues);
  if (
    input.mode !== "manual" &&
    input.mode !== "on_open" &&
    input.mode !== "interval"
  ) {
    issue(
      issues,
      `${path}.mode`,
      "MOCK_REFRESH_MODE_INVALID",
      "刷新模式不受支持",
    );
    return;
  }
  if (input.mode === "interval") {
    boundedInteger(
      input.intervalSeconds,
      30,
      86_400,
      `${path}.intervalSeconds`,
      issues,
    );
  } else if (input.intervalSeconds !== undefined) {
    issue(
      issues,
      `${path}.intervalSeconds`,
      "MOCK_REFRESH_INTERVAL_UNEXPECTED",
      "非 interval 模式不能设置 intervalSeconds",
    );
  }
}

function validateDocument(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    issue(issues, "document", "MOCK_DOCUMENT_REQUIRED", "沙箱文档必须是对象");
    return;
  }
  rejectUnknownKeys(input, DOCUMENT_KEYS, "document", issues);
  (
    Object.keys(MAX_DOCUMENT_BYTES) as Array<keyof typeof MAX_DOCUMENT_BYTES>
  ).forEach((key) => {
    if (typeof input[key] !== "string") {
      issue(
        issues,
        `document.${key}`,
        "MOCK_DOCUMENT_TEXT_REQUIRED",
        `${key} 必须是文本`,
      );
    } else if (utf8Bytes(input[key]) > MAX_DOCUMENT_BYTES[key]) {
      issue(
        issues,
        `document.${key}`,
        "MOCK_DOCUMENT_TOO_LARGE",
        `${key} 超过模拟预览大小上限`,
      );
    }
  });
}

function validateBlocks(
  input: unknown,
  queryIds: Set<string>,
  issues: AiHtmlContractIssue[],
): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(input)) {
    issue(issues, "blocks", "MOCK_BLOCKS_ARRAY_REQUIRED", "blocks 必须是数组");
    return ids;
  }
  input.forEach((block, index) => {
    const path = `blocks[${index}]`;
    if (!isRecord(block)) {
      issue(issues, path, "MOCK_BLOCK_OBJECT_REQUIRED", "区块必须是对象");
      return;
    }
    rejectUnknownKeys(block, BLOCK_KEYS, path, issues);
    requiredSafeId(block.blockId, `${path}.blockId`, issues);
    if (typeof block.blockId === "string")
      duplicate(
        ids,
        block.blockId,
        `${path}.blockId`,
        "MOCK_BLOCK_ID_DUPLICATE",
        issues,
      );
    requiredText(block.label, `${path}.label`, 256, issues);
    if (!BLOCK_KINDS.has(block.kind as AiHtmlBlockKind)) {
      issue(
        issues,
        `${path}.kind`,
        "MOCK_BLOCK_KIND_INVALID",
        "区块类型不受支持",
      );
    }
    if (!Array.isArray(block.queryIds)) {
      issue(
        issues,
        `${path}.queryIds`,
        "MOCK_BLOCK_QUERY_IDS_REQUIRED",
        "queryIds 必须是数组",
      );
      return;
    }
    const references = new Set<string>();
    block.queryIds.forEach((queryId, queryIndex) => {
      const queryPath = `${path}.queryIds[${queryIndex}]`;
      requiredSafeId(queryId, queryPath, issues);
      if (typeof queryId === "string") {
        duplicate(
          references,
          queryId,
          queryPath,
          "MOCK_BLOCK_QUERY_ID_DUPLICATE",
          issues,
        );
        if (!queryIds.has(queryId)) {
          issue(
            issues,
            queryPath,
            "MOCK_QUERY_REFERENCE_MISSING",
            "区块引用的 queryId 不存在",
          );
        }
      }
    });
  });
  return ids;
}

function validateQueries(
  input: unknown,
  issues: AiHtmlContractIssue[],
): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(input)) {
    issue(
      issues,
      "queries",
      "MOCK_QUERIES_ARRAY_REQUIRED",
      "queries 必须是数组",
    );
    return ids;
  }
  input.forEach((query, index) => {
    const path = `queries[${index}]`;
    if (!isRecord(query)) {
      issue(issues, path, "MOCK_QUERY_OBJECT_REQUIRED", "查询描述必须是对象");
      return;
    }
    rejectUnknownKeys(query, QUERY_KEYS, path, issues);
    requiredSafeId(query.queryId, `${path}.queryId`, issues);
    if (typeof query.queryId === "string") {
      duplicate(
        ids,
        query.queryId,
        `${path}.queryId`,
        "MOCK_QUERY_ID_DUPLICATE",
        issues,
      );
    }
    boundedInteger(query.maxRows, 1, MAX_QUERY_ROWS, `${path}.maxRows`, issues);
    boundedInteger(
      query.generatedRowLimit,
      1,
      AI_HTML_MOCK_PREVIEW_MAX_ROWS,
      `${path}.generatedRowLimit`,
      issues,
    );
    if (
      Number.isInteger(query.generatedRowLimit) &&
      Number.isInteger(query.maxRows) &&
      Number(query.generatedRowLimit) > Number(query.maxRows)
    ) {
      issue(
        issues,
        `${path}.generatedRowLimit`,
        "MOCK_GENERATED_LIMIT_EXCEEDS_BINDING",
        "模拟行上限不能超过 queryId 的 maxRows",
      );
    }
    if (!Array.isArray(query.blockIds)) {
      issue(
        issues,
        `${path}.blockIds`,
        "MOCK_QUERY_BLOCK_IDS_REQUIRED",
        "blockIds 必须是数组",
      );
    } else {
      const blockIds = new Set<string>();
      query.blockIds.forEach((blockId, blockIndex) => {
        const blockPath = `${path}.blockIds[${blockIndex}]`;
        requiredSafeId(blockId, blockPath, issues);
        if (typeof blockId === "string")
          duplicate(
            blockIds,
            blockId,
            blockPath,
            "MOCK_QUERY_BLOCK_ID_DUPLICATE",
            issues,
          );
      });
    }
    const fields = validateFields(query.fields, `${path}.fields`, issues);
    if (fields.size === 0) {
      issue(
        issues,
        `${path}.fields`,
        "MOCK_QUERY_FIELDS_REQUIRED",
        "查询至少需要一个输出字段",
      );
    }
  });
  return ids;
}

function validateQueryBlockReferences(
  input: unknown,
  blockIds: Set<string>,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input)) return;
  input.forEach((query, queryIndex) => {
    if (!isRecord(query) || !Array.isArray(query.blockIds)) return;
    query.blockIds.forEach((blockId, blockIndex) => {
      if (typeof blockId === "string" && !blockIds.has(blockId)) {
        issue(
          issues,
          `queries[${queryIndex}].blockIds[${blockIndex}]`,
          "MOCK_BLOCK_REFERENCE_MISSING",
          "查询引用的 blockId 不存在",
        );
      }
    });
  });
}

function validateFields(
  input: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): Set<string> {
  const keys = new Set<string>();
  if (!Array.isArray(input)) {
    issue(issues, path, "MOCK_FIELDS_ARRAY_REQUIRED", "fields 必须是数组");
    return keys;
  }
  input.forEach((field, index) => {
    const fieldPath = `${path}[${index}]`;
    if (!isRecord(field)) {
      issue(
        issues,
        fieldPath,
        "MOCK_FIELD_OBJECT_REQUIRED",
        "字段元数据必须是对象",
      );
      return;
    }
    rejectUnknownKeys(field, FIELD_KEYS, fieldPath, issues);
    requiredFieldCode(field.key, `${fieldPath}.key`, issues);
    if (typeof field.key === "string")
      duplicate(
        keys,
        field.key,
        `${fieldPath}.key`,
        "MOCK_FIELD_KEY_DUPLICATE",
        issues,
      );
    requiredFieldCode(field.sourceField, `${fieldPath}.sourceField`, issues);
    requiredText(field.label, `${fieldPath}.label`, 256, issues);
    if (!DATA_TYPES.has(field.dataType as AiSemanticContextDataType)) {
      issue(
        issues,
        `${fieldPath}.dataType`,
        "MOCK_FIELD_DATA_TYPE_INVALID",
        "字段数据类型不受支持",
      );
    }
    if (!FIELD_ROLES.has(field.role as AiHtmlMockPreviewFieldRole)) {
      issue(
        issues,
        `${fieldPath}.role`,
        "MOCK_FIELD_ROLE_INVALID",
        "字段角色不受支持",
      );
    }
    if (field.role === "measure") {
      if (!AGGREGATIONS.has(field.aggregation as AiHtmlAggregation)) {
        issue(
          issues,
          `${fieldPath}.aggregation`,
          "MOCK_FIELD_AGGREGATION_REQUIRED",
          "指标必须声明聚合方式",
        );
      }
    } else if (field.aggregation !== null) {
      issue(
        issues,
        `${fieldPath}.aggregation`,
        "MOCK_FIELD_AGGREGATION_UNEXPECTED",
        "非指标字段不能声明聚合方式",
      );
    }
    nullableText(field.displayFormat, `${fieldPath}.displayFormat`, 64, issues);
  });
  return keys;
}

function validateRows(
  input: unknown,
  rawFields: unknown,
  fieldKeys: Set<string>,
  maxRows: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input)) {
    issue(issues, "rows", "MOCK_ROWS_ARRAY_REQUIRED", "rows 必须是数组");
    return;
  }
  if (input.length > AI_HTML_MOCK_PREVIEW_MAX_ROWS) {
    issue(
      issues,
      "rows",
      "MOCK_ROWS_LIMIT_EXCEEDED",
      "模拟结果超过平台行数上限",
    );
  }
  if (Number.isInteger(maxRows) && input.length > Number(maxRows)) {
    issue(
      issues,
      "rows",
      "MOCK_BINDING_MAX_ROWS_EXCEEDED",
      "模拟结果超过 queryId 的 maxRows",
    );
  }
  const metadata = new Map<string, AiHtmlMockPreviewField>();
  if (Array.isArray(rawFields)) {
    rawFields.forEach((field) => {
      if (isRecord(field) && typeof field.key === "string") {
        metadata.set(field.key, field as AiHtmlMockPreviewField);
      }
    });
  }
  input.forEach((row, rowIndex) => {
    const path = `rows[${rowIndex}]`;
    if (!isRecord(row)) {
      issue(issues, path, "MOCK_ROW_OBJECT_REQUIRED", "每行必须是对象");
      return;
    }
    Object.keys(row).forEach((key) => {
      if (!fieldKeys.has(key)) {
        issue(
          issues,
          `${path}.${key}`,
          "MOCK_ROW_FIELD_UNKNOWN",
          "行包含未声明字段",
        );
      }
    });
    fieldKeys.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(row, key)) {
        issue(
          issues,
          `${path}.${key}`,
          "MOCK_ROW_FIELD_MISSING",
          "行缺少已声明字段",
        );
        return;
      }
      validateRowValue(row[key], metadata.get(key), `${path}.${key}`, issues);
    });
  });
}

function validateRowValue(
  value: unknown,
  field: AiHtmlMockPreviewField | undefined,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (value === null) return;
  if (!field) return;
  if (field.dataType === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      issue(issues, path, "MOCK_NUMBER_NOT_FINITE", "数值字段必须是有限数字");
    }
    return;
  }
  if (field.dataType === "boolean") {
    if (typeof value !== "boolean") {
      issue(issues, path, "MOCK_BOOLEAN_INVALID", "布尔字段必须是布尔值");
    }
    return;
  }
  if (
    typeof value !== "string" ||
    value.length > 4096 ||
    hasControlCharacter(value)
  ) {
    issue(issues, path, "MOCK_TEXT_VALUE_INVALID", "模拟文本值格式无效");
    return;
  }
  if (
    field.dataType === "temporal" &&
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(value)
  ) {
    issue(
      issues,
      path,
      "MOCK_TEMPORAL_VALUE_INVALID",
      "时间字段必须是 ISO 日期或时间",
    );
  }
}

function validateDiagnostics(
  input: unknown,
  path: string,
  query: boolean,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    issue(issues, path, "MOCK_DIAGNOSTICS_REQUIRED", "模拟诊断必须是对象");
    return;
  }
  rejectUnknownKeys(
    input,
    query ? QUERY_DIAGNOSTIC_KEYS : DIAGNOSTIC_KEYS,
    path,
    issues,
  );
  if (input.dataOrigin !== AI_HTML_MOCK_DATA_ORIGIN) {
    issue(
      issues,
      `${path}.dataOrigin`,
      "MOCK_DATA_ORIGIN_INVALID",
      "数据来源必须固定为语义元数据合成",
    );
  }
  if (input.containsRealData !== false) {
    issue(
      issues,
      `${path}.containsRealData`,
      "MOCK_REAL_DATA_FORBIDDEN",
      "模拟结果不能包含真实数据",
    );
  }
  if (input.physicalDataReads !== 0) {
    issue(
      issues,
      `${path}.physicalDataReads`,
      "MOCK_PHYSICAL_READ_FORBIDDEN",
      "模拟预览不能读取物理数据",
    );
  }
  if (input.stableSeed !== true) {
    issue(
      issues,
      `${path}.stableSeed`,
      "MOCK_STABLE_SEED_REQUIRED",
      "模拟预览必须使用稳定种子",
    );
  }
  validateWarnings(input.warnings, `${path}.warnings`, issues);
  if (query) {
    boundedInteger(
      input.appliedFilterCount,
      0,
      AI_HTML_MOCK_PREVIEW_MAX_FILTERS * 2,
      `${path}.appliedFilterCount`,
      issues,
    );
  }
}

function validateWarnings(
  input: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input) || input.length > MAX_WARNINGS) {
    issue(issues, path, "MOCK_WARNINGS_INVALID", "warnings 格式无效");
    return;
  }
  input.forEach((warning, index) =>
    requiredText(warning, `${path}[${index}]`, 256, issues),
  );
}

function validateFilterValue(
  operator: string,
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (operator === "is_null" || operator === "not_null") {
    if (value !== undefined) {
      issue(
        issues,
        path,
        "MOCK_FILTER_VALUE_UNEXPECTED",
        "空值操作符不能携带 value",
      );
    }
    return;
  }
  if (operator === "in" || operator === "not_in") {
    if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
      issue(
        issues,
        path,
        "MOCK_FILTER_ARRAY_REQUIRED",
        "集合操作符需要 1-100 个标量值",
      );
      return;
    }
    value.forEach((item, index) =>
      validateScalar(item, `${path}[${index}]`, issues),
    );
    return;
  }
  if (operator === "between") {
    if (!Array.isArray(value) || value.length !== 2) {
      issue(
        issues,
        path,
        "MOCK_FILTER_RANGE_REQUIRED",
        "between 需要两个边界值",
      );
      return;
    }
    value.forEach((item, index) =>
      validateScalar(item, `${path}[${index}]`, issues),
    );
    return;
  }
  if (Array.isArray(value) || value === undefined) {
    issue(
      issues,
      path,
      "MOCK_FILTER_SCALAR_REQUIRED",
      "该操作符需要一个标量值",
    );
    return;
  }
  validateScalar(value, path, issues);
}

function validateScalar(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      issue(
        issues,
        path,
        "MOCK_FILTER_NUMBER_NOT_FINITE",
        "筛选数值必须是有限数字",
      );
    }
    return;
  }
  if (
    typeof value !== "string" ||
    value.length > 256 ||
    hasControlCharacter(value)
  ) {
    issue(issues, path, "MOCK_FILTER_VALUE_INVALID", "筛选值必须是安全标量");
  }
}

function requiredSafeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !SAFE_ID_PATTERN.test(value)) {
    issue(issues, path, "SAFE_ID_REQUIRED", "必须是以字母开头的安全标识符");
  }
}

function positiveId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !POSITIVE_ID_PATTERN.test(value)) {
    issue(issues, path, "POSITIVE_ID_REQUIRED", "必须是正式资产的正整数 ID");
  }
}

function fingerprint(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !SHA256_PATTERN.test(value)) {
    issue(issues, path, "SHA256_REQUIRED", "必须是 SHA-256 指纹");
  }
}

function requiredFieldCode(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 128 ||
    hasControlCharacter(value)
  ) {
    issue(issues, path, "FIELD_CODE_INVALID", "字段编码格式无效");
  }
}

function requiredText(
  value: unknown,
  path: string,
  maxLength: number,
  issues: AiHtmlContractIssue[],
): void {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength ||
    hasControlCharacter(value)
  ) {
    issue(issues, path, "SAFE_TEXT_REQUIRED", "文本格式无效");
  }
}

function nullableText(
  value: unknown,
  path: string,
  maxLength: number,
  issues: AiHtmlContractIssue[],
): void {
  if (value === null) return;
  requiredText(value, path, maxLength, issues);
}

function boundedInteger(
  value: unknown,
  min: number,
  max: number,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    issue(
      issues,
      path,
      "BOUNDED_INTEGER_REQUIRED",
      `必须是 ${min}-${max} 的整数`,
    );
  }
}

function duplicate(
  values: Set<string>,
  value: string,
  path: string,
  code: string,
  issues: AiHtmlContractIssue[],
): void {
  if (values.has(value)) issue(issues, path, code, "值重复");
  values.add(value);
}

function rejectUnknownKeys(
  input: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  Object.keys(input).forEach((key) => {
    if (!allowed.has(key)) {
      issue(
        issues,
        path ? `${path}.${key}` : key,
        "UNKNOWN_FIELD",
        `不支持字段 ${key}`,
      );
    }
  });
}

function hasControlCharacter(value: string): boolean {
  return /[\u0000-\u001f\u007f]/u.test(value);
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function issue(
  issues: AiHtmlContractIssue[],
  path: string,
  code: string,
  message: string,
): void {
  issues.push({ path, code, message });
}

function invalid<T>(code: string, message: string): AiHtmlValidationResult<T> {
  return { ok: false, issues: [{ path: "", code, message }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
