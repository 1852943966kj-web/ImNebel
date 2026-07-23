import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

async function vueFiles(directory) {
  const output = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) output.push(...await vueFiles(path));
    else if (entry.name.endsWith('.vue')) output.push(path);
  }
  return output;
}

const violations = [];
for (const file of await vueFiles('apps/admin/src')) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/<a-modal\b[^>]*>/g)) {
    if (/v-model:visible|:visible=|\svisible=/.test(match[0])) violations.push(file);
  }
}

assert.deepEqual(violations, [], `Ant Modal 必须使用 open API：${[...new Set(violations)].join(', ')}`);
console.log('Ant Modal open API contract passed');
