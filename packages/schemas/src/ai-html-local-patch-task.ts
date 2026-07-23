import type {
  AiHtmlContractIssue,
  AiHtmlValidationResult,
} from "./ai-html-runtime.js";
import {
  validateAiHtmlLocalPatchProposalDescriptor,
  type AiHtmlLocalPatchProposalDescriptor,
} from "./ai-html-local-patch.js";

export const AI_HTML_LOCAL_PATCH_TASK_SCHEMA_VERSION = 1 as const;
export const AI_HTML_LOCAL_PATCH_TASK_TYPE = "local_patch" as const;

export type AiHtmlLocalPatchTaskStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export type AiHtmlLocalPatchTaskDescriptor = {
  schemaVersion: typeof AI_HTML_LOCAL_PATCH_TASK_SCHEMA_VERSION;
  taskType: typeof AI_HTML_LOCAL_PATCH_TASK_TYPE;
  id: string;
  status: AiHtmlLocalPatchTaskStatus;
  progressPercent: number;
  totalTimeoutMs: number;
  source: {
    assetId: string;
    assetVersionId: string;
    bundleFingerprint: string;
    editIndexFingerprint: string;
    blockId: string;
    nodeId: string | null;
    contextFingerprint: string;
    contextByteLength: number;
  };
  provider: {
    id: string;
    model: string;
    configRevision: string;
    requestId: string | null;
    finishReason: string | null;
  };
  prompt: {
    fingerprint: string;
    length: number;
    templateVersion: string;
  };
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    providerLatencyMs: number | null;
    totalLatencyMs: number | null;
  };
  error: {
    code: string;
    category: string;
    retryable: boolean;
  } | null;
  proposal: AiHtmlLocalPatchProposalDescriptor | null;
  patchFingerprint: string | null;
  cancelRequestedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

const ROOT_KEYS = new Set([
  "schemaVersion",
  "taskType",
  "id",
  "status",
  "progressPercent",
  "totalTimeoutMs",
  "source",
  "provider",
  "prompt",
  "usage",
  "error",
  "proposal",
  "patchFingerprint",
  "cancelRequestedAt",
  "startedAt",
  "finishedAt",
  "createdAt",
]);
const SOURCE_KEYS = new Set([
  "assetId",
  "assetVersionId",
  "bundleFingerprint",
  "editIndexFingerprint",
  "blockId",
  "nodeId",
  "contextFingerprint",
  "contextByteLength",
]);
const PROVIDER_KEYS = new Set([
  "id",
  "model",
  "configRevision",
  "requestId",
  "finishReason",
]);
const PROMPT_KEYS = new Set(["fingerprint", "length", "templateVersion"]);
const USAGE_KEYS = new Set([
  "promptTokens",
  "completionTokens",
  "totalTokens",
  "providerLatencyMs",
  "totalLatencyMs",
]);
const ERROR_KEYS = new Set(["code", "category", "retryable"]);
const STATUSES = new Set<AiHtmlLocalPatchTaskStatus>([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const NODE_ID_PATTERN = /^(?:block|edit):[A-Za-z][A-Za-z0-9_:-]{0,255}$/;
const POSITIVE_ID_PATTERN = /^[1-9][0-9]*$/;
const CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,95}$/;
const CATEGORY_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;

export function validateAiHtmlLocalPatchTaskDescriptor(
  input: unknown,
): AiHtmlValidationResult<AiHtmlLocalPatchTaskDescriptor> {
  if (!isRecord(input)) {
    return invalid(
      "LOCAL_PATCH_TASK_OBJECT_REQUIRED",
      "局部补丁任务必须是对象",
    );
  }
  const issues: AiHtmlContractIssue[] = [];
  rejectUnknown(input, ROOT_KEYS, "", issues);
  exact(
    input.schemaVersion,
    AI_HTML_LOCAL_PATCH_TASK_SCHEMA_VERSION,
    "schemaVersion",
    "LOCAL_PATCH_TASK_VERSION_INVALID",
    issues,
  );
  exact(
    input.taskType,
    AI_HTML_LOCAL_PATCH_TASK_TYPE,
    "taskType",
    "LOCAL_PATCH_TASK_TYPE_INVALID",
    issues,
  );
  positiveId(input.id, "id", issues);
  const status = String(input.status ?? "") as AiHtmlLocalPatchTaskStatus;
  if (!STATUSES.has(status)) {
    add(issues, "status", "LOCAL_PATCH_TASK_STATUS_INVALID", "任务状态无效");
  }
  integer(input.progressPercent, 0, 100, "progressPercent", issues);
  integer(input.totalTimeoutMs, 1_000, 600_000, "totalTimeoutMs", issues);
  validateSource(input.source, issues);
  validateProvider(input.provider, issues);
  validatePrompt(input.prompt, issues);
  validateUsage(input.usage, issues);
  validateError(input.error, status, issues);
  validateProposalState(input, status, issues);
  optionalDate(input.cancelRequestedAt, "cancelRequestedAt", issues);
  optionalDate(input.startedAt, "startedAt", issues);
  optionalDate(input.finishedAt, "finishedAt", issues);
  date(input.createdAt, "createdAt", issues);
  validateLifecycle(input, status, issues);
  return issues.length
    ? { ok: false, issues }
    : { ok: true, value: input as unknown as AiHtmlLocalPatchTaskDescriptor };
}

function validateSource(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(
      issues,
      "source",
      "LOCAL_PATCH_TASK_SOURCE_REQUIRED",
      "任务来源不能为空",
    );
    return;
  }
  rejectUnknown(input, SOURCE_KEYS, "source", issues);
  positiveId(input.assetId, "source.assetId", issues);
  positiveId(input.assetVersionId, "source.assetVersionId", issues);
  fingerprint(input.bundleFingerprint, "source.bundleFingerprint", issues);
  fingerprint(
    input.editIndexFingerprint,
    "source.editIndexFingerprint",
    issues,
  );
  safeId(input.blockId, "source.blockId", issues);
  if (input.nodeId !== null) nodeId(input.nodeId, "source.nodeId", issues);
  fingerprint(input.contextFingerprint, "source.contextFingerprint", issues);
  integer(
    input.contextByteLength,
    1,
    256 * 1024,
    "source.contextByteLength",
    issues,
  );
}

