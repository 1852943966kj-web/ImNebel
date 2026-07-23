import { stableFingerprint } from "./dashboard-sync.js";
import type {
  AiHtmlBlockKind,
  AiHtmlContractIssue,
  AiHtmlValidationResult,
} from "./ai-html-runtime.js";
import type {
  AiHtmlInteractionDependencyIndex,
  AiHtmlQueryDependencyIndex,
} from "./ai-html-edit-session.js";

export const AI_HTML_LOCAL_PATCH_SCHEMA_VERSION = 1 as const;
export const AI_HTML_LOCAL_PATCH_CONTEXT_MODE = "local_patch_context" as const;
export const AI_HTML_LOCAL_PATCH_PROPOSAL_MODE =
  "local_patch_proposal" as const;
export const AI_HTML_LOCAL_PATCH_TEMPLATE_VERSION =
  "ai-html-local-patch.v1" as const;
export const AI_HTML_LOCAL_PATCH_MAX_PROMPT_LENGTH = 4_000;
export const AI_HTML_LOCAL_PATCH_MAX_CONTEXT_BYTES = 256 * 1024;
export const AI_HTML_LOCAL_PATCH_MAX_OUTPUT_BYTES = 256 * 1024;
export const AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES = [
  "background-color",
  "border-color",
  "border-radius",
  "box-shadow",
  "color",
  "font-weight",
  "outline-color",
  "padding",
] as const;

export type AiHtmlLocalPatchStyleProperty =
  (typeof AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES)[number];

export type AiHtmlLocalPatchSource = {
  assetId: string;
  assetVersionId: string;
  bundleFingerprint: string;
  editIndexFingerprint: string;
  blockId: string;
  nodeId: string | null;
};

export type AiHtmlLocalPatchEditableNode = {
  nodeId: string;
  role: "block_root" | "text";
  editKey: string | null;
  tagName: string;
  textPreview: string | null;
};

export type AiHtmlLocalPatchContextDescriptor = {
  schemaVersion: typeof AI_HTML_LOCAL_PATCH_SCHEMA_VERSION;
  mode: typeof AI_HTML_LOCAL_PATCH_CONTEXT_MODE;
  source: AiHtmlLocalPatchSource;
  block: {
    label: string;
    kind: AiHtmlBlockKind;
    htmlFragment: string;
    editableNodes: AiHtmlLocalPatchEditableNode[];
    queryDependencies: AiHtmlQueryDependencyIndex[];
    interactionDependencies: AiHtmlInteractionDependencyIndex[];
  };
  policy: {
    scope: "selected_block";
    wholeDocumentIncluded: false;
    realDataIncluded: false;
    trustedRuntimeIncluded: false;
    allowedOperations: Array<"replace_text" | "set_block_style">;
    allowedStyleProperties: AiHtmlLocalPatchStyleProperty[];
    protectedOperations: Array<"remove_query_binding" | "rebind_query">;
  };
  contextFingerprint: string;
};

export type AiHtmlLocalPatchTextChange = {
  editKey: string;
  text: string;
};

export type AiHtmlLocalPatchStyleDeclaration = {
  property: AiHtmlLocalPatchStyleProperty;
  value: string;
};

export type AiHtmlLocalPatchProtectedChange = {
  kind: "query_binding";
  operation: "remove" | "rebind";
  queryId: string;
  targetQueryId: string | null;
};

export type AiHtmlLocalPatchModelOutput = {
  schemaVersion: typeof AI_HTML_LOCAL_PATCH_SCHEMA_VERSION;
  blockId: string;
  textChanges: AiHtmlLocalPatchTextChange[];
  styleDeclarations: AiHtmlLocalPatchStyleDeclaration[];
  protectedChanges: AiHtmlLocalPatchProtectedChange[];
};

export type AiHtmlLocalPatchProposalDescriptor = {
  schemaVersion: typeof AI_HTML_LOCAL_PATCH_SCHEMA_VERSION;
  mode: typeof AI_HTML_LOCAL_PATCH_PROPOSAL_MODE;
  publishable: false;
  source: AiHtmlLocalPatchSource & { contextFingerprint: string };
  patch: AiHtmlLocalPatchModelOutput;
  impact: {
    applicable: boolean;
    changedFiles: Array<"html" | "styles">;
    changedBlockIds: string[];
    queryBindings: "unchanged" | "confirmation_required";
    requiresExplicitConfirmation: boolean;
  };
  patchFingerprint: string;
};

