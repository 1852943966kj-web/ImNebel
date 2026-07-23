export const AI_HTML_ARTIFACT_SCHEMA_VERSION = 1 as const;
export const AI_HTML_RUNTIME_PROTOCOL_VERSION = 1 as const;
export const AI_HTML_RUNTIME_SOURCE = 'sanqingqi-ai-html-runtime' as const;
export const AI_HTML_MAX_QUERY_ROWS = 5000;

export type AiHtmlBlockKind =
  | 'section'
  | 'metric'
  | 'visualization'
  | 'table'
  | 'filter'
  | 'text'
  | 'decoration'
  | 'custom';

export type AiHtmlAggregation = 'SUM' | 'AVG' | 'COUNT' | 'COUNT_DISTINCT' | 'MAX' | 'MIN';

export type AiHtmlArtifactEntrypoints = {
  html: string;
  styles: string;
  script: string;
};

export type AiHtmlLibraryReference = {
  name: string;
  version: string;
};

export type AiHtmlViewport = {
  width: number;
  height: number;
  responsive: boolean;
  breakpoints?: number[];
};

export type AiHtmlRuntimeDescriptor = {
  mode: 'platform_compiled';
  compilerVersion: string;
};

export type AiHtmlEditableBlock = {
  blockId: string;
  label: string;
  kind: AiHtmlBlockKind;
  selector: string;
  queryIds: string[];
};

export type AiHtmlQueryMeasure = {
  field: string;
  aggregation: AiHtmlAggregation;
  alias: string;
};

export type AiHtmlQueryFilter = {
  field: string;
  operator: string;
  value?: unknown;
};

export type AiHtmlQuerySort = {
  field: string;
  direction: 'asc' | 'desc';
};

export type AiHtmlQueryBinding = {
  queryId: string;
  semanticModelVersion: string;
  source: string;
  fields: string[];
  dimensions: string[];
  measures: AiHtmlQueryMeasure[];
  defaultFilters: AiHtmlQueryFilter[];
  sort?: AiHtmlQuerySort[];
  maxRows: number;
};

export type AiHtmlRefreshPolicy =
  | { mode: 'manual' | 'on_open' }
  | { mode: 'interval'; intervalSeconds: number };

export type AiHtmlArtifactManifest = {
  schemaVersion: typeof AI_HTML_ARTIFACT_SCHEMA_VERSION;
  dashboardId: string;
  artifactVersion: string;
  semanticModelVersion: string;
  entrypoints: AiHtmlArtifactEntrypoints;
  runtime: AiHtmlRuntimeDescriptor;
  libraries: AiHtmlLibraryReference[];
  viewport: AiHtmlViewport;
  blocks: AiHtmlEditableBlock[];
  queryBindings: AiHtmlQueryBinding[];
  refreshPolicy: AiHtmlRefreshPolicy;
};

export type AiHtmlContractIssue = {
  path: string;
  code: string;
  message: string;
};

export type AiHtmlValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: AiHtmlContractIssue[] };

export type AiHtmlRuntimeMessageType =
  | 'BI_RUNTIME_READY'
  | 'BI_RUNTIME_ERROR'
  | 'BI_QUERY_REQUEST'
  | 'BI_QUERY_CANCEL'
  | 'BI_QUERY_RESULT'
  | 'BI_QUERY_ERROR'
  | 'BI_FILTER_CHANGED'
  | 'BI_REFRESH_REQUEST'
  | 'BI_BLOCK_SELECTED'
  | 'BI_BLOCK_FOCUS';

export type AiHtmlRuntimeMessage = {
  source: typeof AI_HTML_RUNTIME_SOURCE;
  protocolVersion: typeof AI_HTML_RUNTIME_PROTOCOL_VERSION;
  type: AiHtmlRuntimeMessageType;
  dashboardId: string;
  artifactVersion: string;
  requestId: string;
  queryId?: string;
  blockId?: string;
  payload?: Record<string, unknown>;
};

