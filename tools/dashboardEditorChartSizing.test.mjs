import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const chartAdapterSource = await readFile(
  new URL('../apps/admin/src/editor-components/chart/Component.vue', import.meta.url),
  'utf8',
);
const rendererSource = await readFile(
  new URL('../apps/shared/components/RuntimeChartRenderer.vue', import.meta.url),
  'utf8',
);

assert.doesNotMatch(
  chartAdapterSource,
  /new ResizeObserver|refreshVisibleChartSize|chartSize/,
  '编辑器图表适配层不得维护第二套尺寸测量状态',
);
assert.match(rendererSource, /new ResizeObserver/, '共享图表 renderer 必须统一观察真实 plot 尺寸');
assert.match(rendererSource, /contentRect\.width/, '共享图表 renderer 必须读取未变换的布局宽度');
assert.match(rendererSource, /contentRect\.height/, '共享图表 renderer 必须读取未变换的布局高度');
assert.match(rendererSource, /element\.clientWidth/, '共享图表 renderer 首次挂载必须同步读取布局宽度');
assert.match(rendererSource, /element\.clientHeight/, '共享图表 renderer 首次挂载必须同步读取布局高度');
assert.doesNotMatch(rendererSource, /getBoundingClientRect\(\)/, '共享图表 renderer 不能把画布 transform 重复计入尺寸');

console.log('dashboard editor chart sizing tests passed');