const SOURCE_KEYS = new Set([
  "assetId",
  "assetVersionId",
  "bundleFingerprint",
  "editIndexFingerprint",
  "blockId",
  "nodeId",
]);
const CONTEXT_ROOT_KEYS = new Set([
  "schemaVersion",
  "mode",
  "source",
  "block",
  "policy",
  "contextFingerprint",
]);
const CONTEXT_BLOCK_KEYS = new Set([
  "label",
  "kind",
  "htmlFragment",
  "editableNodes",
  "queryDependencies",
  "interactionDependencies",
]);
const CONTEXT_NODE_KEYS = new Set([
  "nodeId",
  "role",
  "editKey",
  "tagName",
  "textPreview",
]);
const POLICY_KEYS = new Set([
  "scope",
  "wholeDocumentIncluded",
  "realDataIncluded",
  "trustedRuntimeIncluded",
  "allowedOperations",
  "allowedStyleProperties",
  "protectedOperations",
]);
const MODEL_OUTPUT_KEYS = new Set([
  "schemaVersion",
  "blockId",
  "textChanges",
  "styleDeclarations",
  "protectedChanges",
]);
const TEXT_CHANGE_KEYS = new Set(["editKey", "text"]);
const STYLE_DECLARATION_KEYS = new Set(["property", "value"]);
const PROTECTED_CHANGE_KEYS = new Set([
  "kind",
  "operation",
  "queryId",
  "targetQueryId",
]);
const PROPOSAL_ROOT_KEYS = new Set([
  "schemaVersion",
  "mode",
  "publishable",
  "source",
  "patch",
  "impact",
  "patchFingerprint",
]);
const PROPOSAL_SOURCE_KEYS = new Set([...SOURCE_KEYS, "contextFingerprint"]);
const IMPACT_KEYS = new Set([
  "applicable",
  "changedFiles",
  "changedBlockIds",
  "queryBindings",
  "requiresExplicitConfirmation",
]);
const QUERY_KEYS = new Set([
  "queryId",
  "blockIds",
  "source",
  "fieldCodes",
  "measureAliases",
]);
const ACTION_KEYS = new Set([
  "actionId",
  "operation",
  "sourceBlockId",
  "targetBlockIds",
  "queryId",
  "field",
]);
const BLOCK_KINDS = new Set([
  "section",
  "metric",
  "visualization",
  "table",
  "filter",
  "text",
  "decoration",
  "custom",
]);
const ACTION_OPERATIONS = new Set([
  "set_filter",
  "clear_filter",
  "refresh_query",
  "focus_block",
]);
const SAFE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const POSITIVE_ID_PATTERN = /^[1-9][0-9]*$/;
const NODE_ID_PATTERN = /^(?:block|edit):[A-Za-z][A-Za-z0-9_:-]{0,255}$/;
const TAG_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const SHA256_PATTERN = /^sha256:[0-9a-f]{64}$/;
const STYLE_PROPERTIES = new Set<string>(
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
);
const UNSAFE_STYLE_VALUE_PATTERN =
  /url\s*\(|@import|expression\s*\(|javascript:|var\s*\(|[<>]/i;

export function computeAiHtmlLocalPatchContextFingerprint(
  input: Omit<AiHtmlLocalPatchContextDescriptor, "contextFingerprint">,
): string {
  const { contextFingerprint: _ignored, ...payload } =
    input as AiHtmlLocalPatchContextDescriptor;
  return stableFingerprint(payload);
}

export function computeAiHtmlLocalPatchProposalFingerprint(
  input: Omit<AiHtmlLocalPatchProposalDescriptor, "patchFingerprint">,
): string {
  const { patchFingerprint: _ignored, ...payload } =
    input as AiHtmlLocalPatchProposalDescriptor;
  return stableFingerprint(payload);
}

export function validateAiHtmlLocalPatchContextDescriptor(
  input: unknown,
): AiHtmlValidationResult<AiHtmlLocalPatchContextDescriptor> {
  const issues: AiHtmlContractIssue[] = [];
  if (!isRecord(input)) {
    return invalid(
      "LOCAL_PATCH_CONTEXT_OBJECT_REQUIRED",
      "局部上下文必须是对象",
    );
  }
  rejectUnknown(input, CONTEXT_ROOT_KEYS, "", issues);
  exact(
    input.schemaVersion,
    AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
    "schemaVersion",
    "LOCAL_PATCH_VERSION_INVALID",
    issues,
  );
  exact(
    input.mode,
    AI_HTML_LOCAL_PATCH_CONTEXT_MODE,
    "mode",
    "LOCAL_PATCH_CONTEXT_MODE_INVALID",
    issues,
  );
  validateSource(input.source, SOURCE_KEYS, "source", issues);
  validateContextBlock(input.block, input.source, issues);
  validatePolicy(input.policy, issues);
  fingerprint(input.contextFingerprint, "contextFingerprint", issues);
  if (
    typeof input.contextFingerprint === "string" &&
    SHA256_PATTERN.test(input.contextFingerprint) &&
    computeAiHtmlLocalPatchContextFingerprint(
      input as unknown as AiHtmlLocalPatchContextDescriptor,
    ) !== input.contextFingerprint
  ) {
    add(
      issues,
      "contextFingerprint",
      "LOCAL_PATCH_CONTEXT_FINGERPRINT_MISMATCH",
      "局部上下文指纹不一致",
    );
  }
  return issues.length
    ? { ok: false, issues }
    : {
        ok: true,
        value: input as unknown as AiHtmlLocalPatchContextDescriptor,
      };
}

export function validateAiHtmlLocalPatchModelOutput(
  input: unknown,
  context: AiHtmlLocalPatchContextDescriptor,
): AiHtmlValidationResult<AiHtmlLocalPatchModelOutput> {
  if (!isRecord(input)) {
    return invalid(
      "LOCAL_PATCH_OUTPUT_OBJECT_REQUIRED",
      "局部补丁输出必须是对象",
    );
  }
  const contextValidation = validateAiHtmlLocalPatchContextDescriptor(context);
  if (!contextValidation.ok) {
    return invalid(
      "LOCAL_PATCH_CONTEXT_INVALID",
      "局部补丁上下文未通过完整性校验",
    );
  }
  const issues: AiHtmlContractIssue[] = [];
  rejectUnknown(input, MODEL_OUTPUT_KEYS, "", issues);
  exact(
    input.schemaVersion,
    AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
    "schemaVersion",
    "LOCAL_PATCH_VERSION_INVALID",
    issues,
  );
  exact(
    input.blockId,
    context.source.blockId,
    "blockId",
    "LOCAL_PATCH_BLOCK_SCOPE_MISMATCH",
    issues,
  );
  const textChanges = validateTextChanges(input.textChanges, context, issues);
  const styleDeclarations = validateStyleDeclarations(
    input.styleDeclarations,
    issues,
  );
  const protectedChanges = validateProtectedChanges(
    input.protectedChanges,
    context,
    issues,
  );
  if (
    textChanges.length === 0 &&
    styleDeclarations.length === 0 &&
    protectedChanges.length === 0
  ) {
    add(issues, "", "LOCAL_PATCH_EMPTY", "局部补丁至少需要一项变更");
  }
  const normalized: AiHtmlLocalPatchModelOutput = {
    schemaVersion: AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
    blockId: context.source.blockId,
    textChanges: textChanges.sort((left, right) =>
      compareText(left.editKey, right.editKey),
    ),
    styleDeclarations: styleDeclarations.sort((left, right) =>
      compareText(left.property, right.property),
    ),
    protectedChanges: protectedChanges.sort((left, right) =>
      compareText(
        `${left.queryId}:${left.operation}:${left.targetQueryId ?? ""}`,
        `${right.queryId}:${right.operation}:${right.targetQueryId ?? ""}`,
      ),
    ),
  };
  return issues.length
    ? { ok: false, issues }
    : { ok: true, value: normalized };
}

export function buildAiHtmlLocalPatchProposal(
  context: AiHtmlLocalPatchContextDescriptor,
  output: unknown,
): AiHtmlValidationResult<AiHtmlLocalPatchProposalDescriptor> {
  const validation = validateAiHtmlLocalPatchModelOutput(output, context);
  if (!validation.ok) return validation;
  const patch = validation.value;
  const protectedChange = patch.protectedChanges.length > 0;
  const changedFiles: Array<"html" | "styles"> = [];
  if (patch.textChanges.length) changedFiles.push("html");
  if (patch.styleDeclarations.length) changedFiles.push("styles");
  const descriptor: AiHtmlLocalPatchProposalDescriptor = {
    schemaVersion: AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
    mode: AI_HTML_LOCAL_PATCH_PROPOSAL_MODE,
    publishable: false,
    source: {
      ...context.source,
      contextFingerprint: context.contextFingerprint,
    },
    patch,
    impact: {
      applicable: !protectedChange,
      changedFiles,
      changedBlockIds: [context.source.blockId],
      queryBindings: protectedChange ? "confirmation_required" : "unchanged",
      requiresExplicitConfirmation: protectedChange,
    },
    patchFingerprint: "",
  };
  descriptor.patchFingerprint =
    computeAiHtmlLocalPatchProposalFingerprint(descriptor);
  return validateAiHtmlLocalPatchProposalDescriptor(descriptor);
}

export function validateAiHtmlLocalPatchProposalDescriptor(
  input: unknown,
): AiHtmlValidationResult<AiHtmlLocalPatchProposalDescriptor> {
  if (!isRecord(input)) {
    return invalid(
      "LOCAL_PATCH_PROPOSAL_OBJECT_REQUIRED",
      "局部补丁提案必须是对象",
    );
  }
  const issues: AiHtmlContractIssue[] = [];
  rejectUnknown(input, PROPOSAL_ROOT_KEYS, "", issues);
  exact(
    input.schemaVersion,
    AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
    "schemaVersion",
    "LOCAL_PATCH_VERSION_INVALID",
    issues,
  );
  exact(
    input.mode,
    AI_HTML_LOCAL_PATCH_PROPOSAL_MODE,
    "mode",
    "LOCAL_PATCH_PROPOSAL_MODE_INVALID",
    issues,
  );
  exact(
    input.publishable,
    false,
    "publishable",
    "LOCAL_PATCH_NOT_PUBLISHABLE",
    issues,
  );
  validateSource(input.source, PROPOSAL_SOURCE_KEYS, "source", issues, true);
  if (!isRecord(input.patch)) {
    add(
      issues,
      "patch",
      "LOCAL_PATCH_OUTPUT_OBJECT_REQUIRED",
      "局部补丁不能为空",
    );
  } else {
    rejectUnknown(input.patch, MODEL_OUTPUT_KEYS, "patch", issues);
    exact(
      input.patch.schemaVersion,
      AI_HTML_LOCAL_PATCH_SCHEMA_VERSION,
      "patch.schemaVersion",
      "LOCAL_PATCH_VERSION_INVALID",
      issues,
    );
    exact(
      input.patch.blockId,
      isRecord(input.source) ? input.source.blockId : undefined,
      "patch.blockId",
      "LOCAL_PATCH_BLOCK_SCOPE_MISMATCH",
      issues,
    );
    validateProposalPatchArrays(input.patch, issues);
  }
  validateImpact(input.impact, input, issues);
  fingerprint(input.patchFingerprint, "patchFingerprint", issues);
  if (
    typeof input.patchFingerprint === "string" &&
    SHA256_PATTERN.test(input.patchFingerprint) &&
    computeAiHtmlLocalPatchProposalFingerprint(
      input as unknown as AiHtmlLocalPatchProposalDescriptor,
    ) !== input.patchFingerprint
  ) {
    add(
      issues,
      "patchFingerprint",
      "LOCAL_PATCH_PROPOSAL_FINGERPRINT_MISMATCH",
      "局部补丁提案指纹不一致",
    );
  }
  return issues.length
    ? { ok: false, issues }
    : {
        ok: true,
        value: input as unknown as AiHtmlLocalPatchProposalDescriptor,
      };
}

function validateContextBlock(
  input: unknown,
  source: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!isRecord(input)) {
    add(
      issues,
      "block",
      "LOCAL_PATCH_BLOCK_REQUIRED",
      "局部区块上下文不能为空",
    );
    return;
  }
  rejectUnknown(input, CONTEXT_BLOCK_KEYS, "block", issues);
  boundedText(input.label, "block.label", 256, issues);
  if (!BLOCK_KINDS.has(String(input.kind ?? ""))) {
    add(issues, "block.kind", "LOCAL_PATCH_BLOCK_KIND_INVALID", "区块类型无效");
  }
  boundedText(
    input.htmlFragment,
    "block.htmlFragment",
    AI_HTML_LOCAL_PATCH_MAX_CONTEXT_BYTES,
    issues,
    true,
  );
  const nodeIds = new Set<string>();
  if (!Array.isArray(input.editableNodes) || input.editableNodes.length === 0) {
    add(
      issues,
      "block.editableNodes",
      "LOCAL_PATCH_NODES_REQUIRED",
      "局部上下文必须包含可编辑节点",
    );
  } else {
    input.editableNodes.forEach((node, index) => {
      const path = `block.editableNodes[${index}]`;
      if (!isRecord(node)) {
        add(issues, path, "LOCAL_PATCH_NODE_OBJECT_REQUIRED", "节点必须是对象");
        return;
      }
      rejectUnknown(node, CONTEXT_NODE_KEYS, path, issues);
      nodeId(node.nodeId, `${path}.nodeId`, issues);
      const normalizedNodeId = String(node.nodeId ?? "");
      if (nodeIds.has(normalizedNodeId)) {
        add(
          issues,
          `${path}.nodeId`,
          "LOCAL_PATCH_NODE_DUPLICATE",
          "节点标识重复",
        );
      }
      nodeIds.add(normalizedNodeId);
      const role = String(node.role ?? "");
      if (role !== "block_root" && role !== "text") {
        add(
          issues,
          `${path}.role`,
          "LOCAL_PATCH_NODE_ROLE_INVALID",
          "节点角色无效",
        );
      }
      if (role === "text") safeId(node.editKey, `${path}.editKey`, issues);
      else if (node.editKey !== null) {
        add(
          issues,
          `${path}.editKey`,
          "LOCAL_PATCH_ROOT_EDIT_KEY_INVALID",
          "根节点不能包含 editKey",
        );
      }
      if (!TAG_PATTERN.test(String(node.tagName ?? ""))) {
        add(
          issues,
          `${path}.tagName`,
          "LOCAL_PATCH_TAG_INVALID",
          "节点标签无效",
        );
      }
      if (
        node.textPreview !== null &&
        (typeof node.textPreview !== "string" ||
          node.textPreview.length > 160 ||
          hasControls(node.textPreview, false))
      ) {
        add(
          issues,
          `${path}.textPreview`,
          "LOCAL_PATCH_PREVIEW_INVALID",
          "节点文本预览无效",
        );
      }
    });
  }
  if (
    isRecord(source) &&
    source.nodeId !== null &&
    !nodeIds.has(String(source.nodeId))
  ) {
    add(
      issues,
      "source.nodeId",
      "LOCAL_PATCH_SELECTED_NODE_UNKNOWN",
      "选中节点不在当前区块上下文中",
    );
  }
  validateQueries(input.queryDependencies, source, issues);
  validateInteractions(input.interactionDependencies, source, issues);
}

function validatePolicy(input: unknown, issues: AiHtmlContractIssue[]): void {
  if (!isRecord(input)) {
    add(
      issues,
      "policy",
      "LOCAL_PATCH_POLICY_REQUIRED",
      "局部补丁策略不能为空",
    );
    return;
  }
  rejectUnknown(input, POLICY_KEYS, "policy", issues);
  exact(
    input.scope,
    "selected_block",
    "policy.scope",
    "LOCAL_PATCH_SCOPE_INVALID",
    issues,
  );
  exact(
    input.wholeDocumentIncluded,
    false,
    "policy.wholeDocumentIncluded",
    "LOCAL_PATCH_WHOLE_DOCUMENT_FORBIDDEN",
    issues,
  );
  exact(
    input.realDataIncluded,
    false,
    "policy.realDataIncluded",
    "LOCAL_PATCH_REAL_DATA_FORBIDDEN",
    issues,
  );
  exact(
    input.trustedRuntimeIncluded,
    false,
    "policy.trustedRuntimeIncluded",
    "LOCAL_PATCH_RUNTIME_FORBIDDEN",
    issues,
  );
  exactArray(
    input.allowedOperations,
    ["replace_text", "set_block_style"],
    "policy.allowedOperations",
    issues,
  );
  exactArray(
    input.allowedStyleProperties,
    AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
    "policy.allowedStyleProperties",
    issues,
  );
  exactArray(
    input.protectedOperations,
    ["remove_query_binding", "rebind_query"],
    "policy.protectedOperations",
    issues,
  );
}

function validateTextChanges(
  input: unknown,
  context: AiHtmlLocalPatchContextDescriptor,
  issues: AiHtmlContractIssue[],
): AiHtmlLocalPatchTextChange[] {
  if (!Array.isArray(input) || input.length > 64) {
    add(
      issues,
      "textChanges",
      "LOCAL_PATCH_TEXT_CHANGES_INVALID",
      "文本变更集合无效",
    );
    return [];
  }
  const selectedNode = context.source.nodeId
    ? context.block.editableNodes.find(
        (node) => node.nodeId === context.source.nodeId,
      )
    : null;
  const allowedEditKeys = new Set(
    context.block.editableNodes
      .filter((node) => node.role === "text" && node.editKey)
      .map((node) => node.editKey as string),
  );
  if (selectedNode?.role === "text" && selectedNode.editKey) {
    allowedEditKeys.clear();
    allowedEditKeys.add(selectedNode.editKey);
  }
  const seen = new Set<string>();
  const result: AiHtmlLocalPatchTextChange[] = [];
  input.forEach((item, index) => {
    const path = `textChanges[${index}]`;
    if (!isRecord(item)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_TEXT_CHANGE_OBJECT_REQUIRED",
        "文本变更必须是对象",
      );
      return;
    }
    rejectUnknown(item, TEXT_CHANGE_KEYS, path, issues);
    const editKey = String(item.editKey ?? "");
    safeId(editKey, `${path}.editKey`, issues);
    if (!allowedEditKeys.has(editKey)) {
      add(
        issues,
        `${path}.editKey`,
        "LOCAL_PATCH_EDIT_KEY_OUT_OF_SCOPE",
        "editKey 超出选中范围",
      );
    }
    if (seen.has(editKey)) {
      add(
        issues,
        `${path}.editKey`,
        "LOCAL_PATCH_EDIT_KEY_DUPLICATE",
        "editKey 重复",
      );
    }
    seen.add(editKey);
    if (
      typeof item.text !== "string" ||
      item.text.length > 1_000 ||
      hasControls(item.text, true)
    ) {
      add(issues, `${path}.text`, "LOCAL_PATCH_TEXT_INVALID", "替换文本无效");
      return;
    }
    result.push({ editKey, text: item.text });
  });
  return result;
}

function validateStyleDeclarations(
  input: unknown,
  issues: AiHtmlContractIssue[],
): AiHtmlLocalPatchStyleDeclaration[] {
  if (!Array.isArray(input) || input.length > 32) {
    add(
      issues,
      "styleDeclarations",
      "LOCAL_PATCH_STYLES_INVALID",
      "样式声明集合无效",
    );
    return [];
  }
  const seen = new Set<string>();
  const result: AiHtmlLocalPatchStyleDeclaration[] = [];
  input.forEach((item, index) => {
    const path = `styleDeclarations[${index}]`;
    if (!isRecord(item)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_STYLE_OBJECT_REQUIRED",
        "样式声明必须是对象",
      );
      return;
    }
    rejectUnknown(item, STYLE_DECLARATION_KEYS, path, issues);
    const property = String(item.property ?? "");
    if (!STYLE_PROPERTIES.has(property)) {
      add(
        issues,
        `${path}.property`,
        "LOCAL_PATCH_STYLE_PROPERTY_FORBIDDEN",
        "样式属性未获批准",
      );
    }
    if (seen.has(property)) {
      add(
        issues,
        `${path}.property`,
        "LOCAL_PATCH_STYLE_PROPERTY_DUPLICATE",
        "样式属性重复",
      );
    }
    seen.add(property);
    const value = typeof item.value === "string" ? item.value.trim() : "";
    if (
      !value ||
      value.length > 256 ||
      hasControls(value, false) ||
      UNSAFE_STYLE_VALUE_PATTERN.test(value)
    ) {
      add(
        issues,
        `${path}.value`,
        "LOCAL_PATCH_STYLE_VALUE_INVALID",
        "样式值无效",
      );
      return;
    }
    if (STYLE_PROPERTIES.has(property)) {
      result.push({
        property: property as AiHtmlLocalPatchStyleProperty,
        value,
      });
    }
  });
  return result;
}

