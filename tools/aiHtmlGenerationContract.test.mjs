import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL(
  "../.tmp-ai-html-generation-contract-test/",
  import.meta.url,
);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL("contract.mjs", outdir);
await build({
  entryPoints: ["packages/schemas/src/ai-html-generation.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});

const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);

const context = {
  schemaVersion: 1,
  compilerVersion: "ai-semantic-context.v1",
  model: {
    code: "sales",
    name: "销售",
    description: null,
    versionNo: 3,
    sourceFingerprint: `sha256:${"a".repeat(64)}`,
  },
  entities: [
    {
      code: "orders",
      name: "订单",
      description: null,
      fields: [
        {
          code: "sales_amount",
          name: "销售额",
          description: null,
          dataType: "number",
          role: "measure",
          nullable: false,
          defaultAggregation: "SUM",
          displayFormat: "#,##0",
        },
      ],
    },
  ],
  relationships: [],
  metrics: [],
  policy: {
    dataAccess: "query_bindings_only",
    rowLevelSecurity: "server_enforced",
    fieldSecurity: "server_enforced",
    containsDataRows: false,
    containsSql: false,
    containsUserContext: false,
    containsConnectionDetails: false,
    containsSecrets: false,
  },
};

const candidate = {
  schemaVersion: 1,
  html: '<main data-ai-block-id="overview"></main>',
  styles: ":root { color: #111; }",
  interactionPlan: {
    schemaVersion: 1,
    actions: [
      {
        actionId: "refresh_overview",
        trigger: "click",
        sourceBlockId: "overview",
        operation: "refresh_query",
        targetBlockIds: ["overview"],
        queryId: "sales_query",
      },
    ],
  },
  manifest: {
    schemaVersion: 1,
    dashboardId: "sales_dashboard",
    artifactVersion: "candidate-1",
    semanticModelVersion: "sales@v3",
    entrypoints: {
      html: "index.html",
      styles: "styles.css",
      script: "runtime.js",
    },
    runtime: {
      mode: "platform_compiled",
      compilerVersion: contract.AI_HTML_GENERATION_PENDING_COMPILER_VERSION,
    },
    libraries: [],
    viewport: { width: 1440, height: 900, responsive: true },
    blocks: [
      {
        blockId: "overview",
        label: "销售总览",
        kind: "visualization",
        selector: '[data-ai-block-id="overview"]',
        queryIds: ["sales_query"],
      },
    ],
    queryBindings: [
      {
        queryId: "sales_query",
        semanticModelVersion: "sales@v3",
        source: "orders",
        fields: [],
        dimensions: [],
        measures: [
          { field: "sales_amount", aggregation: "SUM", alias: "sales" },
        ],
        defaultFilters: [],
        maxRows: 100,
      },
    ],
    refreshPolicy: { mode: "on_open" },
  },
};

const valid = contract.validateAiHtmlGenerationCandidateAgainstContext(
  candidate,
  context,
  "sales@v3",
);
assert.equal(valid.ok, true);

const rawScript = { ...structuredClone(candidate), script: 'eval("unsafe")' };
assert.equal(
  contract.validateAiHtmlGenerationCandidateBundle(rawScript).ok,
  false,
);

const forgedCompiler = structuredClone(candidate);
forgedCompiler.manifest.runtime.compilerVersion = "trusted-runtime-v99";
const forgedCompilerResult =
  contract.validateAiHtmlGenerationCandidateBundle(forgedCompiler);
assert.equal(forgedCompilerResult.ok, false);
assert.ok(
  forgedCompilerResult.issues.some(
    (item) => item.code === "CANDIDATE_RUNTIME_NOT_PENDING",
  ),
);

const hiddenField = structuredClone(candidate);
hiddenField.manifest.queryBindings[0].fields = ["private_cost"];
assert.equal(
  contract.validateAiHtmlGenerationCandidateAgainstContext(
    hiddenField,
    context,
    "sales@v3",
  ).ok,
  false,
);

const wrongVersion = structuredClone(candidate);
wrongVersion.manifest.semanticModelVersion = "sales@v2";
wrongVersion.manifest.queryBindings[0].semanticModelVersion = "sales@v2";
assert.equal(
  contract.validateAiHtmlGenerationCandidateAgainstContext(
    wrongVersion,
    context,
    "sales@v3",
  ).ok,
  false,
);

const missingBlock = structuredClone(candidate);
missingBlock.interactionPlan.actions[0].targetBlockIds = ["private_block"];
assert.equal(
  contract.validateAiHtmlGenerationCandidateAgainstContext(
    missingBlock,
    context,
    "sales@v3",
  ).ok,
  false,
);

await rm(outdir, { recursive: true, force: true });
