import assert from "node:assert/strict";
import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const outdir = new URL("../.tmp-ai-semantic-context-test/", import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL("contract.mjs", outdir);
await build({
  entryPoints: ["packages/schemas/src/index.ts"],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
});

const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);
const [compilerSource, moduleSource, appModuleSource] = await Promise.all([
  readFile(
    "apps/backend/src/modules/ai-context/ai-context-compiler.service.ts",
    "utf8",
  ),
  readFile("apps/backend/src/modules/ai-context/ai-context.module.ts", "utf8"),
  readFile("apps/backend/src/app.module.ts", "utf8"),
]);

assert.match(compilerSource, /PublishedSemanticModelReaderService/);
assert.doesNotMatch(compilerSource, /\bSemanticModelService\b/);
assert.doesNotMatch(compilerSource, /\bDataSource\b/);
assert.doesNotMatch(compilerSource, /metric\.expression/);
assert.doesNotMatch(
  compilerSource,
  /physicalTableName|physicalFieldName|schemaName|sourceId/,
);
assert.match(moduleSource, /imports:\s*\[SemanticModelModule\]/);
assert.match(moduleSource, /exports:\s*\[AiContextCompilerService\]/);
assert.match(appModuleSource, /AiContextModule/);

const validContext = {
  schemaVersion: contract.AI_SEMANTIC_CONTEXT_SCHEMA_VERSION,
  compilerVersion: contract.AI_SEMANTIC_CONTEXT_COMPILER_VERSION,
  model: {
    code: "sales_model",
    name: "销售模型",
    description: "经营分析业务语义",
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
          code: "revenue",
          name: "销售收入",
          description: null,
          dataType: "number",
          role: "measure",
          nullable: false,
          defaultAggregation: "SUM",
          displayFormat: "#,##0.00",
        },
      ],
    },
  ],
  relationships: [],
  metrics: [
    {
      code: "revenue_metric",
      name: "销售收入",
      description: "权威收入口径",
      displayFormat: "#,##0.00",
      authoritative: true,
      dependsOnMetrics: [],
    },
  ],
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

assert.deepEqual(contract.validateAiSemanticContext(validContext), {
  ok: true,
  value: validContext,
});
assert.equal(
  contract.stableStringify({ b: 2, a: { d: 4, c: 3 } }),
  '{"a":{"c":3,"d":4},"b":2}',
);
assert.equal(
  contract.stableFingerprint({ b: 2, a: 1 }),
  contract.stableFingerprint({ a: 1, b: 2 }),
);

for (const mutation of [
  (value) => Object.assign(value, { rawSql: "SELECT * FROM orders" }),
  (value) => Object.assign(value.model, { sourceId: "private-source" }),
  (value) => Object.assign(value.entities[0], { physicalTableName: "orders" }),
  (value) =>
    Object.assign(value.entities[0].fields[0], { physicalFieldName: "amount" }),
  (value) => Object.assign(value.metrics[0], { expression: "SUM(amount)" }),
  (value) =>
    Object.assign(value.model, {
      description: "postgresql://user:password@private-db/sales",
    }),
  (value) =>
    Object.assign(value.metrics[0], {
      description: "SELECT amount FROM orders",
    }),
  (value) => Object.assign(value.policy, { containsSql: true }),
]) {
  const candidate = structuredClone(validContext);
  mutation(candidate);
  const result = contract.validateAiSemanticContext(candidate);
  assert.equal(result.ok, false);
}

console.log("AI semantic context contract tests passed");