function validateProvider(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(
      issues,
      "provider",
      "LOCAL_PATCH_TASK_PROVIDER_REQUIRED",
      "Provider 信息不能为空",
    );
    return;
  }
  rejectUnknown(input, PROVIDER_KEYS, "provider", issues);
  positiveId(input.id, "provider.id", issues);
  text(input.model, "provider.model", 128, issues);
  positiveId(input.configRevision, "provider.configRevision", issues);
  optionalText(input.requestId, "provider.requestId", 64, issues);
  optionalText(input.finishReason, "provider.finishReason", 64, issues);
}

function validatePrompt(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(
      issues,
      "prompt",
      "LOCAL_PATCH_TASK_PROMPT_REQUIRED",
      "提示词元数据不能为空",
    );
    return;
  }
  rejectUnknown(input, PROMPT_KEYS, "prompt", issues);
  fingerprint(input.fingerprint, "prompt.fingerprint", issues);
  integer(input.length, 1, 4_000, "prompt.length", issues);
  text(input.templateVersion, "prompt.templateVersion", 64, issues);
}

function validateUsage(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(issues, "usage", "LOCAL_PATCH_TASK_USAGE_REQUIRED", "用量信息不能为空");
    return;
  }
  rejectUnknown(input, USAGE_KEYS, "usage", issues);
  for (const key of [
    "promptTokens",
    "completionTokens",
    "totalTokens",
  ] as const) {
    integer(input[key], 0, Number.MAX_SAFE_INTEGER, `usage.${key}`, issues);
  }
  optionalInteger(input.providerLatencyMs, "usage.providerLatencyMs", issues);
  optionalInteger(input.totalLatencyMs, "usage.totalLatencyMs", issues);
}

function validateError(
  input: unknown,
  status: AiHtmlLocalPatchTaskStatus,
  issues: AiHtmlContractIssue[],
): void {
  if (status !== "failed") {
    if (input !== null) {
      add(
        issues,
        "error",
        "LOCAL_PATCH_TASK_ERROR_STATE_INVALID",
        "非失败任务不能包含错误",
      );
    }
    return;
  }
  if (!isRecord(input)) {
    add(
      issues,
      "error",
      "LOCAL_PATCH_TASK_ERROR_REQUIRED",
      "失败任务必须包含错误",
    );
    return;
  }
  rejectUnknown(input, ERROR_KEYS, "error", issues);
  if (!CODE_PATTERN.test(String(input.code ?? ""))) {
    add(
      issues,
      "error.code",
      "LOCAL_PATCH_TASK_ERROR_CODE_INVALID",
      "错误码无效",
    );
  }
  if (!CATEGORY_PATTERN.test(String(input.category ?? ""))) {
    add(
      issues,
      "error.category",
      "LOCAL_PATCH_TASK_ERROR_CATEGORY_INVALID",
      "错误分类无效",
    );
  }
  if (typeof input.retryable !== "boolean") {
    add(
      issues,
      "error.retryable",
      "LOCAL_PATCH_TASK_RETRYABLE_INVALID",
      "重试标志无效",
    );
  }
}