const MANIFEST_KEYS = new Set([
  'schemaVersion',
  'dashboardId',
  'artifactVersion',
  'semanticModelVersion',
  'entrypoints',
  'runtime',
  'libraries',
  'viewport',
  'blocks',
  'queryBindings',
  'refreshPolicy',
]);
const ENTRYPOINT_KEYS = new Set(['html', 'styles', 'script']);
const RUNTIME_KEYS = new Set(['mode', 'compilerVersion']);
const LIBRARY_KEYS = new Set(['name', 'version']);
const VIEWPORT_KEYS = new Set(['width', 'height', 'responsive', 'breakpoints']);
const BLOCK_KEYS = new Set(['blockId', 'label', 'kind', 'selector', 'queryIds']);
const BINDING_KEYS = new Set([
  'queryId',
  'semanticModelVersion',
  'source',
  'fields',
  'dimensions',
  'measures',
  'defaultFilters',
  'sort',
  'maxRows',
]);
const MEASURE_KEYS = new Set(['field', 'aggregation', 'alias']);
const FILTER_KEYS = new Set(['field', 'operator', 'value']);
const SORT_KEYS = new Set(['field', 'direction']);
const REFRESH_KEYS = new Set(['mode', 'intervalSeconds']);
const MESSAGE_KEYS = new Set([
  'source',
  'protocolVersion',
  'type',
  'dashboardId',
  'artifactVersion',
  'requestId',
  'queryId',
  'blockId',
  'payload',
]);
const BLOCK_KINDS = new Set<AiHtmlBlockKind>([
  'section',
  'metric',
  'visualization',
  'table',
  'filter',
  'text',
  'decoration',
  'custom',
]);
const AGGREGATIONS = new Set<AiHtmlAggregation>([
  'SUM',
  'AVG',
  'COUNT',
  'COUNT_DISTINCT',
  'MAX',
  'MIN',
]);
const MESSAGE_TYPES = new Set<AiHtmlRuntimeMessageType>([
  'BI_RUNTIME_READY',
  'BI_RUNTIME_ERROR',
  'BI_QUERY_REQUEST',
  'BI_QUERY_CANCEL',
  'BI_QUERY_RESULT',
  'BI_QUERY_ERROR',
  'BI_FILTER_CHANGED',
  'BI_REFRESH_REQUEST',
  'BI_BLOCK_SELECTED',
  'BI_BLOCK_FOCUS',
]);
const QUERY_MESSAGE_TYPES = new Set<AiHtmlRuntimeMessageType>([
  'BI_QUERY_REQUEST',
  'BI_QUERY_CANCEL',
  'BI_QUERY_RESULT',
  'BI_QUERY_ERROR',
  'BI_FILTER_CHANGED',
]);
const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const SAFE_LIBRARY_TOKEN_PATTERN = /^[A-Za-z0-9@._/-]{1,128}$/;

export function aiHtmlBlockSelector(blockId: string): string {
  return `[data-ai-block-id="${blockId}"]`;
}

export function validateAiHtmlArtifactManifest(input: unknown): AiHtmlValidationResult<AiHtmlArtifactManifest> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) return invalidRoot('MANIFEST_OBJECT_REQUIRED', '资产清单必须是对象');
  rejectUnknownKeys(input, MANIFEST_KEYS, '', issues);

  if (input.schemaVersion !== AI_HTML_ARTIFACT_SCHEMA_VERSION) {
    issue(issues, 'schemaVersion', 'SCHEMA_VERSION_UNSUPPORTED', `仅支持 schemaVersion=${AI_HTML_ARTIFACT_SCHEMA_VERSION}`);
  }
  requiredSafeId(input.dashboardId, 'dashboardId', issues);
  requiredText(input.artifactVersion, 'artifactVersion', issues);
  requiredText(input.semanticModelVersion, 'semanticModelVersion', issues);

  validateEntrypoints(input.entrypoints, issues);
  validateRuntimeDescriptor(input.runtime, issues);
  validateLibraries(input.libraries, issues);
  validateViewport(input.viewport, issues);
  const blockIds = validateBlocks(input.blocks, issues);
  const queryIds = validateBindings(input.queryBindings, String(input.semanticModelVersion ?? ''), issues);
  validateRefreshPolicy(input.refreshPolicy, issues);

  if (Array.isArray(input.blocks)) {
    const referenced = new Set<string>();
    input.blocks.forEach((raw, index) => {
      if (!isRecord(raw) || !Array.isArray(raw.queryIds)) return;
      raw.queryIds.forEach((value, queryIndex) => {
        const queryId = String(value ?? '');
        if (queryId) referenced.add(queryId);
        if (queryId && !queryIds.has(queryId)) {
          issue(issues, `blocks[${index}].queryIds[${queryIndex}]`, 'QUERY_REFERENCE_MISSING', `查询绑定 ${queryId} 不存在`);
        }
      });
    });
    queryIds.forEach((queryId) => {
      if (!referenced.has(queryId)) {
        issue(issues, 'queryBindings', 'QUERY_BINDING_UNUSED', `查询绑定 ${queryId} 未被任何区块引用`);
      }
    });
  }

  if (blockIds.size === 0) issue(issues, 'blocks', 'BLOCK_REQUIRED', '至少需要一个可编辑区块');
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlArtifactManifest };
}

