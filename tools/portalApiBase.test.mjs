import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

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

const authSource = await readFile('apps/portal/src/stores/auth.ts', 'utf8');
assert.match(authSource, /import\.meta\.env\.VITE_API_BASE/, '门户请求基址必须读取 VITE_API_BASE');

console.log('portalApiBase tests passed');