function validateProtectedChanges(
  input: unknown,
  context: AiHtmlLocalPatchContextDescriptor,
  issues: AiHtmlContractIssue[],
): AiHtmlLocalPatchProtectedChange[] {
  if (!Array.isArray(input) || input.length > 16) {
    add(
      issues,
      "protectedChanges",
      "LOCAL_PATCH_PROTECTED_CHANGES_INVALID",
      "受保护变更集合无效",
    );
    return [];
  }
  const boundQueryIds = new Set(
    context.block.queryDependencies.map((query) => query.queryId),
  );
  const seen = new Set<string>();
  const result: AiHtmlLocalPatchProtectedChange[] = [];
  input.forEach((item, index) => {
    const path = `protectedChanges[${index}]`;
    if (!isRecord(item)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_PROTECTED_CHANGE_OBJECT_REQUIRED",
        "受保护变更必须是对象",
      );
      return;
    }
    rejectUnknown(item, PROTECTED_CHANGE_KEYS, path, issues);
    exact(
      item.kind,
      "query_binding",
      `${path}.kind`,
      "LOCAL_PATCH_PROTECTED_KIND_INVALID",
      issues,
    );
    const operation = String(item.operation ?? "");
    if (operation !== "remove" && operation !== "rebind") {
      add(
        issues,
        `${path}.operation`,
        "LOCAL_PATCH_PROTECTED_OPERATION_INVALID",
        "受保护操作无效",
      );
    }
    const queryId = String(item.queryId ?? "");
    safeId(queryId, `${path}.queryId`, issues);
    if (!boundQueryIds.has(queryId)) {
      add(
        issues,
        `${path}.queryId`,
        "LOCAL_PATCH_QUERY_OUT_OF_SCOPE",
        "queryId 不属于选中区块",
      );
    }
    const targetQueryId =
      item.targetQueryId === null ? null : String(item.targetQueryId ?? "");
    if (operation === "remove" && targetQueryId !== null) {
      add(
        issues,
        `${path}.targetQueryId`,
        "LOCAL_PATCH_REMOVE_TARGET_FORBIDDEN",
        "删除绑定不能包含目标 queryId",
      );
    }
    if (
      operation === "rebind" &&
      (!targetQueryId ||
        !SAFE_ID_PATTERN.test(targetQueryId) ||
        targetQueryId === queryId)
    ) {
      add(
        issues,
        `${path}.targetQueryId`,
        "LOCAL_PATCH_REBIND_TARGET_INVALID",
        "改绑目标 queryId 无效",
      );
    }
    const key = `${queryId}:${operation}`;
    if (seen.has(key)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_PROTECTED_CHANGE_DUPLICATE",
        "受保护变更重复",
      );
    }
    seen.add(key);
    if (
      (operation === "remove" || operation === "rebind") &&
      boundQueryIds.has(queryId)
    ) {
      result.push({
        kind: "query_binding",
        operation,
        queryId,
        targetQueryId,
      });
    }
  });
  return result;
}

