import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('tools/portalDataRevisionAtomicQa.mjs', 'utf8');

assert.match(
  source,
  /optionSource:\s*{\s*mode:\s*'static'[\s\S]*selected-scope/,
  'atomic QA virtual filter must declare a canonical static option source',
);
assert.match(
  source,
  /\.ant-select-item-option[\s\S]*已选范围/,
  'atomic QA must select the exact visible option instead of relying on keyboard order',
);
assert.doesNotMatch(
  source,
  /keyboard\.press\('ArrowDown'\)/,
  'atomic QA must not rely on dropdown keyboard timing',
);

console.log('portal data-revision atomic QA contract passed');
