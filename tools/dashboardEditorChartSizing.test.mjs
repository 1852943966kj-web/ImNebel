import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../apps/admin/src/editor-components/chart/Component.vue', import.meta.url),
  'utf8',
);
const refreshSource = source.match(/function refreshVisibleChartSize\(\)[\s\S]*?\n\}/)?.[0] || '';

assert.ok(refreshSource, '必须能定位编辑器图表尺寸刷新函数');
assert.match(refreshSource, /clientWidth|offsetWidth/, '编辑器图表必须读取未变换的布局宽度');
assert.match(refreshSource, /clientHeight|offsetHeight/, '编辑器图表必须读取未变换的布局高度');
assert.doesNotMatch(refreshSource, /getBoundingClientRect\(\)/, '编辑器图表不能把画布 transform 重复计入尺寸');

console.log('dashboard editor chart sizing tests passed');