function validateProposalPatchArrays(
  patch: Record<string, unknown>,
  issues: AiHtmlContractIssue[],
): void {
  for (const [key, allowedKeys, max] of [
    ["textChanges", TEXT_CHANGE_KEYS, 64],
    ["styleDeclarations", STYLE_DECLARATION_KEYS, 32],
    ["protectedChanges", PROTECTED_CHANGE_KEYS, 16],
  ] as const) {
    const items = patch[key];
    if (!Array.isArray(items) || items.length > max) {
      add(issues, `patch.${key}`, "LOCAL_PATCH_ARRAY_INVALID", "补丁集合无效");
      continue;
    }
    items.forEach((item, index) => {
      if (!isRecord(item)) {
        add(
          issues,
          `patch.${key}[${index}]`,
          "LOCAL_PATCH_ITEM_OBJECT_REQUIRED",
          "补丁项必须是对象",
        );
        return;
      }
      rejectUnknown(item, allowedKeys, `patch.${key}[${index}]`, issues);
    });
  }
}

function validateImpact(
  input: unknown,
  proposal: Record<string, unknown>,
  issues: AiHtmlContractIssue[],
): void {
  if (
    !isRecord(input) ||
    !isRecord(proposal.patch) ||
    !isRecord(proposal.source)
  ) {
    add(
      issues,
      "impact",
      "LOCAL_PATCH_IMPACT_REQUIRED",
      "补丁影响摘要不能为空",
    );
    return;
  }
  rejectUnknown(input, IMPACT_KEYS, "impact", issues);
  const protectedCount = Array.isArray(proposal.patch.protectedChanges)
    ? proposal.patch.protectedChanges.length
    : 0;
  const textCount = Array.isArray(proposal.patch.textChanges)
    ? proposal.patch.textChanges.length
    : 0;
  const styleCount = Array.isArray(proposal.patch.styleDeclarations)
    ? proposal.patch.styleDeclarations.length
    : 0;
  exact(
    input.applicable,
    protectedCount === 0,
    "impact.applicable",
    "LOCAL_PATCH_APPLICABILITY_MISMATCH",
    issues,
  );
  exactArray(
    input.changedFiles,
    [...(textCount ? ["html"] : []), ...(styleCount ? ["styles"] : [])],
    "impact.changedFiles",
    issues,
  );
  exactArray(
    input.changedBlockIds,
    [String(proposal.source.blockId ?? "")],
    "impact.changedBlockIds",
    issues,
  );
  exact(
    input.queryBindings,
    protectedCount ? "confirmation_required" : "unchanged",
    "impact.queryBindings",
    "LOCAL_PATCH_QUERY_IMPACT_MISMATCH",
    issues,
  );
  exact(
    input.requiresExplicitConfirmation,
    protectedCount > 0,
    "impact.requiresExplicitConfirmation",
    "LOCAL_PATCH_CONFIRMATION_MISMATCH",
    issues,
  );
}

