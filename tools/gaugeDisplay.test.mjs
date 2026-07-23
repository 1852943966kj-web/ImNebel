import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-gauge-display-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('gaugeDisplay.mjs', outdir);
await build({
  entryPoints: ['apps/shared/gaugeDisplay.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildResponsiveGaugeOption,
  formatGaugeDetail,
  formatGaugePercent,
  formatGaugeValue,
  gaugeDisplayValue,
  gaugePercentValue,
  gaugeUnitSuffix,
  normalizeGaugeDisplayMode,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.equal(normalizeGaugeDisplayMode(undefined), 'value');
assert.equal(normalizeGaugeDisplayMode('percent'), 'percent');
assert.equal(normalizeGaugeDisplayMode('both'), 'both');
assert.equal(normalizeGaugeDisplayMode('unknown'), 'value');

assert.equal(gaugePercentValue(697, 1000), 69.7);
assert.equal(gaugePercentValue(0, 1000), 0);
assert.equal(gaugePercentValue(697, 0), null);
assert.equal(gaugePercentValue(697, undefined), null);

assert.equal(formatGaugePercent(69.7, '达成率'), '达成率：69.7%');
assert.equal(formatGaugePercent(69.72, '完成率'), '完成率：69.7%');

assert.equal(gaugeDisplayValue(7003700, { unit: 'wan', decimalPlaces: 2 }), 700.37);
assert.equal(gaugeDisplayValue(7003700, { unit: '万', decimalPlaces: 2 }), 700.37);
assert.equal(gaugeUnitSuffix({ unit: 'wan' }), '万');
assert.equal(formatGaugeValue(2087100, { unit: 'wan', decimalPlaces: 2 }), '208.71万');
assert.equal(formatGaugeValue(2087100, { unit: '万', decimalPlaces: 2 }), '208.71万');

assert.equal(
  formatGaugeDetail({ mode: 'value', valueText: '697', percent: 69.7, percentLabel: '达成率' }),
  '697',
);
assert.equal(
  formatGaugeDetail({ mode: 'percent', valueText: '697', percent: 69.7, percentLabel: '达成率' }),
  '达成率：69.7%',
);
assert.equal(
  formatGaugeDetail({ mode: 'both', valueText: '697', percent: 69.7, percentLabel: '达成率' }),
  '697\n达成率：69.7%',
);
assert.equal(
  formatGaugeDetail({ mode: 'percent', valueText: '697', percent: null, percentLabel: '达成率' }),
  '697',
);
assert.equal(
  formatGaugeDetail({ mode: 'both', valueText: '697', percent: null, percentLabel: '达成率' }),
  '697',
);

const compactGauge = buildResponsiveGaugeOption({
  chartType: 'gaugeFull',
  title: '目标完成度',
  value: 7003700,
  targetValue: 7000000,
  maxValue: 0,
  format: { unit: 'wan', decimalPlaces: 2 },
  displayMode: 'both',
  percentLabel: '完成率',
  size: { width: 220, height: 150 },
  color: '#1677ff',
});
assert.equal(compactGauge.series[0].axisLabel.show, false, '小尺寸刻度盘应隐藏刻度标签，避免拥挤');
assert.equal(compactGauge.series[0].detail.fontSize <= 14, true, '小尺寸刻度盘详情字号应自动收敛');
assert.equal(compactGauge.series[0].data[0].value, 700.37, '刻度盘数值应按显示单位缩放');
assert.match(compactGauge.series[0].detail.formatter(), /完成率：100\.1%/, '刻度盘详情应保留百分比显示规则');

const tinyGauge = buildResponsiveGaugeOption({
  chartType: 'gaugeFull',
  title: '目标完成度',
  value: 7003700,
  targetValue: 7000000,
  format: { unit: 'wan', decimalPlaces: 2 },
  displayMode: 'both',
  percentLabel: '完成率',
  size: { width: 150, height: 112 },
});
assert.equal(tinyGauge.title.show, false, '极小刻度盘应显式隐藏内置标题以释放空间');
assert.equal(tinyGauge.series[0].axisLabel.show, false, '极小刻度盘应隐藏刻度标签');
assert.equal(tinyGauge.series[0].axisTick.show, false, '极小刻度盘应隐藏刻度线');
assert.equal(tinyGauge.series[0].splitLine.show, false, '极小刻度盘应隐藏分割线');
assert.equal(tinyGauge.series[0].title.show, false, '极小刻度盘应隐藏系列标题');
assert.equal(tinyGauge.series[0].detail.fontSize <= 11, true, '极小刻度盘详情字号应进一步收敛');

const roomyGauge = buildResponsiveGaugeOption({
  chartType: 'gaugeFull',
  title: '目标完成度',
  value: 7003700,
  targetValue: 7000000,
  format: { unit: 'wan', decimalPlaces: 2 },
  displayMode: 'value',
  size: { width: 520, height: 320 },
});
assert.equal(roomyGauge.series[0].axisLabel.show, true, '大尺寸刻度盘应保留刻度标签');
assert.equal(roomyGauge.series[0].detail.fontSize >= compactGauge.series[0].detail.fontSize, true, '大尺寸刻度盘详情字号应不小于小尺寸');

const dashboardGauge = buildResponsiveGaugeOption({
  chartType: 'gaugeFull',
  title: '目标完成度',
  value: 172263596.97,
  targetValue: 49275900,
  format: { unit: 'wan', decimalPlaces: 2 },
  displayMode: 'both',
  percentLabel: '完成率',
  size: { width: 444, height: 300 },
});
const dashboardGaugeAxisFormatter = dashboardGauge.series[0].axisLabel.formatter;
assert.notEqual(dashboardGaugeAxisFormatter(0), '', '半圆仪表应保留最小值端点');
assert.equal(
  dashboardGaugeAxisFormatter(dashboardGauge.series[0].max * 0.4),
  '',
  '半圆仪表应隐藏会与顶部标题碰撞的中间刻度标签',
);
assert.notEqual(
  dashboardGaugeAxisFormatter(dashboardGauge.series[0].max),
  '',
  '半圆仪表应保留最大值端点',
);
assert.equal(dashboardGauge.series[0].title.show, false, '已有图表标题时不得在详情下方重复系列标题');

const analyticalGauge = buildResponsiveGaugeOption({
  chartType: 'gaugeFull',
  title: '目标完成度',
  value: 172263596.97,
  targetValue: 49275900,
  format: { unit: 'wan', decimalPlaces: 2 },
  displayMode: 'both',
  size: { width: 900, height: 480 },
});
assert.notEqual(
  analyticalGauge.series[0].axisLabel.formatter(analyticalGauge.series[0].max * 0.4),
  '',
  '足够大的分析视图可恢复完整仪表刻度',
);

const tokenGauge = buildResponsiveGaugeOption({
  value: 60, targetValue: 100, size: { width: 360, height: 240 },
  renderTokens: {
    text: { primary: '#18352E', secondary: '#596E67' },
    chart: { axis: '#BFD0CA', grid: '#E5EFEB', palette: ['#4D87C7'] },
  },
});
assert.equal(tokenGauge.series[0].progress.itemStyle.color, '#4D87C7');
assert.deepEqual(tokenGauge.series[0].axisLine.lineStyle.color, [[1, '#E5EFEB']]);
assert.equal(tokenGauge.series[0].detail.color, '#18352E');
assert.equal(tokenGauge.series[0].title.color, '#596E67');

console.log('gauge display tests passed');
