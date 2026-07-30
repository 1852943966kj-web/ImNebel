import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-portal-chart-presentation-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('chartPresentation.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartPresentation.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  applyPortalChartPresentation,
  buildChartPresentationResult,
  resolvePresentationSourceIndex,
} = await import(
  `${pathToFileURL(fileURLToPath(outfile)).href}?v=${Date.now()}`
);

const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
assert.doesNotMatch(portalSource, /themeRole|overrideThemeRole/,
  'Portal 不得让旧主题角色影响 runtime spec 或容器语义');

const allCategories = Array.from({ length: 163 }, (_, index) => `类目-${index + 1}`);
const systemNavigator = {
  id: 'dashboard-category-navigator',
  type: 'slider',
  xAxisIndex: 0,
  startValue: 0,
  endValue: 5,
};
const source = {
  grid: { left: 8, right: 8, top: 12, bottom: 36 },
  legend: { show: true, bottom: 0, orient: 'horizontal', type: 'scroll', textStyle: { fontSize: 10 } },
  xAxis: {
    type: 'category',
    data: allCategories,
    axisLabel: { interval: 0, hideOverlap: false, fontSize: 10 },
    splitLine: { show: true, lineStyle: { opacity: 1 } },
  },
  yAxis: {
    type: 'value',
    axisLabel: { formatter: (value) => `${Number(value).toFixed(2)}%` },
    splitLine: { show: true, lineStyle: { opacity: 1 } },
  },
  dataZoom: [{ type: 'inside', xAxisIndex: 0, startValue: 0, endValue: 6 }],
  series: [{
    type: 'bar',
    label: { show: true, formatter: ({ value }) => String(value) },
    data: allCategories.map((_, index) => index + 1),
  }],
};

const result = buildChartPresentationResult(source, {
  mode: 'presentation',
  logicalWidth: 320,
  logicalHeight: 180,
  textColor: '#314158',
  fontWeight: 600,
});

const sharedCompactTypography = {
  family: 'SimSun, "宋体", STSong, serif',
  title: 12,
  axis: 11,
  dataLabel: 11,
  legend: 11,
  annotation: 11,
  minimumVisual: 11,
};
const sharedTypographyResult = buildChartPresentationResult({
  ...source,
  title: { show: false, textStyle: { fontSize: 13 } },
}, {
  mode: 'presentation',
  logicalWidth: 720,
  logicalHeight: 360,
  typography: sharedCompactTypography,
});
assert.equal(sharedTypographyResult.option.title.textStyle.fontSize, 12, '展示增强不得再次计算并覆盖 renderer 已解析的标题字号');
assert.equal(sharedTypographyResult.option.xAxis.axisLabel.fontSize, 11, '展示增强必须消费 renderer 的同一份轴字号结果');

assert.equal(result.option.xAxis.data.length, 163);
assert.equal(result.option.series[0].data.length, 163);
assert.equal(result.option.dataZoom, undefined, 'presentation 必须移除旧 zoom，不能限制可见类目');
assert.deepEqual(result.sourceIndexMap, Array.from({ length: 163 }, (_, index) => index));
assert.equal('disclosure' in result, false, '结果不得再携带“显示 n/N”披露状态');
assert.equal(source.dataZoom.length, 1, 'presentation 必须克隆输入，不能原地删除旧配置');
assert.deepEqual(result.option.grid, source.grid, '展示层不得覆盖视口几何');
assert.equal(result.option.legend.bottom, 0);
assert.equal(result.option.legend.orient, 'horizontal');
assert.equal(result.option.legend.type, 'scroll');
assert.equal(result.option.legend.textStyle.fontSize, 12, 'Portal 图例必须使用共享 normal 图例字号');
assert.equal(result.option.legend.left, undefined);
assert.equal(result.option.legend.right, undefined);
assert.equal(result.option.xAxis.axisLabel.interval, 0);
assert.equal(result.option.xAxis.axisLabel.hideOverlap, false);
assert.equal(result.option.xAxis.axisLabel.fontSize, 12, 'Portal 坐标轴不得保留来源 option 的独立 10px 规则');
assert.equal(result.option.yAxis.axisLabel.formatter(426.65), '426.65%');
assert.equal(result.option.animation, false);
assert.equal(result.option.series[0].label.show, true);
assert.equal(result.option.series[0].label.fontSize, 12, 'Portal 数据标签不得接受调用方的第二套字号规则');
assert.equal(result.option.series[0].label.formatter({ value: 7 }), '7');
assert.equal(result.option.xAxis.splitLine.lineStyle.opacity <= 0.3, true);

