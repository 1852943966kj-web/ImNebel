import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const directory = 'apps/backend/src/database/migrations';
const files = (await readdir(directory))
  .filter((name) => /^\d{12}-.+\.ts$/.test(name))
  .sort();

for (const file of files) {
  const source = await readFile(`${directory}/${file}`, 'utf8');
  const className = source.match(/export class\s+([A-Za-z0-9_]+)\s+implements MigrationInterface/)?.[1];
  assert.ok(className, `${file} 必须导出 migration class`);
  assert.match(className, /\d{13}$/, `${file} migration class 必须以 13 位 JavaScript 时间戳结尾`);
  assert.match(source, new RegExp(`name\\s*=\\s*['\"]${className}['\"]`), `${file} name 必须与 class 完全一致`);
}

console.log(`migration class name contract passed: ${files.length} files`);
