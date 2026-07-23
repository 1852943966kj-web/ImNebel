import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL(
  "../.tmp-ai-html-mock-preview-contract-test/",
  import.meta.url,
);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL("contract.mjs", outdir);
await build({
  entryPoints: ["packages/schemas/src/ai-html-mock-preview.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});

const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);

const asset = {
  source: "secure_asset_current_version",
  assetId: "42",
  assetName: "销售驾驶舱",
  assetStatus: "editable",
  assetVersionId: "88",
  assetVersionNo: 1,
  semanticModelVersionId: "12",
  artifactVersion: "candidate-1",
  bundleFingerprint: `sha256:${"a".repeat(64)}`,
};
const fields = [
  {
    key: "order_month",
    sourceField: "order_month",
    label: "订单月份",
    dataType: "temporal",
    role: "dimension",
    aggregation: null,
    displayFormat: "YYYY-MM",
  },
  {
    key: "sales",
    sourceField: "sales_amount",
    label: "销售额",
    dataType: "number",
    role: "measure",
    aggregation: "SUM",
    displayFormat: "#,##0",
  },
];
const diagnostics = {
  dataOrigin: "synthetic_from_semantic_metadata",
  containsRealData: false,
  physicalDataReads: 0,
  stableSeed: true,
  warnings: [],
};
const descriptor = {
  schemaVersion: 1,
  mode: "mock",
  publishable: false,
  asset,
  dashboard: {
    dashboardId: "sales_dashboard",
    viewport: { width: 1440, height: 900, responsive: true },
    refreshPolicy: { mode: "on_open" },
  },
  document: {
    html: '<main data-ai-block-id="trend"></main>',
    styles: "body { color: #111; }",
    trustedScript: "(() => {})();",
  },
  blocks: [
    {
      blockId: "trend",
      label: "销售趋势",
      kind: "visualization",
      queryIds: ["monthly_sales"],
    },
  ],
  queries: [
    {
      queryId: "monthly_sales",
      blockIds: ["trend"],
      maxRows: 24,
      generatedRowLimit: 24,
      fields,
    },
  ],
  diagnostics,
};

assert.equal(contract.validateAiHtmlMockPreviewDescriptor(descriptor).ok, true);

const publishable = structuredClone(descriptor);
publishable.publishable = true;
assert.ok(
  contract
    .validateAiHtmlMockPreviewDescriptor(publishable)
    .issues.some((item) => item.code === "MOCK_RESULT_NOT_PUBLISHABLE"),
);

const candidateReference = structuredClone(descriptor);
candidateReference.asset.source = "generation_candidate";
assert.ok(
  contract
    .validateAiHtmlMockPreviewDescriptor(candidateReference)
    .issues.some((item) => item.code === "MOCK_FORMAL_ASSET_REQUIRED"),
);

const unknownDescriptorField = { ...structuredClone(descriptor), realRows: [] };
assert.ok(
  contract
    .validateAiHtmlMockPreviewDescriptor(unknownDescriptorField)
    .issues.some(
      (item) => item.path === "realRows" && item.code === "UNKNOWN_FIELD",
    ),
);

const request = {
  filters: [
    {
      field: "order_month",
      operator: "between",
      value: ["2025-01-01", "2025-12-31"],
    },
  ],
};
assert.equal(
  contract.validateAiHtmlMockQueryRequest(request, ["order_month"]).ok,
  true,
);

const unboundFilter = {
  filters: [{ field: "private_cost", operator: "eq", value: 1 }],
};
assert.ok(
  contract
    .validateAiHtmlMockQueryRequest(unboundFilter, ["order_month"])
    .issues.some((item) => item.code === "MOCK_FILTER_FIELD_NOT_BOUND"),
);

const unsafeOperator = {
  filters: [{ field: "order_month", operator: "raw_sql", value: "x" }],
};
assert.ok(
  contract
    .validateAiHtmlMockQueryRequest(unsafeOperator, ["order_month"])
    .issues.some((item) => item.code === "MOCK_FILTER_OPERATOR_UNSUPPORTED"),
);

const result = {
  schemaVersion: 1,
  mode: "mock",
  publishable: false,
  asset,
  queryId: "monthly_sales",
  seedFingerprint: `sha256:${"b".repeat(64)}`,
  maxRows: 24,
  rowCount: 2,
  truncated: false,
  fields,
  rows: [
    { order_month: "2025-01-01", sales: 128400 },
    { order_month: "2025-02-01", sales: 139200 },
  ],
  diagnostics: { ...diagnostics, appliedFilterCount: 1 },
};
assert.equal(contract.validateAiHtmlMockQueryResult(result).ok, true);

const unknownRowField = structuredClone(result);
unknownRowField.rows[0].private_cost = 999;
assert.ok(
  contract
    .validateAiHtmlMockQueryResult(unknownRowField)
    .issues.some((item) => item.code === "MOCK_ROW_FIELD_UNKNOWN"),
);

const nonFinite = structuredClone(result);
nonFinite.rows[0].sales = Number.POSITIVE_INFINITY;
assert.ok(
  contract
    .validateAiHtmlMockQueryResult(nonFinite)
    .issues.some((item) => item.code === "MOCK_NUMBER_NOT_FINITE"),
);

const tooManyRows = structuredClone(result);
tooManyRows.maxRows = 1;
assert.ok(
  contract
    .validateAiHtmlMockQueryResult(tooManyRows)
    .issues.some((item) => item.code === "MOCK_BINDING_MAX_ROWS_EXCEEDED"),
);

await rm(outdir, { recursive: true, force: true });
console.log("ai html mock preview contract tests passed");
