import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-chart-config-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('chartConfig.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartConfig.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  normalizeChartViewConfig,
  chartMeasuresForQuery,
  buildAxisChartOption,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

const oldConfig = normalizeChartViewConfig({
  chartType: 'combo',
  xField: ['月份'],
  yFields: [
    { field: '实际销售额', aggregation: 'SUM', unit: '万' },
    { field: '完成率', aggregation: 'AVG', unit: '%' },
  ],
});

assert.deepEqual(oldConfig.barMeasures.map((item) => item.field), ['实际销售额']);
assert.deepEqual(oldConfig.lineMeasures.map((item) => item.field), ['完成率']);

const splitConfig = normalizeChartViewConfig({
  chartType: 'combo',
  xField: ['月份'],
  barMeasures: [{ field: '实际销售额', aggregation: 'SUM', unit: '万' }],
  lineMeasures: [{ field: '完成率', aggregation: 'AVG', unit: '%' }],
  barGap: '-45%',
  barCategoryGap: '28%',
  showLabel: true,
});

assert.deepEqual(chartMeasuresForQuery(splitConfig).map((item) => item.field), ['实际销售额', '完成率']);

const option = buildAxisChartOption({
  config: splitConfig,
  rows: [
    { 月份: '2026-06', 实际销售额: 7000000, 完成率: 0.82 },
  ],
});

assert.equal(option.series[0].type, 'bar');
assert.equal(option.series[0].barGap, '-45%');
assert.equal(option.series[0].barCategoryGap, '28%');
assert.equal(option.series[1].type, 'line');
assert.equal(option.series[1].yAxisIndex, 1);
assert.equal(option.yAxis.length, 2);
assert.equal(
  option.tooltip.formatter([
    { axisValueLabel: '2026-06', marker: '●', seriesName: '实际销售额', data: 7000000, seriesIndex: 0 },
    { axisValueLabel: '2026-06', marker: '●', seriesName: '完成率', data: 0.82, seriesIndex: 1 },
  ]),
  '2026-06<br/>●实际销售额: 700.00万<br/>●完成率: 0.82%'
);

const barOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    xField: ['月份'],
    yFields: [{ field: '实际销售额', aggregation: 'SUM' }],
    barGap: '8%',
    barCategoryGap: '35%',
  }),
  rows: [{ 月份: '2026-06', 实际销售额: 100 }],
});

assert.equal(barOption.series[0].type, 'bar');
assert.equal(barOption.series[0].barGap, '8%');
assert.equal(barOption.series[0].barCategoryGap, '35%');

const ratioConfig = normalizeChartViewConfig({
  chartType: 'combo',
  xField: ['owner'],
  barMeasures: [
    { field: 'actual_sales', aggregation: 'SUM', color: '#2864ff', colorOpacity: 55, unit: 'wan' },
    { field: 'budget_target', aggregation: 'SUM', color: '#12b981', colorOpacity: 70, unit: 'wan' },
  ],
  lineMeasures: [
    {
      field: 'completion_rate',
      aggregation: 'RATIO',
      metricKind: 'ratio',
      numeratorField: 'actual_sales',
      denominatorField: 'budget_target',
      numeratorAggregation: 'SUM',
      denominatorAggregation: 'SUM',
      ratioMultiplier: 100,
      unit: '%',
      labelDensity: 'auto',
      color: '#f97316',
      colorOpacity: 85,
    },
  ],
  barGap: '-100%',
  barCategoryGap: '24%',
  showLabel: true,
  labelDensity: 'auto',
});

const ratioMeasures = chartMeasuresForQuery(ratioConfig);
assert.equal(ratioMeasures[2].metricKind, 'ratio');
assert.equal(ratioMeasures[2].numeratorField, 'actual_sales');
assert.equal(ratioMeasures[2].denominatorField, 'budget_target');
assert.equal(ratioMeasures[2].ratioMultiplier, 100);

const ratioOption = buildAxisChartOption({
  config: ratioConfig,
  rows: [
    { owner: 'A', actual_sales: 7000000, budget_target: 10000000, completion_rate: 70 },
    { owner: 'B', actual_sales: 3000000, budget_target: 5000000, completion_rate: 60 },
  ],
});

assert.equal(ratioOption.series[0].barGap, '-100%');
assert.equal(ratioOption.series[0].barCategoryGap, '24%');
assert.equal(ratioOption.series[0].itemStyle.opacity, 0.55);
assert.equal(ratioOption.series[1].itemStyle.opacity, 0.7);
assert.equal(ratioOption.series[2].itemStyle.opacity, 0.85);
assert.equal(ratioOption.series[0].labelLayout.hideOverlap, true);
assert.equal(ratioOption.series[2].labelLayout.hideOverlap, true);

const namedAxisOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'bar',
    title: 'Sales trend',
    xField: ['month'],
    xAxisName: 'Month',
    leftYAxisName: 'Sales Amount',
    yFields: [
      {
        field: 'sales',
        displayName: 'Actual Sales',
        aggregation: 'SUM',
        unit: 'wan',
        unitSuffix: '万',
        decimalPlaces: 1,
      },
    ],
    showLabel: true,
  }),
  rows: [{ month: '2026-06', sales: 1050000 }],
});

assert.equal(namedAxisOption.series[0].name, 'Actual Sales');
assert.equal(namedAxisOption.xAxis.name, 'Month');
assert.equal(namedAxisOption.yAxis.name, 'Sales Amount');
assert.equal(namedAxisOption.yAxis.axisLabel.formatter(1050000), '105.0万');
assert.equal(namedAxisOption.series[0].label.formatter({ value: 1050000, dataIndex: 0 }), '105.0万');
assert.equal(
  namedAxisOption.tooltip.formatter([
    { axisValueLabel: '2026-06', marker: '* ', seriesName: 'Actual Sales', data: 1050000, seriesIndex: 0 },
  ]),
  '2026-06<br/>* Actual Sales: 105.0万'
);

const defaultAxisNameOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'combo',
    xField: ['owner'],
    barMeasures: [{ field: 'target', displayName: 'Target', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 0 }],
    lineMeasures: [{ field: 'rate', displayName: 'Rate', aggregation: 'AVG', unit: '%', decimalPlaces: 2 }],
    showLabel: true,
  }),
  rows: [{ owner: 'A', target: 1200000, rate: 95.84 }],
});

assert.equal(defaultAxisNameOption.yAxis[0].name, 'Target（万）');
assert.equal(defaultAxisNameOption.yAxis[0].axisLabel.formatter(1200000), '120万');
assert.equal(defaultAxisNameOption.yAxis[1].name, 'Rate（%）');
assert.equal(defaultAxisNameOption.yAxis[1].axisLabel.formatter(95.84), '95.84%');

const horizontalOption = buildAxisChartOption({
  config: normalizeChartViewConfig({
    chartType: 'horizontalBar',
    xField: ['category'],
    yFields: [{ field: 'amount', aggregation: 'SUM', unit: 'wan', unitSuffix: '万', decimalPlaces: 2 }],
    labelPosition: 'top',
    showLabel: true,
  }),
  rows: [{ category: 'A', amount: 945300 }],
});

assert.equal(horizontalOption.series[0].label.position, 'right');
assert.equal(horizontalOption.xAxis.axisLabel.formatter(945300), '94.53万');

console.log('chartConfig tests passed');
