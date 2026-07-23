import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-ai-html-runtime-contract-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('contract.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/ai-html-runtime.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);

const validManifest = {
  schemaVersion: 1,
  dashboardId: 'dashboard_1',
  artifactVersion: '1',
  semanticModelVersion: 'sales-v12',
  entrypoints: {
    html: 'index.html',
    styles: 'styles.css',
    script: 'app.js',
  },
  runtime: {
    mode: 'platform_compiled',
    compilerVersion: 'm0-poc-1',
  },
  libraries: [{ name: 'd3', version: '7.9.0' }],
  viewport: {
    width: 1920,
    height: 1080,
    responsive: true,
    breakpoints: [390, 768, 1440],
  },
  blocks: [
    {
      blockId: 'sales_overview',
      label: '销售总览',
      kind: 'visualization',
      selector: '[data-ai-block-id="sales_overview"]',
      queryIds: ['monthly_sales'],
    },
  ],
  queryBindings: [
    {
      queryId: 'monthly_sales',
      semanticModelVersion: 'sales-v12',
      source: 'orders',
      fields: [],
      dimensions: ['order_month'],
      measures: [{ field: 'sales_amount', aggregation: 'SUM', alias: 'sales' }],
      defaultFilters: [{ field: 'order_date', operator: 'current_year' }],
      sort: [{ field: 'order_month', direction: 'asc' }],
      maxRows: 24,
    },
  ],
  refreshPolicy: { mode: 'on_open' },
};

const valid = contract.validateAiHtmlArtifactManifest(validManifest);
assert.equal(valid.ok, true);
assert.equal(valid.value, validManifest);
assert.equal(contract.aiHtmlBlockSelector('sales_overview'), '[data-ai-block-id="sales_overview"]');

const unsafeEntrypoint = structuredClone(validManifest);
unsafeEntrypoint.entrypoints.script = 'https://evil.example/app.js';
assert.equal(contract.validateAiHtmlArtifactManifest(unsafeEntrypoint).ok, false);

const unknownField = { ...structuredClone(validManifest), rawSql: 'SELECT * FROM orders' };
const unknownResult = contract.validateAiHtmlArtifactManifest(unknownField);
assert.equal(unknownResult.ok, false);
assert.ok(unknownResult.issues.some((item) => item.code === 'UNKNOWN_FIELD' && item.path === 'rawSql'));

const missingQuery = structuredClone(validManifest);
missingQuery.blocks[0].queryIds = ['private_query'];
const missingQueryResult = contract.validateAiHtmlArtifactManifest(missingQuery);
assert.equal(missingQueryResult.ok, false);
assert.ok(missingQueryResult.issues.some((item) => item.code === 'QUERY_REFERENCE_MISSING'));

const semanticMismatch = structuredClone(validManifest);
semanticMismatch.queryBindings[0].semanticModelVersion = 'sales-v11';
assert.equal(contract.validateAiHtmlArtifactManifest(semanticMismatch).ok, false);

const excessiveRows = structuredClone(validManifest);
excessiveRows.queryBindings[0].maxRows = 5001;
assert.equal(contract.validateAiHtmlArtifactManifest(excessiveRows).ok, false);

const externalLibrary = structuredClone(validManifest);
externalLibrary.libraries[0].url = 'https://cdn.example/d3.js';
assert.equal(contract.validateAiHtmlArtifactManifest(externalLibrary).ok, false);

const rawAiScript = structuredClone(validManifest);
rawAiScript.runtime.mode = 'raw_ai_script';
const rawAiScriptResult = contract.validateAiHtmlArtifactManifest(rawAiScript);
assert.equal(rawAiScriptResult.ok, false);
assert.ok(rawAiScriptResult.issues.some((item) => item.code === 'RUNTIME_MODE_UNSUPPORTED'));

const queryRequest = {
  source: contract.AI_HTML_RUNTIME_SOURCE,
  protocolVersion: contract.AI_HTML_RUNTIME_PROTOCOL_VERSION,
  type: 'BI_QUERY_REQUEST',
  dashboardId: 'dashboard_1',
  artifactVersion: '1',
  requestId: 'request_1',
  queryId: 'monthly_sales',
  payload: { filters: [] },
};
assert.equal(contract.parseAiHtmlRuntimeMessage(queryRequest).ok, true);
assert.equal(contract.isAiHtmlRuntimeMessage(queryRequest), true);

const missingQueryId = { ...queryRequest };
delete missingQueryId.queryId;
assert.equal(contract.parseAiHtmlRuntimeMessage(missingQueryId).ok, false);

const queryCancel = {
  ...queryRequest,
  type: 'BI_QUERY_CANCEL',
};
assert.equal(contract.parseAiHtmlRuntimeMessage(queryCancel).ok, true);

const cancelWithoutQueryId = { ...queryCancel };
delete cancelWithoutQueryId.queryId;
assert.equal(contract.parseAiHtmlRuntimeMessage(cancelWithoutQueryId).ok, false);

const wrongSource = { ...queryRequest, source: 'untrusted-frame' };
assert.equal(contract.parseAiHtmlRuntimeMessage(wrongSource).ok, false);

const selectedBlock = {
  source: contract.AI_HTML_RUNTIME_SOURCE,
  protocolVersion: contract.AI_HTML_RUNTIME_PROTOCOL_VERSION,
  type: 'BI_BLOCK_SELECTED',
  dashboardId: 'dashboard_1',
  artifactVersion: '1',
  requestId: 'request_2',
  blockId: 'sales_overview',
};
assert.equal(contract.parseAiHtmlRuntimeMessage(selectedBlock).ok, true);

const focusedBlock = {
  ...selectedBlock,
  type: 'BI_BLOCK_FOCUS',
  requestId: 'request_3',
};
assert.equal(contract.parseAiHtmlRuntimeMessage(focusedBlock).ok, true);

const runtimeError = {
  source: contract.AI_HTML_RUNTIME_SOURCE,
  protocolVersion: contract.AI_HTML_RUNTIME_PROTOCOL_VERSION,
  type: 'BI_RUNTIME_ERROR',
  dashboardId: 'dashboard_1',
  artifactVersion: '1',
  requestId: 'runtime_error_1',
  payload: {
    kind: 'error',
    message: 'render failed',
  },
};
assert.equal(contract.parseAiHtmlRuntimeMessage(runtimeError).ok, true);

const missingRuntimeErrorPayload = { ...runtimeError };
delete missingRuntimeErrorPayload.payload;
assert.equal(contract.parseAiHtmlRuntimeMessage(missingRuntimeErrorPayload).ok, false);

await rm(outdir, { recursive: true, force: true });
