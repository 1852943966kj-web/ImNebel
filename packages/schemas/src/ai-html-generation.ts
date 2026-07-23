import {
  validateAiHtmlArtifactManifest,
  type AiHtmlArtifactManifest,
  type AiHtmlContractIssue,
  type AiHtmlValidationResult,
} from "./ai-html-runtime.js";
import type { AiSemanticContextV1 } from "./ai-semantic-context.js";

export const AI_HTML_GENERATION_BUNDLE_SCHEMA_VERSION = 1 as const;
export const AI_HTML_GENERATION_PENDING_COMPILER_VERSION =
  "pending-m2-05" as const;
export const AI_HTML_GENERATION_MAX_HTML_BYTES = 2 * 1024 * 1024;
export const AI_HTML_GENERATION_MAX_STYLES_BYTES = 1024 * 1024;
export const AI_HTML_GENERATION_MAX_INTERACTION_PLAN_BYTES = 512 * 1024;
export const AI_HTML_GENERATION_MAX_BUNDLE_BYTES = 4 * 1024 * 1024;

export type AiHtmlInteractionAction = {
  actionId: string;
  trigger: "click" | "change" | "submit";
  sourceBlockId: string;
  operation: "set_filter" | "clear_filter" | "refresh_query" | "focus_block";
  targetBlockIds: string[];
  queryId?: string;
  field?: string;
};

export type AiHtmlInteractionPlan = {
  schemaVersion: 1;
  actions: AiHtmlInteractionAction[];
};

export type AiHtmlGenerationCandidateBundle = {
  schemaVersion: typeof AI_HTML_GENERATION_BUNDLE_SCHEMA_VERSION;
  html: string;
  styles: string;
  interactionPlan: AiHtmlInteractionPlan;
  manifest: AiHtmlArtifactManifest;
};

const BUNDLE_KEYS = new Set([
  "schemaVersion",
  "html",
  "styles",
  "interactionPlan",
  "manifest",
]);
const PLAN_KEYS = new Set(["schemaVersion", "actions"]);
const ACTION_KEYS = new Set([
  "actionId",
  "trigger",
  "sourceBlockId",
  "operation",
  "targetBlockIds",
  "queryId",
  "field",
]);
const TRIGGERS = new Set(["click", "change", "submit"]);
const OPERATIONS = new Set([
  "set_filter",
  "clear_filter",
  "refresh_query",
  "focus_block",
]);
const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const MAX_ACTIONS = 512;

export function validateAiHtmlGenerationCandidateBundle(
  input: unknown,
): AiHtmlValidationResult<AiHtmlGenerationCandidateBundle> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) {
    return invalid("CANDIDATE_BUNDLE_OBJECT_REQUIRED", "候选资产包必须是对象");
  }
  rejectUnknownKeys(input, BUNDLE_KEYS, "", issues);
  if (input.schemaVersion !== AI_HTML_GENERATION_BUNDLE_SCHEMA_VERSION) {
    issue(
      issues,
      "schemaVersion",
      "CANDIDATE_SCHEMA_VERSION_UNSUPPORTED",
      `仅支持 schemaVersion=${AI_HTML_GENERATION_BUNDLE_SCHEMA_VERSION}`,
    );
  }
  validateTextAsset(
    input.html,
    "html",
    AI_HTML_GENERATION_MAX_HTML_BYTES,
    issues,
  );
  validateTextAsset(
    input.styles,
    "styles",
    AI_HTML_GENERATION_MAX_STYLES_BYTES,
    issues,
  );
  validateInteractionPlan(input.interactionPlan, issues);

  const manifest = validateAiHtmlArtifactManifest(input.manifest);
  if (!manifest.ok) {
    manifest.issues.forEach((manifestIssue) =>
      issue(
        issues,
        manifestIssue.path ? `manifest.${manifestIssue.path}` : "manifest",
        manifestIssue.code,
        manifestIssue.message,
      ),
    );
  } else if (
    manifest.value.runtime.compilerVersion !==
    AI_HTML_GENERATION_PENDING_COMPILER_VERSION
  ) {
    issue(
      issues,
      "manifest.runtime.compilerVersion",
      "CANDIDATE_RUNTIME_NOT_PENDING",
      `候选资产必须使用 ${AI_HTML_GENERATION_PENDING_COMPILER_VERSION}，不能声明为已可信编译`,
    );
  }

  const byteLength = utf8Bytes(JSON.stringify(input));
  if (byteLength > AI_HTML_GENERATION_MAX_BUNDLE_BYTES) {
    issue(
      issues,
      "",
      "CANDIDATE_BUNDLE_TOO_LARGE",
      `候选资产包不能超过 ${AI_HTML_GENERATION_MAX_BUNDLE_BYTES} 字节`,
    );
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlGenerationCandidateBundle };
}