function validateProposalState(
  task: Record<string, unknown>,
  status: AiHtmlLocalPatchTaskStatus,
  issues: AiHtmlContractIssue[],
): void {
  if (status !== "succeeded") {
    if (task.proposal !== null || task.patchFingerprint !== null) {
      add(
        issues,
        "proposal",
        "LOCAL_PATCH_TASK_PROPOSAL_STATE_INVALID",
        "非成功任务不能包含提案",
      );
    }
    return;
  }
  const proposal = validateAiHtmlLocalPatchProposalDescriptor(task.proposal);
  if (!proposal.ok) {
    add(
      issues,
      "proposal",
      "LOCAL_PATCH_TASK_PROPOSAL_INVALID",
      "成功任务提案无效",
    );
    return;
  }
  fingerprint(task.patchFingerprint, "patchFingerprint", issues);
  if (task.patchFingerprint !== proposal.value.patchFingerprint) {
    add(
      issues,
      "patchFingerprint",
      "LOCAL_PATCH_TASK_PATCH_FINGERPRINT_MISMATCH",
      "任务与提案指纹不一致",
    );
  }
  if (isRecord(task.source)) {
    for (const key of [
      "assetId",
      "assetVersionId",
      "bundleFingerprint",
      "editIndexFingerprint",
      "blockId",
      "nodeId",
      "contextFingerprint",
    ] as const) {
      if (task.source[key] !== proposal.value.source[key]) {
        add(
          issues,
          `proposal.source.${key}`,
          "LOCAL_PATCH_TASK_SOURCE_MISMATCH",
          "任务与提案来源不一致",
        );
      }
    }
  }
}

function validateLifecycle(
  task: Record<string, unknown>,
  status: AiHtmlLocalPatchTaskStatus,
  issues: AiHtmlContractIssue[],
): void {
  if (status === "queued") {
    if (
      task.progressPercent !== 0 ||
      task.startedAt !== null ||
      task.finishedAt !== null
    ) {
      add(
        issues,
        "status",
        "LOCAL_PATCH_TASK_LIFECYCLE_INVALID",
        "排队状态无效",
      );
    }
  } else if (status === "running") {
    if (
      Number(task.progressPercent) < 1 ||
      Number(task.progressPercent) > 99 ||
      task.startedAt === null ||
      task.finishedAt !== null
    ) {
      add(
        issues,
        "status",
        "LOCAL_PATCH_TASK_LIFECYCLE_INVALID",
        "运行状态无效",
      );
    }
  } else if (task.finishedAt === null) {
    add(
      issues,
      "finishedAt",
      "LOCAL_PATCH_TASK_FINISHED_AT_REQUIRED",
      "终态缺少完成时间",
    );
  }
  if (status === "succeeded" && task.progressPercent !== 100) {
    add(
      issues,
      "progressPercent",
      "LOCAL_PATCH_TASK_PROGRESS_INVALID",
      "成功任务进度必须为 100",
    );
  }
}

function positiveId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!POSITIVE_ID_PATTERN.test(String(value ?? ""))) {
    add(
      issues,
      path,
      "LOCAL_PATCH_TASK_POSITIVE_ID_REQUIRED",
      "必须是正整数标识",
    );
  }
}

function safeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!SAFE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_TASK_SAFE_ID_REQUIRED", "必须是安全标识符");
  }
}

function nodeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!NODE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_TASK_NODE_ID_INVALID", "节点标识无效");
  }
}

function fingerprint(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!SHA256_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_TASK_FINGERPRINT_INVALID", "指纹格式无效");
  }
}

function integer(
  value: unknown,
  min: number,
  max: number,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < min ||
    Number(value) > max
  ) {
    add(issues, path, "LOCAL_PATCH_TASK_INTEGER_INVALID", "整数值无效");
  }
}

function optionalInteger(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (value !== null) integer(value, 0, Number.MAX_SAFE_INTEGER, path, issues);
}

function text(
  value: unknown,
  path: string,
  max: number,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    add(issues, path, "LOCAL_PATCH_TASK_TEXT_INVALID", "文本值无效");
  }
}

function optionalText(
  value: unknown,
  path: string,
  max: number,
  issues: AiHtmlContractIssue[],
): void {
  if (value !== null) text(value, path, max, issues);
}

function date(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !value || Number.isNaN(Date.parse(value))) {
    add(issues, path, "LOCAL_PATCH_TASK_DATE_INVALID", "时间值无效");
  }
}

function optionalDate(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (value !== null) date(value, path, issues);
}

function exact(
  value: unknown,
  expected: unknown,
  path: string,
  code: string,
  issues: AiHtmlContractIssue[],
): void {
  if (value !== expected) add(issues, path, code, "固定合同值无效");
}

function rejectUnknown(
  input: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  Object.keys(input).forEach((key) => {
    if (!allowed.has(key)) {
      add(
        issues,
        path ? `${path}.${key}` : key,
        "UNKNOWN_FIELD",
        "存在未声明字段",
      );
    }
  });
}

function add(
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
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