const navigatorResult = buildChartPresentationResult({
  ...source,
  dataZoom: [
    systemNavigator,
    { type: 'inside', xAxisIndex: 0, startValue: 0, endValue: 6 },
  ],
}, { mode: 'presentation' });

assert.deepEqual(
  navigatorResult.option.dataZoom,
  [systemNavigator],
  '展示层只能保留由图表生成器创建的系统类目导航器',
);
assert.equal(navigatorResult.option.xAxis.data.length, 163);
assert.equal(navigatorResult.option.series[0].data.length, 163);
assert.deepEqual(navigatorResult.sourceIndexMap, Array.from({ length: 163 }, (_, index) => index));
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, 0), 0);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, 162), 162);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, -1), -1);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, 'invalid'), -1);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, null), -1);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, ''), -1);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, true), -1);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, 163), -1);
assert.equal(resolvePresentationSourceIndex(navigatorResult.sourceIndexMap, 999), -1);
assert.deepEqual(
  systemNavigator,
  { id: 'dashboard-category-navigator', type: 'slider', xAxisIndex: 0, startValue: 0, endValue: 5 },
  '展示层不得改写导航器初始窗口',
);

const spoofedNavigatorResult = buildChartPresentationResult({
  ...source,
  dataZoom: [
    { id: 'dashboard-category-navigator', type: 'inside', startValue: 0, endValue: 8 },
    systemNavigator,
  ],
});
assert.deepEqual(
  spoofedNavigatorResult.option.dataZoom,
  [systemNavigator],
  '同 ID 的非 slider 配置不得抢占合法系统导航器',
);

const spoofOnlyResult = buildChartPresentationResult({
  ...source,
  dataZoom: { id: 'dashboard-category-navigator', type: 'inside' },
});
assert.equal(spoofOnlyResult.option.dataZoom, undefined, '同 ID 的非 slider 配置必须按历史 zoom 清除');

const multiAxisResult = buildChartPresentationResult({
  xAxis: [
    { type: 'category', data: [] },
    { type: 'category', data: Array.from({ length: 7 }, (_, index) => `轴-${index}`) },
  ],
  yAxis: { type: 'value' },
  series: [{ type: 'bar', xAxisIndex: 1, data: Array.from({ length: 9 }, (_, index) => index) }],
});
assert.deepEqual(
  multiAxisResult.sourceIndexMap,
  Array.from({ length: 9 }, (_, index) => index),
  '点击映射必须覆盖所有轴和系列中的最大源数据长度',
);

const hiddenLabels = applyPortalChartPresentation({
  xAxis: [{ type: 'category', data: ['A', 'B'] }],
  yAxis: [{ type: 'value' }, { type: 'value' }],
  series: [{ type: 'line', label: { show: false }, data: [1, 2] }],
  dataZoom: [{ type: 'slider' }],
}, { mode: 'editor' });

assert.equal(Array.isArray(hiddenLabels.xAxis), true);
assert.equal(Array.isArray(hiddenLabels.yAxis), true);
assert.equal(hiddenLabels.series[0].label.show, false, '展示层不得推翻显式数据标签开关');
assert.equal(hiddenLabels.dataZoom, undefined, '编辑态也不得恢复已退役的 zoom');

const pieResult = buildChartPresentationResult({
  series: [{
    type: 'pie',
    data: Array.from({ length: 84 }, (_, index) => ({ name: `项-${index + 1}`, value: index + 1 })),
  }],
  dataZoom: [{ type: 'inside' }],
});

assert.equal(pieResult.option.series[0].data.length, 84);
assert.equal(pieResult.option.dataZoom, undefined);
assert.deepEqual(pieResult.sourceIndexMap, Array.from({ length: 84 }, (_, index) => index));

const scatterResult = buildChartPresentationResult({
  xAxis: { type: 'value' },
  yAxis: { type: 'value' },
  series: [{
    type: 'scatter',
    data: Array.from({ length: 163 }, (_, index) => [index, index * 2]),
  }],
});
assert.equal(scatterResult.option.series[0].data.length, 163);
assert.deepEqual(
  scatterResult.sourceIndexMap,
  Array.from({ length: 163 }, (_, index) => index),
  '无类目轴图表也必须保持完整点击索引映射',
);

console.log('portal chart presentation tests passed');