export function validateAiHtmlInteractionPlan(
  input: unknown,
): AiHtmlValidationResult<AiHtmlInteractionPlan> {
  const issues: AiHtmlContractIssue[] = [];
  validateInteractionPlan(input, issues);
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: input as AiHtmlInteractionPlan };
}

export function validateAiHtmlGenerationCandidateAgainstContext(
  input: unknown,
  context: AiSemanticContextV1,
  semanticModelVersionReference: string,
): AiHtmlValidationResult<AiHtmlGenerationCandidateBundle> {
  const base = validateAiHtmlGenerationCandidateBundle(input);
  if (!base.ok) return base;

  const issues: AiHtmlContractIssue[] = [];
  const bundle = base.value;
  const manifest = bundle.manifest;
  if (manifest.semanticModelVersion !== semanticModelVersionReference) {
    issue(
      issues,
      "manifest.semanticModelVersion",
      "SEMANTIC_VERSION_MISMATCH",
      "候选资产包必须引用当前确认的语义版本",
    );
  }

  const entityCodes = new Set(context.entities.map((entity) => entity.code));
  const fieldCodes = new Set(
    context.entities.flatMap((entity) =>
      entity.fields.map((field) => field.code),
    ),
  );
  const blockIds = new Set(manifest.blocks.map((block) => block.blockId));
  const queryIds = new Set(
    manifest.queryBindings.map((binding) => binding.queryId),
  );

  manifest.queryBindings.forEach((binding, bindingIndex) => {
    const path = `manifest.queryBindings[${bindingIndex}]`;
    if (!entityCodes.has(binding.source)) {
      issue(
        issues,
        `${path}.source`,
        "QUERY_SOURCE_NOT_IN_CONTEXT",
        `数据实体 ${binding.source} 不在确认上下文中`,
      );
    }
    const references = [
      ...binding.fields.map((field, index) => ({
        field,
        path: `${path}.fields[${index}]`,
      })),
      ...binding.dimensions.map((field, index) => ({
        field,
        path: `${path}.dimensions[${index}]`,
      })),
      ...binding.measures.map((measure, index) => ({
        field: measure.field,
        path: `${path}.measures[${index}].field`,
      })),
      ...binding.defaultFilters.map((filter, index) => ({
        field: filter.field,
        path: `${path}.defaultFilters[${index}].field`,
      })),
      ...(binding.sort ?? []).map((sort, index) => ({
        field: sort.field,
        path: `${path}.sort[${index}].field`,
      })),
    ];
    references.forEach((reference) => {
      if (!fieldCodes.has(reference.field)) {
        issue(
          issues,
          reference.path,
          "QUERY_FIELD_NOT_IN_CONTEXT",
          `字段 ${reference.field} 不在确认上下文中`,
        );
      }
    });
  });

  bundle.interactionPlan.actions.forEach((action, actionIndex) => {
    const path = `interactionPlan.actions[${actionIndex}]`;
    if (!blockIds.has(action.sourceBlockId)) {
      issue(
        issues,
        `${path}.sourceBlockId`,
        "INTERACTION_SOURCE_BLOCK_NOT_FOUND",
        `来源区块 ${action.sourceBlockId} 不在 manifest 中`,
      );
    }
    action.targetBlockIds.forEach((blockId, targetIndex) => {
      if (!blockIds.has(blockId)) {
        issue(
          issues,
          `${path}.targetBlockIds[${targetIndex}]`,
          "INTERACTION_TARGET_BLOCK_NOT_FOUND",
          `目标区块 ${blockId} 不在 manifest 中`,
        );
      }
    });
    if (action.queryId && !queryIds.has(action.queryId)) {
      issue(
        issues,
        `${path}.queryId`,
        "INTERACTION_QUERY_NOT_FOUND",
        `查询绑定 ${action.queryId} 不在 manifest 中`,
      );
    }
    if (action.field && !fieldCodes.has(action.field)) {
      issue(
        issues,
        `${path}.field`,
        "INTERACTION_FIELD_NOT_IN_CONTEXT",
        `字段 ${action.field} 不在确认上下文中`,
      );
    }
    if (action.operation === "set_filter" && !action.field) {
      issue(
        issues,
        `${path}.field`,
        "INTERACTION_FILTER_FIELD_REQUIRED",
        "set_filter 操作必须声明字段",
      );
    }
    if (action.operation === "refresh_query" && !action.queryId) {
      issue(
        issues,
        `${path}.queryId`,
        "INTERACTION_QUERY_REQUIRED",
        "refresh_query 操作必须声明 queryId",
      );
    }
  });

  if (issues.length) return { ok: false, issues };
  return { ok: true, value: bundle };
}