function validateQueries(
  input: unknown,
  source: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input) || input.length > 128) {
    add(
      issues,
      "block.queryDependencies",
      "LOCAL_PATCH_QUERIES_INVALID",
      "查询依赖集合无效",
    );
    return;
  }
  const blockId = isRecord(source) ? String(source.blockId ?? "") : "";
  const seen = new Set<string>();
  input.forEach((query, index) => {
    const path = `block.queryDependencies[${index}]`;
    if (!isRecord(query)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_QUERY_OBJECT_REQUIRED",
        "查询依赖必须是对象",
      );
      return;
    }
    rejectUnknown(query, QUERY_KEYS, path, issues);
    const queryId = String(query.queryId ?? "");
    safeId(queryId, `${path}.queryId`, issues);
    if (seen.has(queryId))
      add(
        issues,
        `${path}.queryId`,
        "LOCAL_PATCH_QUERY_DUPLICATE",
        "queryId 重复",
      );
    seen.add(queryId);
    if (!Array.isArray(query.blockIds) || !query.blockIds.includes(blockId)) {
      add(
        issues,
        `${path}.blockIds`,
        "LOCAL_PATCH_QUERY_BLOCK_MISMATCH",
        "查询未绑定选中区块",
      );
    }
    boundedText(query.source, `${path}.source`, 128, issues);
    stringArray(query.fieldCodes, `${path}.fieldCodes`, issues, true);
    stringArray(query.measureAliases, `${path}.measureAliases`, issues, false);
  });
}

