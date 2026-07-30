import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const source = await readFile('apps/shared/dashboardFilterControlValue.ts', 'utf8').catch(() => '');
assert.ok(source, '日期范围控件值归一化模块必须存在');

const compiled = stripTypeScriptTypes(source, { mode: 'strip' });
const {
  dashboardFilterControlValue,
  dashboardFilterRuntimeValue,
  normalizeDashboardDateRangeValue,
} = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);

const optionValues = [null, 0, false, '0', ''];
const nullControlValue = dashboardFilterControlValue(null);
assert.notEqual(nullControlValue, undefined, 'NULL 选项必须拥有不同于清空态的控件值');
assert.equal(dashboardFilterRuntimeValue(nullControlValue, optionValues), null);
assert.equal(dashboardFilterRuntimeValue(undefined, optionValues), undefined, '清空控件必须保持未选择态');
for (const value of optionValues.slice(1)) {
  assert.deepEqual(
    dashboardFilterRuntimeValue(dashboardFilterControlValue(value), optionValues),
    value,
    `控件 token 必须保留原始 JSON 类型：${JSON.stringify(value)}`,
  );
}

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
