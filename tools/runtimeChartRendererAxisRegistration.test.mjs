import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { init, use } from 'echarts/core';
import { BarChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

const source = await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8');
const registration = source.match(/use\(\[[\s\S]*?\]\);/)?.[0] || '';

assert.match(source, /GridComponent/, 'ECharts 6 共享图表渲染器必须导入 GridComponent，坐标轴由该坐标系统组件提供');
assert.match(registration, /GridComponent/, 'ECharts 6 共享图表渲染器必须注册 GridComponent，分类轴才能生成可见文本');
assert.match(source, /DataZoomComponent/, '高基数类目图必须导入 DataZoomComponent，系统 slider 才能在真实页面工作');
assert.match(registration, /DataZoomComponent/, '高基数类目图必须注册 DataZoomComponent，系统 slider 才能拖动');
assert.doesNotMatch(source, /XAxisComponent|YAxisComponent/, '当前 ECharts 6 不导出独立 XAxisComponent/YAxisComponent，不能留下会阻断构建的旧版导入');
assert.doesNotMatch(source, /runtime-chart-axis-labels/, '原生 ECharts 轴已恢复后不能继续叠加一套 HTML 分类标签，避免条形图出现重复文字');

use([SVGRenderer, BarChart, GridComponent, DataZoomComponent]);
const chart = init(null, null, { renderer: 'svg', ssr: true, width: 320, height: 180 });
chart.setOption({
  grid: { left: 8, right: 8, top: 8, bottom: 32 },
  xAxis: { type: 'category', data: Array.from({ length: 20 }, (_, index) => `类目-${index}`) },
  yAxis: { type: 'value' },
  dataZoom: [{
    id: 'dashboard-category-navigator',
    type: 'slider',
    xAxisIndex: 0,
    startValue: 0,
    endValue: 4,
  }],
  series: [{ type: 'bar', data: Array.from({ length: 20 }, (_, index) => index + 1) }],
});
assert.equal(
  chart.getModel().getComponent('dataZoom', 0)?.id,
  'dashboard-category-navigator',
  '实例级烟测必须证明 DataZoom slider 已被 ECharts 注册并建立模型',
);
assert.match(chart.renderToSVGString(), /<svg\b/, '注册 slider 后图表必须能完成一次真实 SVG 渲染');
chart.dispose();

console.log('runtime chart axis registration test passed');