function validateInteractions(
  input: unknown,
  source: unknown,
  issues: AiHtmlContractIssue[],
): void {
  if (!Array.isArray(input) || input.length > 512) {
    add(
      issues,
      "block.interactionDependencies",
      "LOCAL_PATCH_INTERACTIONS_INVALID",
      "交互依赖集合无效",
    );
    return;
  }
  const blockId = isRecord(source) ? String(source.blockId ?? "") : "";
  const seen = new Set<string>();
  input.forEach((action, index) => {
    const path = `block.interactionDependencies[${index}]`;
    if (!isRecord(action)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_INTERACTION_OBJECT_REQUIRED",
        "交互依赖必须是对象",
      );
      return;
    }
    rejectUnknown(action, ACTION_KEYS, path, issues);
    const actionId = String(action.actionId ?? "");
    safeId(actionId, `${path}.actionId`, issues);
    if (seen.has(actionId))
      add(
        issues,
        `${path}.actionId`,
        "LOCAL_PATCH_ACTION_DUPLICATE",
        "actionId 重复",
      );
    seen.add(actionId);
    if (!ACTION_OPERATIONS.has(String(action.operation ?? ""))) {
      add(
        issues,
        `${path}.operation`,
        "LOCAL_PATCH_ACTION_OPERATION_INVALID",
        "交互操作无效",
      );
    }
    const targets = Array.isArray(action.targetBlockIds)
      ? action.targetBlockIds.map(String)
      : [];
    if (action.sourceBlockId !== blockId && !targets.includes(blockId)) {
      add(
        issues,
        path,
        "LOCAL_PATCH_ACTION_BLOCK_MISMATCH",
        "交互与选中区块无关",
      );
    }
    safeId(action.sourceBlockId, `${path}.sourceBlockId`, issues);
    stringArray(action.targetBlockIds, `${path}.targetBlockIds`, issues, false);
    if (action.queryId !== null)
      safeId(action.queryId, `${path}.queryId`, issues);
    if (action.field !== null)
      boundedText(action.field, `${path}.field`, 128, issues);
  });
}