export function parseAiHtmlRuntimeMessage(input: unknown): AiHtmlValidationResult<AiHtmlRuntimeMessage> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) return invalidRoot('MESSAGE_OBJECT_REQUIRED', '运行时消息必须是对象');
  rejectUnknownKeys(input, MESSAGE_KEYS, '', issues);

  if (input.source !== AI_HTML_RUNTIME_SOURCE) {
    issue(issues, 'source', 'MESSAGE_SOURCE_INVALID', '运行时消息来源无效');
  }
  if (input.protocolVersion !== AI_HTML_RUNTIME_PROTOCOL_VERSION) {
    issue(issues, 'protocolVersion', 'PROTOCOL_VERSION_UNSUPPORTED', `仅支持 protocolVersion=${AI_HTML_RUNTIME_PROTOCOL_VERSION}`);
  }
  if (!MESSAGE_TYPES.has(input.type as AiHtmlRuntimeMessageType)) {
    issue(issues, 'type', 'MESSAGE_TYPE_UNSUPPORTED', '运行时消息类型不受支持');
  }
  requiredSafeId(input.dashboardId, 'dashboardId', issues);
  requiredText(input.artifactVersion, 'artifactVersion', issues);
  requiredSafeId(input.requestId, 'requestId', issues);

  const messageType = input.type as AiHtmlRuntimeMessageType;
  if (QUERY_MESSAGE_TYPES.has(messageType)) requiredSafeId(input.queryId, 'queryId', issues);
  if (messageType === 'BI_BLOCK_SELECTED' || messageType === 'BI_BLOCK_FOCUS') {
    requiredSafeId(input.blockId, 'blockId', issues);
  }
  if (input.queryId !== undefined && !SAFE_ID_PATTERN.test(String(input.queryId))) {
    issue(issues, 'queryId', 'QUERY_ID_INVALID', 'queryId 格式无效');
  }
  if (input.blockId !== undefined && !SAFE_ID_PATTERN.test(String(input.blockId))) {
    issue(issues, 'blockId', 'BLOCK_ID_INVALID', 'blockId 格式无效');
  }
  if (input.payload !== undefined && !isRecord(input.payload)) {
    issue(issues, 'payload', 'MESSAGE_PAYLOAD_INVALID', 'payload 必须是对象');
  }
  if (messageType === 'BI_RUNTIME_ERROR') {
    if (!isRecord(input.payload)) {
      issue(issues, 'payload', 'RUNTIME_ERROR_PAYLOAD_REQUIRED', '运行时错误消息必须包含 payload');
    } else {
      requiredText(input.payload.message, 'payload.message', issues);
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlRuntimeMessage };
}

export function isAiHtmlRuntimeMessage(input: unknown): input is AiHtmlRuntimeMessage {
  return parseAiHtmlRuntimeMessage(input).ok;
}

function validateEntrypoints(input: unknown, issues: AiHtmlContractIssue[]) {
  if (!isRecord(input)) {
    issue(issues, 'entrypoints', 'ENTRYPOINTS_REQUIRED', 'entrypoints 必须是对象');
    return;
  }
  rejectUnknownKeys(input, ENTRYPOINT_KEYS, 'entrypoints', issues);
  (['html', 'styles', 'script'] as const).forEach((key) => {
    const path = input[key];
    if (!isSafeRelativeAssetPath(path)) {
      issue(issues, `entrypoints.${key}`, 'ENTRYPOINT_PATH_INVALID', '入口文件必须是安全的相对路径');
    }
  });
}

