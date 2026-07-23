import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const expected = [
  'P0-1',
  'P0-2',
  ...Array.from({ length: 14 }, (_, index) => `P1-${index + 1}`),
  ...Array.from({ length: 6 }, (_, index) => `P2-${index + 1}`),
];
const allowed = new Set([
  'PENDING',
  'IN_PROGRESS',
  'BLOCKED',
  'ALREADY_FIXED_VERIFIED',
  'VERIFIED',
]);
const evidence = await readFile(
  'docs/product-design/2026-07-15-product-ui-remediation-evidence.md',
  'utf8',
);
const rows = evidence
  .split(/\r?\n/)
  .filter((line) => /^\| P[0-2]-\d+ \|/.test(line));

assert.equal(rows.length, expected.length);

for (const id of expected) {
  const matches = rows.filter((row) => row.startsWith(`| ${id} |`));
  assert.equal(matches.length, 1, `${id} 必须且只能出现一次`);
  const status = matches[0].split('|')[2].trim();
  assert.ok(allowed.has(status), `${id} 状态非法: ${status}`);
  if (process.env.REQUIRE_ALL_UI_AUDIT_VERIFIED === '1') {
    assert.ok(
      ['VERIFIED', 'ALREADY_FIXED_VERIFIED'].includes(status),
      `${id} 尚未关闭`,
    );
  }
}

console.log('product UI remediation coverage passed');