function validateSource(
  input: unknown,
  keys: Set<string>,
  path: string,
  issues: AiHtmlContractIssue[],
  proposal = false,
): void {
  if (!isRecord(input)) {
    add(issues, path, "LOCAL_PATCH_SOURCE_REQUIRED", "局部补丁来源不能为空");
    return;
  }
  rejectUnknown(input, keys, path, issues);
  positiveId(input.assetId, `${path}.assetId`, issues);
  positiveId(input.assetVersionId, `${path}.assetVersionId`, issues);
  fingerprint(input.bundleFingerprint, `${path}.bundleFingerprint`, issues);
  fingerprint(
    input.editIndexFingerprint,
    `${path}.editIndexFingerprint`,
    issues,
  );
  safeId(input.blockId, `${path}.blockId`, issues);
  if (input.nodeId !== null) nodeId(input.nodeId, `${path}.nodeId`, issues);
  if (proposal)
    fingerprint(input.contextFingerprint, `${path}.contextFingerprint`, issues);
}

function stringArray(
  input: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
  fields: boolean,
): void {
  if (
    !Array.isArray(input) ||
    new Set(input.map(String)).size !== input.length
  ) {
    add(issues, path, "LOCAL_PATCH_STRING_ARRAY_INVALID", "字符串集合无效");
    return;
  }
  input.forEach((item, index) =>
    fields
      ? boundedText(item, `${path}[${index}]`, 128, issues)
      : safeId(item, `${path}[${index}]`, issues),
  );
}

