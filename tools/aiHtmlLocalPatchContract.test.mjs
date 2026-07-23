import assert from "node:assert/strict";
import {
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
  buildAiHtmlLocalPatchProposal,
  computeAiHtmlLocalPatchContextFingerprint,
  validateAiHtmlLocalPatchContextDescriptor,
  validateAiHtmlLocalPatchModelOutput,
  validateAiHtmlLocalPatchProposalDescriptor,
} from "../packages/schemas/dist/ai-html-local-patch.js";
import { validateAiHtmlLocalPatchTaskDescriptor } from "../packages/schemas/dist/ai-html-local-patch-task.js";

function context() {
  const value = {
    schemaVersion: 1,
    mode: "local_patch_context",
    source: {
      assetId: "42",
      assetVersionId: "88",
      bundleFingerprint: `sha256:${"a".repeat(64)}`,
      editIndexFingerprint: `sha256:${"b".repeat(64)}`,
      blockId: "trend",
      nodeId: "edit:trend:title",
    },
    block: {
      label: "月度趋势",
      kind: "visualization",
      htmlFragment:
        '<section data-ai-block-id="trend"><h2 data-ai-edit-key="title">月度趋势</h2></section>',
      editableNodes: [
        {
          nodeId: "block:trend",
          role: "block_root",
          editKey: null,
          tagName: "section",
          textPreview: null,
        },
        {
          nodeId: "edit:trend:title",
          role: "text",
          editKey: "title",
          tagName: "h2",
          textPreview: "月度趋势",
        },
        {
          nodeId: "edit:trend:subtitle",
          role: "text",
          editKey: "subtitle",
          tagName: "span",
          textPreview: "近十二个月",
        },
      ],
      queryDependencies: [
        {
          queryId: "monthly_sales",
          blockIds: ["trend"],
          source: "orders",
          fieldCodes: ["order_month", "sales_amount"],
          measureAliases: ["sales"],
        },
      ],
      interactionDependencies: [
        {
          actionId: "refresh_trend",
          operation: "refresh_query",
          sourceBlockId: "trend",
          targetBlockIds: ["trend"],
          queryId: "monthly_sales",
          field: null,
        },
      ],
    },
    policy: {
      scope: "selected_block",
      wholeDocumentIncluded: false,
      realDataIncluded: false,
      trustedRuntimeIncluded: false,
      allowedOperations: ["replace_text", "set_block_style"],
      allowedStyleProperties: [...AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES],
      protectedOperations: ["remove_query_binding", "rebind_query"],
    },
    contextFingerprint: "",
  };
  value.contextFingerprint = computeAiHtmlLocalPatchContextFingerprint(value);
  return value;
}

const localContext = context();
assert.equal(validateAiHtmlLocalPatchContextDescriptor(localContext).ok, true);

const safeOutput = {
  schemaVersion: 1,
  blockId: "trend",
  textChanges: [{ editKey: "title", text: "季度销售趋势" }],
  styleDeclarations: [
    { property: "color", value: "#163d33" },
    { property: "background-color", value: "#f3f7f5" },
  ],
  protectedChanges: [],
};
const safeProposal = buildAiHtmlLocalPatchProposal(localContext, safeOutput);
assert.equal(safeProposal.ok, true);
assert.deepEqual(safeProposal.value.impact, {
  applicable: true,
  changedFiles: ["html", "styles"],
  changedBlockIds: ["trend"],
  queryBindings: "unchanged",
  requiresExplicitConfirmation: false,
});
assert.equal(
  validateAiHtmlLocalPatchProposalDescriptor(safeProposal.value).ok,
  true,
);

const protectedProposal = buildAiHtmlLocalPatchProposal(localContext, {
  schemaVersion: 1,
  blockId: "trend",
  textChanges: [],
  styleDeclarations: [],
  protectedChanges: [
    {
      kind: "query_binding",
      operation: "remove",
      queryId: "monthly_sales",
      targetQueryId: null,
    },
  ],
});
assert.equal(protectedProposal.ok, true);
assert.equal(protectedProposal.value.impact.applicable, false);
assert.equal(
  protectedProposal.value.impact.queryBindings,
  "confirmation_required",
);
assert.equal(protectedProposal.value.impact.requiresExplicitConfirmation, true);

for (const [name, output, expectedCode] of [
  [
    "whole-page output",
    { ...safeOutput, html: "<main>rewrite</main>" },
    "UNKNOWN_FIELD",
  ],
  [
    "other block",
    { ...safeOutput, blockId: "ranking" },
    "LOCAL_PATCH_BLOCK_SCOPE_MISMATCH",
  ],
  [
    "other node",
    {
      ...safeOutput,
      textChanges: [{ editKey: "subtitle", text: "越界修改" }],
    },
    "LOCAL_PATCH_EDIT_KEY_OUT_OF_SCOPE",
  ],
  [
    "unsafe style",
    {
      ...safeOutput,
      styleDeclarations: [
        { property: "background-color", value: "url(https://evil.test/x)" },
      ],
    },
    "LOCAL_PATCH_STYLE_VALUE_INVALID",
  ],
  [
    "unknown query",
    {
      ...safeOutput,
      textChanges: [],
      styleDeclarations: [],
      protectedChanges: [
        {
          kind: "query_binding",
          operation: "remove",
          queryId: "private_query",
          targetQueryId: null,
        },
      ],
    },
    "LOCAL_PATCH_QUERY_OUT_OF_SCOPE",
  ],
]) {
  const result = validateAiHtmlLocalPatchModelOutput(output, localContext);
  assert.equal(result.ok, false, `${name} should fail`);
  assert.ok(
    result.issues.some((issue) => issue.code === expectedCode),
    `${name} should include ${expectedCode}`,
  );
}

const tampered = structuredClone(safeProposal.value);
tampered.patch.textChanges[0].text = "tampered";
const tamperedValidation = validateAiHtmlLocalPatchProposalDescriptor(tampered);
assert.equal(tamperedValidation.ok, false);
assert.ok(
  tamperedValidation.issues.some(
    (issue) => issue.code === "LOCAL_PATCH_PROPOSAL_FINGERPRINT_MISMATCH",
  ),
);

const now = new Date().toISOString();
const task = {
  schemaVersion: 1,
  taskType: "local_patch",
  id: "91",
  status: "succeeded",
  progressPercent: 100,
  totalTimeoutMs: 120000,
  source: {
    ...safeProposal.value.source,
    contextByteLength: 1024,
  },
  provider: {
    id: "5",
    model: "test-model",
    configRevision: "1",
    requestId: "request_1",
    finishReason: "stop",
  },
  prompt: {
    fingerprint: `sha256:${"c".repeat(64)}`,
    length: 32,
    templateVersion: "ai-html-local-patch.v1",
  },
  usage: {
    promptTokens: 20,
    completionTokens: 10,
    totalTokens: 30,
    providerLatencyMs: 100,
    totalLatencyMs: 120,
  },
  error: null,
  proposal: safeProposal.value,
  patchFingerprint: safeProposal.value.patchFingerprint,
  cancelRequestedAt: null,
  startedAt: now,
  finishedAt: now,
  createdAt: now,
};
assert.equal(validateAiHtmlLocalPatchTaskDescriptor(task).ok, true);
const invalidTask = structuredClone(task);
invalidTask.status = "failed";
invalidTask.error = {
  code: "AI_HTML_LOCAL_PATCH_OUTPUT_CONTRACT_INVALID",
  category: "output",
  retryable: false,
};
assert.equal(validateAiHtmlLocalPatchTaskDescriptor(invalidTask).ok, false);

console.log("AI HTML local patch contract tests passed");
