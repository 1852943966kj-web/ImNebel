import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-chart-theme-runtime-test');
const outfile = resolve(outdir, 'chartThemeRuntime.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  stdin: {
    resolveDir: resolve('.'),
    sourcefile: 'chart-theme-runtime-entry.ts',
    contents: `
      export { buildRuntimeChartOption } from './apps/shared/chartRuntimeOption.ts';
      export { resolveDashboardThemeRuntime } from './apps/shared/dashboardThemeRuntime.ts';
    `,
  },
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildRuntimeChartOption,
  resolveDashboardThemeRuntime,
} = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const themes = {
  white: resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-management-light' }),
  mist: resolveDashboardThemeRuntime({ layoutMode: 'business', themeId: 'business-mist-light' }),
  dark: resolveDashboardThemeRuntime({ layoutMode: 'commandScreen', themeId: 'commerce-command-dark' }),
};
const spec = {
  id: 'sales-theme-runtime',
  version: 2,
  chartType: 'combo',
  title: '销售目标完成情况',
  dataSource: { kind: 'analysis', analysisTableId: '1', inputNodeId: 'step_1', datasetId: '1' },
  dimensions: [{ id: 'month', field: 'month', displayName: '月份' }],
  measures: [
    { id: 'sales', kind: 'value', field: 'sales', displayName: '销售额', aggregation: 'SUM', format: { unit: 'wan', unitSuffix: '万', decimalPlaces: 0 } },
    { id: 'rate', kind: 'value', field: 'rate', displayName: '完成率', aggregation: 'AVG', format: { unitSuffix: '%', decimalPlaces: 0 } },
  ],
  encodings: { x: ['month'], y: ['sales', 'rate'], bar: ['sales'], line: ['rate'] },
  visual: { themeRole: 'panel' },
  interaction: { tooltip: true, legend: true, clickBehavior: 'none' },
};
const rows = Array.from({ length: 8 }, (_, index) => ({
  month: `${index + 1}月`,
  sales: 800000 + index * 100000,
  rate: 68 + index * 4,
}));
const result = {
  state: 'ready',
  rows,
  categories: rows.map((row) => row.month),
  series: [],
  diagnostics: [],
  sourceFingerprint: 'theme-runtime-fixture',
};
const options = Object.fromEntries(Object.entries(themes).map(([key, theme]) => [
  key,
  buildRuntimeChartOption({
    spec,
    result,
    theme,
    container: { width: 500, height: 350, renderScale: 1, role: 'panel', density: 'normal' },
  }),
]));

assert.deepEqual(options.white.series.map((series) => series.data), options.mist.series.map((series) => series.data));
assert.deepEqual(options.white.series.map((series) => series.data), options.dark.series.map((series) => series.data));
assert.deepEqual(options.white.xAxis.data, options.dark.xAxis.data);
assert.notDeepEqual(options.white.color, options.mist.color);
assert.notDeepEqual(options.white.color, options.dark.color);
assert.notEqual(options.white.xAxis.axisLabel.color, options.dark.xAxis.axisLabel.color);
assert.notEqual(options.white.tooltip.backgroundColor, options.dark.tooltip.backgroundColor);
assert.notEqual(options.white.legend.textStyle.color, options.dark.legend.textStyle.color);
assert.notDeepEqual(options.white.series[0].itemStyle.color, options.dark.series[0].itemStyle.color);
assert.notEqual(options.white.series[1].lineStyle.color, options.dark.series[1].lineStyle.color);
assert.equal(options.white.backgroundColor, 'transparent');
assert.equal(options.mist.backgroundColor, 'transparent');
assert.equal(options.dark.backgroundColor, 'transparent');
assert.equal(options.white.series.every((series) => series.label.show), true, '12 类目以内默认显示全部数据标签');

assert.throws(
  () => buildRuntimeChartOption({ spec, result, container: { width: 500, height: 350 } }),
  /theme runtime/i,
  '正式图表入口缺少主题运行时或兼容 token 时必须失败，不能静默回退默认 ECharts 色板',
);

await rm(outdir, { recursive: true, force: true });
console.log('chart theme runtime tests passed');
