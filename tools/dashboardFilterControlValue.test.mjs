import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const source = await readFile('apps/shared/dashboardFilterControlValue.ts', 'utf8').catch(() => '');
assert.ok(source, '日期范围控件值归一化模块必须存在');

const compiled = stripTypeScriptTypes(source, { mode: 'strip' });
const { normalizeDashboardDateRangeValue } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);

for (const emptyValue of [undefined, null, '', '   ', [], ['2026-07-01'], ['2026-07-01', '']]) {
  assert.equal(
    normalizeDashboardDateRangeValue(emptyValue),
    undefined,
    `无效日期范围必须归一化为空值：${JSON.stringify(emptyValue)}`,
  );
}

assert.deepEqual(
  normalizeDashboardDateRangeValue(['2026-07-01', '2026-07-16']),
  ['2026-07-01', '2026-07-16'],
  '合法日期范围必须保留两端值',
);

console.log('dashboard filter control value contract passed');