function validateInteractionPlan(
  input: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    issue(
      issues,
      "interactionPlan",
      "INTERACTION_PLAN_OBJECT_REQUIRED",
      "interactionPlan 必须是对象",
    );
    return;
  }
  rejectUnknownKeys(input, PLAN_KEYS, "interactionPlan", issues);
  if (input.schemaVersion !== 1) {
    issue(
      issues,
      "interactionPlan.schemaVersion",
      "INTERACTION_PLAN_VERSION_UNSUPPORTED",
      "仅支持 interactionPlan schemaVersion=1",
    );
  }
  if (!Array.isArray(input.actions) || input.actions.length > MAX_ACTIONS) {
    issue(
      issues,
      "interactionPlan.actions",
      "INTERACTION_ACTIONS_INVALID",
      `actions 必须是长度不超过 ${MAX_ACTIONS} 的数组`,
    );
    return;
  }
  const actionIds = new Set<string>();
  input.actions.forEach((raw, index) => {
    const path = `interactionPlan.actions[${index}]`;
    if (!isRecord(raw)) {
      issue(
        issues,
        path,
        "INTERACTION_ACTION_OBJECT_REQUIRED",
        "动作必须是对象",
      );
      return;
    }
    rejectUnknownKeys(raw, ACTION_KEYS, path, issues);
    requiredSafeId(raw.actionId, `${path}.actionId`, issues);
    const actionId = String(raw.actionId ?? "");
    if (actionIds.has(actionId)) {
      issue(
        issues,
        `${path}.actionId`,
        "INTERACTION_ACTION_ID_DUPLICATE",
        `actionId ${actionId} 重复`,
      );
    }
    actionIds.add(actionId);
    if (!TRIGGERS.has(String(raw.trigger))) {
      issue(
        issues,
        `${path}.trigger`,
        "INTERACTION_TRIGGER_INVALID",
        "触发方式无效",
      );
    }
    requiredSafeId(raw.sourceBlockId, `${path}.sourceBlockId`, issues);
    if (!OPERATIONS.has(String(raw.operation))) {
      issue(
        issues,
        `${path}.operation`,
        "INTERACTION_OPERATION_INVALID",
        "交互操作不受支持",
      );
    }
    if (!Array.isArray(raw.targetBlockIds)) {
      issue(
        issues,
        `${path}.targetBlockIds`,
        "INTERACTION_TARGETS_ARRAY_REQUIRED",
        "targetBlockIds 必须是数组",
      );
    } else {
      const targets = new Set<string>();
      raw.targetBlockIds.forEach((value, targetIndex) => {
        requiredSafeId(value, `${path}.targetBlockIds[${targetIndex}]`, issues);
        const target = String(value ?? "");
        if (targets.has(target)) {
          issue(
            issues,
            `${path}.targetBlockIds[${targetIndex}]`,
            "INTERACTION_TARGET_DUPLICATE",
            `目标区块 ${target} 重复`,
          );
        }
        targets.add(target);
      });
    }
    if (raw.queryId !== undefined) {
      requiredSafeId(raw.queryId, `${path}.queryId`, issues);
    }
    if (raw.field !== undefined) {
      requiredFieldCode(raw.field, `${path}.field`, issues);
    }
  });
  const planBytes = utf8Bytes(JSON.stringify(input));
  if (planBytes > AI_HTML_GENERATION_MAX_INTERACTION_PLAN_BYTES) {
    issue(
      issues,
      "interactionPlan",
      "INTERACTION_PLAN_TOO_LARGE",
      `interactionPlan 不能超过 ${AI_HTML_GENERATION_MAX_INTERACTION_PLAN_BYTES} 字节`,
    );
  }
}

function validateTextAsset(
  value: unknown,
  path: string,
  maxBytes: number,
  issues: AiHtmlContractIssue[],
): void {
  if (typeof value !== "string" || !value.trim()) {
    issue(
      issues,
      path,
      "CANDIDATE_TEXT_ASSET_REQUIRED",
      `${path} 必须是非空文本`,
    );
    return;
  }
  if (utf8Bytes(value) > maxBytes) {
    issue(
      issues,
      path,
      "CANDIDATE_TEXT_ASSET_TOO_LARGE",
      `${path} 不能超过 ${maxBytes} 字节`,
    );
  }
}

function requiredSafeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!SAFE_ID_PATTERN.test(String(value ?? ""))) {
    issue(issues, path, "SAFE_ID_REQUIRED", "必须是以字母开头的安全标识符");
  }
}

function requiredFieldCode(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  const text = String(value ?? "").trim();
  if (!text || text.length > 128 || /[\u0000-\u001f]/u.test(text)) {
    issue(issues, path, "FIELD_CODE_INVALID", "字段编码格式无效");
  }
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

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