function validateRuntimeDescriptor(input: unknown, issues: AiHtmlContractIssue[]) {
  if (!isRecord(input)) {
    issue(issues, 'runtime', 'RUNTIME_DESCRIPTOR_REQUIRED', 'runtime 必须是对象');
    return;
  }
  rejectUnknownKeys(input, RUNTIME_KEYS, 'runtime', issues);
  if (input.mode !== 'platform_compiled') {
    issue(issues, 'runtime.mode', 'RUNTIME_MODE_UNSUPPORTED', 'AI 原始脚本不能直接进入可信运行时');
  }
  requiredText(input.compilerVersion, 'runtime.compilerVersion', issues);
}

function validateLibraries(input: unknown, issues: AiHtmlContractIssue[]) {
  if (!Array.isArray(input)) {
    issue(issues, 'libraries', 'LIBRARIES_ARRAY_REQUIRED', 'libraries 必须是数组');
    return;
  }
  input.forEach((raw, index) => {
    const path = `libraries[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, 'LIBRARY_OBJECT_REQUIRED', '库引用必须是对象');
      return;
    }
    rejectUnknownKeys(raw, LIBRARY_KEYS, path, issues);
    if (!SAFE_LIBRARY_TOKEN_PATTERN.test(String(raw.name ?? ''))) {
      issue(issues, `${path}.name`, 'LIBRARY_NAME_INVALID', '库名称格式无效');
    }
    if (!SAFE_LIBRARY_TOKEN_PATTERN.test(String(raw.version ?? ''))) {
      issue(issues, `${path}.version`, 'LIBRARY_VERSION_INVALID', '库版本格式无效');
    }
  });
}

function validateViewport(input: unknown, issues: AiHtmlContractIssue[]) {
  if (!isRecord(input)) {
    issue(issues, 'viewport', 'VIEWPORT_REQUIRED', 'viewport 必须是对象');
    return;
  }
  rejectUnknownKeys(input, VIEWPORT_KEYS, 'viewport', issues);
  boundedInteger(input.width, 320, 7680, 'viewport.width', issues);
  boundedInteger(input.height, 240, 4320, 'viewport.height', issues);
  if (typeof input.responsive !== 'boolean') {
    issue(issues, 'viewport.responsive', 'VIEWPORT_RESPONSIVE_REQUIRED', 'responsive 必须是布尔值');
  }
  if (input.breakpoints !== undefined) {
    if (!Array.isArray(input.breakpoints)) {
      issue(issues, 'viewport.breakpoints', 'BREAKPOINTS_ARRAY_REQUIRED', 'breakpoints 必须是数组');
    } else {
      input.breakpoints.forEach((value, index) => boundedInteger(value, 320, 7680, `viewport.breakpoints[${index}]`, issues));
      const values = input.breakpoints.filter(Number.isInteger) as number[];
      if (new Set(values).size !== values.length) issue(issues, 'viewport.breakpoints', 'BREAKPOINT_DUPLICATE', 'breakpoints 不能重复');
    }
  }
}

function validateBlocks(input: unknown, issues: AiHtmlContractIssue[]) {
  const ids = new Set<string>();
  if (!Array.isArray(input)) {
    issue(issues, 'blocks', 'BLOCKS_ARRAY_REQUIRED', 'blocks 必须是数组');
    return ids;
  }
  input.forEach((raw, index) => {
    const path = `blocks[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, 'BLOCK_OBJECT_REQUIRED', '区块必须是对象');
      return;
    }
    rejectUnknownKeys(raw, BLOCK_KEYS, path, issues);
    const blockId = String(raw.blockId ?? '');
    if (!SAFE_ID_PATTERN.test(blockId)) issue(issues, `${path}.blockId`, 'BLOCK_ID_INVALID', 'blockId 格式无效');
    else if (ids.has(blockId)) issue(issues, `${path}.blockId`, 'BLOCK_ID_DUPLICATE', `blockId ${blockId} 重复`);
    else ids.add(blockId);
    requiredText(raw.label, `${path}.label`, issues);
    if (!BLOCK_KINDS.has(raw.kind as AiHtmlBlockKind)) issue(issues, `${path}.kind`, 'BLOCK_KIND_INVALID', '区块类型不受支持');
    if (raw.selector !== aiHtmlBlockSelector(blockId)) {
      issue(issues, `${path}.selector`, 'BLOCK_SELECTOR_INVALID', '区块选择器必须由 blockId 派生');
    }
    if (!Array.isArray(raw.queryIds)) issue(issues, `${path}.queryIds`, 'BLOCK_QUERY_IDS_REQUIRED', 'queryIds 必须是数组');
    else raw.queryIds.forEach((value, queryIndex) => requiredSafeId(value, `${path}.queryIds[${queryIndex}]`, issues));
  });
  return ids;
}

