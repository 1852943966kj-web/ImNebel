import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = 'apps/portal/src';

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await sourceFiles(fullPath));
      continue;
    }
    if ((entry.name.endsWith('.ts') || entry.name.endsWith('.vue')) && !entry.name.endsWith('.bak')) {
      files.push(fullPath);
    }
  }
  return files;
}

const violations = [];
for (const file of await sourceFiles(root)) {
  const source = await readFile(file, 'utf8');
  if (source.includes('http://localhost:3000')) {
    violations.push(file);
  }
}

assert.deepEqual(
  violations,
  [],
  `门户端业务源码不能硬编码 http://localhost:3000:\n${violations.join('\n')}`,
);

const apiSource = await readFile('apps/portal/src/services/api.ts', 'utf8');
const authSource = await readFile('apps/portal/src/stores/auth.ts', 'utf8');
assert.match(apiSource, /import\.meta\.env\.VITE_API_BASE/, '门户统一 API client 必须读取 VITE_API_BASE');
assert.doesNotMatch(authSource, /import\.meta\.env\.VITE_API_BASE|\bfetch\s*\(/, '门户 auth store 不得继续承担请求基址或 fetch client');

const outdir = new URL('../.tmp-portal-api-base-test/', import.meta.url);
const outfile = new URL('portalApi.mjs', outdir);
const workspaceRoot = fileURLToPath(new URL('../', import.meta.url));
const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
const originalLocalStorage = globalThis.localStorage;
let requestedUrl = '';

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
try {
  await build({
    entryPoints: ['apps/portal/src/services/api.ts'],
    outfile: fileURLToPath(outfile),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    define: { 'import.meta.env.VITE_API_BASE': "'https://bi.example.test/root/'" },
    plugins: [{
      name: 'portal-shared-alias',
      setup(builder) {
        builder.onResolve({ filter: /^@shared\// }, (args) => {
          const relativePath = args.path.slice('@shared/'.length);
          return { path: path.resolve(workspaceRoot, 'apps/shared', `${relativePath}.ts`) };
        });
      },
    }],
  });

  globalThis.window = {};
  globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({ code: 0, message: 'success', data: { ok: true } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const portalApi = await import(pathToFileURL(fileURLToPath(outfile)).href);
  await portalApi.apiGet('/api/portal/dashboards');
  assert.equal(requestedUrl, 'https://bi.example.test/root/api/portal/dashboards', '最终请求 URL 必须真实使用 VITE_API_BASE');
} finally {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  if (originalLocalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = originalLocalStorage;
  await rm(outdir, { recursive: true, force: true });
}

console.log('portalApiBase tests passed');
