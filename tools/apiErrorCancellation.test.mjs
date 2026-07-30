import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-api-error-cancellation-test');
const outfile = resolve(outdir, 'api-error.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
try {
  await build({
    entryPoints: [resolve('apps/shared/apiError.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const { createApiError, isRequestCanceled } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
  const canceledCause = { name: 'CanceledError', code: 'ERR_CANCELED', message: 'canceled' };
  assert.equal(isRequestCanceled(canceledCause), true);
  assert.equal(isRequestCanceled(createApiError({ status: 0, payload: null, cause: canceledCause })), true);
  assert.equal(isRequestCanceled({ name: 'AbortError', message: 'aborted' }), true);
  assert.equal(isRequestCanceled(createApiError({ status: 0, payload: null, cause: new Error('offline') })), false);
  console.log('apiErrorCancellation tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
