import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-value-format-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardValueFormat.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardValueFormat.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  dashboardValueConfigFromAnalysis,
  formatDashboardValue,
  resolveDashboardValueFormat,
  resolveMetricDisplayParts,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.deepEqual(resolveMetricDisplayParts(1234500, {
  valuePrefix: '￥', valueSuffix: '含税', decimalPlaces: 1,
}, { field: 'sales', unit: 'wan', unitSuffix: '万元', decimalPlaces: 1 }), {
  prefix: '￥', numeric: '123.5', unit: '万元', suffix: '含税', fullText: '￥123.5万元含税',
});
assert.equal(resolveMetricDisplayParts(0, { decimalPlaces: 0 }).numeric, '0');
assert.equal(resolveMetricDisplayParts(null, {}).fullText, '--');
assert.equal(resolveMetricDisplayParts(Number.NaN, {}).fullText, '--');

assert.deepEqual(
  dashboardValueConfigFromAnalysis({
    showLabel: true,
    valueUnit: 'wan',
    valuePrefix: '￥',
    valueSuffix: '万元',
    decimalPlaces: 1,
  }, [{ field: 'sales', unit: 'yi', unitSuffix: '亿元', decimalPlaces: 2 }]),
  {
    showLabel: true,
    valueUnit: 'wan',
    valuePrefix: '￥',
    valueSuffix: '万元',
    decimalPlaces: 1,
  },
  '分析表顶层标签格式必须原样进入看板配置，不能被首个指标覆盖',
);

assert.deepEqual(
  dashboardValueConfigFromAnalysis({}, [{ field: 'sales', unit: 'wan', unitSuffix: '万元', decimalPlaces: 2 }]),
  {
    showLabel: true,
    valueUnit: 'wan',
    valuePrefix: '',
    valueSuffix: '万元',
    decimalPlaces: 2,
  },
  '旧分析配置缺少顶层字段时应从首个指标兼容补齐',
);
assert.equal(dashboardValueConfigFromAnalysis({ showLabel: false }).showLabel, false, '显式关闭必须保留');

const measureFormat = resolveDashboardValueFormat(
  { valueUnit: 'yi', valuePrefix: '￥', valueSuffix: '亿元', decimalPlaces: 0 },
  { field: 'sales', unit: 'wan', unitSuffix: '万元', decimalPlaces: 1 },
  1234500,
);
assert.deepEqual(measureFormat, {
  factor: 10000,
  decimals: 1,
  prefix: '￥',
  suffix: '万元',
});
assert.equal(formatDashboardValue(1234500, { valueUnit: 'yi', valuePrefix: '￥', valueSuffix: '亿元', decimalPlaces: 0 }, {
  field: 'sales', unit: 'wan', unitSuffix: '万元', decimalPlaces: 1,
}), '￥123.5万元');

assert.equal(
  formatDashboardValue(125000, { valueUnit: 'none', decimalPlaces: 0 }, { field: 'sales', unit: 'wan' }),
  '13万',
  '单位枚举应显示中文单位，不能直接显示 wan',
);
assert.equal(
  formatDashboardValue(250000000, { valueUnit: 'yi', valuePrefix: '', valueSuffix: '亿元', decimalPlaces: 2 }),
  '2.50亿元',
);
assert.equal(
  formatDashboardValue(12000, { valueUnit: 'auto', decimalPlaces: 1 }),
  '1.2万',
  '自动单位应按当前数值同时选择换算因子和展示后缀',
);
assert.equal(
  formatDashboardValue(88.6, { valueUnit: 'none', valueSuffix: '分', decimalPlaces: 1 }, { field: 'score', unit: 'none', unitSuffix: '', decimalPlaces: 0 }),
  '89分',
  '指标小数位可覆盖顶层设置，但空指标后缀不应遮蔽顶层后缀',
);
assert.equal(
  formatDashboardValue(
    80,
    { valueUnit: 'none', valueSuffix: '%', decimalPlaces: 2 },
    { field: 'completion_rate', metricKind: 'ratio', unitSuffix: '%', decimalPlaces: 2 },
  ),
  '80.00%',
  '百分比指标只能显示一次百分号',
);

const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const metricCardSource = await readFile('apps/admin/src/editor-components/metricCard/Component.vue', 'utf8');
const portalSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const metricCardRendererSource = await readFile('apps/shared/components/MetricCardRenderer.vue', 'utf8');
assert.match(chartComponentSource, /formatDashboardValue\(/, '编辑器图表应使用共享数值格式化器');
assert.match(metricCardSource, /resolveMetricDisplayParts\(/, '编辑器指标卡应使用可拆分前缀、数值、单位和后缀的共享格式化器');
assert.match(portalSource, /formatDashboardValue\(/, '门户图表与指标卡应使用共享数值格式化器');
assert.doesNotMatch(portalSource, /function unitSuffixText\(/, '门户不应保留独立单位枚举转换实现');
assert.match(portalSource, /formatDate\(dashboard\.dataUpdatedAt\)/, '门户看板标题区必须显示真实数据更新时间');
assert.doesNotMatch(portalSource, /formatDate\(dashboard\.updatedAt\)/, '门户标题区不能用看板配置更新时间冒充数据更新时间');
assert.match(portalSource, /metricAccessibilityText\(/, '门户百分比指标必须提供包含显示单位和口径的可访问说明');
assert.match(portalSource, /ariaLabel:\s*metricAccessibilityText\(comp,\s*item/, '指标卡每个指标项必须生成可访问说明');
assert.match(metricCardRendererSource, /:aria-label="item\.ariaLabel/, '共享指标卡渲染器必须把指标说明绑定为可访问名称');

console.log('dashboardValueFormat tests passed');