function exactArray(
  input: unknown,
  expected: readonly string[],
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (
    !Array.isArray(input) ||
    input.length !== expected.length ||
    input.some((item, index) => item !== expected[index])
  ) {
    add(issues, path, "LOCAL_PATCH_FIXED_ARRAY_MISMATCH", "固定集合值无效");
  }
}

function boundedText(
  value: unknown,
  path: string,
  max: number,
  issues: AiHtmlContractIssue[],
  bytes = false,
): void {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    (bytes ? new TextEncoder().encode(value).byteLength : value.length) > max ||
    hasControls(value, true)
  ) {
    add(issues, path, "LOCAL_PATCH_TEXT_INVALID", "文本内容无效");
  }
}

function positiveId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!POSITIVE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_POSITIVE_ID_REQUIRED", "必须是正整数标识");
  }
}

function safeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!SAFE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_SAFE_ID_REQUIRED", "必须是安全标识符");
  }
}

function nodeId(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!NODE_ID_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_NODE_ID_INVALID", "节点标识无效");
  }
}

function fingerprint(
  value: unknown,
  path: string,
  issues: AiHtmlContractIssue[],
): void {
  if (!SHA256_PATTERN.test(String(value ?? ""))) {
    add(issues, path, "LOCAL_PATCH_FINGERPRINT_INVALID", "指纹格式无效");
  }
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

function hasControls(value: string, allowWhitespace: boolean): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      allowWhitespace &&
      (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d)
    ) {
      return false;
    }
    return codePoint <= 0x1f || codePoint === 0x7f;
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

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function invalid<T>(code: string, message: string): AiHtmlValidationResult<T> {
  return { ok: false, issues: [{ path: "", code, message }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