function validateBindings(input: unknown, semanticModelVersion: string, issues: AiHtmlContractIssue[]) {
  const ids = new Set<string>();
  if (!Array.isArray(input)) {
    issue(issues, 'queryBindings', 'QUERY_BINDINGS_ARRAY_REQUIRED', 'queryBindings 必须是数组');
    return ids;
  }
  input.forEach((raw, index) => {
    const path = `queryBindings[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, 'QUERY_BINDING_OBJECT_REQUIRED', '查询绑定必须是对象');
      return;
    }
    rejectUnknownKeys(raw, BINDING_KEYS, path, issues);
    const queryId = String(raw.queryId ?? '');
    if (!SAFE_ID_PATTERN.test(queryId)) issue(issues, `${path}.queryId`, 'QUERY_ID_INVALID', 'queryId 格式无效');
    else if (ids.has(queryId)) issue(issues, `${path}.queryId`, 'QUERY_ID_DUPLICATE', `queryId ${queryId} 重复`);
    else ids.add(queryId);
    if (raw.semanticModelVersion !== semanticModelVersion) {
      issue(issues, `${path}.semanticModelVersion`, 'SEMANTIC_VERSION_MISMATCH', '查询绑定必须引用资产清单的语义模型版本');
    }
    requiredFieldCode(raw.source, `${path}.source`, issues);
    const fields = validateTextArray(raw.fields, `${path}.fields`, issues);
    const dimensions = validateTextArray(raw.dimensions, `${path}.dimensions`, issues);
    const measures = validateMeasures(raw.measures, path, issues);
    validateFilters(raw.defaultFilters, path, issues);
    validateSort(raw.sort, path, issues);
    boundedInteger(raw.maxRows, 1, AI_HTML_MAX_QUERY_ROWS, `${path}.maxRows`, issues);
    if (fields === 0 && dimensions === 0 && measures === 0) {
      issue(issues, path, 'QUERY_PROJECTION_REQUIRED', '查询绑定至少需要 fields、dimensions 或 measures 中的一项');
    }
  });
  return ids;
}

function validateMeasures(input: unknown, bindingPath: string, issues: AiHtmlContractIssue[]) {
  if (!Array.isArray(input)) {
    issue(issues, `${bindingPath}.measures`, 'MEASURES_ARRAY_REQUIRED', 'measures 必须是数组');
    return 0;
  }
  const aliases = new Set<string>();
  input.forEach((raw, index) => {
    const path = `${bindingPath}.measures[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, 'MEASURE_OBJECT_REQUIRED', '指标必须是对象');
      return;
    }
    rejectUnknownKeys(raw, MEASURE_KEYS, path, issues);
    requiredFieldCode(raw.field, `${path}.field`, issues);
    if (!AGGREGATIONS.has(raw.aggregation as AiHtmlAggregation)) issue(issues, `${path}.aggregation`, 'AGGREGATION_INVALID', '聚合方式不受支持');
    const alias = String(raw.alias ?? '');
    if (!SAFE_ID_PATTERN.test(alias)) issue(issues, `${path}.alias`, 'MEASURE_ALIAS_INVALID', '指标别名格式无效');
    else if (aliases.has(alias)) issue(issues, `${path}.alias`, 'MEASURE_ALIAS_DUPLICATE', `指标别名 ${alias} 重复`);
    else aliases.add(alias);
  });
  return input.length;
}

