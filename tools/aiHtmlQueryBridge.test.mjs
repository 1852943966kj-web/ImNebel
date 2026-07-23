import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-ai-html-query-bridge-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('query-bridge.mjs', outdir);
await build({
  entryPoints: ['apps/shared/aiHtmlQueryBridge.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { AiHtmlQueryBridge } = await import(pathToFileURL(fileURLToPath(outfile)).href);

function runtimeMessage(overrides = {}) {
  return {
    source: 'sanqingqi-ai-html-runtime',
    protocolVersion: 1,
    type: 'BI_QUERY_REQUEST',
    dashboardId: 'dashboard_1',
    artifactVersion: 'v1',
    requestId: 'request_1',
    queryId: 'sales_query',
    payload: {},
    ...overrides,
  };
}

async function waitFor(predicate, timeoutMs = 1_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('condition was not met before timeout');
}

const correlatedMessages = [];
const correlatedBridge = new AiHtmlQueryBridge({
  dashboardId: 'dashboard_1',
  artifactVersion: 'v1',
  allowedQueryIds: ['sales_query'],
  timeoutMs: 500,
  send: (message) => correlatedMessages.push(message),
  resolveQuery: async ({ requestId, payload }) => {
    await new Promise((resolve) => setTimeout(resolve, Number(payload.delayMs || 0)));
    return { requestId, marker: payload.marker };
  },
});

assert.equal(correlatedBridge.handleMessage(runtimeMessage({
  requestId: 'request_slow',
  payload: { marker: 'slow', delayMs: 30 },
})), true);
assert.equal(correlatedBridge.handleMessage(runtimeMessage({
  requestId: 'request_fast',
  payload: { marker: 'fast', delayMs: 5 },
})), true);
await waitFor(() => correlatedMessages.length === 2);
assert.deepEqual(correlatedMessages.map((message) => message.requestId), ['request_fast', 'request_slow']);
assert.deepEqual(
  Object.fromEntries(correlatedMessages.map((message) => [message.requestId, message.payload.marker])),
  { request_fast: 'fast', request_slow: 'slow' },
);
assert.ok(correlatedMessages.every((message) => message.type === 'BI_QUERY_RESULT'));
assert.equal(correlatedBridge.stats().resolved, 2);
assert.equal(correlatedBridge.stats().pending, 0);

const rejectedMessages = [];
let rejectedResolverCalls = 0;
const rejectedBridge = new AiHtmlQueryBridge({
  dashboardId: 'dashboard_1',
  artifactVersion: 'v1',
  allowedQueryIds: ['sales_query'],
  send: (message) => rejectedMessages.push(message),
  resolveQuery: async () => {
    rejectedResolverCalls += 1;
    return {};
  },
});
rejectedBridge.handleMessage(runtimeMessage({ requestId: 'private_1', queryId: 'private_query' }));
rejectedBridge.handleMessage(runtimeMessage({ requestId: 'identity_1', payload: { userId: 'admin' } }));
rejectedBridge.handleMessage(runtimeMessage({ requestId: 'sql_1', payload: { SQL: 'SELECT secret' } }));
rejectedBridge.handleMessage(runtimeMessage({
  requestId: 'nested_identity_1',
  payload: { filters: [{ parameters: { userId: 'admin' } }] },
}));
assert.equal(rejectedResolverCalls, 0);
assert.deepEqual(
  rejectedMessages.map((message) => message.payload.code),
  ['QUERY_NOT_BOUND', 'QUERY_PAYLOAD_FORBIDDEN', 'QUERY_PAYLOAD_FORBIDDEN', 'QUERY_PAYLOAD_FORBIDDEN'],
);

const cancelMessages = [];
let resolverAborted = false;
let resolverStarted = false;
const cancelBridge = new AiHtmlQueryBridge({
  dashboardId: 'dashboard_1',
  artifactVersion: 'v1',
  allowedQueryIds: ['sales_query'],
  timeoutMs: 500,
  send: (message) => cancelMessages.push(message),
  resolveQuery: ({ signal }) => new Promise((_resolve, reject) => {
    resolverStarted = true;
    signal.addEventListener('abort', () => {
      resolverAborted = true;
      reject(new DOMException('cancelled', 'AbortError'));
    }, { once: true });
  }),
});
cancelBridge.handleMessage(runtimeMessage({ requestId: 'cancel_1' }));
await waitFor(() => resolverStarted);
cancelBridge.handleMessage(runtimeMessage({ type: 'BI_QUERY_CANCEL', requestId: 'cancel_1' }));
await waitFor(() => resolverAborted);
await new Promise((resolve) => setTimeout(resolve, 20));
assert.deepEqual(cancelMessages, [], '主动取消不应产生迟到结果或重复错误');
assert.equal(cancelBridge.stats().cancelled, 1);
assert.equal(cancelBridge.stats().pending, 0);

const timeoutMessages = [];
const timeoutBridge = new AiHtmlQueryBridge({
  dashboardId: 'dashboard_1',
  artifactVersion: 'v1',
  allowedQueryIds: ['sales_query'],
  timeoutMs: 50,
  send: (message) => timeoutMessages.push(message),
  resolveQuery: async () => {
    await new Promise((resolve) => setTimeout(resolve, 120));
    return { late: true };
  },
});
timeoutBridge.handleMessage(runtimeMessage({ requestId: 'timeout_1' }));
await waitFor(() => timeoutMessages.length === 1);
assert.equal(timeoutMessages[0].type, 'BI_QUERY_ERROR');
assert.equal(timeoutMessages[0].payload.code, 'QUERY_TIMEOUT');
await new Promise((resolve) => setTimeout(resolve, 100));
assert.equal(timeoutMessages.length, 1, '超时后的迟到结果必须丢弃');
assert.equal(timeoutBridge.stats().timedOut, 1);
assert.equal(timeoutBridge.stats().pending, 0);

correlatedBridge.dispose();
rejectedBridge.dispose();
cancelBridge.dispose();
timeoutBridge.dispose();
await rm(outdir, { recursive: true, force: true });
console.log('ai html query bridge tests passed');
