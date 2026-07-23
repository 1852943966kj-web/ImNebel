import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL(
  "../.tmp-ai-html-edit-session-contract-test/",
  import.meta.url,
);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL("contract.mjs", outdir);
await build({
  entryPoints: ["packages/schemas/src/ai-html-edit-session.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});
const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);

function descriptor() {
  const value = {
    schemaVersion: 1,
    mode: "edit_index",
    publishable: false,
    asset: {
      source: "secure_asset_version",
      assetId: "42",
      assetName: "销售驾驶舱",
      assetStatus: "editable",
      assetVersionId: "88",
      assetVersionNo: 1,
      isCurrentVersion: true,
      semanticModelVersionId: "12",
      artifactVersion: "candidate-1",
      bundleFingerprint: "sha256:" + "a".repeat(64),
    },
    dashboard: {
      dashboardId: "sales_dashboard",
      viewport: { width: 1440, height: 900, responsive: true },
      refreshPolicy: { mode: "on_open" },
    },
    document: {
      html: [
        '<main data-ai-block-id="dashboard">',
        '  <h1 data-ai-edit-key="title">销售驾驶舱</h1>',
        '  <section data-ai-block-id="trend">',
        '    <h2 data-ai-edit-key="title">销售趋势</h2>',
        "  </section>",
        "</main>",
      ].join("\n"),
      styles: ".dashboard { display: grid; }",
      trustedScript: "(() => {})();",
    },
    blocks: [
      {
        blockId: "dashboard",
        label: "销售驾驶舱",
        kind: "section",
        selector: '[data-ai-block-id="dashboard"]',
        parentBlockId: null,
        childBlockIds: ["trend"],
        depth: 0,
        order: 0,
        editableNodes: [
          {
            nodeId: "block:dashboard",
            role: "block_root",
            blockId: "dashboard",
            editKey: null,
            scope: "root",
            selector: '[data-ai-block-id="dashboard"]',
            tagName: "main",
            textPreview: null,
          },
          {
            nodeId: "edit:dashboard:title",
            role: "text",
            blockId: "dashboard",
            editKey: "title",
            scope: "descendant",
            selector:
              '[data-ai-block-id="dashboard"] [data-ai-edit-key="title"]',
            tagName: "h1",
            textPreview: "销售驾驶舱",
          },
        ],
        dependencies: {
          queryIds: [],
          fieldCodes: [],
          sourceActionIds: [],
          targetActionIds: [],
          linkedBlockIds: [],
        },
      },
      {
        blockId: "trend",
        label: "销售趋势",
        kind: "visualization",
        selector: '[data-ai-block-id="trend"]',
        parentBlockId: "dashboard",
        childBlockIds: [],
        depth: 1,
        order: 1,
        editableNodes: [
          {
            nodeId: "block:trend",
            role: "block_root",
            blockId: "trend",
            editKey: null,
            scope: "root",
            selector: '[data-ai-block-id="trend"]',
            tagName: "section",
            textPreview: null,
          },
          {
            nodeId: "edit:trend:title",
            role: "text",
            blockId: "trend",
            editKey: "title",
            scope: "descendant",
            selector: '[data-ai-block-id="trend"] [data-ai-edit-key="title"]',
            tagName: "h2",
            textPreview: "销售趋势",
          },
        ],
        dependencies: {
          queryIds: ["monthly_sales"],
          fieldCodes: ["order_month", "region", "sales_amount"],
          sourceActionIds: ["filter_region"],
          targetActionIds: ["filter_region"],
          linkedBlockIds: [],
        },
      },
    ],
    blockTree: [
      {
        blockId: "dashboard",
        children: [{ blockId: "trend", children: [] }],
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
        actionId: "filter_region",
        operation: "set_filter",
        sourceBlockId: "trend",
        targetBlockIds: ["trend"],
        queryId: null,
        field: "region",
      },
    ],
    diagnostics: {
      blockCount: 2,
      rootBlockCount: 1,
      editableNodeCount: 4,
      queryCount: 1,
      interactionCount: 1,
      rebuiltFromAssetVersion: true,
    },
    indexFingerprint: "",
  };
  value.indexFingerprint = contract.computeAiHtmlEditIndexFingerprint(value);
  return value;
}

const valid = descriptor();
assert.equal(contract.validateAiHtmlEditSessionDescriptor(valid).ok, true);
assert.equal(
  contract.computeAiHtmlEditIndexFingerprint(structuredClone(valid)),
  valid.indexFingerprint,
);

const publishable = descriptor();
publishable.publishable = true;
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(publishable)
    .issues.some((issue) => issue.code === "EDIT_SESSION_NOT_PUBLISHABLE"),
);

const candidateSource = descriptor();
candidateSource.asset.source = "generation_candidate";
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(candidateSource)
    .issues.some((issue) => issue.code === "EDIT_FORMAL_ASSET_REQUIRED"),
);

const unknownRoot = { ...descriptor(), prompt: "rewrite everything" };
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(unknownRoot)
    .issues.some(
      (issue) => issue.path === "prompt" && issue.code === "UNKNOWN_FIELD",
    ),
);

const duplicateNode = descriptor();
duplicateNode.blocks[1].editableNodes[1].nodeId = "edit:dashboard:title";
duplicateNode.indexFingerprint =
  contract.computeAiHtmlEditIndexFingerprint(duplicateNode);
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(duplicateNode)
    .issues.some((issue) => issue.code === "EDIT_NODE_ID_DUPLICATE"),
);

const invalidSelector = descriptor();
invalidSelector.blocks[1].editableNodes[1].selector = "body h2";
invalidSelector.indexFingerprint =
  contract.computeAiHtmlEditIndexFingerprint(invalidSelector);
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(invalidSelector)
    .issues.some((issue) => issue.code === "EDIT_NODE_SELECTOR_INVALID"),
);

const missingTreeBlock = descriptor();
missingTreeBlock.blockTree[0].children = [];
missingTreeBlock.indexFingerprint =
  contract.computeAiHtmlEditIndexFingerprint(missingTreeBlock);
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(missingTreeBlock)
    .issues.some((issue) => issue.code === "EDIT_TREE_BLOCK_SET_MISMATCH"),
);

const tamperedFingerprint = descriptor();
tamperedFingerprint.blocks[0].label = "被篡改的标题";
assert.ok(
  contract
    .validateAiHtmlEditSessionDescriptor(tamperedFingerprint)
    .issues.some((issue) => issue.code === "EDIT_INDEX_FINGERPRINT_MISMATCH"),
);

await rm(outdir, { recursive: true, force: true });
console.log("ai html edit session contract tests passed");