function validateFilters(input: unknown, bindingPath: string, issues: AiHtmlContractIssue[]) {
  if (!Array.isArray(input)) {
    issue(issues, `${bindingPath}.defaultFilters`, 'FILTERS_ARRAY_REQUIRED', 'defaultFilters 必须是数组');
    return;
  }
  input.forEach((raw, index) => {
    const path = `${bindingPath}.defaultFilters[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, 'FILTER_OBJECT_REQUIRED', '筛选条件必须是对象');
      return;
    }
    rejectUnknownKeys(raw, FILTER_KEYS, path, issues);
    requiredFieldCode(raw.field, `${path}.field`, issues);
    requiredText(raw.operator, `${path}.operator`, issues);
  });
}

function validateSort(input: unknown, bindingPath: string, issues: AiHtmlContractIssue[]) {
  if (input === undefined) return;
  if (!Array.isArray(input)) {
    issue(issues, `${bindingPath}.sort`, 'SORT_ARRAY_REQUIRED', 'sort 必须是数组');
    return;
  }
  input.forEach((raw, index) => {
    const path = `${bindingPath}.sort[${index}]`;
    if (!isRecord(raw)) {
      issue(issues, path, 'SORT_OBJECT_REQUIRED', '排序条件必须是对象');
      return;
    }
    rejectUnknownKeys(raw, SORT_KEYS, path, issues);
    requiredFieldCode(raw.field, `${path}.field`, issues);
    if (raw.direction !== 'asc' && raw.direction !== 'desc') issue(issues, `${path}.direction`, 'SORT_DIRECTION_INVALID', '排序方向必须是 asc 或 desc');
  });
}

function validateRefreshPolicy(input: unknown, issues: AiHtmlContractIssue[]) {
  if (!isRecord(input)) {
    issue(issues, 'refreshPolicy', 'REFRESH_POLICY_REQUIRED', 'refreshPolicy 必须是对象');
    return;
  }
  rejectUnknownKeys(input, REFRESH_KEYS, 'refreshPolicy', issues);
  if (input.mode !== 'manual' && input.mode !== 'on_open' && input.mode !== 'interval') {
    issue(issues, 'refreshPolicy.mode', 'REFRESH_MODE_INVALID', '刷新模式不受支持');
    return;
  }
  if (input.mode === 'interval') boundedInteger(input.intervalSeconds, 30, 86400, 'refreshPolicy.intervalSeconds', issues);
  else if (input.intervalSeconds !== undefined) issue(issues, 'refreshPolicy.intervalSeconds', 'REFRESH_INTERVAL_UNEXPECTED', '非 interval 模式不能设置刷新间隔');
}

function validateTextArray(input: unknown, path: string, issues: AiHtmlContractIssue[]) {
  if (!Array.isArray(input)) {
    issue(issues, path, 'TEXT_ARRAY_REQUIRED', `${path} 必须是数组`);
    return 0;
  }
  const values = new Set<string>();
  input.forEach((value, index) => {
    requiredFieldCode(value, `${path}[${index}]`, issues);
    const text = String(value ?? '');
    if (values.has(text)) issue(issues, `${path}[${index}]`, 'ARRAY_VALUE_DUPLICATE', `${text} 重复`);
    values.add(text);
  });
  return input.length;
}

function requiredFieldCode(value: unknown, path: string, issues: AiHtmlContractIssue[]) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 128 || /[\u0000-\u001f]/.test(text)) {
    issue(issues, path, 'FIELD_CODE_INVALID', '字段编码必须为 1-128 个非控制字符');
  }
}

function requiredSafeId(value: unknown, path: string, issues: AiHtmlContractIssue[]) {
  if (!SAFE_ID_PATTERN.test(String(value ?? ''))) issue(issues, path, 'SAFE_ID_REQUIRED', '必须是以字母开头的安全标识符');
}

function requiredText(value: unknown, path: string, issues: AiHtmlContractIssue[]) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > 256 || /[\u0000-\u001f]/.test(text)) issue(issues, path, 'TEXT_REQUIRED', '必须是 1-256 个非控制字符');
}

function boundedInteger(value: unknown, min: number, max: number, path: string, issues: AiHtmlContractIssue[]) {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    issue(issues, path, 'INTEGER_OUT_OF_RANGE', `必须是 ${min}-${max} 之间的整数`);
  }
}

function isSafeRelativeAssetPath(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 256) return false;
  if (value.startsWith('/') || value.startsWith('\\') || value.includes('\\')) return false;
  if (value.split('/').includes('..')) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  return !/[\u0000-\u001f?#]/.test(value);
}

function rejectUnknownKeys(value: Record<string, unknown>, allowed: Set<string>, path: string, issues: AiHtmlContractIssue[]) {
  Object.keys(value).forEach((key) => {
    if (!allowed.has(key)) issue(issues, path ? `${path}.${key}` : key, 'UNKNOWN_FIELD', `不支持字段 ${key}`);
  });
}

function issue(issues: AiHtmlContractIssue[], path: string, code: string, message: string) {
  issues.push({ path, code, message });
}

function invalidRoot<T>(code: string, message: string): AiHtmlValidationResult<T> {
  return { ok: false, issues: [{ path: '', code, message }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
